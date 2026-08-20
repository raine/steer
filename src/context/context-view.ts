import { ItemView, Notice, Platform } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { REASONING_EFFORT_OPTIONS, type ReasoningEffort } from '../types';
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
  private providerSelect: HTMLSelectElement | null = null;
  private modelInput: HTMLInputElement | null = null;
  private modelDescription: HTMLElement | null = null;
  private modelReset: HTMLButtonElement | null = null;
  private effortSelect: HTMLSelectElement | null = null;
  private selectionPopupSelect: HTMLSelectElement | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly store: DocumentContextStore,
    private readonly openGlobalSettings: () => void,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return CONTEXT_VIEW_TYPE;
  }

  getDisplayText(): string {
    return 'Writing assistant';
  }

  override getIcon(): string {
    return 'notebook-pen';
  }

  override onOpen(): Promise<void> {
    const content = this.containerEl.children[1] as HTMLElement;
    content.empty();
    content.addClass('inline-writing-assistant-context-view');
    const heading = content.createDiv({
      cls: 'inline-writing-assistant-context-title',
    });
    heading.createEl('h2', { text: 'Writing assistant' });
    const settingsButton = heading.createEl('button', {
      text: 'Global settings',
      attr: { type: 'button' },
    });
    settingsButton.addEventListener('click', this.openGlobalSettings);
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
    this.textarea.addEventListener('input', () => {
      this.updateCount();
      if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => void this.saveCurrent(), 300);
    });

    this.createConversationSection(content);
    this.createRequestSettings(content);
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
    this.renderRequestSettings();
    this.renderConversation();
  }

  bindFile(file: TFile | null): void {
    const sameFile = this.file?.path === file?.path;
    if (sameFile) {
      if (this.textarea) this.textarea.disabled = !file;
      this.updateFileLabel();
      this.renderRequestSettings();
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
    this.renderRequestSettings();
    this.renderConversation();
  }

  fileRenamed(path: string): void {
    if (this.file?.path !== path && !this.file?.path.startsWith(`${path}/`))
      return;
    this.updateFileLabel();
    this.renderRequestSettings();
    this.renderConversation();
  }

  private createRequestSettings(content: HTMLElement): void {
    content.createEl('h3', {
      cls: 'inline-writing-assistant-request-heading',
      text: 'Note settings',
    });
    content.createEl('p', {
      cls: 'setting-item-description',
      text: 'Override assistant behavior and request settings for this note.',
    });

    const provider = this.createSettingRow(content, 'Provider');
    provider.description.setText(
      'Choose a note-specific provider or inherit the global default.',
    );
    this.providerSelect = provider.control.createEl('select', {
      attr: { 'aria-label': 'Provider for this note' },
    });
    this.providerSelect.addEventListener(
      'change',
      () => void this.saveProvider(),
    );

    const model = this.createSettingRow(content, 'Model', true);
    this.modelDescription = model.description;
    this.modelInput = model.control.createEl('input', {
      type: 'text',
      attr: { 'aria-label': 'Model for this note' },
    });
    this.modelInput.addEventListener('input', () => void this.saveModel());
    this.modelReset = model.control.createEl('button', {
      text: 'Use global',
      attr: { type: 'button' },
    });
    this.modelReset.addEventListener('click', () => void this.resetModel());

    const effort = this.createSettingRow(content, 'Reasoning effort');
    effort.description.setText(
      'Choose a note-specific value or inherit the global setting.',
    );
    this.effortSelect = effort.control.createEl('select', {
      attr: { 'aria-label': 'Reasoning effort for this note' },
    });
    this.effortSelect.createEl('option', {
      value: 'inherit',
      text: 'Use global',
    });
    for (const [value, label] of REASONING_EFFORT_OPTIONS)
      this.effortSelect.createEl('option', { value, text: label });
    this.effortSelect.addEventListener('change', () => void this.saveEffort());

    const selectionPopup = this.createSettingRow(content, 'Selection popup');
    selectionPopup.description.setText(
      'Show writing actions automatically after selecting text.',
    );
    this.selectionPopupSelect = selectionPopup.control.createEl('select', {
      attr: { 'aria-label': 'Selection popup for this note' },
    });
    this.selectionPopupSelect.createEl('option', {
      value: 'inherit',
      text: 'Use global',
    });
    this.selectionPopupSelect.createEl('option', {
      value: 'show',
      text: 'Show',
    });
    this.selectionPopupSelect.createEl('option', {
      value: 'hide',
      text: 'Hide',
    });
    this.selectionPopupSelect.addEventListener(
      'change',
      () => void this.saveSelectionPopup(),
    );
  }

  private createSettingRow(
    content: HTMLElement,
    name: string,
    stacked = false,
  ): { description: HTMLElement; control: HTMLElement } {
    const row = content.createDiv({
      cls: `setting-item inline-writing-assistant-request-setting${stacked ? ' is-stacked' : ''}`,
    });
    const info = row.createDiv({ cls: 'setting-item-info' });
    info.createDiv({ cls: 'setting-item-name', text: name });
    const description = info.createDiv({ cls: 'setting-item-description' });
    const control = row.createDiv({ cls: 'setting-item-control' });
    return { description, control };
  }

  private renderRequestSettings(): void {
    if (
      !this.providerSelect ||
      !this.modelInput ||
      !this.modelDescription ||
      !this.modelReset ||
      !this.effortSelect ||
      !this.selectionPopupSelect
    )
      return;
    const defaultProvider = this.store.getDefaultProvider();
    const provider = this.file
      ? this.store.getProvider(this.file.path)
      : defaultProvider;
    const override = this.file
      ? this.store.getLlmOverride(this.file.path)
      : undefined;
    this.providerSelect.empty();
    this.providerSelect.createEl('option', {
      value: 'inherit',
      text: `Global: ${defaultProvider.name}`,
    });
    for (const candidate of this.store.getProviders())
      this.providerSelect.createEl('option', {
        value: candidate.id,
        text: candidate.name,
      });
    this.providerSelect.disabled = !this.file;
    this.providerSelect.value = override?.providerId ?? 'inherit';
    this.modelInput.disabled = !this.file;
    this.modelInput.value = override?.model ?? provider.model;
    this.modelDescription.setText(
      override?.model
        ? 'Using a model override for this note.'
        : `Using provider default: ${provider.model || 'No model configured'}`,
    );
    this.modelReset.disabled = !this.file || override?.model === undefined;
    this.effortSelect.disabled = !this.file;
    this.effortSelect.value =
      override?.reasoningEffort === undefined
        ? 'inherit'
        : override.reasoningEffort;
    const inherit = this.effortSelect.querySelector<HTMLOptionElement>(
      'option[value="inherit"]',
    );
    if (inherit)
      inherit.text = `Provider: ${effortLabel(provider.reasoningEffort)}`;
    this.selectionPopupSelect.disabled = !this.file;
    this.selectionPopupSelect.value =
      override?.showSelectionChip === undefined
        ? 'inherit'
        : override.showSelectionChip
          ? 'show'
          : 'hide';
    const popupInherit =
      this.selectionPopupSelect.querySelector<HTMLOptionElement>(
        'option[value="inherit"]',
      );
    if (popupInherit)
      popupInherit.text = `Global: ${this.store.getGlobalShowSelectionChip() ? 'On' : 'Off'}`;
  }

  private async saveProvider(): Promise<void> {
    if (!this.file || !this.providerSelect) return;
    const providerId =
      this.providerSelect.value === 'inherit'
        ? undefined
        : this.providerSelect.value;
    await this.store.setProviderOverride(this.file.path, providerId);
    this.renderRequestSettings();
  }

  private async saveModel(): Promise<void> {
    if (
      !this.file ||
      !this.modelInput ||
      !this.modelDescription ||
      !this.modelReset
    )
      return;
    const providerModel = this.store.getProvider(this.file.path).model;
    const model = this.modelInput.value.trim();
    const override = model === providerModel ? '' : model;
    this.modelDescription.setText(
      override
        ? 'Using a model override for this note.'
        : `Using provider default: ${providerModel || 'No model configured'}`,
    );
    this.modelReset.disabled = !override;
    await this.store.setModelOverride(this.file.path, override);
  }

  private async resetModel(): Promise<void> {
    if (!this.file) return;
    await this.store.setModelOverride(this.file.path, '');
    this.renderRequestSettings();
  }

  private async saveSelectionPopup(): Promise<void> {
    if (!this.file || !this.selectionPopupSelect) return;
    const show =
      this.selectionPopupSelect.value === 'inherit'
        ? undefined
        : this.selectionPopupSelect.value === 'show';
    await this.store.setSelectionChipOverride(this.file.path, show);
    this.renderRequestSettings();
  }

  private async saveEffort(): Promise<void> {
    if (!this.file || !this.effortSelect) return;
    const effort =
      this.effortSelect.value === 'inherit'
        ? undefined
        : (this.effortSelect.value as ReasoningEffort);
    await this.store.setEffortOverride(this.file.path, effort);
    this.renderRequestSettings();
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

function effortLabel(effort: ReasoningEffort): string {
  if (!effort) return 'Default';
  return (
    REASONING_EFFORT_OPTIONS.find(([value]) => value === effort)?.[1] ??
    'Default'
  );
}

function sourceLabel(source: LoadedConversation['source']): string {
  return source === 'claude' ? 'Claude Code' : 'Pi';
}

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
