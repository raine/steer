import type { PromptParts } from '../types';
import {
  FILL_OUTPUT_INSTRUCTIONS,
  suggestionOutputInstructions,
} from './templates';

export const TARGET_OPEN = '<writing-assistant-target>';
export const TARGET_CLOSE = '</writing-assistant-target>';

export function markTarget(
  before: string,
  target: string,
  after: string,
): string {
  return `${before}${TARGET_OPEN}${target}${TARGET_CLOSE}${after}`;
}

export function buildUserPrompt(parts: PromptParts): string {
  const outputInstructions =
    parts.output === 'suggestions'
      ? suggestionOutputInstructions(parts.suggestionCount ?? 3)
      : FILL_OUTPUT_INSTRUCTIONS;

  return [
    'ACTION',
    parts.action,
    '',
    'TARGET',
    parts.target,
    '',
    'DOCUMENT',
    parts.document,
    '',
    'CONTEXT',
    parts.context.trim() || 'None supplied',
    '',
    'OUTPUT INSTRUCTIONS',
    outputInstructions,
  ].join('\n');
}
