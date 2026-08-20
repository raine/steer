import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROVIDER,
  DEFAULT_SETTINGS,
  migrateSettings,
} from '../src/settings';
import { DEFAULT_PROMPTS } from '../src/prompts/templates';
import { REASONING_EFFORT_OPTIONS } from '../src/types';

describe('migrateSettings', () => {
  it('restores missing nested settings', () => {
    expect(
      migrateSettings({ llm: { model: 'local' } }, () => 'id'),
    ).toMatchObject({
      version: 9,
      providers: [
        {
          id: DEFAULT_PROVIDER.id,
          baseUrl: DEFAULT_PROVIDER.baseUrl,
          endpoint: '/v1/chat/completions',
          model: 'local',
          reasoningEffort: '',
          headers: [],
        },
      ],
      defaultProviderId: DEFAULT_PROVIDER.id,
      defaults: DEFAULT_SETTINGS.defaults,
      ui: DEFAULT_SETTINGS.ui,
      prompts: DEFAULT_PROMPTS,
    });
  });

  it('discards malformed values and unknown fields', () => {
    const migrated = migrateSettings(
      {
        unknown: 'discard',
        llm: 'bad',
        actions: [
          null,
          { name: '', prompt: 'bad' },
          { name: 'Good', prompt: 'Do this' },
        ],
        documentContexts: { 'note.md': 'context', bad: 42 },
      },
      () => 'generated',
    );
    expect(migrated).not.toHaveProperty('unknown');
    expect(migrated.actions).toEqual([
      { id: 'generated', name: 'Good', prompt: 'Do this' },
    ]);
    expect(migrated.documentContexts).toEqual({ 'note.md': 'context' });
    expect(migrated.conversationContexts).toEqual({});
    expect(migrated.documentLlmOverrides).toEqual({});
  });

  it('keeps editable prompts and restores missing prompt fields', () => {
    const migrated = migrateSettings({
      prompts: {
        system: 'Custom system',
        refinements: { shorter: 'Make it tiny' },
      },
    });
    expect(migrated.prompts).toEqual({
      ...DEFAULT_PROMPTS,
      system: 'Custom system',
      refinements: {
        ...DEFAULT_PROMPTS.refinements,
        shorter: 'Make it tiny',
      },
    });
  });

  it('accepts every declared effort value and discards invalid ones', () => {
    for (const [effort] of REASONING_EFFORT_OPTIONS)
      expect(
        migrateSettings({ llm: { reasoningEffort: effort } }).providers[0]
          ?.reasoningEffort,
      ).toBe(effort);
    expect(
      migrateSettings({ llm: { reasoningEffort: 'extreme' } }).providers[0]
        ?.reasoningEffort,
    ).toBe('');
  });

  it('keeps valid document model overrides', () => {
    const migrated = migrateSettings({
      documentLlmOverrides: {
        'note.md': {
          model: ' note-model ',
          reasoningEffort: 'high',
          showSelectionChip: false,
        },
        'endpoint-default.md': { reasoningEffort: '' },
        'bad.md': { model: '', reasoningEffort: 'extreme' },
      },
    });
    expect(migrated.documentLlmOverrides).toEqual({
      'note.md': {
        model: 'note-model',
        reasoningEffort: 'high',
        showSelectionChip: false,
      },
      'endpoint-default.md': { reasoningEffort: '' },
    });
  });

  it('restores malformed endpoint configuration', () => {
    const migrated = migrateSettings({
      llm: {
        baseUrl: 'file:///tmp/model',
        endpoint: 'v1/chat/completions',
      },
    });
    expect(migrated.providers[0]?.baseUrl).toBe(DEFAULT_PROVIDER.baseUrl);
    expect(migrated.providers[0]?.endpoint).toBe(DEFAULT_PROVIDER.endpoint);
  });

  it('keeps named providers and removes invalid or duplicate headers', () => {
    const migrated = migrateSettings({
      providers: [
        {
          id: 'work',
          name: 'Work',
          baseUrl: 'https://example.com',
          endpoint: '/v1/chat/completions',
          model: 'model',
          reasoningEffort: 'high',
          headers: [
            { name: 'X-API-Key', secretId: 'secret-one' },
            { name: 'x-api-key', secretId: 'secret-two' },
            { name: 'Content-Type', secretId: 'content-type' },
            { name: 'Invalid', secretId: 'INVALID_ID' },
          ],
        },
      ],
      defaultProviderId: 'work',
    });
    expect(migrated.defaultProviderId).toBe('work');
    expect(migrated.providers[0]?.headers).toEqual([
      { name: 'X-API-Key', secretId: 'secret-one' },
    ]);
  });

  it('discards plaintext provider header values', () => {
    const migrated = migrateSettings({
      providers: [
        {
          id: 'provider',
          name: 'Provider',
          headers: [{ name: 'Authorization', value: 'secret' }],
        },
      ],
    });
    expect(migrated.providers[0]?.headers).toEqual([]);
    expect(JSON.stringify(migrated)).not.toContain('secret');
  });

  it('clamps and rounds the suggestion count', () => {
    expect(
      migrateSettings({ defaults: { suggestionCount: 99 } }).defaults,
    ).toEqual({ suggestionCount: 5 });
    expect(
      migrateSettings({ defaults: { suggestionCount: 1.6 } }).defaults,
    ).toEqual({ suggestionCount: 2 });
  });

  it('generates unique IDs for valid actions that need one', () => {
    let id = 0;
    const migrated = migrateSettings(
      {
        actions: [
          { id: 'kept', name: 'One', prompt: 'First' },
          { id: 'kept', name: 'Duplicate', prompt: 'Second' },
          { name: ' Two ', prompt: ' Third ' },
        ],
      },
      () => `id-${++id}`,
    );
    expect(migrated.actions).toEqual([
      { id: 'kept', name: 'One', prompt: 'First' },
      { id: 'id-1', name: 'Duplicate', prompt: 'Second' },
      { id: 'id-2', name: 'Two', prompt: 'Third' },
    ]);
  });

  it('deduplicates generated IDs even when the generator repeats', () => {
    const migrated = migrateSettings(
      {
        actions: [
          { name: 'One', prompt: 'First' },
          { name: 'Two', prompt: 'Second' },
        ],
      },
      () => 'generated',
    );
    expect(migrated.actions.map((action) => action.id)).toEqual([
      'generated',
      'generated-2',
    ]);
  });
});
