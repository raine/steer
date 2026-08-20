import { describe, expect, it, vi } from 'vitest';
import type { Editor } from 'obsidian';
import {
  bodyStartOffset,
  captureDocumentBody,
} from '../src/editor/document-body';

const withFrontmatter = '---\ntags:\n  - draft\n---\nBody text\n';

describe('document body capture', () => {
  it('excludes complete YAML frontmatter from the target', () => {
    const offset = bodyStartOffset(withFrontmatter);
    expect(withFrontmatter.slice(offset)).toBe('Body text\n');
  });

  it('captures the entire document when frontmatter is absent', () => {
    expect(bodyStartOffset('Body text')).toBe(0);
  });

  it('creates a guarded replacement range for only the Markdown body', () => {
    const transaction = vi.fn();
    const editor = {
      getValue: () => withFrontmatter,
      offsetToPos: (offset: number) => ({ line: 0, ch: offset }),
      transaction,
    } as unknown as Editor;
    const session = captureDocumentBody(editor, 'note.md', 3);
    expect(session.originalText).toBe('Body text\n');
    expect(session.from).toEqual({
      line: 0,
      ch: withFrontmatter.indexOf('Body text'),
    });
    expect(session.purpose).toBe('custom-document');
  });
});
