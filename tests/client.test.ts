import { describe, expect, it, vi } from 'vitest';
import type { LlmDebugResult } from '../src/debug/log-store';
import {
  OpenAICompatibleClient,
  type LlmStreamingTransport,
  type LlmTransport,
} from '../src/llm/client';
import { AssistantFailure } from '../src/llm/errors';

const settings = {
  id: 'test',
  name: 'Test',
  baseUrl: 'http://localhost:1234',
  endpoint: '/v1/chat/completions',
  model: 'test-model',
  reasoningEffort: 'high' as const,
  headers: [{ name: 'X-API-Key', value: 'secret' }],
};
const messages = [{ role: 'user' as const, content: 'fixed test' }];

describe('OpenAICompatibleClient', () => {
  it('sends a compatible request and extracts content', async () => {
    const transport = vi.fn<LlmTransport>().mockResolvedValue({
      status: 200,
      body: JSON.stringify({
        choices: [{ message: { content: '{"suggestions":["one"]}' } }],
      }),
    });
    await expect(
      new OpenAICompatibleClient(settings, transport).complete(messages),
    ).resolves.toBe('{"suggestions":["one"]}');
    const request = transport.mock.calls[0]?.[0];
    expect(request?.url).toBe('http://localhost:1234/v1/chat/completions');
    expect(request?.headers['X-API-Key']).toBe('secret');
    expect(request?.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(request?.body ?? '')).toEqual({
      model: 'test-model',
      messages,
      reasoning_effort: 'high',
    });
  });

  it('streams content deltas as they arrive', async () => {
    const stream = vi.fn<LlmStreamingTransport>((request, onChunk) => {
      onChunk(
        'data: {"choices":[{"delta":{"content":"{\\"suggestions\\":[\\"one"}}]}\n\n',
      );
      onChunk(
        'data: {"choices":[{"delta":{"content":" two\\",\\"two\\"]}"}}]}\n\n',
      );
      onChunk('data: [DONE]\n\n');
      return Promise.resolve({ status: 200, body: '' });
    });
    const updates: string[] = [];
    const client = new OpenAICompatibleClient(
      settings,
      vi.fn<LlmTransport>(),
      30_000,
      undefined,
      stream,
    );

    await expect(
      client.completeStreaming(messages, (content) => updates.push(content)),
    ).resolves.toBe('{"suggestions":["one two","two"]}');
    expect(updates).toEqual([
      '{"suggestions":["one',
      '{"suggestions":["one two","two"]}',
    ]);
    expect(JSON.parse(stream.mock.calls[0]?.[0].body ?? '')).toMatchObject({
      stream: true,
    });
  });

  it('reports prompts and extracted responses to the debug observer', async () => {
    const transport = vi.fn<LlmTransport>().mockResolvedValue({
      status: 200,
      body: JSON.stringify({ choices: [{ message: { content: 'response' } }] }),
    });
    const debug = vi.fn<(result: LlmDebugResult) => void>();
    await new OpenAICompatibleClient(
      settings,
      transport,
      30_000,
      debug,
    ).complete(messages);

    const result = debug.mock.calls[0]?.[0];
    expect(result?.provider).toBe('Test');
    expect(result?.model).toBe('test-model');
    expect(result?.messages).toEqual(messages);
    expect(result?.response).toBe('response');
  });

  it('omits custom headers when none are configured', async () => {
    const transport = vi.fn<LlmTransport>().mockResolvedValue({
      status: 200,
      body: JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
    });
    await new OpenAICompatibleClient(
      { ...settings, headers: [], reasoningEffort: '' },
      transport,
    ).complete(messages);
    expect(transport.mock.calls[0]?.[0].headers).toEqual({
      'Content-Type': 'application/json',
    });
    expect(
      JSON.parse(transport.mock.calls[0]?.[0].body ?? ''),
    ).not.toHaveProperty('reasoning_effort');
  });

  it('rejects a missing header secret before transport', async () => {
    const transport = vi.fn<LlmTransport>();
    await expect(
      new OpenAICompatibleClient(
        {
          ...settings,
          headers: [{ name: 'X-API-Key', value: '' }],
        },
        transport,
      ).complete(messages),
    ).rejects.toMatchObject({
      detail: {
        kind: 'config',
        message: 'Enter a value for the X-API-Key header in Steer settings.',
      },
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'The endpoint rejected the API key.'],
    [404, 'Check the endpoint path and model name.'],
    [500, 'The endpoint returned HTTP 500.'],
  ])('maps HTTP errors', async (status, message) => {
    const transport: LlmTransport = () =>
      Promise.resolve({ status, body: 'not necessarily JSON' });
    await expect(
      new OpenAICompatibleClient(settings, transport).complete(messages),
    ).rejects.toMatchObject({
      detail: { kind: 'http', status, message },
    });
  });

  it.each([
    [{}, 'The endpoint response did not contain choices.'],
    [
      { choices: [{}] },
      'The endpoint response did not contain message content.',
    ],
  ])('rejects incomplete response shapes', async (json, message) => {
    const transport: LlmTransport = () =>
      Promise.resolve({ status: 200, body: JSON.stringify(json) });
    await expect(
      new OpenAICompatibleClient(settings, transport).complete(messages),
    ).rejects.toThrow(message);
  });

  it('classifies invalid success JSON as a parse error', async () => {
    const transport: LlmTransport = () =>
      Promise.resolve({ status: 200, body: '<html>not JSON</html>' });
    await expect(
      new OpenAICompatibleClient(settings, transport).complete(messages),
    ).rejects.toMatchObject({
      detail: { kind: 'parse', message: 'The endpoint returned invalid JSON.' },
    });
  });

  it('normalizes network failures', async () => {
    const transport: LlmTransport = () =>
      Promise.reject(new Error('private transport detail'));
    await expect(
      new OpenAICompatibleClient(settings, transport).complete(messages),
    ).rejects.toMatchObject({
      detail: { kind: 'network' },
    });
  });

  it('times out', async () => {
    vi.useFakeTimers();
    const transport: LlmTransport = () => new Promise(() => undefined);
    const result = new OpenAICompatibleClient(settings, transport, 10).complete(
      messages,
    );
    const rejection = expect(result).rejects.toMatchObject({
      detail: { kind: 'timeout' },
    });
    await vi.advanceTimersByTimeAsync(11);
    await rejection;
    vi.useRealTimers();
  });

  it('rejects missing model before transport', async () => {
    const transport = vi.fn<LlmTransport>();
    await expect(
      new OpenAICompatibleClient(
        { ...settings, model: '' },
        transport,
      ).complete(messages),
    ).rejects.toBeInstanceOf(AssistantFailure);
    expect(transport).not.toHaveBeenCalled();
  });
});
