import { SUGGEST_ALTERNATIVES_ACTION } from './builtins';
import type { UserAction } from '../types';

export function listActions(
  actions: readonly UserAction[],
): readonly UserAction[] {
  return [
    { ...SUGGEST_ALTERNATIVES_ACTION },
    ...actions
      .filter(
        (action) =>
          Boolean(action.name.trim()) && Boolean(action.prompt.trim()),
      )
      .map((action) => ({
        ...action,
        name: action.name.trim(),
        prompt: action.prompt.trim(),
      })),
  ];
}
