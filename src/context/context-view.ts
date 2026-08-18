import { ItemView, Notice, Platform } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { loadConversationFile } from './conversation';
import type { LoadedConversation } from './conversation';
import type { DocumentContextStore } from './store';

export const CONTEXT_VIEW_TYPE = 'inline-writing-assistant-context';

export class DocumentContextView extends ItemView {
  private file: TFile | null = null;
  private textarea: HTMLTextAreaElement | null = null;
  private count: HTMLElement | null = null;
  private pathInput: HTMLInputElement | null = null;
  private attachButton: HTMLButtonElement | null = null;
  private conversationDetails: HTMLElement | null = null;
  private conversationActions: HTMLElement | null = null;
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

    this.createConversationSection(content);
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
    this.updateFileLabel();
    if (this.textarea) {
      this.textarea.disabled = true;
      this.textarea.value = '';
      this.updateCount();
    }
    this.renderConversation();
  }

  bindFile(file: TFile | null): void {
    const sameFile = this.file?.path === file?.path;
    if (sameFile) {
      if (this.textarea) this.textarea.disabled = !file;
      this.updateFileLabel();
      this.renderConversation();
      return;
    }

    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.file && this.textarea)
      void this.store.set(this.file.path, this.textarea.value);
    this.file = file;
    this.updateFileLabel();
    if (this.textarea) {
      this.textarea.disabled = !file;
      this.textarea.value = file ? this.store.getManual(file.path) : '';
      this.updateCount();
    }
    this.renderConversation();
  }

  fileRenamed(path: string): void {
    if (this.file?.path !== path && !this.file?.path.startsWith(`${path}/`))
      return;
    this.updateFileLabel();
    this.renderConversation();
  }

  private createConversationSection(content: HTMLElement): void {
    content.createEl('h3', {
      cls: 'inline-writing-assistant-conversation-heading',
      text: 'Agent conversation',
    });
    content.createEl('p', {
      cls: 'setting-item-description',
      text: 'Attach a Claude Code or Pi JSONL transcript. Tool calls, tool results, thinking, system records, and subagents are excluded.',
    });
    const pathRow = content.createDiv({
      cls: 'inline-writing-assistant-conversation-path-row',
    });
    this.pathInput = pathRow.createEl('input', {
      type: 'text',
      attr: {
        placeholder: '/absolute/path/to/conversation.jsonl',
        spellcheck: 'false',
        'aria-label': 'Conversation JSONL path',
      },
    });
    this.attachButton = pathRow.createEl('button', { text: 'Attach' });
    this.attachButton.addEventListener(
      'click',
      () => void this.importConversation(),
    );
    this.pathInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') void this.importConversation();
    });
    this.conversationDetails = content.createDiv({
      cls: 'inline-writing-assistant-conversation-details',
    });
    this.conversationActions = content.createDiv({
      cls: 'inline-writing-assistant-conversation-actions',
    });
  }

  private renderConversation(): void {
    if (
      !this.pathInput ||
      !this.attachButton ||
      !this.conversationDetails ||
      !this.conversationActions
    )
      return;
    const conversation = this.file
      ? this.store.getConversation(this.file.path)
      : undefined;
    this.pathInput.value = conversation?.path ?? '';
    this.pathInput.disabled = !this.file || !Platform.isDesktopApp;
    this.attachButton.disabled = !this.file || !Platform.isDesktopApp;
    if (!Platform.isDesktopApp)
      this.pathInput.placeholder =
        'Conversation files require Obsidian Desktop';

    this.conversationDetails.empty();
    this.conversationActions.empty();
    if (!this.file) {
      this.conversationDetails.setText('Open a note to attach a conversation.');
      return;
    }
    if (!conversation) {
      this.conversationDetails.setText('No conversation attached.');
      return;
    }
    this.conversationDetails.createDiv({
      cls: 'inline-writing-assistant-conversation-source',
      text: `${sourceLabel(conversation.source)} · ${conversation.messageCount.toLocaleString()} messages`,
    });
    this.conversationDetails.createDiv({
      text: `${conversation.transcriptChars.toLocaleString()} characters · ~${conversation.estimatedTokens.toLocaleString()} tokens · ${formatBytes(conversation.sourceBytes)} source`,
    });
    this.conversationDetails.createDiv({
      cls: 'inline-writing-assistant-conversation-file',
      text: conversation.path,
    });

    const refresh = this.conversationActions.createEl('button', {
      text: 'Refresh',
    });
    refresh.addEventListener('click', () => void this.importConversation());
    const detach = this.conversationActions.createEl('button', {
      text: 'Detach',
    });
    detach.addEventListener('click', () => void this.detachConversation());
  }

  private async importConversation(): Promise<void> {
    const notePath = this.file?.path;
    const conversationPath = this.pathInput?.value.trim();
    if (!notePath || !conversationPath) return;
    try {
      const conversation = await loadConversationFile(conversationPath);
      if (this.file?.path !== notePath) return;
      await this.store.setConversation(notePath, conversation);
      this.renderConversation();
      new Notice(
        `Attached ${conversation.messageCount.toLocaleString()} messages, about ${conversation.estimatedTokens.toLocaleString()} tokens.`,
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown error';
      new Notice(`Could not attach conversation: ${detail}`);
    }
  }

  private async detachConversation(): Promise<void> {
    if (!this.file) return;
    await this.store.removeConversation(this.file.path);
    this.renderConversation();
  }

  private updateFileLabel(): void {
    const name = this.containerEl.querySelector<HTMLElement>(
      '.inline-writing-assistant-context-file',
    );
    name?.setText(this.file?.basename ?? 'No active note');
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

function sourceLabel(source: LoadedConversation['source']): string {
  return source === 'claude' ? 'Claude Code' : 'Pi';
}

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
