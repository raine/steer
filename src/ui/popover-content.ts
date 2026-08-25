import {
  CUSTOM_ACTION_ID,
  SUGGEST_ALTERNATIVES_ACTION,
  SUGGESTION_REFINEMENTS,
} from '../actions/builtins';
import { lineDiff } from '../editor/line-diff';
import type { PopoverCallbacks, PopoverState } from './popover';

type DialogState = Exclude<PopoverState, { type: 'closed' | 'chip' }>;

export class PopoverContent {
  constructor(
    private readonly callbacks: PopoverCallbacks,
    private readonly close: () => void,
    private readonly update: (state: DialogState) => void,
  ) {}

  render(dom: HTMLElement, state: DialogState): void {
    if (state.type === 'actions') {
      dom.createEl('div', {
        cls: 'steer-title',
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
    if (state.type === 'custom-input') {
      dom.createEl('div', {
        cls: 'steer-title',
        text: 'Custom instruction',
      });
      dom.createEl('div', {
        cls: 'steer-custom-scope',
        text:
          state.session.purpose === 'custom-document'
            ? 'Editing full document'
            : 'Editing selected text',
      });
      const textarea = dom.createEl('textarea', {
        cls: 'steer-custom-input',
        attr: {
          placeholder: 'Describe the change you want...',
          'aria-label': 'Custom writing instruction',
        },
      });
      textarea.value = state.instruction;
      const submit = dom.createEl('button', {
        cls: 'mod-cta',
        text: 'Generate',
        attr: { type: 'button' },
      });
      submit.disabled = !state.instruction.trim();
      textarea.addEventListener('input', () => {
        submit.disabled = !textarea.value.trim();
      });
      submit.addEventListener('click', () => {
        const instruction = textarea.value.trim();
        if (instruction)
          this.callbacks.submitCustom(state.session, instruction);
      });
      queueMicrotask(() => textarea.focus());
      return;
    }
    if (state.type === 'loading') {
      const loading = dom.createDiv({
        cls: 'steer-loading',
      });
      loading.createSpan({
        cls: 'steer-spinner',
        attr: { 'aria-hidden': 'true' },
      });
      loading.createSpan({
        text:
          state.action === 'fill'
            ? 'Preparing blank fills...'
            : state.action === 'continue'
              ? 'Generating continuations...'
              : typeof state.action !== 'string' &&
                  state.action.id === CUSTOM_ACTION_ID
                ? 'Applying custom instruction...'
                : state.refinement
                  ? `Generating ${state.refinement.name.toLowerCase()} alternatives...`
                  : 'Generating suggestions...',
      });
      return;
    }
    if (state.type === 'error') {
      dom.createEl('div', {
        cls: 'steer-error',
        text: state.error.message,
      });
      dom
        .createEl('button', { text: 'Retry', attr: { type: 'button' } })
        .addEventListener('click', () => this.callbacks.retry(state));
      const customAction =
        typeof state.action !== 'string' && state.action.id === CUSTOM_ACTION_ID
          ? state.action
          : undefined;
      const selectionSession =
        'from' in state.session ? state.session : undefined;
      if (customAction && selectionSession)
        dom
          .createEl('button', {
            text: 'Edit instruction',
            attr: { type: 'button' },
          })
          .addEventListener('click', () =>
            this.callbacks.openCustom(selectionSession, customAction.prompt),
          );
      return;
    }
    if (state.type === 'document-results') {
      dom.createEl('div', {
        cls: 'steer-title',
        text: 'Document suggestions',
      });
      state.suggestions.forEach((suggestion, index) => {
        const option = dom.createEl('section', {
          cls: 'steer-document-option',
        });
        const heading = option.createDiv({
          cls: 'steer-document-option-heading',
        });
        heading.createEl('strong', { text: `Option ${index + 1}` });
        const apply = heading.createEl('button', {
          text: 'Apply',
          attr: { type: 'button' },
        });
        apply.addEventListener('click', () =>
          this.callbacks.acceptSuggestion(state.session, suggestion),
        );
        const diff = option.createDiv({
          cls: 'steer-document-diff',
        });
        for (const line of lineDiff(state.session.originalText, suggestion))
          diff.createEl('div', {
            cls: `is-${line.type}`,
            text: `${line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '} ${line.text}`,
          });
      });
      return;
    }
    if (state.type === 'results') {
      dom.createEl('div', {
        cls: 'steer-title',
        text:
          state.session.purpose === 'continuation'
            ? 'Continue sentence'
            : typeof state.action !== 'string' &&
                state.action.id === CUSTOM_ACTION_ID
              ? 'Custom suggestions'
              : 'Alternatives',
      });
      const resultAction =
        typeof state.action === 'string' ? undefined : state.action;
      if (resultAction?.id === SUGGEST_ALTERNATIVES_ACTION.id) {
        const refinements = dom.createDiv({
          cls: 'steer-refinements',
        });
        refinements.createSpan({ text: 'Try:' });
        for (const refinement of SUGGESTION_REFINEMENTS) {
          const button = refinements.createEl('button', {
            text: refinement.name,
            attr: {
              type: 'button',
              'aria-pressed': String(state.refinement?.id === refinement.id),
            },
          });
          if (state.refinement?.id === refinement.id)
            button.addClass('is-active');
          button.addEventListener('click', () =>
            this.callbacks.runAction(state.session, resultAction, refinement),
          );
        }
      }
      const list = this.listbox(
        dom,
        'Suggestions',
        state.highlighted >= 0
          ? `writing-suggestion-${state.highlighted}`
          : undefined,
      );
      state.suggestions.forEach((suggestion, index) =>
        this.option(
          list,
          `writing-suggestion-${index}`,
          suggestion,
          index === state.highlighted,
          () => this.callbacks.acceptSuggestion(state.session, suggestion),
          String(index + 1),
        ),
      );
      if (state.streaming) {
        const loading = dom.createDiv({ cls: 'steer-loading' });
        loading.createSpan({
          cls: 'steer-spinner',
          attr: { 'aria-hidden': 'true' },
        });
        loading.createSpan({
          text:
            state.action === 'continue'
              ? 'Generating more continuations...'
              : resultAction?.id === SUGGEST_ALTERNATIVES_ACTION.id
                ? 'Generating more alternatives...'
                : 'Generating more suggestions...',
        });
      }
      return;
    }
    dom.createEl('div', {
      cls: 'steer-title',
      text: 'Review fills',
    });
    const list = dom.createEl('ol');
    for (const blank of state.session.blanks) {
      const item = list.createEl('li');
      if (blank.label) item.createEl('strong', { text: blank.label });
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
      state.type === 'custom-input' &&
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey)
    ) {
      const instruction = dom
        .querySelector<HTMLTextAreaElement>('.steer-custom-input')
        ?.value.trim();
      if (instruction) {
        event.preventDefault();
        this.callbacks.submitCustom(state.session, instruction);
      }
      return;
    }
    if (state.type === 'document-results' && /^[1-9]$/.test(event.key)) {
      const suggestion = state.suggestions[Number(event.key) - 1];
      if (suggestion !== undefined) {
        event.preventDefault();
        this.callbacks.acceptSuggestion(state.session, suggestion);
      }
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
      const highlighted =
        state.highlighted < 0
          ? delta > 0
            ? 0
            : count - 1
          : (state.highlighted + delta + count) % count;
      this.update({ ...state, highlighted });
      return;
    }
    let index = state.highlighted;
    if (state.type === 'results' && /^[1-9]$/.test(event.key))
      index = Number(event.key) - 1;
    else if (event.key !== 'Enter') return;
    if (index < 0) return;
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
    activeId?: string,
  ): HTMLElement {
    const accessibleLabel = parent.createSpan({
      cls: 'steer-dialog-label',
      text: label,
    });
    accessibleLabel.id = `steer-list-${crypto.randomUUID()}`;
    const list = parent.createEl('div', {
      attr: {
        role: 'listbox',
        tabindex: '0',
        'aria-labelledby': accessibleLabel.id,
      },
    });
    if (activeId) list.setAttribute('aria-activedescendant', activeId);
    return list;
  }

  private option(
    parent: HTMLElement,
    id: string,
    text: string,
    selected: boolean,
    choose: () => void,
    shortcut?: string,
  ): void {
    const button = parent.createEl('button', {
      attr: {
        id,
        type: 'button',
        role: 'option',
        tabindex: '-1',
        'aria-selected': String(selected),
      },
    });
    if (shortcut)
      button.createSpan({
        cls: 'steer-option-number',
        text: shortcut,
        attr: { 'aria-hidden': 'true' },
      });
    button.createSpan({ text });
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
