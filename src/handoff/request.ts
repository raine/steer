export const HANDOFF_REQUEST_VERSION = 1 as const;
export const MAX_HANDOFF_REQUEST_BYTES = 2_000_000;
export const MAX_HANDOFF_CONTENT_CHARS = 1_000_000;
export const MAX_HANDOFF_CONTEXT_CHARS = 500_000;

export interface HandoffRequest {
  version: typeof HANDOFF_REQUEST_VERSION;
  path: string;
  content?: string;
  context?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeNotePath(value: string): string {
  const path = value.trim().replaceAll('\\', '/');
  const segments = path.split('/');
  if (
    !path ||
    path.startsWith('/') ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  )
    throw new Error('path must be a vault-relative path without traversal');
  if (!path.toLowerCase().endsWith('.md'))
    throw new Error('path must end with .md');
  if (segments[0]?.toLowerCase() === '.obsidian')
    throw new Error('path cannot target the Obsidian configuration folder');
  return segments.join('/');
}

function optionalText(
  value: unknown,
  name: string,
  maxChars: number,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`${name} must be a string`);
  if (value.length > maxChars)
    throw new Error(`${name} exceeds ${maxChars.toLocaleString()} characters`);
  return value;
}

export function parseHandoffRequest(value: unknown): HandoffRequest {
  if (!isRecord(value)) throw new Error('request must be a JSON object');
  const allowed = new Set(['version', 'path', 'content', 'context']);
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length > 0)
    throw new Error(`unknown request field: ${unknown[0]}`);
  if (value.version !== HANDOFF_REQUEST_VERSION)
    throw new Error(`version must be ${HANDOFF_REQUEST_VERSION}`);
  if (typeof value.path !== 'string') throw new Error('path must be a string');

  const content = optionalText(
    value.content,
    'content',
    MAX_HANDOFF_CONTENT_CHARS,
  );
  const context = optionalText(
    value.context,
    'context',
    MAX_HANDOFF_CONTEXT_CHARS,
  );
  if (content === undefined && context === undefined)
    throw new Error('request must include content or context');

  return {
    version: HANDOFF_REQUEST_VERSION,
    path: normalizeNotePath(value.path),
    ...(content === undefined ? {} : { content }),
    ...(context === undefined ? {} : { context }),
  };
}
