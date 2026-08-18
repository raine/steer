import type { PopoverCallbacks, PopoverState } from './popover';

type DialogState = Exclude<PopoverState, { type: 'closed' | 'chip' }>;

export class PopoverContent {
  constructor(
    private readonly callbacks: PopoverCallbacks,
    private readonly close: () => void,
    private readonly update: (state: DialogState) => void,
  ) {}

  render(dom: HTMLElement, state: DialogState): void {
    if (state.hasContext)
      dom.createEl('div', {
        cls: 'inline-writing-assistant-context-attached',
        text: 'Document context attached',
      });
    if (state.type === 'actions') {
      dom.createEl('div', {
        cls: 'inline-writing-assistant-title',
        text: 'Choose an action',
      });
      const list = this.listbox(
        dom,
        'Writing actions',
        `writing-action-${state.highlighted}`,
      );
      state.actions.forEach((action, index) =>
        this.option(
          list,
          `writing-action-${index}`,
          action.name,
          index === state.highlighted,
          () => this.callbacks.runAction(state.session, action),
        ),
      );
      if (state.canFill)
        this.option(
          list,
          `writing-action-${state.actions.length}`,
          'Fill blanks',
          state.highlighted === state.actions.length,
          () => this.callbacks.runFill(state.session),
        );
      return;
    }
    if (state.type === 'loading') {
      dom.createEl('div', {
        text:
          state.action === 'fill'
            ? 'Preparing blank fills...'
            : 'Writing suggestions...',
      });
      return;
    }
    if (state.type === 'error') {
      dom.createEl('div', {
        cls: 'inline-writing-assistant-error',
        text: state.error.message,
      });
      dom
        .createEl('button', { text: 'Retry', attr: { type: 'button' } })
        .addEventListener('click', () => this.callbacks.retry(state));
      return;
    }
    if (state.type === 'results') {
      dom.createEl('div', {
        cls: 'inline-writing-assistant-title',
        text: 'Choose a suggestion',
      });
      const list = this.listbox(
        dom,
        'Suggestions',
        `writing-suggestion-${state.highlighted}`,
      );
      state.suggestions.forEach((suggestion, index) =>
        this.option(
          list,
          `writing-suggestion-${index}`,
          `${index + 1}. ${suggestion}`,
          index === state.highlighted,
          () => this.callbacks.acceptSuggestion(state.session, suggestion),
        ),
      );
      return;
    }
    dom.createEl('div', {
      cls: 'inline-writing-assistant-title',
      text: 'Review fills',
    });
    const list = dom.createEl('ol');
    for (const blank of state.session.blanks) {
      const item = list.createEl('li');
      item.createEl('strong', { text: blank.label });
      item.createEl('div', { text: state.fills[blank.id] ?? '' });
    }
    dom
      .createEl('button', {
        cls: 'mod-cta',
        text: 'Accept all',
        attr: { type: 'button' },
      })
      .addEventListener('click', () =>
        this.callbacks.acceptFills(state.session, state.fills),
      );
    dom
      .createEl('button', { text: 'Cancel', attr: { type: 'button' } })
      .addEventListener('click', this.close);
  }

  keydown(event: KeyboardEvent, state: DialogState, dom: HTMLElement): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key === 'Tab') {
      this.trapFocus(event, dom);
      return;
    }
    if (
      state.type === 'error' &&
      (event.key === 'Enter' || event.key.toLowerCase() === 'r')
    ) {
      event.preventDefault();
      this.callbacks.retry(state);
      return;
    }
    if (state.type !== 'actions' && state.type !== 'results') return;
    const count =
      state.type === 'actions'
        ? state.actions.length + (state.canFill ? 1 : 0)
        : state.suggestions.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.update({
        ...state,
        highlighted: (state.highlighted + delta + count) % count,
      });
      return;
    }
    let index = state.highlighted;
    if (state.type === 'results' && /^[1-9]$/.test(event.key))
      index = Number(event.key) - 1;
    else if (event.key !== 'Enter') return;
    event.preventDefault();
    if (state.type === 'results') {
      const suggestion = state.suggestions[index];
      if (suggestion !== undefined)
        this.callbacks.acceptSuggestion(state.session, suggestion);
    } else if (index < state.actions.length) {
      const action = state.actions[index];
      if (action) this.callbacks.runAction(state.session, action);
    } else this.callbacks.runFill(state.session);
  }

  private listbox(
    parent: HTMLElement,
    label: string,
    activeId: string,
  ): HTMLElement {
    return parent.createEl('div', {
      attr: {
        role: 'listbox',
        tabindex: '0',
        'aria-label': label,
        'aria-activedescendant': activeId,
      },
    });
  }

  private option(
    parent: HTMLElement,
    id: string,
    text: string,
    selected: boolean,
    choose: () => void,
  ): void {
    const button = parent.createEl('button', {
      text,
      attr: {
        id,
        type: 'button',
        role: 'option',
        tabindex: '-1',
        'aria-selected': String(selected),
      },
    });
    if (selected) button.addClass('is-selected');
    button.addEventListener('click', choose);
  }

  private trapFocus(event: KeyboardEvent, dom: HTMLElement): void {
    const focusable = [
      ...dom.querySelectorAll<HTMLElement>(
        'button:not([tabindex="-1"]), textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ];
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const current = focusable.indexOf(
      dom.ownerDocument.activeElement as HTMLElement,
    );
    const next = event.shiftKey
      ? current <= 0
        ? focusable.length - 1
        : current - 1
      : (current + 1) % focusable.length;
    event.preventDefault();
    focusable[next]?.focus();
  }
}
