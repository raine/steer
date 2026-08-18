import { describe, expect, it } from 'vitest';
import { validateAndJoinEndpoint } from '../src/llm/endpoint';

describe('validateAndJoinEndpoint', () => {
  it('joins paths without duplicate separators', () => {
    expect(
      validateAndJoinEndpoint(
        'http://localhost:1234/api/',
        '/v1/chat/completions',
      ),
    ).toEqual({
      valid: true,
      url: 'http://localhost:1234/api/v1/chat/completions',
    });
  });

  it.each([
    ['file:///tmp/socket', '/v1/chat/completions'],
    ['http://localhost', 'v1/chat/completions'],
    ['http://user:pass@localhost', '/v1/chat/completions'],
    ['http://localhost?x=1', '/v1/chat/completions'],
    ['http://localhost', '/v1/chat/completions?x=1'],
  ])('rejects unsafe configuration', (baseUrl, endpoint) => {
    expect(validateAndJoinEndpoint(baseUrl, endpoint).valid).toBe(false);
  });
});
