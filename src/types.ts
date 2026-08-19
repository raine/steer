import type { LoadedConversation } from './context/conversation';

export interface UserAction {
  id: string;
  name: string;
  prompt: string;
}

export const REASONING_EFFORT_OPTIONS = [
  ['', 'Endpoint default'],
  ['none', 'None'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['xhigh', 'Extra high'],
  ['max', 'Maximum'],
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORT_OPTIONS)[number][0];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return (
    typeof value === 'string' &&
    REASONING_EFFORT_OPTIONS.some(([option]) => option === value)
  );
}

export interface DocumentLlmOverride {
  model?: string;
  reasoningEffort?: ReasoningEffort;
}

export interface PluginSettings {
  version: 5;
  llm: {
    baseUrl: string;
    endpoint: string;
    model: string;
    apiKey: string;
    reasoningEffort: ReasoningEffort;
  };
  defaults: {
    suggestionCount: number;
  };
  ui: {
    showSelectionChip: boolean;
  };
  actions: UserAction[];
  documentContexts: Record<string, string>;
  conversationContexts: Record<string, LoadedConversation>;
  documentLlmOverrides: Record<string, DocumentLlmOverride>;
}

export interface PromptParts {
  action: string;
  target: string;
  document: string;
  context: string;
  output: 'suggestions' | 'fills';
  suggestionCount?: number;
}
