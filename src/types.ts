import type { LoadedConversation } from './context/conversation';

export interface UserAction {
  id: string;
  name: string;
  prompt: string;
}

export type ReasoningEffort =
  | ''
  | 'none'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

export interface PluginSettings {
  version: 4;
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
}

export interface PromptParts {
  action: string;
  target: string;
  document: string;
  context: string;
  output: 'suggestions' | 'fills';
  suggestionCount?: number;
}
