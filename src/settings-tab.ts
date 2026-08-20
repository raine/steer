import { Notice, PluginSettingTab, Setting } from 'obsidian';
import type { App, ExtraButtonComponent } from 'obsidian';
import type InlineWritingAssistantPlugin from './main';
import {
  isReasoningEffort,
  REASONING_EFFORT_OPTIONS,
  type LlmProvider,
  type PromptSettings,
  type SuggestionRefinementId,
} from './types';
import { OpenAICompatibleClient } from './llm/client';
import { toAssistantError } from './llm/errors';
import { obsidianTransport } from './llm/obsidian-transport';
import { DEFAULT_PROMPTS, SUGGESTION_COUNT_TOKEN } from './prompts/templates';

export class InlineWritingAssistantSettingTab extends PluginSettingTab {
  private readonly collapsedProviders = new Set<string>();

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
      .setName('Default provider')
      .setDesc('Used by notes that do not select a provider.')
      .addDropdown((dropdown) => {
        for (const provider of this.plugin.settings.providers)
          dropdown.addOption(provider.id, provider.name);
        return dropdown
          .setValue(this.plugin.settings.defaultProviderId)
          .onChange(async (value) => {
            if (!this.plugin.settings.providers.some(({ id }) => id === value))
              return;
            this.plugin.settings.defaultProviderId = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(this.containerEl)
      .setName('Providers')
      .setHeading()
      .addButton((button) =>
        button.setButtonText('Add provider').onClick(async () => {
          this.plugin.settings.providers.push({
            id: `provider-${crypto.randomUUID()}`,
            name: 'New provider',
            baseUrl: 'http://127.0.0.1:1234',
            endpoint: '/v1/chat/completions',
            model: '',
            reasoningEffort: '',
            headers: [],
          });
          await this.plugin.saveSettings();
          this.display();
        }),
      );
    for (const [index, provider] of this.plugin.settings.providers.entries())
      this.renderProvider(provider, index);

    new Setting(this.containerEl).setName('Behavior').setHeading();
    new Setting(this.containerEl)
      .setName('Suggestion count')
      .setDesc('Number of alternatives or continuations, from 1 through 5.')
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

    this.containerEl.createEl('p', {
      cls: 'inline-writing-assistant-settings-disclosure',
      text: 'Selection and fill requests send the active note and its context. Data is sent only after an explicit action. The plugin has no telemetry and does not scan the vault.',
    });

    this.renderPrompts();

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

    this.renderDebugLog();
  }

  private renderDebugLog(): void {
    new Setting(this.containerEl)
      .setName('Debug log')
      .setHeading()
      .addButton((button) =>
        button
          .setButtonText('Clear')
          .setDisabled(this.plugin.debugLogs.entries().length === 0)
          .onClick(() => {
            this.plugin.debugLogs.clear();
            this.display();
          }),
      );
    new Setting(this.containerEl)
      .setName('Log LLM calls')
      .setDesc(
        'Keep up to 100 calls in memory, including prompts, responses, errors, model names, and timing. Logs are cleared when Obsidian restarts.',
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.debug.enabled)
          .onChange(async (enabled) => {
            this.plugin.settings.debug.enabled = enabled;
            await this.plugin.saveSettings();
          }),
      );

    const entries = this.plugin.debugLogs.entries();
    if (entries.length === 0) {
      this.containerEl.createEl('p', {
        cls: 'setting-item-description inline-writing-assistant-debug-empty',
        text: 'No LLM calls recorded.',
      });
      return;
    }
    const list = this.containerEl.createDiv({
      cls: 'inline-writing-assistant-debug-list',
    });
    for (const entry of entries) {
      const time = new Date(entry.startedAt).toLocaleTimeString();
      const status = entry.error ? 'Failed' : 'Succeeded';
      new Setting(list)
        .setName(`${time} · ${entry.provider} · ${entry.model}`)
        .setDesc(`${status} · ${Math.round(entry.durationMs)} ms`)
        .addButton((button) =>
          button.setButtonText('Open').onClick(() => {
            void this.plugin.openDebugEntry(entry.id);
          }),
        );
    }
  }

  private renderPrompts(): void {
    new Setting(this.containerEl).setName('Prompts').setHeading();
    this.containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: 'Instructions sent to the model, grouped by the operation that uses them.',
    });

    const core = this.createPromptGroup(
      'Core instruction',
      'Applies to every assistant request.',
    );
    this.renderPrompt(core, 'System', 'Defines the assistant role.', 'system');

    const alternatives = this.createPromptGroup(
      'Alternatives',
      'The base instruction and optional refinements for selected text.',
    );
    this.renderPrompt(
      alternatives,
      'Base prompt',
      'Used before any refinement.',
      'alternatives',
    );
    this.renderPrompt(
      alternatives,
      'Simpler',
      'Requests simpler alternatives.',
      'simpler',
      true,
    );
    this.renderPrompt(
      alternatives,
      'Shorter',
      'Requests shorter alternatives.',
      'shorter',
      true,
    );
    this.renderPrompt(
      alternatives,
      'More natural',
      'Requests more natural alternatives.',
      'more-natural',
      true,
    );
    this.renderPrompt(
      alternatives,
      'Something else',
      'Requests different wording or framing.',
      'something-else',
      true,
    );

    const operations = this.createPromptGroup(
      'Other operations',
      'Instructions for cursor continuation and blank filling.',
    );
    this.renderPrompt(
      operations,
      'Continue sentence',
      'Generates suggestions at the cursor.',
      'continuation',
    );
    this.renderPrompt(
      operations,
      'Custom instruction',
      'Combines with free-text instructions for selections or full documents.',
      'custom',
    );
    this.renderPrompt(
      operations,
      'Fill blanks',
      'Generates replacements for blank markers.',
      'fill',
    );

    const output = this.createPromptGroup(
      'Output contracts',
      'These prompts define the JSON response format and must remain compatible with the parser.',
    );
    this.renderPrompt(
      output,
      'Suggestions',
      `${SUGGESTION_COUNT_TOKEN} is replaced with the configured suggestion count.`,
      'suggestionOutput',
    );
    this.renderPrompt(
      output,
      'Blank fills',
      'Defines the JSON contract for blank replacements.',
      'fillOutput',
    );
  }

