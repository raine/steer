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

  it('removes empty context values', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    const store = new DocumentContextStore(settings, () => Promise.resolve());
    await store.set('note.md', 'context');
    await store.set('note.md', '');
    expect(settings.documentContexts).toEqual({});
  });
});
