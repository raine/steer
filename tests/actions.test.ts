import { describe, expect, it } from 'vitest';
import { listActions } from '../src/actions/registry';

describe('listActions', () => {
  it('keeps the built-in first and preserves custom action order', () => {
    const actions = listActions([
      { id: 'two', name: ' Second ', prompt: ' Do second ' },
      { id: 'one', name: 'First', prompt: 'Do first' },
    ]);
    expect(actions.map((action) => action.name)).toEqual([
      'Suggest alternatives',
      'Second',
      'First',
    ]);
  });

  it('does not expose incomplete actions', () => {
    expect(
      listActions([
        { id: 'empty-name', name: '', prompt: 'Do it' },
        { id: 'empty-prompt', name: 'Action', prompt: ' ' },
      ]),
    ).toHaveLength(1);
  });
});
