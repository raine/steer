import type { SelectionSession } from '../editor/selection';
import { getSelectionSurrounding } from '../editor/surrounding';
import type { PluginSettings } from '../types';
import type { OpenAICompatibleClient } from './client';
import { requestSuggestions } from './suggestions';

export async function requestContinuations(
  client: OpenAICompatibleClient,
  settings: PluginSettings,
  session: SelectionSession,
  context?: string,
  onUpdate?: (suggestions: readonly string[]) => void,
  suggestionCount?: number,
): Promise<string[]> {
  const surrounding = getSelectionSurrounding(session.editor, session);
  const previous = surrounding.before.at(-1) ?? '';
  const normalize = (suggestions: readonly string[]): string[] =>
    suggestions.map((suggestion) =>
      needsLeadingSpace(previous, suggestion) ? ` ${suggestion}` : suggestion,
    );
  const suggestions = await requestSuggestions(
    client,
    settings,
    {
      selectedText: '',
      ...surrounding,
      context,
      action: settings.prompts.continuation,
      suggestionCount,
    },
    onUpdate ? (partial) => onUpdate(normalize(partial)) : undefined,
  );
  return normalize(suggestions);
}

export function needsLeadingSpace(
  previous: string,
  continuation: string,
): boolean {
  return /[\p{L}\p{N}]/u.test(previous) && /^[\p{L}\p{N}]/u.test(continuation);
}
