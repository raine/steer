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
): Promise<string[]> {
  const surrounding = getSelectionSurrounding(session.editor, session);
  const suggestions = await requestSuggestions(client, settings, {
    selectedText: '',
    ...surrounding,
    context,
    action: settings.prompts.continuation,
  });
  const previous = surrounding.before.at(-1) ?? '';
  return suggestions.map((suggestion) =>
    needsLeadingSpace(previous, suggestion) ? ` ${suggestion}` : suggestion,
  );
}

export function needsLeadingSpace(
  previous: string,
  continuation: string,
): boolean {
  return /[\p{L}\p{N}]/u.test(previous) && /^[\p{L}\p{N}]/u.test(continuation);
}
