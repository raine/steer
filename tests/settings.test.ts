import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, migrateSettings } from '../src/settings';
import { REASONING_EFFORT_OPTIONS } from '../src/types';

describe('migrateSettings', () => {
  it('restores missing nested settings', () => {
    expect(
      migrateSettings({ llm: { model: 'local' } }, () => 'id'),
    ).toMatchObject({
      version: 5,
      llm: {
        baseUrl: DEFAULT_SETTINGS.llm.baseUrl,
        endpoint: '/v1/chat/completions',
        model: 'local',
        apiKey: '',
        reasoningEffort: '',
      },
      defaults: DEFAULT_SETTINGS.defaults,
      ui: DEFAULT_SETTINGS.ui,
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

  it('accepts every declared effort value and discards invalid ones', () => {
    for (const [effort] of REASONING_EFFORT_OPTIONS)
      expect(
        migrateSettings({ llm: { reasoningEffort: effort } }).llm
          .reasoningEffort,
      ).toBe(effort);
    expect(
      migrateSettings({ llm: { reasoningEffort: 'extreme' } }).llm
        .reasoningEffort,
    ).toBe('');
  });

  it('keeps valid document model overrides', () => {
    const migrated = migrateSettings({
      documentLlmOverrides: {
        'note.md': { model: ' note-model ', reasoningEffort: 'high' },
        'endpoint-default.md': { reasoningEffort: '' },
        'bad.md': { model: '', reasoningEffort: 'extreme' },
      },
    });
    expect(migrated.documentLlmOverrides).toEqual({
      'note.md': { model: 'note-model', reasoningEffort: 'high' },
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
    expect(migrated.llm.baseUrl).toBe(DEFAULT_SETTINGS.llm.baseUrl);
    expect(migrated.llm.endpoint).toBe(DEFAULT_SETTINGS.llm.endpoint);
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
