import { SUGGEST_ALTERNATIVES_ACTION } from './builtins';
import type { UserAction } from '../types';

export function listActions(
  actions: readonly UserAction[],
): readonly UserAction[] {
  return [
    { ...SUGGEST_ALTERNATIVES_ACTION },
    ...actions.map((action) => ({ ...action })),
  ];
}
