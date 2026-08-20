import { describe, expect, it, vi } from 'vitest';
import { DocumentContextStore } from '../src/context/store';
import { DEFAULT_SETTINGS } from '../src/settings';

describe('DocumentContextStore', () => {
  it('persists context, follows renames, and removes deleted files', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    const save = vi.fn(() => Promise.resolve());
    const store = new DocumentContextStore(settings, save);
    await store.set('old.md', 'Audience: editors');
    expect(store.get('old.md')).toBe('Audience: editors');
    await store.rename('old.md', 'new.md');
    expect(store.get('old.md')).toBe('');
    expect(store.get('new.md')).toBe('Audience: editors');
    await store.delete('new.md');
    expect(store.get('new.md')).toBe('');
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('remaps and removes contexts for folder changes', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.documentContexts = {
      'folder/a.md': 'A',
      'folder/nested/b.md': 'B',
      'other.md': 'Other',
    };
    const store = new DocumentContextStore(settings, () => Promise.resolve());
    await store.rename('folder', 'renamed');
    expect(settings.documentContexts).toEqual({
      'renamed/a.md': 'A',
      'renamed/nested/b.md': 'B',
      'other.md': 'Other',
    });
    await store.delete('renamed');
    expect(settings.documentContexts).toEqual({ 'other.md': 'Other' });
  });

  it('preserves a context already saved at a renamed path', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.documentContexts = {
      'old.md': 'stale',
      'new.md': 'latest textarea value',
    };
    const store = new DocumentContextStore(settings, () => Promise.resolve());
    await store.rename('old.md', 'new.md');
    expect(settings.documentContexts).toEqual({
      'new.md': 'latest textarea value',
    });
  });

  it('removes empty context values', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    const store = new DocumentContextStore(settings, () => Promise.resolve());
    await store.set('note.md', 'context');
    await store.set('note.md', '');
    expect(settings.documentContexts).toEqual({});
  });

  it('combines manual context with an attached conversation', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    const store = new DocumentContextStore(settings, () => Promise.resolve());
    await store.set('note.md', 'Audience: editors');
    await store.setConversation('note.md', {
      source: 'claude',
      path: '/tmp/session.jsonl',
      transcript: '<agent-conversation>\nUSER:\nHello\n</agent-conversation>',
      messageCount: 1,
      transcriptChars: 60,
      estimatedTokens: 15,
      sourceBytes: 100,
      sourceModifiedAt: 1,
      importedAt: 2,
    });

    expect(store.getManual('note.md')).toBe('Audience: editors');
    expect(store.get('note.md')).toContain('Audience: editors');
    expect(store.get('note.md')).toContain('<agent-conversation>');
    expect(store.get('note.md')).toContain('reference material');
  });

  it('resolves, renames, and removes note-specific request settings', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.providers[0]!.model = 'global-model';
    settings.providers[0]!.reasoningEffort = 'medium';
    settings.providers.push({
      id: 'second',
      name: 'Second',
      baseUrl: 'https://example.com',
      endpoint: '/v1/chat/completions',
      model: 'second-model',
      reasoningEffort: 'low',
      headers: [],
    });
    const store = new DocumentContextStore(settings, () => Promise.resolve());

    expect(store.getResolvedLlm('folder/note.md')).toMatchObject({
      model: 'global-model',
      reasoningEffort: 'medium',
    });
    expect(store.getShowSelectionChip('folder/note.md')).toBe(true);
    await store.setModelOverride('folder/note.md', 'note-model');
    await store.setEffortOverride('folder/note.md', 'high');
    await store.setSelectionChipOverride('folder/note.md', false);
    expect(store.getShowSelectionChip('folder/note.md')).toBe(false);
    expect(store.getResolvedLlm('folder/note.md')).toMatchObject({
      model: 'note-model',
      reasoningEffort: 'high',
    });
    await store.setProviderOverride('folder/note.md', 'second');
    expect(store.getResolvedLlm('folder/note.md')).toMatchObject({
      id: 'second',
      model: 'second-model',
      reasoningEffort: 'low',
    });
    expect(store.getLlmOverride('folder/note.md')).toEqual({
      providerId: 'second',
      showSelectionChip: false,
    });
    await store.setModelOverride('folder/note.md', 'note-model');

    await store.rename('folder', 'renamed');
    expect(store.getResolvedLlm('renamed/note.md').model).toBe('note-model');
    await store.setEffortOverride('renamed/note.md', undefined);
    expect(store.getResolvedLlm('renamed/note.md').reasoningEffort).toBe('low');
    await store.delete('renamed');
    expect(store.getLlmOverride('renamed/note.md')).toBeUndefined();
  });

  it('resolves provider header secrets without exposing them in settings', () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.providers[0]!.headers = [
      { name: 'X-API-Key', secretId: 'provider-secret' },
    ];
    const store = new DocumentContextStore(
      settings,
      () => Promise.resolve(),
      (id) => (id === 'provider-secret' ? 'secret-value' : null),
    );

    expect(settings.providers[0]!.headers).toEqual([
      { name: 'X-API-Key', secretId: 'provider-secret' },
    ]);
    expect(store.getResolvedLlm('note.md').headers).toEqual([
      { name: 'X-API-Key', value: 'secret-value' },
    ]);
  });

  it('renames and deletes attached conversations with their notes', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.conversationContexts['folder/note.md'] = {
      source: 'pi',
      path: '/tmp/session.jsonl',
      transcript: 'transcript',
      messageCount: 1,
      transcriptChars: 10,
      estimatedTokens: 3,
      sourceBytes: 20,
      sourceModifiedAt: 1,
      importedAt: 2,
    };
    const store = new DocumentContextStore(settings, () => Promise.resolve());

    await store.rename('folder', 'renamed');
    expect(store.getConversation('renamed/note.md')?.source).toBe('pi');
    await store.delete('renamed');
    expect(store.getConversation('renamed/note.md')).toBeUndefined();
  });
});
