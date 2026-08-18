import { MarkdownView, Notice, Plugin } from 'obsidian';
import type { Editor, MarkdownFileInfo } from 'obsidian';
import { getSelectionSurrounding } from './editor/surrounding';
import {
  applySelectionReplacement,
  captureSelection,
  validateSelection,
  type SelectionEnvironment,
  type SelectionSession,
} from './editor/selection';
import { OpenAICompatibleClient } from './llm/client';
import { toAssistantError } from './llm/errors';
import { obsidianTransport } from './llm/obsidian-transport';
import { requestSuggestions } from './llm/suggestions';
import { DEFAULT_SETTINGS, migrateSettings } from './settings';
import { InlineWritingAssistantSettingTab } from './settings-tab';
import type { PluginSettings } from './types';
import { SuggestionModal } from './ui/suggestion-modal';

export default class InlineWritingAssistantPlugin extends Plugin {
  override settings: PluginSettings = structuredClone(DEFAULT_SETTINGS);
  private requestId = 0;

  override async onload(): Promise<void> {
    this.settings = migrateSettings(await this.loadData());
    await this.saveSettings();
    this.addSettingTab(new InlineWritingAssistantSettingTab(this.app, this));

    this.addCommand({
      id: 'open-assistant',
      name: 'Open assistant for selection',
      editorCheckCallback: (checking, editor, view) =>
        this.selectionCommand(checking, editor, view, false),
    });
    this.addCommand({
      id: 'suggest-alternatives',
      name: 'Suggest alternatives',
      editorCheckCallback: (checking, editor, view) =>
        this.selectionCommand(checking, editor, view, false),
    });
    this.addCommand({
      id: 'request-suggestions-without-editing',
      name: 'Request suggestions without editing',
      editorCheckCallback: (checking, editor, view) =>
        this.selectionCommand(checking, editor, view, true),
    });
  }

  override onunload(): void {
    this.requestId += 1;
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private selectionCommand(
    checking: boolean,
    editor: Editor,
    view: MarkdownView | MarkdownFileInfo,
    requestOnly: boolean,
  ): boolean {
    if (!view.file || !editor.somethingSelected()) return false;
    if (!checking) void this.runSuggestion(editor, view.file.path, requestOnly);
    return true;
  }

  private currentEnvironment(): SelectionEnvironment {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    return {
      editor: view?.editor ?? null,
      filePath: view?.file?.path ?? null,
      requestId: this.requestId,
    };
  }

  private async runSuggestion(
    editor: Editor,
    filePath: string,
    requestOnly: boolean,
  ): Promise<void> {
    const operationId = ++this.requestId;
    let session: SelectionSession;
    try {
      session = captureSelection(editor, filePath, operationId);
      const surrounding = getSelectionSurrounding(
        editor,
        session,
        this.settings.defaults.surroundingChars,
      );
      const client = new OpenAICompatibleClient(
        this.settings.llm,
        obsidianTransport,
      );
      const suggestions = await requestSuggestions(client, this.settings, {
        selectedText: session.originalText,
        ...surrounding,
      });
      if (operationId !== this.requestId) return;
      validateSelection(session, this.currentEnvironment());

      if (requestOnly) {
        new Notice(
          `Received ${suggestions.length} usable suggestion${suggestions.length === 1 ? '' : 's'}.`,
        );
        return;
      }

      new SuggestionModal(this.app, suggestions, (suggestion) => {
        try {
          applySelectionReplacement(
            session,
            suggestion,
            this.currentEnvironment(),
          );
          session.editor.focus();
        } catch (error) {
          new Notice(toAssistantError(error).message);
        }
      }).open();
    } catch (error) {
      if (operationId === this.requestId)
        new Notice(toAssistantError(error).message);
    }
  }
}
