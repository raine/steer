import type { UserAction } from '../types';

export const SUGGEST_ALTERNATIVES_ACTION = {
  id: 'builtin-suggest-alternatives',
  name: 'Suggest alternatives',
  prompt:
    'Suggest alternative phrasings that preserve the meaning and fit the surrounding prose.',
} as const;

export interface SuggestionRefinement {
  id: string;
  name: string;
  prompt: string;
}

export const SUGGESTION_REFINEMENTS: readonly SuggestionRefinement[] = [
  {
    id: 'simpler',
    name: 'Simpler',
    prompt:
      'Use simpler vocabulary and sentence structure while preserving the meaning and important details.',
  },
  {
    id: 'shorter',
    name: 'Shorter',
    prompt:
      'Make each alternative shorter while preserving the important meaning.',
  },
  {
    id: 'more-natural',
    name: 'More natural',
    prompt:
      'Make each alternative sound more natural and conversational while preserving the meaning.',
  },
  {
    id: 'something-else',
    name: 'Something else',
    prompt:
      'Offer substantially different phrases that fit naturally in the same context. Keep them broadly aligned with what the passage is trying to say, but feel free to change the nuance or framing. Make them distinct from the original and from each other.',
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
