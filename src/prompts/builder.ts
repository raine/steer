import type { PromptParts } from '../types';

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
    parts.outputInstructions,
  ].join('\n');
}
