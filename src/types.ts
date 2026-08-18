import type { LoadedConversation } from './context/conversation';

export interface UserAction {
  id: string;
  name: string;
  prompt: string;
}

export interface PluginSettings {
  version: 2;
  llm: {
    baseUrl: string;
    endpoint: string;
    model: string;
    apiKey: string;
  };
  defaults: {
    suggestionCount: number;
    surroundingChars: number;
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
