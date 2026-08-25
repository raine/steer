import type { EditorView, Rect, TooltipView } from '@codemirror/view';
import { setIcon } from 'obsidian';
import {
  CUSTOM_ACTION_ID,
  SUGGEST_ALTERNATIVES_ACTION,
  SUGGESTION_REFINEMENTS,
} from '../actions/builtins';
import type { SuggestionRefinement } from '../actions/builtins';
import type { SelectionSession } from '../editor/selection';
import type { UserAction } from '../types';
import type { PopoverState } from './popover';
import { horizontalShift, rangeAnchor } from './position';

type DialogState = Exclude<PopoverState, { type: 'closed' | 'chip' }>;

export interface TooltipHost {
  getState(): PopoverState;
  openChip(): void;
  openCustom(session: SelectionSession, instruction?: string): void;
  runAction(
    session: SelectionSession,
    action: UserAction,
    refinement?: SuggestionRefinement,
  ): void;
  runFill(session: SelectionSession): void;
  close(): void;
  renderContent(dom: HTMLElement, state: DialogState): void;
  keydown(event: KeyboardEvent, state: DialogState, dom: HTMLElement): void;
}

export function createAssistantTooltip(
  view: EditorView,
  host: TooltipHost,
): TooltipView {
  const dom = document.createElement('div');
  const body = document.createElement('div');
  body.className = 'steer-popover-body';
  const label = document.createElement('span');
  label.className = 'steer-dialog-label';
  label.id = `steer-dialog-${crypto.randomUUID()}`;
  label.textContent = 'Steer';
  const live = document.createElement('div');
  live.className = 'steer-live-region';
  live.setAttribute('aria-live', 'polite');
  dom.append(label, body, live);
  let previousType: PopoverState['type'] = 'closed';
  let renderedState: PopoverState | undefined;
  let renderedNarrow: boolean | undefined;
  let renderedPaneWidth: number | undefined;

  const render = (): void => {
    const state = host.getState();
    if (state.type === 'closed') return;
    const hadFocus = dom.contains(dom.ownerDocument.activeElement);
    body.empty();
    const status = statusMessage(state);
    if (live.textContent !== status) {
      live.setText('');
      queueMicrotask(() => {
        if (statusMessage(host.getState()) === status) live.setText(status);
      });
    }
    const chip = state.type === 'chip';
    dom.style.setProperty('--steer-pane-width', `${view.dom.clientWidth}px`);
    dom.toggleClass('steer-chip-wrap', chip);
    dom.toggleClass('steer-popover', !chip);
    if (state.type === 'chip') {
      dom.removeAttribute('role');
      dom.removeAttribute('aria-labelledby');
      dom.removeAttribute('tabindex');
      const toolbar = body.createDiv({
        cls: 'steer-toolbar',
        attr: { role: 'toolbar', 'aria-labelledby': label.id },
      });
      for (const [index, action] of state.actions.slice(0, 4).entries()) {
        const button = toolbar.createEl('button', {
          cls: 'steer-toolbar-action',
          text: index === 0 ? 'Alternatives' : action.name,
          attr: { type: 'button', title: action.name },
        });
        if (index === 0) {
          const label = button.textContent ?? '';
          button.empty();
          setIcon(button.createSpan(), 'sparkles');
          button.createSpan({ text: label });
        }
        if (index === 0) {
          addAlternativeDragGesture(button, body, state.session, action, host);
          const custom = toolbar.createEl('button', {
            cls: 'steer-toolbar-action',
            text: 'Custom',
            attr: { type: 'button', title: 'Custom instruction' },
          });
          custom.addEventListener('click', () =>
            host.openCustom(state.session),
          );
        } else
          button.addEventListener('click', () =>
            host.runAction(state.session, action),
          );
      }
      if (state.canFill) {
        const fill = toolbar.createEl('button', {
          cls: 'steer-toolbar-action',
          text: 'Fill blanks',
          attr: { type: 'button', title: 'Fill blanks' },
        });
        fill.addEventListener('click', () => host.runFill(state.session));
      }
      if (state.actions.length > 4) {
        const more = toolbar.createEl('button', {
          cls: 'steer-toolbar-icon',
          attr: {
            type: 'button',
            title: 'More writing actions',
            'aria-label': 'More writing actions',
          },
        });
        setIcon(more, 'ellipsis');
        more.addEventListener('click', () => host.openChip());
      }
      const close = toolbar.createEl('button', {
        cls: 'steer-toolbar-icon',
        attr: {
          type: 'button',
          title: 'Dismiss writing actions',
          'aria-label': 'Dismiss writing actions',
        },
      });
      setIcon(close, 'x');
      close.addEventListener('click', () => host.close());
    } else {
      dom.toggleClass('is-narrow', view.dom.clientWidth <= 600);
      dom.setAttribute('role', 'dialog');
      dom.setAttribute('aria-labelledby', label.id);
      dom.tabIndex = -1;
      const close = body.createEl('button', {
        cls: 'steer-close',
        attr: {
          type: 'button',
          title: 'Close',
          'aria-label': 'Close writing assistant',
        },
      });
      setIcon(close, 'x');
      close.addEventListener('click', () => host.close());
      host.renderContent(body, state);
      if (previousType === 'chip' || previousType === 'closed' || hadFocus)
        queueMicrotask(() => {
          const target = dom.querySelector<HTMLElement>(
            '[role="listbox"], .mod-cta',
          );
          (target ?? dom).focus();
        });
    }
    previousType = state.type;
    renderedState = state;
    renderedNarrow = view.dom.clientWidth <= 600;
    renderedPaneWidth = view.dom.clientWidth;
  };

  dom.addEventListener('keydown', (event) => {
    const state = host.getState();
    if (state.type === 'chip' && event.key === 'Escape') {
      event.preventDefault();
      host.close();
    } else if (state.type !== 'closed' && state.type !== 'chip')
      host.keydown(event, state, dom);
  });
  render();

  return {
    dom,
    update: () => {
      if (
        host.getState() !== renderedState ||
        view.dom.clientWidth <= 600 !== renderedNarrow
      )
        render();
    },
    getCoords: (pos) => tooltipCoords(view, host.getState(), pos),
    positioned: () => {
      const paneWidth = view.dom.clientWidth;
      if (paneWidth !== renderedPaneWidth) {
        dom.style.setProperty('--steer-pane-width', `${paneWidth}px`);
        renderedPaneWidth = paneWidth;
      }
      dom.style.marginLeft = '0px';
      const shift = horizontalShift(
        dom.getBoundingClientRect(),
        view.scrollDOM.getBoundingClientRect(),
      );
      if (shift !== 0) dom.style.marginLeft = `${shift}px`;
    },
  };
}

