import { StateEffect, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { showTooltip, ViewPlugin } from '@codemirror/view';
import type {
  EditorView,
  Tooltip,
  TooltipView,
  ViewUpdate,
} from '@codemirror/view';
import type { AssistantError } from '../llm/errors';
import type { SelectionSession } from '../editor/selection';
import type { FillSession } from '../editor/blanks';
import type { UserAction } from '../types';
import { PopoverContent } from './popover-content';

export type PopoverState =
  | { type: 'closed' }
  | { type: 'chip'; session: SelectionSession }
  | {
      type: 'actions';
      session: SelectionSession;
      actions: readonly UserAction[];
      highlighted: number;
      hasContext: boolean;
      canFill: boolean;
    }
  | {
      type: 'loading';
      session: SelectionSession | FillSession;
      action: UserAction | 'fill';
      requestId: number;
      hasContext: boolean;
    }
  | {
      type: 'results';
      session: SelectionSession;
      suggestions: readonly string[];
      highlighted: number;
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
      action: UserAction | 'fill';
      error: AssistantError;
      hasContext: boolean;
    };

export interface PopoverCallbacks {
  openChip(view: EditorView): void;
  runAction(session: SelectionSession, action: UserAction): void;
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
  private readonly setState = StateEffect.define<PopoverState>();
  private readonly field: StateField<PopoverState>;
  private readonly content: PopoverContent;

  constructor(
    private readonly callbacks: PopoverCallbacks,
    private readonly getChipEnabled: () => boolean,
  ) {
    this.content = new PopoverContent(
      callbacks,
      () => this.close(true),
      (state) => {
        this.showForSession(state);
      },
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
    };
    const selectionChanged = (
      view: EditorView,
      update: ViewUpdate,
    ): boolean => {
      if (update.focusChanged && view.hasFocus) this.lastFocusedView = view;
      if (!update.selectionSet && !update.docChanged) return false;
      const range = update.state.selection.main;
      if (!range.empty && this.getChipEnabled()) return true;
      if (this.stateFor(view).type === 'chip') this.close();
      return false;
    };
    const openChip = (view: EditorView): void => this.callbacks.openChip(view);
    return [
      this.field,
      ViewPlugin.fromClass(
        class {
          private timer: ReturnType<typeof setTimeout> | undefined;
          constructor(readonly view: EditorView) {
            addView(view);
          }
          update(update: ViewUpdate): void {
            if (this.timer !== undefined) clearTimeout(this.timer);
            if (selectionChanged(this.view, update))
              this.timer = setTimeout(() => openChip(this.view), 250);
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
    const matches = (candidate: EditorView): boolean =>
      isSelection
        ? this.viewMatches(candidate, session.editor.getValue(), from, to)
        : candidate.state.doc.toString() === session.editor.getValue();
    const view =
      (this.lastFocusedView && matches(this.lastFocusedView)
        ? this.lastFocusedView
        : undefined) ??
      [...this.views].find(matches) ??
      this.currentView;
    if (!view) return false;
    this.show(view, state);
    return true;
  }

  close(focusEditor = false): void {
    const view = this.currentView;
    if (view) view.dispatch({ effects: this.setState.of({ type: 'closed' }) });
    this.currentView = null;
    this.callbacks.closed();
    if (focusEditor) view?.focus();
  }

  state(): PopoverState {
    return this.currentView
      ? this.stateFor(this.currentView)
      : { type: 'closed' };
  }

  renamePath(oldPath: string, newPath: string): void {
    const state = this.state();
    if (state.type !== 'closed' && state.session.filePath === oldPath)
      state.session.filePath = newPath;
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
    return {
      pos,
      above: state.type === 'chip',
      strictSide: false,
      create: (view) => this.createTooltip(view, state),
    };
  }

  private createTooltip(
    view: EditorView,
    state: Exclude<PopoverState, { type: 'closed' }>,
  ): TooltipView {
    const dom = document.createElement('div');
    if (state.type === 'chip') {
      dom.className = 'inline-writing-assistant-chip-wrap';
      const button = dom.createEl('button', {
        cls: 'inline-writing-assistant-chip',
        text: 'Write',
        attr: { type: 'button', 'aria-label': 'Open writing assistant' },
      });
      button.addEventListener('click', () => this.callbacks.openChip(view));
      return { dom };
    }

    dom.className = 'inline-writing-assistant-popover';
    dom.setAttribute('role', 'dialog');
    dom.setAttribute('aria-label', 'Inline writing assistant');
    dom.tabIndex = -1;
    dom
      .createEl('button', {
        cls: 'inline-writing-assistant-close',
        text: 'Close',
        attr: { type: 'button', 'aria-label': 'Close writing assistant' },
      })
      .addEventListener('click', () => this.close(true));
    this.content.render(dom, state);
    dom.addEventListener('keydown', (event) =>
      this.content.keydown(event, state, dom),
    );
    queueMicrotask(() => dom.focus());
    return { dom };
  }
}