  private createPromptGroup(name: string, description: string): HTMLElement {
    const group = this.containerEl.createDiv({
      cls: 'inline-writing-assistant-prompt-group',
    });
    group.createEl('div', {
      cls: 'inline-writing-assistant-prompt-group-title',
      text: name,
      attr: { role: 'heading', 'aria-level': '3' },
    });
    group.createEl('p', {
      cls: 'setting-item-description',
      text: description,
    });
    return group;
  }

  private renderPrompt(
    parent: HTMLElement,
    name: string,
    description: string,
    key: keyof Omit<PromptSettings, 'refinements'> | SuggestionRefinementId,
    refinement = false,
  ): void {
    const prompts = this.plugin.settings.prompts;
    const promptKey = key as keyof Omit<PromptSettings, 'refinements'>;
    const refinementKey = key as SuggestionRefinementId;
    const value = refinement
      ? prompts.refinements[refinementKey]
      : prompts[promptKey];
    const defaultValue = refinement
      ? DEFAULT_PROMPTS.refinements[refinementKey]
      : DEFAULT_PROMPTS[promptKey];
    const setting = new Setting(parent)
      .setClass('inline-writing-assistant-prompt-setting')
      .setName(name)
      .setDesc(description);
    setting.nameEl.createSpan({
      cls: 'inline-writing-assistant-modified-badge',
      text: 'Modified',
    });
    let resetButton: ExtraButtonComponent | undefined;
    const updateModified = (current: string): void => {
      const modified = current !== defaultValue;
      setting.settingEl.toggleClass('is-modified', modified);
      resetButton?.setDisabled(!modified);
    };
    setting.addTextArea((text) =>
      text.setValue(value).onChange(async (next) => {
        const bounded = next.slice(0, 12_000);
        if (refinement) prompts.refinements[refinementKey] = bounded;
        else prompts[promptKey] = bounded;
        updateModified(bounded);
        await this.plugin.saveSettings();
      }),
    );
    setting.addExtraButton((button) => {
      resetButton = button;
      button
        .setIcon('rotate-ccw')
        .setTooltip('Reset to default')
        .onClick(async () => {
          if (refinement) prompts.refinements[refinementKey] = defaultValue;
          else prompts[promptKey] = defaultValue;
          await this.plugin.saveSettings();
          this.display();
        });
    });
    updateModified(value);
  }

