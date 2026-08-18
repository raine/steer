import { AssistantFailure } from './errors';

interface OpenAIMessage {
  content?: unknown;
}

interface OpenAIChoice {
  message?: OpenAIMessage;
}

export function extractOpenAIContent(body: unknown): string {
  if (typeof body !== 'object' || body === null) {
    throw new AssistantFailure({
      kind: 'parse',
      message: 'The endpoint returned an invalid response.',
    });
  }
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new AssistantFailure({
      kind: 'parse',
      message: 'The endpoint response did not contain choices.',
    });
  }
  const content = (choices[0] as OpenAIChoice | undefined)?.message?.content;
  if (typeof content !== 'string') {
    throw new AssistantFailure({
      kind: 'parse',
      message: 'The endpoint response did not contain message content.',
    });
  }
  if (!content.trim()) {
    throw new AssistantFailure({
      kind: 'empty',
      message: 'The model returned an empty response.',
    });
  }
  return content;
}
