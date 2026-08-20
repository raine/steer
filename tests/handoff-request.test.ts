import { describe, expect, it } from 'vitest';
import {
  MAX_HANDOFF_CONTENT_CHARS,
  MAX_HANDOFF_CONTEXT_CHARS,
  parseHandoffRequest,
} from '../src/handoff/request';

describe('parseHandoffRequest', () => {
  it('accepts a new note with content and context', () => {
    expect(
      parseHandoffRequest({
        version: 1,
        path: ' Messages\\Feature.md ',
        content: '# Feature\n',
        context: 'Audience: customers',
      }),
    ).toEqual({
      version: 1,
      path: 'Messages/Feature.md',
      content: '# Feature\n',
      context: 'Audience: customers',
    });
  });

  it('accepts context for an existing note without content', () => {
    expect(
      parseHandoffRequest({
        version: 1,
        path: 'Existing.md',
        context: '',
      }),
    ).toEqual({ version: 1, path: 'Existing.md', context: '' });
  });

  it.each([
    [{ version: 2, path: 'Note.md', context: 'x' }, 'version must be 1'],
    [{ version: 1, path: '../Note.md', context: 'x' }, 'without traversal'],
    [{ version: 1, path: '/Note.md', context: 'x' }, 'vault-relative'],
    [{ version: 1, path: 'Note.txt', context: 'x' }, 'must end with .md'],
    [{ version: 1, path: '.obsidian/data.md', context: 'x' }, 'cannot target'],
    [{ version: 1, path: 'Note.md' }, 'must include content or context'],
    [
      { version: 1, path: 'Note.md', context: 'x', extra: true },
      'unknown request field',
    ],
  ])('rejects an invalid request', (request, message) => {
    expect(() => parseHandoffRequest(request)).toThrow(message);
  });

  it('enforces content and context limits', () => {
    expect(() =>
      parseHandoffRequest({
        version: 1,
        path: 'Note.md',
        content: 'x'.repeat(MAX_HANDOFF_CONTENT_CHARS + 1),
      }),
    ).toThrow('content exceeds');
    expect(() =>
      parseHandoffRequest({
        version: 1,
        path: 'Note.md',
        context: 'x'.repeat(MAX_HANDOFF_CONTEXT_CHARS + 1),
      }),
    ).toThrow('context exceeds');
  });
});
