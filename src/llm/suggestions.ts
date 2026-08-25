import type { PluginSettings } from '../types';
import { buildUserPrompt, markTarget } from '../prompts/builder';
import { renderSuggestionOutputInstructions } from '../prompts/templates';
import { parseStreamingSuggestions, parseSuggestions } from './parse';
import type { OpenAICompatibleClient } from './client';

export interface SuggestionInput {
  selectedText: string;
  before: string;
  after: string;
  context?: string;
  action?: string;
  preserveWhitespace?: boolean;
  suggestionCount?: number;
}

export async function requestSuggestions(
  client: OpenAICompatibleClient,
  settings: PluginSettings,
  input: SuggestionInput,
  onUpdate?: (suggestions: readonly string[]) => void,
): Promise<string[]> {
  const suggestionCount =
    input.suggestionCount ?? settings.defaults.suggestionCount;
  const userPrompt = buildUserPrompt({
    action: input.action ?? settings.prompts.alternatives,
    target: input.selectedText,
    document: markTarget(input.before, input.selectedText, input.after),
    context: input.context ?? '',
    outputInstructions: renderSuggestionOutputInstructions(
      settings.prompts.suggestionOutput,
      suggestionCount,
    ),
  });
  const messages = [
    { role: 'system' as const, content: settings.prompts.system },
    { role: 'user' as const, content: userPrompt },
  ];
  const content = onUpdate
    ? await client.completeStreaming(messages, (partialContent) => {
        const suggestions = parseStreamingSuggestions(
          partialContent,
          suggestionCount,
          input.preserveWhitespace,
        );
        if (suggestions.length > 0) onUpdate(suggestions);
      })
    : await client.complete(messages);
  return parseSuggestions(
    content,
    input.selectedText,
    suggestionCount,
    input.preserveWhitespace,
  );
}
