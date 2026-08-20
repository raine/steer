import { DEFAULT_PROMPTS } from '../prompts/templates';
import type { SuggestionRefinementId, UserAction } from '../types';

export const CUSTOM_ACTION_ID = 'builtin-custom';

export const SUGGEST_ALTERNATIVES_ACTION = {
  id: 'builtin-suggest-alternatives',
  name: 'Suggest alternatives',
  prompt: DEFAULT_PROMPTS.alternatives,
} as const;

export interface SuggestionRefinement {
  id: SuggestionRefinementId;
  name: string;
  prompt: string;
}

export const SUGGESTION_REFINEMENTS: readonly SuggestionRefinement[] = [
  {
    id: 'simpler',
    name: 'Simpler',
    prompt: DEFAULT_PROMPTS.refinements.simpler,
  },
  {
    id: 'shorter',
    name: 'Shorter',
    prompt: DEFAULT_PROMPTS.refinements.shorter,
  },
  {
    id: 'more-natural',
    name: 'More natural',
    prompt: DEFAULT_PROMPTS.refinements['more-natural'],
  },
  {
    id: 'something-else',
    name: 'Something else',
    prompt: DEFAULT_PROMPTS.refinements['something-else'],
  },
];

export const STARTER_ACTIONS: readonly UserAction[] = [
  {
    id: 'starter-humanize',
    name: 'Humanize',
    prompt:
      'Make the text sound natural, direct, and human without changing its meaning.',
  },
  {
    id: 'starter-shorten',
    name: 'Shorten',
    prompt:
      'Make the text more concise while preserving its important meaning.',
  },
  {
    id: 'starter-make-clearer',
    name: 'Make clearer',
    prompt:
      'Improve clarity and readability without adding unsupported claims.',
  },
];
