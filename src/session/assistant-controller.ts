import { MarkdownView, Notice } from 'obsidian';
import type { App, Editor } from 'obsidian';
import type { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { listActions } from '../actions/registry';
import {
  CUSTOM_ACTION_ID,
  SUGGEST_ALTERNATIVES_ACTION,
} from '../actions/builtins';
import type { SuggestionRefinement } from '../actions/builtins';
import type { DocumentContextStore } from '../context/store';
import type { DebugLogStore } from '../debug/log-store';
import {
  applyFills,
  captureBlanks,
  parseBlanks,
  type FillSession,
} from '../editor/blanks';
import { captureDocumentBody } from '../editor/document-body';
import {
  applySelectionReplacement,
  applyStreamingSelectionReplacement,
  captureCursor,
  captureSelection,
  type SelectionEnvironment,
  type SelectionSession,
} from '../editor/selection';
import { getSelectionSurrounding } from '../editor/surrounding';
import { OpenAICompatibleClient } from '../llm/client';
import { requestContinuations } from '../llm/continuations';
import { toAssistantError } from '../llm/errors';
import { requestFills } from '../llm/fills';
import {
  obsidianStreamingTransport,
  obsidianTransport,
} from '../llm/obsidian-transport';
import { requestSuggestions } from '../llm/suggestions';
import type { PluginSettings, UserAction } from '../types';
import { AssistantPopover, type PopoverState } from '../ui/popover';
import { RequestClock } from './controller';

interface AssistantHost {
  app: App;
  settings: PluginSettings;
  debugLogs: DebugLogStore;
}

export class AssistantController {
  private readonly requests = new RequestClock();
  private readonly popover: AssistantPopover;
  private directLoadingRequestId: number | undefined;

  constructor(
    private readonly host: AssistantHost,
    private readonly contexts: DocumentContextStore,
  ) {
    this.popover = new AssistantPopover(
      {
        selectionStable: (view) => this.selectionStable(view),
        openChip: (view) => this.openChip(view),
        openCustom: (session, instruction) =>
          this.openCustom(session, instruction),
        submitCustom: (session, instruction) =>
          void this.runCustom(session, instruction),
        runAction: (session, action, refinement) =>
          void this.runAction(session, action, refinement),
        runFill: (session) => void this.runFill(session),
        acceptSuggestion: (session, suggestion) =>
          this.acceptSuggestion(session, suggestion),
        acceptFills: (session, fills) => this.acceptFills(session, fills),
        retry: (state) => this.retry(state),
        closed: () => {
          this.requests.next();
        },
      },
      () => this.contexts.getGlobalShowSelectionChip(),
    );
  }

  extension(): Extension {
    return this.popover.extension();
  }

  unload(): void {
    this.requests.next();
    this.popover.close();
  }

  selectionPopupSettingChanged(): void {
    if (this.popover.state().type === 'chip') this.popover.close();
  }

  fileChanged(filePath: string | null): void {
    const state = this.popover.state();
    if (state.type === 'closed' || state.session.filePath === filePath) return;
    this.popover.close();
  }

  renamePath(oldPath: string, newPath: string): void {
    this.popover.renamePath(oldPath, newPath);
  }

  hasBlanks(editor: Editor): boolean {
    try {
      return parseBlanks(editor.getValue()).length > 0;
    } catch {
      return false;
    }
  }

  openSelection(editor: Editor, filePath: string, suggest = false): void {
    try {
      const session = captureSelection(editor, filePath, this.requests.next());
      if (suggest)
        void this.runAction(session, { ...SUGGEST_ALTERNATIVES_ACTION });
      else this.showActions(session);
    } catch (error) {
      new Notice(toAssistantError(error).message);
    }
  }

  fill(editor: Editor, filePath: string): void {
    try {
      void this.runFill(captureBlanks(editor, filePath, this.requests.next()));
    } catch (error) {
      new Notice(toAssistantError(error).message);
    }
  }

  custom(editor: Editor, filePath: string): void {
    try {
      const session = editor.somethingSelected()
        ? captureSelection(editor, filePath, this.requests.next())
        : captureDocumentBody(editor, filePath, this.requests.next());
      this.openCustom(session);
    } catch (error) {
      new Notice(toAssistantError(error).message);
    }
  }

  continueSentence(editor: Editor, filePath: string): void {
    void this.runContinuation(
      captureCursor(editor, filePath, this.requests.next()),
    );
  }

  continueSentenceDirectly(editor: Editor, filePath: string): void {
    void this.runDirectContinuation(
      captureCursor(editor, filePath, this.requests.next()),
    );
  }

  private selectionStable(view: EditorView): void {
    const current = this.popover.state();
    if (current.type !== 'closed' && current.type !== 'chip') return;
    const active = this.activeSelection(view);
    if (!active) return;
    const session = captureSelection(
      active.editor,
      active.filePath,
      this.requests.current(),
    );
    this.popover.show(view, {
      type: 'chip',
      session,
      actions: listActions(this.host.settings.actions),
      hasContext: Boolean(this.contexts.get(session.filePath)),
      canFill: this.hasBlanks(session.editor),
    });
  }

  private openChip(view: EditorView): void {
    const active = this.activeSelection(view);
    if (!active) return;
    const session = captureSelection(
      active.editor,
      active.filePath,
      this.requests.next(),
    );
    this.showActions(session);
  }

  private activeSelection(
    view: EditorView,
  ): { editor: Editor; filePath: string } | null {
    const active = this.host.app.workspace.getActiveViewOfType(MarkdownView);
    if (!active?.file || !active.editor.somethingSelected()) return null;
    const from = active.editor.posToOffset(active.editor.getCursor('from'));
    const to = active.editor.posToOffset(active.editor.getCursor('to'));
    return this.popover.viewMatches(view, active.editor.getValue(), from, to)
      ? { editor: active.editor, filePath: active.file.path }
      : null;
  }

  private showActions(session: SelectionSession): void {
    const state: PopoverState = {
      type: 'actions',
      session,
      actions: listActions(this.host.settings.actions),
      highlighted: 0,
      hasContext: Boolean(this.contexts.get(session.filePath)),
      canFill: this.hasBlanks(session.editor),
    };
    if (!this.popover.showForSession(state)) this.editorUnavailable();
  }

  private openCustom(session: SelectionSession, instruction = ''): void {
    const state: PopoverState = {
      type: 'custom-input',
      session,
      instruction,
      hasContext: Boolean(this.contexts.get(session.filePath)),
    };
    if (!this.popover.showForSession(state)) this.editorUnavailable();
  }

  private runCustom(
    session: SelectionSession,
    instruction: string,
  ): Promise<void> {
    const action: UserAction = {
      id: CUSTOM_ACTION_ID,
      name: 'Custom',
      prompt: instruction,
    };
    return this.runRequest(
      session,
      action,
      (client, context) => {
        const documentTarget = session.purpose === 'custom-document';
        const surrounding = documentTarget
          ? { before: '', after: '' }
          : getSelectionSurrounding(session.editor, session);
        return requestSuggestions(client, this.host.settings, {
          selectedText: session.originalText,
          ...surrounding,
          context,
          action: `${this.host.settings.prompts.custom}\n\nUSER INSTRUCTION\n${instruction}`,
          preserveWhitespace: documentTarget,
        });
      },
      (suggestions, hasContext) =>
        session.purpose === 'custom-document'
          ? {
              type: 'document-results',
              session,
              action,
              suggestions,
              hasContext,
            }
          : {
              type: 'results',
              session,
              action,
              suggestions,
              highlighted: -1,
              hasContext,
            },
    );
  }

  private runAction(
    session: SelectionSession,
    action: UserAction,
    refinement?: SuggestionRefinement,
  ): Promise<void> {
    const actionPrompt =
      action.id === SUGGEST_ALTERNATIVES_ACTION.id
        ? this.host.settings.prompts.alternatives
        : action.prompt;
    const refinementPrompt = refinement
      ? this.host.settings.prompts.refinements[refinement.id]
      : undefined;
    return this.runStreamingSuggestions(
      session,
      action,
      (client, context, onUpdate) => {
        const surrounding = getSelectionSurrounding(session.editor, session);
        return requestSuggestions(
          client,
          this.host.settings,
          {
            selectedText: session.originalText,
            ...surrounding,
            context,
            action: refinementPrompt
              ? `${actionPrompt}\n\nREFINEMENT\n${refinementPrompt}`
              : actionPrompt,
          },
          onUpdate,
        );
      },
      refinement,
    );
  }

  private runContinuation(session: SelectionSession): Promise<void> {
    return this.runStreamingSuggestions(
      session,
      'continue',
      (client, context, onUpdate) =>
        requestContinuations(
          client,
          this.host.settings,
          session,
          context,
          onUpdate,
        ),
    );
  }

  private async runDirectContinuation(
    session: SelectionSession,
  ): Promise<void> {
    this.popover.close(true);
    const operationId = this.requests.next();
    session.requestId = operationId;
    const context = this.contexts.get(session.filePath);
    this.directLoadingRequestId = operationId;
    this.popover.showDirectLoading(session);
    let inserted = '';
    let updateError: unknown;
    const update = (suggestions: readonly string[]): void => {
      if (
        !this.requests.isCurrent(operationId) ||
        updateError !== undefined ||
        suggestions[0] === undefined
      )
        return;
      try {
        applyStreamingSelectionReplacement(
          session,
          inserted,
          suggestions[0],
          this.environment(),
        );
        inserted = suggestions[0];
      } catch (error) {
        updateError = error;
        this.clearDirectLoading(operationId);
        new Notice(toAssistantError(error).message);
      }
    };
    try {
      const suggestions = await requestContinuations(
        this.client(session.filePath),
        this.host.settings,
        session,
        context,
        update,
        1,
      );
      if (!this.requests.isCurrent(operationId) || updateError !== undefined)
        return;
      update(suggestions);
    } catch (error) {
      if (this.requests.isCurrent(operationId) && updateError === undefined)
        new Notice(toAssistantError(error).message);
    } finally {
      this.clearDirectLoading(operationId);
    }
  }

  private clearDirectLoading(operationId: number): void {
    if (this.directLoadingRequestId !== operationId) return;
    this.directLoadingRequestId = undefined;
    this.popover.hideDirectLoading();
  }

  private async runStreamingSuggestions(
    session: SelectionSession,
    action: UserAction | 'continue',
    request: (
      client: OpenAICompatibleClient,
      context: string,
      onUpdate: (suggestions: readonly string[]) => void,
    ) => Promise<string[]>,
    refinement?: SuggestionRefinement,
  ): Promise<void> {
    const operationId = this.requests.next();
    session.requestId = operationId;
    const context = this.contexts.get(session.filePath);
    const hasContext = Boolean(context);
    if (
      !this.popover.showForSession({
        type: 'loading',
        session,
        action,
        refinement,
        requestId: operationId,
        hasContext,
      })
    ) {
      this.editorUnavailable();
      return;
    }
    const showResults = (
      suggestions: readonly string[],
      streaming: boolean,
    ): void => {
      if (!this.requests.isCurrent(operationId)) return;
      const current = this.popover.state();
      const highlighted =
        current.type === 'results' && current.highlighted < suggestions.length
          ? current.highlighted
          : -1;
      this.popover.showForSession({
        type: 'results',
        session,
        action,
        refinement,
        suggestions,
        highlighted,
        hasContext,
        streaming,
      });
    };
    try {
      const suggestions = await request(
        this.client(session.filePath),
        context,
        (partial) => showResults(partial, true),
      );
      showResults(suggestions, false);
    } catch (error) {
      if (this.requests.isCurrent(operationId))
        this.popover.showForSession({
          type: 'error',
          session,
          action,
          refinement,
          error: toAssistantError(error),
          hasContext,
        });
    }
  }

  private async runFill(source: SelectionSession | FillSession): Promise<void> {
    const operationId = this.requests.next();
    let session: FillSession;
    try {
      session =
        'blanks' in source
          ? source
          : captureBlanks(source.editor, source.filePath, operationId);
    } catch (error) {
      new Notice(toAssistantError(error).message);
      return;
    }
    await this.runRequest(
      session,
      'fill',
      (client, context) =>
        requestFills(
          client,
          this.host.settings,
          session.document,
          session.blanks,
          context,
        ),
      (fills, hasContext) => ({
        type: 'fill-preview',
        session,
        fills,
        hasContext,
      }),
      operationId,
    );
  }

  private async runRequest<TResult>(
    session: SelectionSession | FillSession,
    action: UserAction | 'fill' | 'continue',
    request: (
      client: OpenAICompatibleClient,
      context: string,
    ) => Promise<TResult>,
    resultState: (
      result: TResult,
      hasContext: boolean,
    ) => Exclude<PopoverState, { type: 'closed' }>,
    operationId = this.requests.next(),
    refinement?: SuggestionRefinement,
  ): Promise<void> {
    session.requestId = operationId;
    const context = this.contexts.get(session.filePath);
    const hasContext = Boolean(context);
    if (
      !this.popover.showForSession({
        type: 'loading',
        session,
        action,
        refinement,
        requestId: operationId,
        hasContext,
      })
    ) {
      this.editorUnavailable();
      return;
    }
    try {
      const result = await request(this.client(session.filePath), context);
      if (!this.requests.isCurrent(operationId)) return;
      this.popover.showForSession(resultState(result, hasContext));
    } catch (error) {
      if (this.requests.isCurrent(operationId))
        this.popover.showForSession({
          type: 'error',
          session,
          action,
          refinement,
          error: toAssistantError(error),
          hasContext,
        });
    }
  }

  private acceptSuggestion(
    session: SelectionSession,
    suggestion: string,
  ): void {
    try {
      applySelectionReplacement(session, suggestion, this.environment());
      this.popover.close(true);
    } catch (error) {
      this.popover.close(true);
      new Notice(toAssistantError(error).message);
    }
  }

  private acceptFills(
    session: FillSession,
    fills: Readonly<Record<string, string>>,
  ): void {
    try {
      applyFills(session, fills, this.environment());
      this.popover.close(true);
    } catch (error) {
      this.popover.close(true);
      new Notice(toAssistantError(error).message);
    }
  }

  private retry(state: Extract<PopoverState, { type: 'error' }>): void {
    if (state.action === 'fill') void this.runFill(state.session);
    else if (state.action === 'continue')
      void this.runContinuation(state.session as SelectionSession);
    else if (state.action.id === CUSTOM_ACTION_ID)
      void this.runCustom(
        state.session as SelectionSession,
        state.action.prompt,
      );
    else
      void this.runAction(
        state.session as SelectionSession,
        state.action,
        state.refinement,
      );
  }

  private client(filePath: string): OpenAICompatibleClient {
    return new OpenAICompatibleClient(
      this.contexts.getResolvedLlm(filePath),
      obsidianTransport,
      30_000,
      (result) => this.host.debugLogs.record(result),
      obsidianStreamingTransport,
    );
  }

  private environment(): SelectionEnvironment {
    const view = this.host.app.workspace.getActiveViewOfType(MarkdownView);
    return {
      editor: view?.editor ?? null,
      filePath: view?.file?.path ?? null,
      requestId: this.requests.current(),
    };
  }

  private editorUnavailable(): void {
    new Notice('The editor is not ready for the assistant.');
  }
}
