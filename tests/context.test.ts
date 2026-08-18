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
});
