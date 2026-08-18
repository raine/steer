import type { PluginSettings } from '../types';
import type { ParsedBlank } from '../editor/blanks';
import { MAX_FILL_LENGTH } from '../editor/blanks';
import { buildUserPrompt } from '../prompts/builder';
import { PROMPT_SYSTEM_MESSAGE } from '../prompts/templates';
import type { OpenAICompatibleClient } from './client';
import { AssistantFailure } from './errors';

function parseJsonObject(content: string): unknown {
  try {
    return JSON.parse(content.trim()) as unknown;
  } catch {
    throw new AssistantFailure({
      kind: 'parse',
      message: 'The model did not return valid fill JSON.',
    });
  }
}

export function parseFills(
  content: string,
  blanks: readonly Pick<ParsedBlank, 'id'>[],
): Record<string, string> {
  const parsed = parseJsonObject(content);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return invalidFills();
  const fills = (parsed as { fills?: unknown }).fills;
  if (typeof fills !== 'object' || fills === null || Array.isArray(fills))
    return invalidFills();
  const record = fills as Record<string, unknown>;
  const expected = blanks.map((blank) => blank.id);
  const keys = Object.keys(record);
  if (
    keys.length !== expected.length ||
    keys.some((key) => !expected.includes(key))
  )
    return invalidFills();
  const result: Record<string, string> = {};
  for (const id of expected) {
    const value = record[id];
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > MAX_FILL_LENGTH ||
      value.includes('{{fill') ||
      value.includes('___')
    )
      return invalidFills();
    result[id] = value;
  }
  return result;
}

function invalidFills(): never {
  throw new AssistantFailure({
    kind: 'safety',
    message:
      'The model returned incomplete or unsafe fills. Nothing was changed.',
  });
}

export async function requestFills(
  client: OpenAICompatibleClient,
  settings: PluginSettings,
  document: string,
  blanks: readonly ParsedBlank[],
  context: string,
): Promise<Record<string, string>> {
  const manifest = blanks
    .map(
      (blank) =>
        `${blank.id}: ${blank.label || 'Infer the missing text from its surroundings'}`,
    )
    .join('\n');
  const prompt = buildUserPrompt({
    action: 'Fill each named blank while preserving the surrounding scaffold.',
    target: manifest,
    document,
    context,
    output: 'fills',
  });
  const content = await client.complete([
    { role: 'system', content: PROMPT_SYSTEM_MESSAGE },
    { role: 'user', content: prompt },
  ]);
  return parseFills(content, blanks);
}
