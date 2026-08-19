import { describe, expect, it, vi } from 'vitest';
import type { Editor, EditorPosition } from 'obsidian';
import { applyFills, captureBlanks, parseBlanks } from '../src/editor/blanks';
import { parseFills } from '../src/llm/fills';

function offsetPosition(document: string, offset: number): EditorPosition {
  const before = document.slice(0, offset).split('\n');
  return { line: before.length - 1, ch: before.at(-1)?.length ?? 0 };
}

function editorFor(document: string) {
  let value = document;
  const transaction = vi.fn<(spec: { changes: unknown[] }) => void>();
  const editor = {
    getValue: () => value,
    offsetToPos: (offset: number) => offsetPosition(value, offset),
    getRange: (from: EditorPosition, to: EditorPosition) => {
      const offset = (position: EditorPosition) => {
        const lines = value.split('\n');
        return (
          lines
            .slice(0, position.line)
            .reduce((sum, line) => sum + line.length + 1, 0) + position.ch
        );
      };
      return value.slice(offset(from), offset(to));
    },
    transaction,
  } as unknown as Editor;
  return {
    editor,
    transaction,
    setDocument: (next: string) => {
      value = next;
    },
  };
}

describe('parseBlanks', () => {
  it('assigns positional IDs to multiple, duplicate, and adjacent labels', () => {
    expect(parseBlanks('A {{same}}{{same}} Z')).toEqual([
      { id: 'b1', label: 'same', marker: '{{same}}', from: 2, to: 10 },
      { id: 'b2', label: 'same', marker: '{{same}}', from: 10, to: 18 },
    ]);
  });

  it('supports descriptions directly inside braces', () => {
    expect(parseBlanks('A {{briefly explain the change}} Z')).toEqual([
      {
        id: 'b1',
        label: 'briefly explain the change',
        marker: '{{briefly explain the change}}',
        from: 2,
        to: 32,
      },
    ]);
  });

  it('supports three question marks as a shorthand blank', () => {
    expect(parseBlanks('Before ??? after')).toEqual([
      {
        id: 'b1',
        label: '',
        marker: '???',
        from: 7,
        to: 10,
      },
    ]);
  });

  it('requires shorthand boundaries and excludes shorthand in metadata and code', () => {
    const document =
      '---\nx: ???\n---\n`???`\n```md\n???\n```\nWhy???\nKeep ???? unchanged.\nUse ??? here.';
    expect(parseBlanks(document).map((blank) => blank.marker)).toEqual(['???']);
  });

  it('excludes frontmatter, fenced code, and inline code', () => {
    const document =
      '---\nx: {{yaml}}\n---\n`{{inline}}`\n`` code\n{{multiline inline}} ``\n```md\n{{fence}}\n```\n{{real}}';
    expect(parseBlanks(document).map((blank) => blank.label)).toEqual(['real']);
  });

  it('does not treat a fence-like line with trailing text as a close', () => {
    const document = '```md\n``` still code\n{{also code}}\n```\n{{real}}';
    expect(parseBlanks(document).map((blank) => blank.label)).toEqual(['real']);
  });

  it('excludes fences inside blockquotes and list indentation', () => {
    const document =
      '> ~~~\n> {{quote code}}\n> ~~~\n- item\n\n    ~~~\n    {{list code}}\n    ~~~\n{{real}}';
    expect(parseBlanks(document).map((blank) => blank.label)).toEqual(['real']);
  });

  it('does not pair unmatched backticks across paragraphs', () => {
    const document =
      'A stray ` delimiter\n\n{{first}}\n\nUse the `code` value.\n\n{{second}}';
    expect(parseBlanks(document).map((blank) => blank.label)).toEqual([
      'first',
      'second',
    ]);
  });

  it.each(['{{}}', '{{missing', '{{outer {{inner}}'])(
    'rejects malformed marker %s',
    (document) => {
      expect(() => parseBlanks(document)).toThrow();
    },
  );

  it('caps blanks per request', () => {
    expect(() => parseBlanks('{{x}}'.repeat(21))).toThrow('Fill at most 20');
  });
});

describe('fill response and application', () => {
  const blanks = parseBlanks('A {{one}} B {{two}} C');

  it('requires exactly the requested string keys', () => {
    expect(parseFills('{"fills":{"b1":"X","b2":"Y"}}', blanks)).toEqual({
      b1: 'X',
      b2: 'Y',
    });
    for (const content of [
      '{"fills":{"b1":"X"}}',
      '{"fills":{"b1":"X","b2":"Y","b3":"Z"}}',
      '{"fills":{"b1":"X","b2":2}}',
      '{"fills":{"b1":"X","b2":"   "}}',
      '{"fills":{"b1":"X","b2":"{{bad}}"}}',
      '{"fills":{"b1":"X","b2":"{{fill}}"}}',
      '{"fills":{"b1":"X","b2":"???"}}',
      '```json\n{"fills":{"b1":"X","b2":"Y"}}\n```',
    ])
      expect(() => parseFills(content, blanks)).toThrow();
  });

  it('applies all fills in one transaction', () => {
    const fixture = editorFor('A {{one}} B {{two}} C');
    const session = captureBlanks(fixture.editor, 'note.md', 4);
    applyFills(
      session,
      { b1: 'X', b2: 'Y' },
      { editor: fixture.editor, filePath: 'note.md', requestId: 4 },
    );
    expect(fixture.transaction).toHaveBeenCalledTimes(1);
    expect(fixture.transaction.mock.calls[0]?.[0].changes).toHaveLength(2);
  });

  it('applies nothing when any captured marker is stale', () => {
    const fixture = editorFor('A {{one}} B {{two}} C');
    const session = captureBlanks(fixture.editor, 'note.md', 4);
    fixture.setDocument('A changed B {{two}} C');
    expect(() =>
      applyFills(
        session,
        { b1: 'X', b2: 'Y' },
        { editor: fixture.editor, filePath: 'note.md', requestId: 4 },
      ),
    ).toThrow();
    expect(fixture.transaction).not.toHaveBeenCalled();
  });
});
