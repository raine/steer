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

export function applyStreamingSelectionReplacement(
  session: SelectionSession,
  previousReplacement: string,
  replacement: string,
  environment: SelectionEnvironment,
): void {
  validateEnvironment(session, environment);
  const fromOffset = positionOffset(session.document, session.from);
  const toOffset = positionOffset(session.document, session.to);
  const expectedDocument =
    session.document.slice(0, fromOffset) +
    previousReplacement +
    session.document.slice(toOffset);
  if (session.editor.getValue() !== expectedDocument) staleStreamingInsertion();

  const previousEnd = session.editor.offsetToPos(
    fromOffset + previousReplacement.length,
  );
  const nextEnd = advancePosition(session.from, replacement);
  session.editor.transaction({
    changes: [{ from: session.from, to: previousEnd, text: replacement }],
    selection: { from: nextEnd },
  });
}

function validateEnvironment(
  session: SelectionSession,
  environment: SelectionEnvironment,
): void {
  if (
    environment.editor !== session.editor ||
    environment.filePath !== session.filePath ||
    (environment.requestId !== undefined &&
      environment.requestId !== session.requestId)
  )
    staleStreamingInsertion();
}

function positionOffset(document: string, position: EditorPosition): number {
  const lines = document.split('\n');
  let offset = 0;
  for (let line = 0; line < position.line; line += 1)
    offset += (lines[line]?.length ?? 0) + 1;
  return offset + position.ch;
}

function advancePosition(start: EditorPosition, text: string): EditorPosition {
  const lines = text.split('\n');
  return lines.length === 1
    ? { line: start.line, ch: start.ch + text.length }
    : {
        line: start.line + lines.length - 1,
        ch: lines.at(-1)?.length ?? 0,
      };
}

function staleStreamingInsertion(): never {
  throw new AssistantFailure({
    kind: 'stale',
    message: 'The editor changed, so streaming stopped.',
  });
}
