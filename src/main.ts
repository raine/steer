import { Plugin } from 'obsidian';
import { AssistantRuntime } from './commands';
import { DocumentContextStore } from './context/store';
import { DEFAULT_SETTINGS, migrateSettings } from './settings';
import { InlineWritingAssistantSettingTab } from './settings-tab';
import type { PluginSettings } from './types';

export default class InlineWritingAssistantPlugin extends Plugin {
  override settings: PluginSettings = structuredClone(DEFAULT_SETTINGS);
  private runtime: AssistantRuntime | undefined;

  override async onload(): Promise<void> {
    this.settings = migrateSettings(await this.loadData());
    await this.saveSettings();
    const contexts = new DocumentContextStore(this.settings, () =>
      this.saveSettings(),
    );
    this.runtime = new AssistantRuntime(this, contexts);
    this.runtime.load();
    this.addSettingTab(new InlineWritingAssistantSettingTab(this.app, this));
  }

  override onunload(): void {
    this.runtime?.unload();
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
