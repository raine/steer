import { requestUrl } from 'obsidian';
import type { LlmTransport } from './client';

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
