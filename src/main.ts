import { Plugin } from 'obsidian';
import { AssistantRuntime } from './commands';
import { DocumentContextStore } from './context/store';
import { DebugLogStore } from './debug/log-store';
import { SerializedWriter } from './persistence/serialized-writer';
import { DEFAULT_SETTINGS, migrateSettings } from './settings';
import { InlineWritingAssistantSettingTab } from './settings-tab';
import type { PluginSettings } from './types';

export default class InlineWritingAssistantPlugin extends Plugin {
  override settings: PluginSettings = structuredClone(DEFAULT_SETTINGS);
  readonly debugLogs = new DebugLogStore(() => this.settings.debug.enabled);
  private runtime: AssistantRuntime | undefined;
  private readonly settingsWriter = new SerializedWriter<PluginSettings>(
    (settings) => this.saveData(settings),
  );

  override async onload(): Promise<void> {
    this.settings = migrateSettings(await this.loadData());
    await this.saveSettings();
    const contexts = new DocumentContextStore(
      this.settings,
      () => this.saveSettings(),
      (id) => this.app.secretStorage.getSecret(id),
    );
    this.runtime = new AssistantRuntime(this, contexts);
    this.runtime.load();
    this.addSettingTab(new InlineWritingAssistantSettingTab(this.app, this));
  }

  override onunload(): void {
    this.runtime?.unload();
  }

  async openDebugEntry(id: string): Promise<void> {
    await this.runtime?.openDebugEntry(id);
  }

  async saveSettings(): Promise<void> {
    await this.settingsWriter.enqueue(structuredClone(this.settings));
  }
}
