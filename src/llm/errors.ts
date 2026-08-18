export type AssistantError =
  | { kind: 'config'; message: string }
  | { kind: 'network'; message: string }
  | { kind: 'timeout'; message: string }
  | { kind: 'http'; status: number; message: string }
  | { kind: 'parse'; message: string }
  | { kind: 'empty'; message: string }
  | { kind: 'stale'; message: string }
  | { kind: 'safety'; message: string };

export class AssistantFailure extends Error {
  constructor(public readonly detail: AssistantError) {
    super(detail.message);
    this.name = 'AssistantFailure';
  }
}

export function messageForHttpStatus(status: number): string {
  if (status === 401 || status === 403)
    return 'The endpoint rejected the API key.';
  if (status === 404) return 'Check the endpoint path and model name.';
  return `The endpoint returned HTTP ${status}.`;
}

export function toAssistantError(error: unknown): AssistantError {
  if (error instanceof AssistantFailure) return error.detail;
  if (error instanceof Error && error.name === 'TimeoutError') {
    return { kind: 'timeout', message: 'The model took too long to respond.' };
  }
  return {
    kind: 'network',
    message: 'Could not reach the configured endpoint. Is the server running?',
  };
}
