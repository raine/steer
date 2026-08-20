import { describe, expect, it } from 'vitest';
import { AssistantFailure } from '../src/llm/errors';
import { parseSuggestions } from '../src/llm/parse';

describe('parseSuggestions', () => {
  it.each([
    ['{"suggestions":["one","two"]}', ['one', 'two']],
    ['["one","two"]', ['one', 'two']],
    ['```json\n{"suggestions":["one"]}\n```', ['one']],
    ['1. one\n2) two', ['one', 'two']],
    ['- one\n* two', ['one', 'two']],
  ])('accepts supported response contracts', (content, expected) => {
    expect(parseSuggestions(content, 'original', 3)).toEqual(expected);
  });

  it('normalizes, deduplicates, filters the original, and limits', () => {
    expect(
      parseSuggestions(
        '{"suggestions":[" original "," one ","one","two","three"]}',
        'original',
        2,
      ),
    ).toEqual(['one', 'two']);
  });

  it.each(['plain prose', '{bad json', '{"suggestions":"one"}'])(
    'rejects malformed output',
    (content) => {
      expect(() => parseSuggestions(content, 'original', 3)).toThrow(
        AssistantFailure,
      );
    },
  );

  it('preserves document whitespace when requested', () => {
    expect(
      parseSuggestions(
        '{"suggestions":["  document\\n"]}',
        'original',
        1,
        true,
      ),
    ).toEqual(['  document\n']);
  });

  it('rejects empty normalized results', () => {
    expect(() =>
      parseSuggestions('{"suggestions":["", "same"]}', 'same', 3),
    ).toThrowError('The model returned no usable suggestions.');
  });
});
