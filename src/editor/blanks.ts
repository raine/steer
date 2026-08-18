import type { Editor, EditorPosition } from 'obsidian';
import { AssistantFailure } from '../llm/errors';

export const MAX_BLANKS = 20;
export const MAX_FILL_LENGTH = 2_000;
const PREFIX = '{{fill';
const OPEN = '{{fill:';
const SIMPLE = '{{fill}}';
const SHORTHAND = '___';
const INFER_LABEL = 'Infer from surrounding text';

export interface ParsedBlank {
  id: string;
  label: string;
  marker: string;
  from: number;
  to: number;
}

export interface CapturedBlank extends ParsedBlank {
  fromPosition: EditorPosition;
  toPosition: EditorPosition;
}

export interface FillSession {
  requestId: number;
  filePath: string;
  editor: Editor;
  document: string;
  blanks: CapturedBlank[];
}

function addRange(
  ranges: Array<[number, number]>,
  from: number,
  to: number,
): void {
  const previous = ranges.at(-1);
  if (previous?.[1] === from) previous[1] = to;
  else ranges.push([from, to]);
}

function containerContent(line: string): string {
  let content = line;
  while (true) {
    const container = /^(?: {0,3}>[ \t]?| {0,3}(?:[-+*]|\d+[.)])[ \t]+)/.exec(
      content,
    );
    if (!container) return content;
    content = content.slice(container[0].length);
  }
}

function excludedRanges(document: string): Array<[number, number]> {
  const blockRanges: Array<[number, number]> = [];
  let offset = 0;
  let fence: { character: string; length: number } | undefined;
  let frontmatter =
    document.startsWith('---\n') || document.startsWith('---\r\n');

  for (const line of document.split(/(?<=\n)/)) {
    const lineEnd = offset + line.length;
    const bare = line.replace(/\r?\n$/, '');
    const content = containerContent(bare);
    if (frontmatter) {
      addRange(blockRanges, offset, lineEnd);
      if (offset > 0 && /^(?:---|\.\.\.)\s*$/.test(bare)) frontmatter = false;
      offset = lineEnd;
      continue;
    }
    if (fence) {
      addRange(blockRanges, offset, lineEnd);
      const close = new RegExp(
        `^\\s*${fence.character}{${fence.length},}\\s*$`,
      );
      if (close.test(content)) fence = undefined;
      offset = lineEnd;
      continue;
    }
    const opening = /^\s*(`{3,}|~{3,})(.*)$/.exec(content);
    const marker = opening?.[1];
    const info = opening?.[2] ?? '';
    if (marker && (marker[0] !== '`' || !info.includes('`'))) {
      fence = { character: marker[0] ?? '`', length: marker.length };
      addRange(blockRanges, offset, lineEnd);
    }
    offset = lineEnd;
  }

  const ranges = [...blockRanges];
  let cursor = 0;
  let blockIndex = 0;
  while (cursor < document.length) {
    while ((blockRanges[blockIndex]?.[1] ?? Infinity) <= cursor)
      blockIndex += 1;
    const block = blockRanges[blockIndex];
    if (block && cursor >= block[0]) {
      cursor = block[1];
      continue;
    }
    const opening = document.indexOf('`', cursor);
    if (opening < 0) break;
    if (block && opening >= block[0]) {
      cursor = block[1];
      continue;
    }
    let runEnd = opening + 1;
    while (document[runEnd] === '`') runEnd += 1;
    const marker = document.slice(opening, runEnd);
    const paragraphBreak = /\r?\n[ \t]*\r?\n/.exec(document.slice(runEnd));
    const paragraphEnd = paragraphBreak
      ? runEnd + (paragraphBreak.index ?? 0)
      : document.length;
    const searchEnd = Math.min(paragraphEnd, block?.[0] ?? document.length);
    let closing = document.indexOf(marker, runEnd);
    while (
      closing >= 0 &&
      closing < searchEnd &&
      (document[closing - 1] === '`' ||
        document[closing + marker.length] === '`')
    )
      closing = document.indexOf(marker, closing + marker.length);
    if (closing >= 0 && closing < searchEnd) {
      ranges.push([opening, closing + marker.length]);
      cursor = closing + marker.length;
    } else cursor = runEnd;
  }
  return ranges;
}

function isExcluded(
  offset: number,
  ranges: readonly [number, number][],
): boolean {
  return ranges.some(([from, to]) => offset >= from && offset < to);
}

function invalidBlank(message: string): never {
  throw new AssistantFailure({ kind: 'safety', message });
}

function nextMarker(document: string, cursor: number): number {
  const described = document.indexOf(PREFIX, cursor);
  const shorthand = document.indexOf(SHORTHAND, cursor);
  if (described < 0) return shorthand;
  if (shorthand < 0) return described;
  return Math.min(described, shorthand);
}

