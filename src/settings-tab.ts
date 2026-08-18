import { Notice, PluginSettingTab, Setting } from 'obsidian';
import type { App } from 'obsidian';
import type InlineWritingAssistantPlugin from './main';
import { OpenAICompatibleClient } from './llm/client';
import { toAssistantError } from './llm/errors';
import { obsidianTransport } from './llm/obsidian-transport';
import { PROMPT_SYSTEM_MESSAGE } from './prompts/templates';

export class InlineWritingAssistantSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: InlineWritingAssistantPlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName('Inline Writing Assistant')
      .setHeading();

    new Setting(this.containerEl)
      .setName('Base URL')
      .setDesc('HTTP or HTTPS URL for an OpenAI-compatible server.')
      .addText((text) =>
        text
          .setPlaceholder('http://127.0.0.1:18765')
          .setValue(this.plugin.settings.llm.baseUrl)
          .onChange(async (value) => {
            this.plugin.settings.llm.baseUrl = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(this.containerEl)
      .setName('Endpoint')
      .setDesc('Chat completions path, beginning with a slash.')
      .addText((text) =>
        text
          .setPlaceholder('/v1/chat/completions')
          .setValue(this.plugin.settings.llm.endpoint)
          .onChange(async (value) => {
            this.plugin.settings.llm.endpoint = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(this.containerEl)
      .setName('Model')
      .setDesc('Model identifier exposed by the configured server.')
      .addText((text) =>
        text
          .setValue(this.plugin.settings.llm.model)
          .onChange(async (value) => {
            this.plugin.settings.llm.model = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(this.containerEl)
      .setName('API key')
      .setDesc(
        'Stored as plaintext in plugin data.json. Syncing .obsidian may sync this key.',
      )
      .addText((text) => {
        text.inputEl.type = 'password';
        text
          .setValue(this.plugin.settings.llm.apiKey)
          .onChange(async (value) => {
            this.plugin.settings.llm.apiKey = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(this.containerEl)
      .setName('Suggestion count')
      .setDesc('Number of alternatives to request, from 1 through 5.')
      .addSlider((slider) =>
        slider
          .setLimits(1, 5, 1)
          .setDynamicTooltip()
          .setValue(this.plugin.settings.defaults.suggestionCount)
          .onChange(async (value) => {
            this.plugin.settings.defaults.suggestionCount = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(this.containerEl)
      .setName('Surrounding characters')
      .setDesc('Maximum nearby note text sent with a selected passage.')
      .addText((text) => {
        text.inputEl.type = 'number';
        text
          .setValue(String(this.plugin.settings.defaults.surroundingChars))
          .onChange(async (value) => {
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
              this.plugin.settings.defaults.surroundingChars = Math.min(
                20_000,
                Math.max(0, Math.round(parsed)),
              );
              await this.plugin.saveSettings();
            }
          });
      });

    new Setting(this.containerEl)
      .setName('Test connection')
      .setDesc(
        'Sends a fixed diagnostic message. Note text and document context are not sent.',
      )
      .addButton((button) =>
        button.setButtonText('Test').onClick(async () => {
          button.setDisabled(true).setButtonText('Testing...');
          const started = performance.now();
          try {
            const client = new OpenAICompatibleClient(
              this.plugin.settings.llm,
              obsidianTransport,
            );
            await client.complete([
              { role: 'system', content: PROMPT_SYSTEM_MESSAGE },
              {
                role: 'user',
                content:
                  'Return a short JSON object confirming the connection.',
              },
            ]);
            new Notice(
              `Connection succeeded in ${Math.round(performance.now() - started)} ms.`,
            );
          } catch (error) {
            new Notice(toAssistantError(error).message);
          } finally {
            button.setDisabled(false).setButtonText('Test');
          }
        }),
      );

    this.containerEl.createEl('p', {
      cls: 'inline-writing-assistant-settings-disclosure',
      text: 'Selection requests send the selected text and its configured surrounding window only after an explicit command. The plugin has no telemetry and does not scan the vault.',
    });
  }
}
