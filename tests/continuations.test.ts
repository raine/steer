import { describe, expect, it } from 'vitest';
import { needsLeadingSpace } from '../src/llm/continuations';

describe('sentence continuations', () => {
  it.each([
    ['d', 'making this clearer', true],
    [' ', 'making this clearer', false],
    ['d', ', depending on usage', false],
    ['', 'Start here', false],
  ])(
    'decides whether insertion after %j needs a space',
    (previous, continuation, expected) => {
      expect(needsLeadingSpace(previous, continuation)).toBe(expected);
    },
  );
});
