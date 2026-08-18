import type { Editor } from 'obsidian';
import type { SelectionSession } from './selection';
import { truncateAroundTarget } from '../prompts/truncate';

export function getSelectionSurrounding(
  editor: Editor,
  session: SelectionSession,
  characterLimit: number,
): { before: string; after: string } {
  const document = editor.getValue();
  const fromOffset = editor.posToOffset(session.from);
  const toOffset = editor.posToOffset(session.to);
  return truncateAroundTarget(
    document.slice(0, fromOffset),
    document.slice(toOffset),
    characterLimit,
  );
}
