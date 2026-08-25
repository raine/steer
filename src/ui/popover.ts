import { StateEffect, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { showTooltip, ViewPlugin } from '@codemirror/view';
import type {
  EditorView,
  Tooltip,
  TooltipView,
  ViewUpdate,
} from '@codemirror/view';
import type { SuggestionRefinement } from '../actions/builtins';
import type { FillSession } from '../editor/blanks';
import type { SelectionSession } from '../editor/selection';
import type { AssistantError } from '../llm/errors';
import type { UserAction } from '../types';
import { PopoverContent } from './popover-content';
import { createAssistantTooltip } from './popover-tooltip';

export type PopoverState =
  | { type: 'closed' }
  | {
      type: 'chip';
      session: SelectionSession;
      actions: readonly UserAction[];
      hasContext: boolean;
      canFill: boolean;
    }
  | {
      type: 'actions';
      session: SelectionSession;
      actions: readonly UserAction[];
      highlighted: number;
      hasContext: boolean;
      canFill: boolean;
    }
  | {
      type: 'custom-input';
      session: SelectionSession;
      instruction: string;
      hasContext: boolean;
    }
  | {
      type: 'loading';
      session: SelectionSession | FillSession;
      action: UserAction | 'fill' | 'continue';
      refinement?: SuggestionRefinement;
      requestId: number;
      hasContext: boolean;
    }
  | {
      type: 'results';
      session: SelectionSession;
      action: UserAction | 'continue';
      refinement?: SuggestionRefinement;
      suggestions: readonly string[];
      highlighted: number;
      hasContext: boolean;
      streaming?: boolean;
    }
  | {
      type: 'document-results';
      session: SelectionSession;
      action: UserAction;
      suggestions: readonly string[];
      hasContext: boolean;
    }
  | {
      type: 'fill-preview';
      session: FillSession;
      fills: Readonly<Record<string, string>>;
      hasContext: boolean;
    }
  | {
      type: 'error';
      session: SelectionSession | FillSession;
      action: UserAction | 'fill' | 'continue';
      refinement?: SuggestionRefinement;
      error: AssistantError;
      hasContext: boolean;
    };

export interface PopoverCallbacks {
  selectionStable(view: EditorView): void;
  openChip(view: EditorView): void;
  openCustom(session: SelectionSession, instruction?: string): void;
  submitCustom(session: SelectionSession, instruction: string): void;
  runAction(
    session: SelectionSession,
    action: UserAction,
    refinement?: SuggestionRefinement,
  ): void;
  runFill(session: SelectionSession | FillSession): void;
  acceptSuggestion(session: SelectionSession, suggestion: string): void;
  acceptFills(
    session: FillSession,
    fills: Readonly<Record<string, string>>,
  ): void;
  retry(state: Extract<PopoverState, { type: 'error' }>): void;
  closed(): void;
}

export class AssistantPopover {
  private readonly views = new Set<EditorView>();
  private currentView: EditorView | null = null;
  private lastFocusedView: EditorView | null = null;
  private directLoadingView: EditorView | null = null;
  private readonly setState = StateEffect.define<PopoverState>();
  private readonly setDirectLoading = StateEffect.define<number | null>();
  private readonly field: StateField<PopoverState>;
  private readonly directLoadingField: StateField<number | null>;
  private readonly content: PopoverContent;
  private readonly chipTooltipFactory = (view: EditorView): TooltipView =>
    this.createPopoverTooltip(view);
  private readonly dialogTooltipFactory = (view: EditorView): TooltipView =>
    this.createPopoverTooltip(view);

  constructor(
    private readonly callbacks: PopoverCallbacks,
    private readonly getChipEnabled: () => boolean,
  ) {
    this.content = new PopoverContent(
      callbacks,
      () => this.close(true),
      (state) => this.showForSession(state),
    );
    this.field = StateField.define<PopoverState>({
      create: () => ({ type: 'closed' }),
      update: (value, transaction) => {
        for (const effect of transaction.effects)
          if (effect.is(this.setState)) return effect.value;
        return value;
      },
      provide: (field) =>
        showTooltip.from(field, (state) => this.tooltip(state)),
    });
    this.directLoadingField = StateField.define<number | null>({
      create: () => null,
      update: (value, transaction) => {
        let next =
          value === null || !transaction.docChanged
            ? value
            : transaction.changes.mapPos(value, 1);
        for (const effect of transaction.effects)
          if (effect.is(this.setDirectLoading)) next = effect.value;
        return next;
      },
      provide: (field) =>
        showTooltip.from(field, (position) =>
          position === null ? null : this.directLoadingTooltip(position),
        ),
    });
  }

  extension(): Extension {
    const addView = (view: EditorView): void => {
      this.views.add(view);
      if (view.hasFocus) this.lastFocusedView = view;
    };
    const removeView = (view: EditorView): void => {
      this.views.delete(view);
      if (this.lastFocusedView === view) this.lastFocusedView = null;
      if (this.currentView === view) {
        this.currentView = null;
        this.callbacks.closed();
      }
      if (this.directLoadingView === view) this.directLoadingView = null;
    };
    const selectionChanged = (
      view: EditorView,
      update: ViewUpdate,
    ): boolean => {
      if (update.focusChanged && view.hasFocus) this.lastFocusedView = view;
      const state = this.stateFor(view);
      if (update.docChanged && state.type !== 'closed') {
        queueMicrotask(() => {
          if (
            this.currentView === view &&
            this.stateFor(view).type !== 'closed'
          )
            this.close();
        });
        return false;
      }
      if (!update.selectionSet) return false;
      const range = update.state.selection.main;
      if (
        state.type !== 'closed' &&
        state.type !== 'chip' &&
        'from' in state.session &&
        (range.from !== state.session.editor.posToOffset(state.session.from) ||
          range.to !== state.session.editor.posToOffset(state.session.to))
      )
        queueMicrotask(() => {
          if (this.currentView === view && this.stateFor(view) === state)
            this.close();
        });
      if (!range.empty && this.getChipEnabled()) return true;
      if (state.type === 'chip')
        queueMicrotask(() => {
          if (this.currentView === view && this.stateFor(view).type === 'chip')
            this.close();
        });
      return false;
    };
    const selectionStable = (view: EditorView): void =>
      this.callbacks.selectionStable(view);
    return [
      this.field,
      this.directLoadingField,
      ViewPlugin.fromClass(
        class {
          private timer: ReturnType<typeof setTimeout> | undefined;
          constructor(readonly view: EditorView) {
            addView(view);
          }
          update(update: ViewUpdate): void {
            if (
              this.timer !== undefined &&
              (update.selectionSet || update.docChanged)
            )
              clearTimeout(this.timer);
            if (selectionChanged(this.view, update))
              this.timer = setTimeout(() => {
                this.timer = undefined;
                selectionStable(this.view);
              }, 250);
          }
          destroy(): void {
            if (this.timer !== undefined) clearTimeout(this.timer);
            removeView(this.view);
          }
        },
      ),
    ];
  }

  viewMatches(
    view: EditorView,
    editorText: string,
    from: number,
    to: number,
  ): boolean {
    return (
      view.state.doc.toString() === editorText &&
      view.state.selection.main.from === from &&
      view.state.selection.main.to === to
    );
  }

  show(view: EditorView, state: PopoverState): void {
    for (const candidate of this.views) {
      if (candidate !== view && this.stateFor(candidate).type !== 'closed')
        candidate.dispatch({ effects: this.setState.of({ type: 'closed' }) });
    }
    this.currentView = view;
    view.dispatch({ effects: this.setState.of(state) });
  }

  showForSession(state: Exclude<PopoverState, { type: 'closed' }>): boolean {
    const session = state.session;
    const isSelection = 'from' in session;
    const from = isSelection
      ? session.editor.posToOffset(session.from)
      : (session.blanks[0]?.from ?? 0);
    const to = isSelection ? session.editor.posToOffset(session.to) : from;
    const documentMatches = (candidate: EditorView): boolean =>
      candidate.state.doc.toString() === session.editor.getValue();
    const selectionMatches = (candidate: EditorView): boolean =>
      documentMatches(candidate) &&
      (!isSelection ||
        (candidate.state.selection.main.from === from &&
          candidate.state.selection.main.to === to));
    const view =
      (this.currentView && documentMatches(this.currentView)
        ? this.currentView
        : undefined) ??
      (this.lastFocusedView && selectionMatches(this.lastFocusedView)
        ? this.lastFocusedView
        : undefined) ??
      [...this.views].find(selectionMatches) ??
      (this.lastFocusedView && documentMatches(this.lastFocusedView)
        ? this.lastFocusedView
        : undefined) ??
      [...this.views].find(documentMatches);
    if (!view) return false;
    this.show(view, state);
    return true;
  }

  close(focusEditor = false): void {
    const view = this.currentView;
    if (!view || this.stateFor(view).type === 'closed') return;
    view.dispatch({ effects: this.setState.of({ type: 'closed' }) });
    this.currentView = null;
    this.callbacks.closed();
    if (focusEditor) view.focus();
  }

  showDirectLoading(session: SelectionSession): void {
    const document = session.editor.getValue();
    const view =
      (this.lastFocusedView?.state.doc.toString() === document
        ? this.lastFocusedView
        : undefined) ??
      [...this.views].find(
        (candidate) => candidate.state.doc.toString() === document,
      );
    if (!view) return;
    if (this.directLoadingView && this.directLoadingView !== view)
      this.directLoadingView.dispatch({
        effects: this.setDirectLoading.of(null),
      });
    this.directLoadingView = view;
    view.dispatch({
      effects: this.setDirectLoading.of(session.editor.posToOffset(session.to)),
    });
  }

  hideDirectLoading(): void {
    if (!this.directLoadingView) return;
    this.directLoadingView.dispatch({
      effects: this.setDirectLoading.of(null),
    });
    this.directLoadingView = null;
  }

  state(): PopoverState {
    return this.currentView
      ? this.stateFor(this.currentView)
      : { type: 'closed' };
  }

  renamePath(oldPath: string, newPath: string): void {
    const state = this.state();
    if (state.type === 'closed') return;
    if (state.session.filePath === oldPath) state.session.filePath = newPath;
    else if (state.session.filePath.startsWith(`${oldPath}/`))
      state.session.filePath = `${newPath}${state.session.filePath.slice(oldPath.length)}`;
  }

  private stateFor(view: EditorView): PopoverState {
    return view.state.field(this.field, false) ?? { type: 'closed' };
  }

  private tooltip(state: PopoverState): Tooltip | null {
    if (state.type === 'closed') return null;
    const session = state.session;
    const pos =
      'to' in session
        ? session.editor.posToOffset(session.to)
        : (session.blanks[0]?.from ?? 0);
    const narrow = (this.currentView?.dom.clientWidth ?? Infinity) <= 600;
    return {
      pos: Math.max(0, pos),
      above: state.type === 'chip' || narrow,
      strictSide: state.type !== 'chip' && narrow,
      clip: state.type === 'chip',
      create:
        state.type === 'chip'
          ? this.chipTooltipFactory
          : this.dialogTooltipFactory,
    };
  }

  private directLoadingTooltip(position: number): Tooltip {
    return {
      pos: position,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'steer-direct-cursor-loading';
        dom.setAttribute('aria-label', 'Steer is generating a continuation');
        const spinner = dom.createSpan({ cls: 'steer-spinner' });
        spinner.setAttribute('aria-hidden', 'true');
        return { dom, offset: { x: 4, y: 4 } };
      },
    };
  }

  private createPopoverTooltip(view: EditorView): TooltipView {
    return createAssistantTooltip(view, {
      getState: () => this.stateFor(view),
      openChip: () => this.callbacks.openChip(view),
      openCustom: (session, instruction) =>
        this.callbacks.openCustom(session, instruction),
      runAction: (session, action, refinement) =>
        this.callbacks.runAction(session, action, refinement),
      runFill: (session) => this.callbacks.runFill(session),
      close: () => this.close(true),
      renderContent: (dom, state) => this.content.render(dom, state),
      keydown: (event, state, dom) => this.content.keydown(event, state, dom),
    });
  }
}
