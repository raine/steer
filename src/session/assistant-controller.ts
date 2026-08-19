import { MarkdownView, Notice } from 'obsidian';
import type { App, Editor } from 'obsidian';
import type { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { listActions } from '../actions/registry';
import { SUGGEST_ALTERNATIVES_ACTION } from '../actions/builtins';
import type { DocumentContextStore } from '../context/store';
import {
  applyFills,
  captureBlanks,
  parseBlanks,
  type FillSession,
} from '../editor/blanks';
import {
  applySelectionReplacement,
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
import { obsidianTransport } from '../llm/obsidian-transport';
import { requestSuggestions } from '../llm/suggestions';
import type { PluginSettings, UserAction } from '../types';
import { AssistantPopover, type PopoverState } from '../ui/popover';
import { RequestClock } from './controller';

interface AssistantHost {
  app: App;
  settings: PluginSettings;
}

export class AssistantController {
  private readonly requests = new RequestClock();
  private readonly popover: AssistantPopover;

  constructor(
    private readonly host: AssistantHost,
    private readonly contexts: DocumentContextStore,
  ) {
    this.popover = new AssistantPopover(
      {
        selectionStable: (view) => this.selectionStable(view),
        openChip: (view) => this.openChip(view),
        runAction: (session, action) => void this.runAction(session, action),
        runFill: (session) => void this.runFill(session),
        acceptSuggestion: (session, suggestion) =>
          this.acceptSuggestion(session, suggestion),
        acceptFills: (session, fills) => this.acceptFills(session, fills),
        retry: (state) => this.retry(state),
        closed: () => {
          this.requests.next();
        },
      },
      () => this.host.settings.ui.showSelectionChip,
    );
  }

  extension(): Extension {
    return this.popover.extension();
  }

  unload(): void {
    this.requests.next();
    this.popover.close();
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

  continueSentence(editor: Editor, filePath: string): void {
    void this.runContinuation(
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

  private async runAction(
    session: SelectionSession,
    action: UserAction,
  ): Promise<void> {
    const operationId = this.requests.next();
    session.requestId = operationId;
    const hasContext = Boolean(this.contexts.get(session.filePath));
    if (
      !this.popover.showForSession({
        type: 'loading',
        session,
        action,
        requestId: operationId,
        hasContext,
      })
    ) {
      this.editorUnavailable();
      return;
    }
    try {
      const surrounding = getSelectionSurrounding(session.editor, session);
      const suggestions = await requestSuggestions(
        this.client(session.filePath),
        this.host.settings,
        {
          selectedText: session.originalText,
          ...surrounding,
          context: this.contexts.get(session.filePath),
          action: action.prompt,
        },
      );
      if (!this.requests.isCurrent(operationId)) return;
      this.popover.showForSession({
        type: 'results',
        session,
        suggestions,
        highlighted: -1,
        hasContext,
      });
    } catch (error) {
      if (this.requests.isCurrent(operationId))
        this.popover.showForSession({
          type: 'error',
          session,
          action,
          error: toAssistantError(error),
          hasContext,
        });
    }
  }

  private async runContinuation(session: SelectionSession): Promise<void> {
    const operationId = this.requests.next();
    session.requestId = operationId;
    const hasContext = Boolean(this.contexts.get(session.filePath));
    if (
      !this.popover.showForSession({
        type: 'loading',
        session,
        action: 'continue',
        requestId: operationId,
        hasContext,
      })
    ) {
      this.editorUnavailable();
      return;
    }
    try {
      const suggestions = await requestContinuations(
        this.client(session.filePath),
        this.host.settings,
        session,
        this.contexts.get(session.filePath),
      );
      if (!this.requests.isCurrent(operationId)) return;
      this.popover.showForSession({
        type: 'results',
        session,
        suggestions,
        highlighted: -1,
        hasContext,
      });
    } catch (error) {
      if (this.requests.isCurrent(operationId))
        this.popover.showForSession({
          type: 'error',
          session,
          action: 'continue',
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
    session.requestId = operationId;
    const hasContext = Boolean(this.contexts.get(session.filePath));
    if (
      !this.popover.showForSession({
        type: 'loading',
        session,
        action: 'fill',
        requestId: operationId,
        hasContext,
      })
    ) {
      this.editorUnavailable();
      return;
    }
    try {
      const fills = await requestFills(
        this.client(session.filePath),
        this.host.settings,
        session.document,
        session.blanks,
        this.contexts.get(session.filePath),
      );
      if (!this.requests.isCurrent(operationId)) return;
      this.popover.showForSession({
        type: 'fill-preview',
        session,
        fills,
        hasContext,
      });
    } catch (error) {
      if (this.requests.isCurrent(operationId))
        this.popover.showForSession({
          type: 'error',
          session,
          action: 'fill',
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
    else void this.runAction(state.session as SelectionSession, state.action);
  }

  private client(filePath: string): OpenAICompatibleClient {
    return new OpenAICompatibleClient(
      this.contexts.getResolvedLlm(filePath),
      obsidianTransport,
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
