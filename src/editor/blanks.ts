import type { Editor, EditorPosition } from 'obsidian';
import { AssistantFailure } from '../llm/errors';

export const MAX_BLANKS = 20;
export const MAX_FILL_LENGTH = 2_000;
const OPEN = '{{fill:';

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

function excludedRanges(document: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let offset = 0;
  let fence: { marker: string; start: number } | undefined;
  let frontmatter =
    document.startsWith('---\n') || document.startsWith('---\r\n');
  for (const line of document.split(/(?<=\n)/)) {
    const lineEnd = offset + line.length;
    const bare = line.replace(/\r?\n$/, '');
    if (frontmatter) {
      ranges.push([offset, lineEnd]);
      if (offset > 0 && /^(?:---|\.\.\.)\s*$/.test(bare)) frontmatter = false;
      offset = lineEnd;
      continue;
    }
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(bare);
    if (fence) {
      ranges.push([offset, lineEnd]);
      if (
        fenceMatch?.[1]?.startsWith(fence.marker[0] ?? '') &&
        fenceMatch[1].length >= fence.marker.length
      )
        fence = undefined;
      offset = lineEnd;
      continue;
    }
    if (fenceMatch?.[1]) {
      fence = { marker: fenceMatch[1], start: offset };
      ranges.push([offset, lineEnd]);
      offset = lineEnd;
      continue;
    }
    for (const match of bare.matchAll(/(`+)([\s\S]*?)\1/g)) {
      const start = offset + (match.index ?? 0);
      ranges.push([start, start + match[0].length]);
    }
    offset = lineEnd;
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

export function parseBlanks(document: string): ParsedBlank[] {
  const excluded = excludedRanges(document);
  const blanks: ParsedBlank[] = [];
  let cursor = 0;
  while (cursor < document.length) {
    const from = document.indexOf('{{fill', cursor);
    if (from < 0) break;
    if (isExcluded(from, excluded)) {
      cursor = from + OPEN.length;
      continue;
    }
    const boundary = document[from + '{{fill'.length];
    if (boundary !== ':' && (boundary === undefined || /[\s}]/.test(boundary)))
      invalidBlank('A fill marker is malformed. Use {{fill: description}}.');
    if (!document.startsWith(OPEN, from)) {
      cursor = from + '{{fill'.length;
      continue;
    }
    const toStart = document.indexOf('}}', from + OPEN.length);
    if (toStart < 0)
      invalidBlank('A fill marker is malformed. Use {{fill: description}}.');
    const body = document.slice(from + OPEN.length, toStart);
    if (body.includes('{{') || body.includes('}}'))
      invalidBlank('Fill markers cannot be nested.');
    const label = body.trim();
    if (!label) invalidBlank('Fill marker labels cannot be empty.');
    const to = toStart + 2;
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
    invalidBlank('Add at least one {{fill: description}} marker.');
  return { requestId, filePath, editor, document, blanks };
}

export function planFillChanges(
  blanks: readonly ParsedBlank[],
  fills: Readonly<Record<string, string>>,
): Array<{ from: number; to: number; text: string }> {
  return [...blanks]
    .sort((a, b) => b.from - a.from)
    .map((blank) => ({
      from: blank.from,
      to: blank.to,
      text: fills[blank.id] ?? '',
    }));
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
      fill.includes(OPEN)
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
