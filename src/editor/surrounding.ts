import type { Editor } from 'obsidian';
import type { SelectionSession } from './selection';

export interface SelectionSurrounding {
  before: string;
  after: string;
}

export function splitSelectionSurrounding(
  document: string,
  fromOffset: number,
  toOffset: number,
): SelectionSurrounding {
  return {
    before: document.slice(0, fromOffset),
    after: document.slice(toOffset),
  };
}

export function getSelectionSurrounding(
  editor: Editor,
  session: SelectionSession,
): SelectionSurrounding {
  return splitSelectionSurrounding(
    editor.getValue(),
    editor.posToOffset(session.from),
    editor.posToOffset(session.to),
  );
}
