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
  ) {}

  async complete(messages: readonly ChatMessage[]): Promise<string> {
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
        message: 'Choose a model in Writing Assistant settings.',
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
          message: `Enter a value for the ${name} header in Writing Assistant settings.`,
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
    } = { model: this.settings.model.trim(), messages };
    if (this.settings.reasoningEffort)
      requestBody.reasoning_effort = this.settings.reasoningEffort;

    const startedAt = Date.now();
    const started = performance.now();
    try {
      const response = await Promise.race([
        this.transport({
          url: endpoint.url,
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody),
        }),
        timeoutPromise,
      ]);
      if (response.status < 200 || response.status >= 300) {
        throw new AssistantFailure({
          kind: 'http',
          status: response.status,
          message: messageForHttpStatus(response.status),
        });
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
      this.recordDebug({
        startedAt,
        durationMs: performance.now() - started,
        provider: this.settings.name,
        model: this.settings.model,
        messages,
        response: content,
      });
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
      });
      throw new AssistantFailure(detail);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  private recordDebug(result: LlmDebugResult): void {
    try {
      this.debug?.(result);
    } catch {
      // Debug logging cannot affect assistant requests.
    }
  }
}
