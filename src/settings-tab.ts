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
          .setPlaceholder('http://127.0.0.1:1234')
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
      .setName('Selection toolbar')
      .setDesc('Show writing actions after a stable text selection.')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.ui.showSelectionChip)
          .onChange(async (value) => {
            this.plugin.settings.ui.showSelectionChip = value;
            await this.plugin.saveSettings();
          }),
      );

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
      text: 'Selection requests send selected text, the configured surrounding window, and context for the active note. Fill requests send the active note scaffold and its context. Data is sent only after an explicit action. The plugin has no telemetry and does not scan the vault.',
    });

    new Setting(this.containerEl).setName('Actions').setHeading();
    this.containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: 'Suggest alternatives is always first. These custom actions are editable and run through the same safe request and replacement path.',
    });
    for (const [index, action] of this.plugin.settings.actions.entries()) {
      const row = new Setting(this.containerEl)
        .setClass('inline-writing-assistant-action-setting')
        .setName(action.name || 'Untitled action')
        .addText((text) => {
          text.inputEl.setAttribute('aria-label', 'Action name');
          text
            .setPlaceholder('Action name')
            .setValue(action.name)
            .onChange(async (value) => {
              action.name = value.slice(0, 80);
              await this.plugin.saveSettings();
            });
        })
        .addTextArea((text) => {
          text.inputEl.setAttribute('aria-label', 'Action instruction');
          text
            .setPlaceholder('Instruction sent in the ACTION section')
            .setValue(action.prompt)
            .onChange(async (value) => {
              action.prompt = value.slice(0, 4_000);
              await this.plugin.saveSettings();
            });
        });
      row.addExtraButton((button) =>
        button
          .setIcon('arrow-up')
          .setTooltip('Move action up')
          .setDisabled(index === 0)
          .onClick(async () => {
            const previous = this.plugin.settings.actions[index - 1];
            if (!previous) return;
            this.plugin.settings.actions[index - 1] = action;
            this.plugin.settings.actions[index] = previous;
            await this.plugin.saveSettings();
            this.display();
          }),
      );
      row.addExtraButton((button) =>
        button
          .setIcon('arrow-down')
          .setTooltip('Move action down')
          .setDisabled(index === this.plugin.settings.actions.length - 1)
          .onClick(async () => {
            const next = this.plugin.settings.actions[index + 1];
            if (!next) return;
            this.plugin.settings.actions[index + 1] = action;
            this.plugin.settings.actions[index] = next;
            await this.plugin.saveSettings();
            this.display();
          }),
      );
      row.addExtraButton((button) =>
        button
          .setIcon('trash')
          .setTooltip('Delete action')
          .onClick(async () => {
            this.plugin.settings.actions.splice(index, 1);
            await this.plugin.saveSettings();
            this.display();
          }),
      );
    }
    new Setting(this.containerEl).setName('Add action').addButton((button) =>
      button.setButtonText('Add').onClick(async () => {
        this.plugin.settings.actions.push({
          id: `action-${crypto.randomUUID()}`,
          name: 'New action',
          prompt: 'Describe how the selected text should change.',
        });
        await this.plugin.saveSettings();
        this.display();
      }),
    );
  }
}
