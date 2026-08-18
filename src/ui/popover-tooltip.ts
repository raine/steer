import type { EditorView, Rect, TooltipView } from '@codemirror/view';
import type { PopoverState } from './popover';

type DialogState = Exclude<PopoverState, { type: 'closed' | 'chip' }>;

export interface TooltipHost {
  getState(): PopoverState;
  openChip(): void;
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
  const live = document.createElement('div');
  live.className = 'inline-writing-assistant-live-region';
  live.setAttribute('aria-live', 'polite');
  dom.append(body, live);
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
    dom.toggleClass('inline-writing-assistant-chip-wrap', chip);
    dom.toggleClass('inline-writing-assistant-popover', !chip);
    if (state.type === 'chip') {
      body
        .createEl('button', {
          cls: 'inline-writing-assistant-chip',
          text: 'Write',
          attr: { type: 'button', 'aria-label': 'Open writing assistant' },
        })
        .addEventListener('click', () => host.openChip());
    } else {
      dom.toggleClass('is-narrow', view.dom.clientWidth <= 600);
      dom.style.setProperty(
        '--inline-writing-assistant-pane-width',
        `${view.dom.clientWidth}px`,
      );
      dom.setAttribute('role', 'dialog');
      dom.setAttribute('aria-label', 'Inline writing assistant');
      dom.tabIndex = -1;
      body
        .createEl('button', {
          cls: 'inline-writing-assistant-close',
          text: 'Close',
          attr: { type: 'button', 'aria-label': 'Close writing assistant' },
        })
        .addEventListener('click', () => host.close());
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
    if (state.type !== 'closed' && state.type !== 'chip')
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
      if (paneWidth === renderedPaneWidth) return;
      dom.style.setProperty(
        '--inline-writing-assistant-pane-width',
        `${paneWidth}px`,
      );
      renderedPaneWidth = paneWidth;
    },
  };
}

function statusMessage(state: PopoverState): string {
  if (state.type === 'loading')
    return state.action === 'fill'
      ? 'Preparing blank fills...'
      : 'Writing suggestions...';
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
