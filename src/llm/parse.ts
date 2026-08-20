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