function addAlternativeDragGesture(
  button: HTMLButtonElement,
  body: HTMLElement,
  session: SelectionSession,
  action: UserAction,
  host: TooltipHost,
): void {
  let pointerId: number | undefined;
  let origin = { x: 0, y: 0 };
  let menu: HTMLElement | undefined;
  let selected: SuggestionRefinement | undefined;
  let suppressClick = false;
  button.title = 'Alternatives. Drag for refinements.';

  const removeMenu = (): void => {
    menu?.remove();
    menu = undefined;
    selected = undefined;
  };
  const showMenu = (): void => {
    if (menu) return;
    menu = body.createDiv({
      cls: 'steer-drag-menu',
      attr: { role: 'menu', 'aria-label': 'Alternative refinements' },
    });
    menu.style.left = `${button.offsetLeft}px`;
    menu.style.top = `${button.offsetTop + button.offsetHeight + 4}px`;
    for (const refinement of SUGGESTION_REFINEMENTS) {
      const option = menu.createEl('button', {
        text: refinement.name,
        attr: { type: 'button', role: 'menuitem' },
      });
      option.dataset.refinementId = refinement.id;
    }
  };
  const updateSelection = (event: PointerEvent): void => {
    if (!menu) return;
    const target = button.ownerDocument
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-refinement-id]');
    selected = SUGGESTION_REFINEMENTS.find(
      (refinement) =>
        menu?.contains(target ?? null) &&
        refinement.id === target?.dataset.refinementId,
    );
    for (const option of menu.querySelectorAll<HTMLElement>(
      '[data-refinement-id]',
    ))
      option.toggleClass(
        'is-selected',
        option.dataset.refinementId === selected?.id,
      );
  };

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointerId !== undefined) return;
    pointerId = event.pointerId;
    origin = { x: event.clientX, y: event.clientY };
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointerId) return;
    if (
      !menu &&
      Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >= 8
    )
      showMenu();
    updateSelection(event);
  });
  button.addEventListener('pointerup', (event) => {
    if (event.pointerId !== pointerId) return;
    updateSelection(event);
    const refinement = selected;
    suppressClick = Boolean(menu);
    removeMenu();
    pointerId = undefined;
    if (button.hasPointerCapture(event.pointerId))
      button.releasePointerCapture(event.pointerId);
    if (refinement) host.runAction(session, action, refinement);
  });
  button.addEventListener('pointercancel', (event) => {
    if (event.pointerId !== pointerId) return;
    suppressClick = false;
    removeMenu();
    pointerId = undefined;
  });
  button.addEventListener('click', (event) => {
    if (suppressClick) {
      suppressClick = false;
      event.preventDefault();
      return;
    }
    host.runAction(session, action);
  });
}

