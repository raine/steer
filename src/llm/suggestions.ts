import type { PluginSettings } from '../types';
import { SUGGEST_ALTERNATIVES_ACTION } from '../actions/builtins';
import { buildUserPrompt, markTarget } from '../prompts/builder';
import { PROMPT_SYSTEM_MESSAGE } from '../prompts/templates';
import { parseSuggestions } from './parse';
import type { OpenAICompatibleClient } from './client';

export interface SuggestionInput {
  selectedText: string;
  before: string;
  after: string;
  context?: string;
  action?: string;
}

export async function requestSuggestions(
  client: OpenAICompatibleClient,
  settings: PluginSettings,
  input: SuggestionInput,
): Promise<string[]> {
  const userPrompt = buildUserPrompt({
    action: input.action ?? SUGGEST_ALTERNATIVES_ACTION.prompt,
    target: input.selectedText,
    document: markTarget(input.before, input.selectedText, input.after),
    context: input.context ?? '',
    output: 'suggestions',
    suggestionCount: settings.defaults.suggestionCount,
  });
  const content = await client.complete([
    { role: 'system', content: PROMPT_SYSTEM_MESSAGE },
    { role: 'user', content: userPrompt },
  ]);
  return parseSuggestions(
    content,
    input.selectedText,
    settings.defaults.suggestionCount,
  );
}
