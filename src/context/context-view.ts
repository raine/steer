import { ItemView } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import type { DocumentContextStore } from './store';

export const CONTEXT_VIEW_TYPE = 'inline-writing-assistant-context';

export class DocumentContextView extends ItemView {
  private file: TFile | null = null;
  private textarea: HTMLTextAreaElement | null = null;
  private count: HTMLElement | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly store: DocumentContextStore,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return CONTEXT_VIEW_TYPE;
  }

  getDisplayText(): string {
    return 'Document context';
  }

  override getIcon(): string {
    return 'notebook-pen';
  }

  override onOpen(): Promise<void> {
    const content = this.containerEl.children[1] as HTMLElement;
    content.empty();
    content.addClass('inline-writing-assistant-context-view');
    content.createEl('h2', { text: 'Document context' });
    content.createEl('p', {
      cls: 'inline-writing-assistant-context-file',
      text: 'No active note',
    });
    this.textarea = content.createEl('textarea', {
      attr: {
        'aria-label': 'Context for the active note',
        placeholder: 'Add background, audience, tone, or constraints...',
      },
    });
    this.textarea.disabled = true;
    this.count = content.createEl('div', {
      cls: 'inline-writing-assistant-context-count',
      text: '0 characters',
    });
    content.createEl('p', {
      cls: 'inline-writing-assistant-context-disclosure',
      text: 'This context is sent only when you explicitly run an assistant operation for this note.',
    });
    this.textarea.addEventListener('input', () => {
      this.updateCount();
      if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => void this.saveCurrent(), 300);
    });
    this.bindFile(this.app.workspace.getActiveFile());
    return Promise.resolve();
  }

  override async onClose(): Promise<void> {
    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
    await this.saveCurrent();
  }

  fileDeleted(path: string): void {
    if (this.file?.path !== path && !this.file?.path.startsWith(`${path}/`))
      return;
    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.file = null;
    const name = this.containerEl.querySelector<HTMLElement>(
      '.inline-writing-assistant-context-file',
    );
    name?.setText('No active note');
    if (this.textarea) {
      this.textarea.disabled = true;
      this.textarea.value = '';
      this.updateCount();
    }
  }

  bindFile(file: TFile | null): void {
    const sameFile = this.file?.path === file?.path;
    const name = this.containerEl.querySelector<HTMLElement>(
      '.inline-writing-assistant-context-file',
    );
    name?.setText(file?.basename ?? 'No active note');
    if (sameFile) {
      if (this.textarea) this.textarea.disabled = !file;
      return;
    }

    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.file && this.textarea)
      void this.store.set(this.file.path, this.textarea.value);
    this.file = file;
    if (this.textarea) {
      this.textarea.disabled = !file;
      this.textarea.value = file ? this.store.get(file.path) : '';
      this.updateCount();
    }
  }

  fileRenamed(path: string): void {
    if (this.file?.path !== path && !this.file?.path.startsWith(`${path}/`))
      return;
    const name = this.containerEl.querySelector<HTMLElement>(
      '.inline-writing-assistant-context-file',
    );
    name?.setText(this.file.basename);
  }

  private updateCount(): void {
    const length = this.textarea?.value.length ?? 0;
    this.count?.setText(`${length} character${length === 1 ? '' : 's'}`);
  }

  private async saveCurrent(): Promise<void> {
    this.saveTimer = undefined;
    if (this.file && this.textarea)
      await this.store.set(this.file.path, this.textarea.value);
  }
}