function statusMessage(state: PopoverState): string {
  if (state.type === 'loading')
    return state.action === 'fill'
      ? 'Preparing blank fills...'
      : state.action === 'continue'
        ? 'Generating continuations...'
        : typeof state.action !== 'string' &&
            state.action.id === CUSTOM_ACTION_ID
          ? 'Applying custom instruction...'
          : state.refinement
            ? `Generating ${state.refinement.name.toLowerCase()} alternatives...`
            : 'Generating suggestions...';
  if (state.type === 'results' && state.streaming)
    return state.action === 'continue'
      ? 'Generating more continuations...'
      : state.action.id === SUGGEST_ALTERNATIVES_ACTION.id
        ? 'Generating more alternatives...'
        : 'Generating more suggestions...';
  if (state.type === 'error') return state.error.message;
  return '';
}

function tooltipCoords(
  view: EditorView,
  state: PopoverState,
  pos: number,
): Rect {
  const visible = view.scrollDOM.getBoundingClientRect();
  if (state.type === 'chip') {
    const from = state.session.editor.posToOffset(state.session.from);
    const to = state.session.editor.posToOffset(state.session.to);
    const start = view.coordsAtPos(
      Math.min(Math.max(0, from), view.state.doc.length),
    );
    const end = view.coordsAtPos(
      Math.min(Math.max(0, to), view.state.doc.length),
    );
    if (start && end) return rangeAnchor(start, end);
    return visibleAnchor(view, visible, false);
  }
  if (view.dom.clientWidth > 600) {
    const safePos = Math.min(Math.max(0, pos), view.state.doc.length);
    const coords = view.coordsAtPos(safePos);
    if (coords && coords.bottom > visible.top && coords.top < visible.bottom)
      return coords;
  }
  return visibleAnchor(view, visible, view.dom.clientWidth <= 600);
}

function visibleAnchor(
  view: EditorView,
  visible: DOMRect,
  alignToEdge: boolean,
): Rect {
  const rightToLeft =
    view.dom.ownerDocument.defaultView?.getComputedStyle(view.contentDOM)
      .direction === 'rtl';
  const x = alignToEdge
    ? rightToLeft
      ? visible.right - 8
      : visible.left + 8
    : visible.left + visible.width / 2;
  const y = visible.bottom - 8;
  return { left: x, right: x, top: y, bottom: y };
}
