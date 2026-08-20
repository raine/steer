import { describe, expect, it } from 'vitest';
import { DebugLogStore } from '../src/debug/log-store';

describe('DebugLogStore', () => {
  it('records bounded in-memory entries only while enabled', () => {
    let enabled = false;
    const store = new DebugLogStore(() => enabled, 2);
    const result = (model: string) => ({
      startedAt: 1,
      durationMs: 2,
      provider: 'Provider',
      model,
      messages: [{ role: 'system' as const, content: 'System' }],
      response: 'Response',
    });

    store.record(result('ignored'));
    enabled = true;
    store.record(result('one'));
    store.record(result('two'));
    store.record(result('three'));

    expect(store.entries().map(({ model }) => model)).toEqual(['three', 'two']);
    const id = store.entries()[0]?.id;
    expect(id && store.get(id)?.response).toBe('Response');
    store.clear();
    expect(store.entries()).toEqual([]);
  });
});
