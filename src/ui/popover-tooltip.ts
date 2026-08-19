import type { EditorView, Rect, TooltipView } from '@codemirror/view';
import { setIcon } from 'obsidian';
import type { SelectionSession } from '../editor/selection';
import type { UserAction } from '../types';
import type { PopoverState } from './popover';
import { horizontalShift } from './position';

type DialogState = Exclude<PopoverState, { type: 'closed' | 'chip' }>;

export interface TooltipHost {
  getState(): PopoverState;
  openChip(): void;
  runAction(session: SelectionSession, action: UserAction): void;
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
  body.className = 'inline-writing-assistant-popover-body';
  const label = document.createElement('span');
  label.className = 'inline-writing-assistant-dialog-label';
  label.id = `inline-writing-assistant-dialog-${crypto.randomUUID()}`;
  label.textContent = 'Inline writing assistant';
  const live = document.createElement('div');
  live.className = 'inline-writing-assistant-live-region';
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
    dom.style.setProperty(
      '--inline-writing-assistant-pane-width',
      `${view.dom.clientWidth}px`,
    );
    dom.toggleClass('inline-writing-assistant-chip-wrap', chip);
    dom.toggleClass('inline-writing-assistant-popover', !chip);
    if (state.type === 'chip') {
      dom.removeAttribute('role');
      dom.removeAttribute('aria-labelledby');
      dom.removeAttribute('tabindex');
      const toolbar = body.createDiv({
        cls: 'inline-writing-assistant-toolbar',
        attr: { role: 'toolbar', 'aria-labelledby': label.id },
      });
      for (const [index, action] of state.actions.slice(0, 4).entries()) {
        const button = toolbar.createEl('button', {
          cls: 'inline-writing-assistant-toolbar-action',
          text: index === 0 ? 'Alternatives' : action.name,
          attr: { type: 'button', title: action.name },
        });
        if (index === 0) {
          const label = button.textContent ?? '';
          button.empty();
          setIcon(button.createSpan(), 'sparkles');
          button.createSpan({ text: label });
        }
        button.addEventListener('click', () =>
          host.runAction(state.session, action),
        );
      }
      if (state.canFill) {
        const fill = toolbar.createEl('button', {
          cls: 'inline-writing-assistant-toolbar-action',
          text: 'Fill blanks',
          attr: { type: 'button', title: 'Fill blanks' },
        });
        fill.addEventListener('click', () => host.runFill(state.session));
      }
      if (state.actions.length > 4) {
        const more = toolbar.createEl('button', {
          cls: 'inline-writing-assistant-toolbar-icon',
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
        cls: 'inline-writing-assistant-toolbar-icon',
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
        cls: 'inline-writing-assistant-close',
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
        dom.style.setProperty(
          '--inline-writing-assistant-pane-width',
          `${paneWidth}px`,
        );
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

function statusMessage(state: PopoverState): string {
  if (state.type === 'loading')
    return state.action === 'fill'
      ? 'Preparing blank fills...'
      : state.action === 'continue'
        ? 'Generating continuations...'
        : state.refinement
          ? `Generating ${state.refinement.name.toLowerCase()} alternatives...`
          : 'Generating suggestions...';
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
    const safePos = Math.min(Math.max(0, pos), view.state.doc.length);
    return view.coordsAtPos(safePos) ?? visibleAnchor(view, visible, false);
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
