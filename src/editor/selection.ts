import type { Editor, EditorPosition } from 'obsidian';
import { AssistantFailure } from '../llm/errors';

export interface SelectionSession {
  requestId: number;
  filePath: string;
  editor: Editor;
  from: EditorPosition;
  to: EditorPosition;
  originalText: string;
  document: string;
  purpose?: 'continuation' | 'custom-document';
}

export interface SelectionEnvironment {
  editor: Editor | null;
  filePath: string | null;
  requestId?: number;
}

export function captureSelection(
  editor: Editor,
  filePath: string,
  requestId: number,
): SelectionSession {
  const from = { ...editor.getCursor('from') };
  const to = { ...editor.getCursor('to') };
  const originalText = editor.getRange(from, to);
  if (!originalText) {
    throw new AssistantFailure({
      kind: 'safety',
      message: 'Select text before running this command.',
    });
  }
  return {
    requestId,
    filePath,
    editor,
    from,
    to,
    originalText,
    document: editor.getValue(),
  };
}

export function captureCursor(
  editor: Editor,
  filePath: string,
  requestId: number,
): SelectionSession {
  const cursor = { ...editor.getCursor() };
  return {
    requestId,
    filePath,
    editor,
    from: cursor,
    to: cursor,
    originalText: '',
    document: editor.getValue(),
    purpose: 'continuation',
  };
}

export function validateSelection(
  session: SelectionSession,
  environment: SelectionEnvironment,
): void {
  if (
    environment.editor !== session.editor ||
    environment.filePath !== session.filePath ||
    (environment.requestId !== undefined &&
      environment.requestId !== session.requestId)
  ) {
    throw new AssistantFailure({
      kind: 'stale',
      message: 'The selected text changed, so nothing was replaced.',
    });
  }
  if (
    session.editor.getValue() !== session.document ||
    session.editor.getRange(session.from, session.to) !== session.originalText
  ) {
    throw new AssistantFailure({
      kind: 'stale',
      message: 'The selected text changed, so nothing was replaced.',
    });
  }
}

export function applySelectionReplacement(
  session: SelectionSession,
  replacement: string,
  environment: SelectionEnvironment,
): void {
  validateSelection(session, environment);
  session.editor.transaction({
    changes: [{ from: session.from, to: session.to, text: replacement }],
  });
}
