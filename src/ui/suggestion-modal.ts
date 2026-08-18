import { Modal } from 'obsidian';

export class SuggestionModal extends Modal {
  constructor(
    app: ConstructorParameters<typeof Modal>[0],
    private readonly suggestions: readonly string[],
    private readonly onChoose: (suggestion: string) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass('inline-writing-assistant-suggestion-modal');
    this.titleEl.setText('Choose an alternative');
    for (const [index, suggestion] of this.suggestions.entries()) {
      const button = this.contentEl.createEl('button', {
        text: `${index + 1}. ${suggestion}`,
        attr: { type: 'button' },
      });
      button.addEventListener('click', () => {
        this.close();
        this.onChoose(suggestion);
      });
    }
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
