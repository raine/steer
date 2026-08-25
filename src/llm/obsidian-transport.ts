import { Platform, requestUrl } from 'obsidian';
import type { LlmStreamingTransport, LlmTransport } from './client';

declare const require: ((id: string) => unknown) | undefined;

interface NodeResponse {
  statusCode?: number;
  setEncoding(encoding: 'utf8'): void;
  on(event: 'data', listener: (chunk: string) => void): void;
  on(event: 'end', listener: () => void): void;
}

interface NodeRequest {
  on(event: 'error', listener: (error: Error) => void): void;
  end(body: string): void;
}

interface NodeHttp {
  request(
    url: URL,
    options: {
      method: string;
      headers: Readonly<Record<string, string>>;
    },
    listener: (response: NodeResponse) => void,
  ): NodeRequest;
}

export const obsidianTransport: LlmTransport = async (request) => {
  const response = await requestUrl({
    url: request.url,
    method: request.method,
    headers: request.headers,
    body: request.body,
    throw: false,
  });
  return { status: response.status, body: response.text };
};

export const obsidianStreamingTransport: LlmStreamingTransport = (
  request,
  onChunk,
) => {
  const transport = desktopHttp(request.url);
  if (!transport)
    return obsidianTransport(request).then((response) => {
      onChunk(response.body);
      return response;
    });

  return new Promise((resolve, reject) => {
    const responseBody: string[] = [];
    const outgoing = transport.request(
      new URL(request.url),
      { method: request.method, headers: request.headers },
      (response) => {
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          responseBody.push(chunk);
          onChunk(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            body: responseBody.join(''),
          }),
        );
      },
    );
    outgoing.on('error', reject);
    outgoing.end(request.body);
  });
};

function desktopHttp(url: string): NodeHttp | undefined {
  if (!Platform.isDesktopApp || typeof require !== 'function') return undefined;
  return require(
    new URL(url).protocol === 'https:' ? 'node:https' : 'node:http',
  ) as NodeHttp;
}
