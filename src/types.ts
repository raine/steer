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

export interface ProviderHeader {
  name: string;
  secretId: string;
}

export interface ResolvedProviderHeader {
  name: string;
  value: string;
}

export interface LlmProvider {
  id: string;
  name: string;
  baseUrl: string;
  endpoint: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  headers: ProviderHeader[];
}

export interface ResolvedLlmProvider extends Omit<LlmProvider, 'headers'> {
  headers: ResolvedProviderHeader[];
}

export interface DocumentLlmOverride {
  providerId?: string;
  model?: string;
  reasoningEffort?: ReasoningEffort;
}

export type SuggestionRefinementId =
  | 'simpler'
  | 'shorter'
  | 'more-natural'
  | 'something-else';

export interface PromptSettings {
  system: string;
  alternatives: string;
  continuation: string;
  custom: string;
  fill: string;
  suggestionOutput: string;
  fillOutput: string;
  refinements: Record<SuggestionRefinementId, string>;
}

export interface PluginSettings {
  version: 11;
  providers: LlmProvider[];
  defaultProviderId: string;
  defaults: {
    suggestionCount: number;
  };
  ui: {
    showSelectionChip: boolean;
  };
  debug: {
    enabled: boolean;
  };
  prompts: PromptSettings;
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
  outputInstructions: string;
}