  private renderProvider(provider: LlmProvider, index: number): void {
    const container = this.containerEl.createDiv({
      cls: 'inline-writing-assistant-provider-card',
    });
    container.classList.toggle(
      'is-collapsed',
      this.collapsedProviders.has(provider.id),
    );
    const heading = new Setting(container)
      .setClass('inline-writing-assistant-provider-heading')
      .setName(provider.name || 'Untitled provider')
      .addExtraButton((button) => {
        const renderState = (): void => {
          const collapsed = this.collapsedProviders.has(provider.id);
          button
            .setIcon(collapsed ? 'chevron-right' : 'chevron-down')
            .setTooltip(collapsed ? 'Expand provider' : 'Collapse provider');
          button.extraSettingsEl.setAttribute(
            'aria-expanded',
            String(!collapsed),
          );
          button.extraSettingsEl.setAttribute(
            'aria-label',
            collapsed ? 'Expand provider' : 'Collapse provider',
          );
        };
        renderState();
        button.onClick(() => {
          if (this.collapsedProviders.has(provider.id))
            this.collapsedProviders.delete(provider.id);
          else this.collapsedProviders.add(provider.id);
          container.classList.toggle(
            'is-collapsed',
            this.collapsedProviders.has(provider.id),
          );
          renderState();
        });
      })
      .addExtraButton((button) =>
        button
          .setIcon('trash')
          .setTooltip('Delete provider')
          .setDisabled(this.plugin.settings.providers.length === 1)
          .onClick(async () => {
            this.collapsedProviders.delete(provider.id);
            for (const header of provider.headers)
              this.app.secretStorage.setSecret(header.secretId, '');
            this.plugin.settings.providers.splice(index, 1);
            if (this.plugin.settings.defaultProviderId === provider.id)
              this.plugin.settings.defaultProviderId =
                this.plugin.settings.providers[0]!.id;
            for (const override of Object.values(
              this.plugin.settings.documentLlmOverrides,
            )) {
              if (override.providerId !== provider.id) continue;
              delete override.providerId;
              delete override.model;
              delete override.reasoningEffort;
            }
            await this.plugin.saveSettings();
            this.display();
          }),
      );

    const body = container.createDiv({
      cls: 'inline-writing-assistant-provider-body',
    });
    new Setting(body).setName('Name').addText((text) =>
      text.setValue(provider.name).onChange(async (value) => {
        provider.name = value.trim();
        heading.setName(provider.name || 'Untitled provider');
        await this.plugin.saveSettings();
      }),
    );
    new Setting(body)
      .setName('Base URL')
      .setDesc('HTTP or HTTPS URL for an OpenAI-compatible server.')
      .addText((text) =>
        text
          .setPlaceholder('http://127.0.0.1:1234')
          .setValue(provider.baseUrl)
          .onChange(async (value) => {
            provider.baseUrl = value.trim();
            await this.plugin.saveSettings();
          }),
      );
    new Setting(body)
      .setName('Endpoint')
      .setDesc('Chat completions path, beginning with a slash.')
      .addText((text) =>
        text
          .setPlaceholder('/v1/chat/completions')
          .setValue(provider.endpoint)
          .onChange(async (value) => {
            provider.endpoint = value.trim();
            await this.plugin.saveSettings();
          }),
      );
    new Setting(body)
      .setName('Model')
      .setDesc('Default model identifier for this provider.')
      .addText((text) =>
        text.setValue(provider.model).onChange(async (value) => {
          provider.model = value.trim();
          await this.plugin.saveSettings();
        }),
      );
    new Setting(body)
      .setName('Reasoning effort')
      .setDesc('Default reasoning_effort for this provider.')
      .addDropdown((dropdown) => {
        for (const [value, label] of REASONING_EFFORT_OPTIONS)
          dropdown.addOption(value, label);
        return dropdown
          .setValue(provider.reasoningEffort)
          .onChange(async (value) => {
            if (!isReasoningEffort(value)) return;
            provider.reasoningEffort = value;
            await this.plugin.saveSettings();
          });
      });

    for (const [headerIndex, header] of provider.headers.entries())
      new Setting(body)
        .setName(headerIndex === 0 ? 'Headers' : '')
        .setDesc(
          headerIndex === 0
            ? "Values are stored in Obsidian's secret storage."
            : '',
        )
        .addText((text) => {
          text.inputEl.setAttribute('aria-label', 'Header name');
          text
            .setPlaceholder('Header name')
            .setValue(header.name)
            .onChange(async (value) => {
              header.name = value.trim();
              await this.plugin.saveSettings();
            });
        })
        .addText((text) => {
          text.inputEl.type = 'password';
          text.inputEl.setAttribute('aria-label', 'Header value');
          const configured = Boolean(
            this.app.secretStorage.getSecret(header.secretId),
          );
          text
            .setPlaceholder(configured ? 'Configured' : 'Header value')
            .onChange((value) => {
              this.app.secretStorage.setSecret(header.secretId, value);
            });
        })
        .addExtraButton((button) =>
          button
            .setIcon('trash')
            .setTooltip('Delete header')
            .onClick(async () => {
              this.app.secretStorage.setSecret(header.secretId, '');
              provider.headers.splice(headerIndex, 1);
              await this.plugin.saveSettings();
              this.display();
            }),
        );
    new Setting(body)
      .setName(provider.headers.length === 0 ? 'Headers' : 'Add header')
      .setDesc(
        provider.headers.length === 0
          ? "Header values are stored in Obsidian's secret storage."
          : '',
      )
      .addButton((button) =>
        button.setButtonText('Add').onClick(async () => {
          provider.headers.push({
            name: '',
            secretId: `inline-writing-assistant-${crypto.randomUUID()}`,
          });
          await this.plugin.saveSettings();
          this.display();
        }),
      );
    new Setting(body)
      .setName('Test connection')
      .setDesc('Sends a fixed diagnostic message without note content.')
      .addButton((button) =>
        button.setButtonText('Test').onClick(async () => {
          button.setDisabled(true).setButtonText('Testing...');
          const started = performance.now();
          try {
            const client = new OpenAICompatibleClient(
              {
                ...provider,
                headers: provider.headers.map((header) => ({
                  name: header.name,
                  value:
                    this.app.secretStorage.getSecret(header.secretId) ?? '',
                })),
              },
              obsidianTransport,
              30_000,
              (result) => this.plugin.debugLogs.record(result),
            );
            await client.complete([
              {
                role: 'system',
                content: this.plugin.settings.prompts.system,
              },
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
  }
}
