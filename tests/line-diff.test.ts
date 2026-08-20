import { describe, expect, it } from 'vitest';
import { lineDiff } from '../src/editor/line-diff';

describe('lineDiff', () => {
  it('marks unchanged, removed, and added lines', () => {
    expect(lineDiff('one\ntwo\nthree', 'one\nchanged\nthree')).toEqual([
      { type: 'same', text: 'one' },
      { type: 'removed', text: 'two' },
      { type: 'added', text: 'changed' },
      { type: 'same', text: 'three' },
    ]);
  });
});
