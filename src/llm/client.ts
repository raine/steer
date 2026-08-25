import type { LlmDebugResult } from '../debug/log-store';
import type { ResolvedLlmProvider } from '../types';
import {
  AssistantFailure,
  messageForHttpStatus,
  toAssistantError,
} from './errors';
import { validateAndJoinEndpoint } from './endpoint';
import { extractOpenAIContent } from './openai-compatible';

export interface TransportRequest {
  url: string;
  method: 'POST';
  headers: Record<string, string>;
  body: string;
}

export interface TransportResponse {
  status: number;
  body: string;
}

export type LlmTransport = (
  request: TransportRequest,
) => Promise<TransportResponse>;

export type LlmStreamingTransport = (
  request: TransportRequest,
  onChunk: (chunk: string) => void,
) => Promise<TransportResponse>;

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export class OpenAICompatibleClient {
  constructor(
    private readonly settings: ResolvedLlmProvider,
    private readonly transport: LlmTransport,
    private readonly timeoutMs = 30_000,
    private readonly debug?: (result: LlmDebugResult) => void,
    private readonly streamingTransport?: LlmStreamingTransport,
  ) {}

  complete(messages: readonly ChatMessage[]): Promise<string> {
    return this.performCompletion(messages);
  }

  completeStreaming(
    messages: readonly ChatMessage[],
    onContent: (content: string) => void,
  ): Promise<string> {
    if (!this.streamingTransport)
      return this.complete(messages).then((content) => {
        onContent(content);
        return content;
      });
    return this.performCompletion(messages, onContent);
  }

  private async performCompletion(
    messages: readonly ChatMessage[],
    onContent?: (content: string) => void,
  ): Promise<string> {
    const endpoint = validateAndJoinEndpoint(
      this.settings.baseUrl,
      this.settings.endpoint,
    );
    if (!endpoint.valid) {
      throw new AssistantFailure({ kind: 'config', message: endpoint.message });
    }
    if (!this.settings.model.trim()) {
      throw new AssistantFailure({
        kind: 'config',
        message: 'Choose a model in Steer settings.',
      });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    for (const header of this.settings.headers) {
      const name = header.name.trim();
      if (!name || name.toLowerCase() === 'content-type') continue;
      if (!header.value)
        throw new AssistantFailure({
          kind: 'config',
          message: `Enter a value for the ${name} header in Steer settings.`,
        });
      headers[name] = header.value;
    }

    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        const error = new Error('Request timed out');
        error.name = 'TimeoutError';
        reject(error);
      }, this.timeoutMs);
    });

    const requestBody: {
      model: string;
      messages: readonly ChatMessage[];
      reasoning_effort?: string;
      stream?: true;
    } = { model: this.settings.model.trim(), messages };
    if (this.settings.reasoningEffort)
      requestBody.reasoning_effort = this.settings.reasoningEffort;
    if (onContent) requestBody.stream = true;

    const startedAt = Date.now();
    const started = performance.now();
    const stream = onContent
      ? ({ chunks: 0, contentUpdates: 0 } as {
          chunks: number;
          contentUpdates: number;
          firstContentMs?: number;
          lastContentMs?: number;
        })
      : undefined;
    let acceptingChunks = true;
    try {
      let streamedContent = '';
      let pending = '';
      const consumeLine = (rawLine: string): void => {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if (!line.startsWith('data:')) return;
        const data = line.slice(5).trimStart();
        if (!data || data === '[DONE]') return;
        let event: unknown;
        try {
          event = JSON.parse(data) as unknown;
        } catch {
          return;
        }
        const delta = streamingDelta(event);
        if (!delta) return;
        streamedContent += delta;
        if (stream) {
          const elapsed = performance.now() - started;
          stream.contentUpdates += 1;
          stream.firstContentMs ??= elapsed;
          stream.lastContentMs = elapsed;
        }
        onContent?.(streamedContent);
      };
      const consumeChunk = (chunk: string): void => {
        if (!acceptingChunks) return;
        if (stream) stream.chunks += 1;
        pending += chunk;
        let newline = pending.indexOf('\n');
        while (newline >= 0) {
          consumeLine(pending.slice(0, newline));
          pending = pending.slice(newline + 1);
          newline = pending.indexOf('\n');
        }
      };
      const request = {
        url: endpoint.url,
        method: 'POST' as const,
        headers,
        body: JSON.stringify(requestBody),
      };
      const response = await Promise.race([
        onContent && this.streamingTransport
          ? this.streamingTransport(request, consumeChunk)
          : this.transport(request),
        timeoutPromise,
      ]);
      if (response.status < 200 || response.status >= 300) {
        throw new AssistantFailure({
          kind: 'http',
          status: response.status,
          message: messageForHttpStatus(response.status),
        });
      }

      if (onContent) {
        consumeLine(pending);
        if (streamedContent) {
          this.recordSuccess(
            startedAt,
            started,
            messages,
            streamedContent,
            stream,
          );
          return streamedContent;
        }
      }

      let body: unknown;
      try {
        body = JSON.parse(response.body) as unknown;
      } catch {
        throw new AssistantFailure({
          kind: 'parse',
          message: 'The endpoint returned invalid JSON.',
        });
      }
      const content = extractOpenAIContent(body);
      if (onContent && stream) {
        const elapsed = performance.now() - started;
        stream.contentUpdates += 1;
        stream.firstContentMs ??= elapsed;
        stream.lastContentMs = elapsed;
        onContent(content);
      }
      this.recordSuccess(startedAt, started, messages, content, stream);
      return content;
    } catch (error) {
      const detail = toAssistantError(error);
      this.recordDebug({
        startedAt,
        durationMs: performance.now() - started,
        provider: this.settings.name,
        model: this.settings.model,
        messages,
        error: detail.message,
        stream,
      });
      throw new AssistantFailure(detail);
    } finally {
      acceptingChunks = false;
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  private recordSuccess(
    startedAt: number,
    started: number,
    messages: readonly ChatMessage[],
    content: string,
    stream?: LlmDebugResult['stream'],
  ): void {
    this.recordDebug({
      startedAt,
      durationMs: performance.now() - started,
      provider: this.settings.name,
      model: this.settings.model,
      messages,
      response: content,
      stream,
    });
  }

  private recordDebug(result: LlmDebugResult): void {
    try {
      this.debug?.(result);
    } catch {
      // Debug logging cannot affect assistant requests.
    }
  }
}

function streamingDelta(event: unknown): string {
  if (typeof event !== 'object' || event === null) return '';
  const choices = (event as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return '';
  const first = choices[0] as { delta?: { content?: unknown } } | undefined;
  return typeof first?.delta?.content === 'string' ? first.delta.content : '';
}
