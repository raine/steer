import type { UserAction } from '../types';

export const SUGGEST_ALTERNATIVES_ACTION = {
  id: 'builtin-suggest-alternatives',
  name: 'Suggest alternatives',
  prompt:
    'Suggest alternative phrasings that preserve the meaning and fit the surrounding prose.',
} as const;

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
