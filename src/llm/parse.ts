import { AssistantFailure } from './errors';

function stripJsonFence(value: string): string {
  const match = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(value);
  return match?.[1] ?? value.trim();
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(stripJsonFence(value)) as unknown;
  } catch {
    return undefined;
  }
}

function listFallback(value: string): string[] | undefined {
  const nonempty = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (nonempty.length === 0) return undefined;
  const items = nonempty.map((line) =>
    /^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/.exec(line)?.[1]?.trim(),
  );
  return items.every(
    (item): item is string => typeof item === 'string' && item.length > 0,
  )
    ? items
    : undefined;
}

function copyUnknownArray(value: unknown): unknown[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const copied: unknown[] = [];
  for (const item of value as unknown[]) copied.push(item);
  return copied;
}

function suggestionCandidates(content: string): unknown[] | undefined {
  const parsed = parseJson(content);
  const rawArray = copyUnknownArray(parsed);
  if (rawArray) return rawArray;
  if (typeof parsed === 'object' && parsed !== null) {
    const suggestions = copyUnknownArray(
      (parsed as { suggestions?: unknown }).suggestions,
    );
    if (suggestions) return suggestions;
  }
  return listFallback(content);
}

interface StreamingJsonString {
  value: string;
  end: number;
  complete: boolean;
}

function streamingJsonString(
  content: string,
  start: number,
): StreamingJsonString | undefined {
  if (content[start] !== '"') return undefined;
  let value = '';
  for (let index = start + 1; index < content.length; index += 1) {
    const character = content[index];
    if (character === '"') return { value, end: index + 1, complete: true };
    if (character !== '\\') {
      value += character;
      continue;
    }
    const escape = content[index + 1];
    if (escape === undefined)
      return { value, end: content.length, complete: false };
    const escapes: Readonly<Record<string, string>> = {
      '"': '"',
      '\\': '\\',
      '/': '/',
      b: '\b',
      f: '\f',
      n: '\n',
      r: '\r',
      t: '\t',
    };
    if (escape in escapes) {
      value += escapes[escape];
      index += 1;
      continue;
    }
    if (escape === 'u') {
      const digits = content.slice(index + 2, index + 6);
      if (digits.length < 4)
        return { value, end: content.length, complete: false };
      if (!/^[\da-f]{4}$/i.test(digits)) return undefined;
      value += String.fromCharCode(Number.parseInt(digits, 16));
      index += 5;
      continue;
    }
    return undefined;
  }
  return { value, end: content.length, complete: false };
}

export function parseStreamingSuggestions(
  content: string,
  limit: number,
  preserveWhitespace = false,
): string[] {
  const key = /"suggestions"\s*:\s*\[/g.exec(content);
  if (!key) return [];
  const suggestions: string[] = [];
  let cursor = key.index + key[0].length;
  while (suggestions.length < limit) {
    while (/\s|,/.test(content[cursor] ?? '')) cursor += 1;
    if (content[cursor] !== '"') break;
    const parsed = streamingJsonString(content, cursor);
    if (!parsed) break;
    const value = preserveWhitespace
      ? parsed.value
      : parsed.complete
        ? parsed.value.trim()
        : parsed.value.trimStart();
    if (value.trim()) suggestions.push(value);
    if (!parsed.complete) break;
    cursor = parsed.end;
  }
  return suggestions;
}

export function parseSuggestions(
  content: string,
  original: string,
  limit: number,
  preserveWhitespace = false,
): string[] {
  const candidates = suggestionCandidates(content);
  if (!candidates) {
    throw new AssistantFailure({
      kind: 'parse',
      message: 'The model did not return usable suggestions.',
    });
  }

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const value = preserveWhitespace ? candidate : candidate.trim();
    if (!value.trim() || value === original || seen.has(value)) continue;
    seen.add(value);
    normalized.push(value);
    if (normalized.length >= limit) break;
  }

  if (normalized.length === 0) {
    throw new AssistantFailure({
      kind: 'empty',
      message: 'The model returned no usable suggestions.',
    });
  }
  return normalized;
}
