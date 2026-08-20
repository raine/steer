import type { Editor } from 'obsidian';
import type { SelectionSession } from './selection';

const FRONTMATTER = /^---[\t ]*\r?\n[\s\S]*?\r?\n---[\t ]*(?:\r?\n|$)/;

export function bodyStartOffset(document: string): number {
  return FRONTMATTER.exec(document)?.[0].length ?? 0;
}

export function captureDocumentBody(
  editor: Editor,
  filePath: string,
  requestId: number,
): SelectionSession {
  const document = editor.getValue();
  const fromOffset = bodyStartOffset(document);
  return {
    requestId,
    filePath,
    editor,
    from: editor.offsetToPos(fromOffset),
    to: editor.offsetToPos(document.length),
    originalText: document.slice(fromOffset),
    document,
    purpose: 'custom-document',
  };
}
