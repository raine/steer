import { describe, expect, it, vi } from 'vitest';
import type { Editor } from 'obsidian';
import {
  applySelectionReplacement,
  applyStreamingSelectionReplacement,
  captureCursor,
  captureSelection,
} from '../src/editor/selection';
import { splitSelectionSurrounding } from '../src/editor/surrounding';

function editorWithSelection(text = 'selected') {
  let current = text;
  const transaction = vi.fn((spec: { changes: { text: string }[] }) => {
    current = spec.changes[0]?.text ?? current;
  });
  const editor = {
    getCursor: (which: string) =>
      which === 'from' ? { line: 0, ch: 0 } : { line: 0, ch: text.length },
    getRange: () => current,
    getValue: () => current,
    transaction,
  } as unknown as Editor;
  return {
    editor,
    transaction,
    setCurrent: (value: string) => {
      current = value;
    },
  };
}

describe('selection context', () => {
  it('includes the complete document around the selected range', () => {
    expect(splitSelectionSurrounding('before TARGET after', 7, 13)).toEqual({
      before: 'before ',
      after: ' after',
    });
  });
});

describe('guarded selection replacement', () => {
  it('applies exactly one transaction after validating the captured range', () => {
    const { editor, transaction } = editorWithSelection();
    const session = captureSelection(editor, 'note.md', 1);
    applySelectionReplacement(session, 'replacement', {
      editor,
      filePath: 'note.md',
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith({
      changes: [
        {
          from: { line: 0, ch: 0 },
          to: { line: 0, ch: 8 },
          text: 'replacement',
        },
      ],
    });
  });

  it('refuses edits when the text, file, or editor is stale', () => {
    const changed = editorWithSelection();
    const session = captureSelection(changed.editor, 'note.md', 1);
    changed.setCurrent('modified');
    expect(() =>
      applySelectionReplacement(session, 'replacement', {
        editor: changed.editor,
        filePath: 'note.md',
      }),
    ).toThrow('The selected text changed');
    expect(changed.transaction).not.toHaveBeenCalled();

    const fresh = editorWithSelection();
    const freshSession = captureSelection(fresh.editor, 'note.md', 2);
    expect(() =>
      applySelectionReplacement(freshSession, 'replacement', {
        editor: fresh.editor,
        filePath: 'other.md',
      }),
    ).toThrow('The selected text changed');
    expect(() =>
      applySelectionReplacement(freshSession, 'replacement', {
        editor: fresh.editor,
        filePath: 'note.md',
        requestId: 3,
      }),
    ).toThrow('The selected text changed');
    expect(fresh.transaction).not.toHaveBeenCalled();
  });

  it('captures an empty range at the cursor for sentence continuation', () => {
    const transaction = vi.fn();
    const editor = {
      getCursor: () => ({ line: 2, ch: 7 }),
      getRange: () => '',
      getValue: () => 'A complete document',
      transaction,
    } as unknown as Editor;
    const session = captureCursor(editor, 'note.md', 3);

    applySelectionReplacement(session, ' continues', {
      editor,
      filePath: 'note.md',
      requestId: 3,
    });

    expect(session.purpose).toBe('continuation');
    expect(transaction).toHaveBeenCalledWith({
      changes: [
        {
          from: { line: 2, ch: 7 },
          to: { line: 2, ch: 7 },
          text: ' continues',
        },
      ],
    });
  });

  it('streams a growing replacement into the captured cursor range', () => {
    let document = 'Write here.';
    const transaction = vi.fn(
      (spec: {
        changes: { from: { ch: number }; to: { ch: number }; text: string }[];
      }) => {
        const change = spec.changes[0]!;
        document =
          document.slice(0, change.from.ch) +
          change.text +
          document.slice(change.to.ch);
      },
    );
    const editor = {
      getCursor: () => ({ line: 0, ch: 5 }),
      getRange: () => '',
      getValue: () => document,
      offsetToPos: (offset: number) => ({ line: 0, ch: offset }),
      transaction,
    } as unknown as Editor;
    const session = captureCursor(editor, 'note.md', 4);
    const environment = {
      editor,
      filePath: 'note.md',
      requestId: 4,
    };

    applyStreamingSelectionReplacement(session, '', ' on', environment);
    applyStreamingSelectionReplacement(session, ' on', ' onward', environment);

    expect(document).toBe('Write onward here.');
    expect(transaction).toHaveBeenLastCalledWith({
      changes: [
        {
          from: { line: 0, ch: 5 },
          to: { line: 0, ch: 8 },
          text: ' onward',
        },
      ],
      selection: { from: { line: 0, ch: 12 } },
    });
  });

  it('stops a streaming replacement when the document changes', () => {
    const { editor, setCurrent, transaction } = editorWithSelection('text');
    const session = captureCursor(editor, 'note.md', 5);
    setCurrent('changed');

    expect(() =>
      applyStreamingSelectionReplacement(session, '', 'more', {
        editor,
        filePath: 'note.md',
        requestId: 5,
      }),
    ).toThrow('streaming stopped');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('requires a non-empty selection', () => {
    const { editor } = editorWithSelection('');
    expect(() => captureSelection(editor, 'note.md', 1)).toThrow('Select text');
  });
});
