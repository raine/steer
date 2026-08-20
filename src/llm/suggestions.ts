import type { PluginSettings } from '../types';
import { buildUserPrompt, markTarget } from '../prompts/builder';
import { renderSuggestionOutputInstructions } from '../prompts/templates';
import { parseSuggestions } from './parse';
import type { OpenAICompatibleClient } from './client';

export interface SuggestionInput {
  selectedText: string;
  before: string;
  after: string;
  context?: string;
  action?: string;
  preserveWhitespace?: boolean;
}

export async function requestSuggestions(
  client: OpenAICompatibleClient,
  settings: PluginSettings,
  input: SuggestionInput,
): Promise<string[]> {
  const userPrompt = buildUserPrompt({
    action: input.action ?? settings.prompts.alternatives,
    target: input.selectedText,
    document: markTarget(input.before, input.selectedText, input.after),
    context: input.context ?? '',
    outputInstructions: renderSuggestionOutputInstructions(
      settings.prompts.suggestionOutput,
      settings.defaults.suggestionCount,
    ),
  });
  const content = await client.complete([
    { role: 'system', content: settings.prompts.system },
    { role: 'user', content: userPrompt },
  ]);
  return parseSuggestions(
    content,
    input.selectedText,
    settings.defaults.suggestionCount,
    input.preserveWhitespace,
  );
}