function isStandaloneShorthand(document: string, from: number): boolean {
  const lineStart = document.lastIndexOf('\n', from - 1) + 1;
  const lineEnd = document.indexOf('\n', from + SHORTHAND.length);
  return (
    document.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim() ===
    SHORTHAND
  );
}

export function parseBlanks(document: string): ParsedBlank[] {
  const excluded = excludedRanges(document);
  const blanks: ParsedBlank[] = [];
  let cursor = 0;
  while (cursor < document.length) {
    const from = nextMarker(document, cursor);
    if (from < 0) break;
    const shorthand = document.startsWith(SHORTHAND, from);
    const markerLength = shorthand ? SHORTHAND.length : PREFIX.length;
    if (isExcluded(from, excluded)) {
      cursor = from + markerLength;
      continue;
    }

    let label: string;
    let to: number;
    if (shorthand) {
      const bounded =
        document[from - 1] !== '_' && document[from + SHORTHAND.length] !== '_';
      if (!bounded || isStandaloneShorthand(document, from)) {
        cursor = from + SHORTHAND.length;
        continue;
      }
      label = INFER_LABEL;
      to = from + SHORTHAND.length;
    } else if (document.startsWith(SIMPLE, from)) {
      label = INFER_LABEL;
      to = from + SIMPLE.length;
    } else {
      const boundary = document[from + PREFIX.length];
      if (
        boundary !== ':' &&
        (boundary === undefined || /[\s}]/.test(boundary))
      )
        invalidBlank(
          'A fill marker is malformed. Use {{fill}} or {{fill: description}}.',
        );
      if (!document.startsWith(OPEN, from)) {
        cursor = from + PREFIX.length;
        continue;
      }
      const toStart = document.indexOf('}}', from + OPEN.length);
      if (toStart < 0)
        invalidBlank(
          'A fill marker is malformed. Use {{fill}} or {{fill: description}}.',
        );
      const body = document.slice(from + OPEN.length, toStart);
      if (body.includes('{{') || body.includes('}}'))
        invalidBlank('Fill markers cannot be nested.');
      label = body.trim();
      if (!label) invalidBlank('Fill marker labels cannot be empty.');
      to = toStart + 2;
    }
    blanks.push({
      id: `b${blanks.length + 1}`,
      label,
      marker: document.slice(from, to),
      from,
      to,
    });
    if (blanks.length > MAX_BLANKS)
      invalidBlank(`Fill at most ${MAX_BLANKS} blanks at a time.`);
    cursor = to;
  }
  return blanks;
}

export function captureBlanks(
  editor: Editor,
  filePath: string,
  requestId: number,
): FillSession {
  const document = editor.getValue();
  const blanks = parseBlanks(document).map((blank) => ({
    ...blank,
    fromPosition: editor.offsetToPos(blank.from),
    toPosition: editor.offsetToPos(blank.to),
  }));
  if (blanks.length === 0)
    invalidBlank(
      'Add at least one ___, {{fill}}, or {{fill: description}} marker.',
    );
  return { requestId, filePath, editor, document, blanks };
}

export function applyFills(
  session: FillSession,
  fills: Readonly<Record<string, string>>,
  environment: {
    editor: Editor | null;
    filePath: string | null;
    requestId?: number;
  },
): void {
  if (
    environment.editor !== session.editor ||
    environment.filePath !== session.filePath ||
    (environment.requestId !== undefined &&
      environment.requestId !== session.requestId)
  )
    invalidBlank('The document changed, so no blanks were filled.');
  const expectedIds = session.blanks.map((blank) => blank.id);
  const fillIds = Object.keys(fills);
  if (
    fillIds.length !== expectedIds.length ||
    fillIds.some((id) => !expectedIds.includes(id))
  )
    invalidBlank('The fill preview is incomplete, so no blanks were filled.');
  for (const blank of session.blanks) {
    const fill = fills[blank.id];
    if (
      typeof fill !== 'string' ||
      !fill.trim() ||
      fill.length > MAX_FILL_LENGTH ||
      fill.includes(PREFIX) ||
      fill.includes(SHORTHAND)
    )
      invalidBlank('The fill preview is unsafe, so no blanks were filled.');
    if (
      session.editor.getRange(blank.fromPosition, blank.toPosition) !==
      blank.marker
    )
      invalidBlank('A fill marker changed, so no blanks were filled.');
  }
  session.editor.transaction({
    changes: session.blanks.map((blank) => ({
      from: blank.fromPosition,
      to: blank.toPosition,
      text: fills[blank.id] ?? '',
    })),
  });
}
