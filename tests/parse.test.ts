import { describe, expect, it } from 'vitest';
import { AssistantFailure } from '../src/llm/errors';
import { parseStreamingSuggestions, parseSuggestions } from '../src/llm/parse';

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

describe('parseStreamingSuggestions', () => {
  it('returns completed options and the option being generated', () => {
    expect(
      parseStreamingSuggestions(
        '{"suggestions":["first option","second opt',
        3,
      ),
    ).toEqual(['first option', 'second opt']);
  });

  it('decodes escapes only after their complete sequence arrives', () => {
    expect(
      parseStreamingSuggestions('{"suggestions":["line\\nnext \\u20', 3),
    ).toEqual(['line\nnext ']);
    expect(
      parseStreamingSuggestions('{"suggestions":["line\\nnext \\u2014', 3),
    ).toEqual(['line\nnext —']);
  });

  it('waits for a non-whitespace token before showing an option', () => {
    expect(parseStreamingSuggestions('{"suggestions":["   ', 3)).toEqual([]);
  });
});
