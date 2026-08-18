export type ConversationSource = 'claude' | 'pi';

export interface ParsedConversation {
  source: ConversationSource;
  transcript: string;
  messageCount: number;
  transcriptChars: number;
  estimatedTokens: number;
}

export interface LoadedConversation extends ParsedConversation {
  path: string;
  sourceBytes: number;
  sourceModifiedAt: number;
  importedAt: number;
}

interface JsonRecord {
  [key: string]: unknown;
}

interface ConversationMessage {
  role: 'user' | 'assistant';
  text: string;
}

export async function loadConversationFile(
  path: string,
): Promise<LoadedConversation> {
  const fileSystem = require('node:fs/promises') as {
    readFile(path: string, encoding: 'utf8'): Promise<string>;
    stat(path: string): Promise<{
      isFile(): boolean;
      size: number;
      mtimeMs: number;
    }>;
  };
  const pathUtilities = require('node:path') as {
    isAbsolute(path: string): boolean;
  };
  if (!pathUtilities.isAbsolute(path))
    throw new Error('Enter an absolute JSONL path.');
  if (!path.toLowerCase().endsWith('.jsonl'))
    throw new Error('Choose a JSONL conversation file.');
  const [content, metadata] = await Promise.all([
    fileSystem.readFile(path, 'utf8'),
    fileSystem.stat(path),
  ]);
  if (!metadata.isFile())
    throw new Error('The conversation path is not a file.');
  return {
    ...parseConversationJsonl(content),
    path,
    sourceBytes: metadata.size,
    sourceModifiedAt: metadata.mtimeMs,
    importedAt: Date.now(),
  };
}

export function parseConversationJsonl(content: string): ParsedConversation {
  const records = parseRecords(content);
  if (records.length === 0) throw new Error('The conversation file is empty.');
  const source =
    records[0]?.type === 'session' ||
    (records[0]?.type === 'title' && records[1]?.type === 'session')
      ? 'pi'
      : 'claude';
  const messages =
    source === 'pi'
      ? parsePiConversation(records)
      : parseClaudeConversation(records);
  if (messages.length === 0)
    throw new Error('The conversation contains no user or assistant text.');
  const transcript = formatTranscript(source, messages);
  return {
    source,
    transcript,
    messageCount: messages.length,
    transcriptChars: transcript.length,
    estimatedTokens: Math.ceil(transcript.length / 4),
  };
}

function parseRecords(content: string): JsonRecord[] {
  const records: JsonRecord[] = [];
  let malformed = 0;
  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as unknown;
      if (isRecord(parsed)) records.push(parsed);
      else malformed += 1;
    } catch {
      malformed += 1;
    }
  }
  if (records.length === 0 && malformed > 0)
    throw new Error('The conversation contains no valid JSONL records.');
  return records;
}

function parseClaudeConversation(
  records: readonly JsonRecord[],
): ConversationMessage[] {
  const messages: ConversationMessage[] = [];
  const assistantIndices = new Map<string, number>();
  let seenUser = false;
  for (const record of records) {
    if (
      record.parent_tool_use_id !== undefined &&
      record.parent_tool_use_id !== null
    )
      continue;
    if (record.type !== 'user' && record.type !== 'assistant') continue;
    const message = asRecord(record.message);
    if (!message) continue;
    const text = textContent(message.content);
    if (!text.trim()) continue;

    if (record.type === 'user') {
      if (isMetadataMessage(text)) continue;
      if (!seenUser && text.trim() === 'Warmup') continue;
      seenUser = true;
      messages.push({ role: 'user', text });
      continue;
    }
    if (!seenUser) continue;

    const id = stringField(message, 'id');
    const replacement = id ? assistantIndices.get(id) : undefined;
    if (replacement === undefined) {
      if (id) assistantIndices.set(id, messages.length);
      messages.push({ role: 'assistant', text });
    } else {
      messages[replacement] = { role: 'assistant', text };
    }
  }
  return messages;
}

function parsePiConversation(
  records: readonly JsonRecord[],
): ConversationMessage[] {
  const headerIndex = records[0]?.type === 'title' ? 1 : 0;
  const header = records[headerIndex];
  if (header?.type !== 'session') return [];
  const version = typeof header.version === 'number' ? header.version : 1;
  if (version < 1 || version > 3) return [];

  const entries = records.slice(headerIndex + 1).flatMap((record, index) => {
    const id = version === 1 ? `v1-${index}` : stringField(record, 'id');
    if (!id) return [];
    const parentId =
      version === 1
        ? index > 0
          ? `v1-${index - 1}`
          : undefined
        : stringField(record, 'parentId');
    return [{ ...record, id, parentId }];
  });
  const branch = activeBranch(entries, 'id', 'parentId');
  const messages: ConversationMessage[] = [];
  for (const record of branch) {
    if (record.type === 'custom_message') {
      if (record.display === false) continue;
      const text = textContent(record.content);
      const label = stringField(record, 'customType') ?? 'Custom';
      if (text.trim())
        messages.push({ role: 'user', text: `[${label}] ${text}` });
      continue;
    }
    if (record.type !== 'message') continue;
    const message = asRecord(record.message);
    if (!message) continue;
    const role = message.role;
    if (role === 'custom' || role === 'hookMessage') {
      if (message.display === false) continue;
      const text = textContent(message.content);
      const label = stringField(message, 'customType') ?? 'Custom';
      if (text.trim())
        messages.push({ role: 'user', text: `[${label}] ${text}` });
      continue;
    }
    if (role !== 'user' && role !== 'assistant') continue;
    const text = textContent(message.content);
    if (text.trim()) messages.push({ role, text });
  }
  return messages;
}

function activeBranch(
  records: readonly JsonRecord[],
  idField: string,
  parentField: string,
): JsonRecord[] {
  const byId = new Map<string, JsonRecord>();
  let leaf: JsonRecord | undefined;
  for (const record of records) {
    const id = stringField(record, idField);
    if (!id) continue;
    byId.set(id, record);
    leaf = record;
  }
  if (!leaf) return [...records];

  const branch: JsonRecord[] = [];
  const visited = new Set<string>();
  let current: JsonRecord | undefined = leaf;
  while (current) {
    const id = stringField(current, idField);
    if (!id || visited.has(id)) break;
    visited.add(id);
    branch.push(current);
    const parent = stringField(current, parentField);
    current = parent ? byId.get(parent) : undefined;
  }
  return branch.reverse();
}

function textContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value
    .flatMap((block) => {
      const record = asRecord(block);
      return record?.type === 'text' && typeof record.text === 'string'
        ? [record.text]
        : [];
    })
    .join('\n');
}

function isMetadataMessage(message: string): boolean {
  const trimmed = message.trim();
  return (
    !trimmed ||
    trimmed.startsWith(
      'Caveat: The messages below were generated by the user while running local commands.',
    ) ||
    trimmed.includes('<local-command-caveat>') ||
    trimmed.includes('<command-name>/clear</command-name>') ||
    trimmed.includes('<command-message>clear</command-message>') ||
    (trimmed.includes('<command-name>') &&
      !trimmed.includes('<command-name>/')) ||
    trimmed.includes('<local-command-stdout>') ||
    trimmed.startsWith('Base directory for this skill:')
  );
}

function formatTranscript(
  source: ConversationSource,
  messages: readonly ConversationMessage[],
): string {
  const body = messages
    .map((message) => `${message.role.toUpperCase()}:\n${message.text.trim()}`)
    .join('\n\n');
  return `<agent-conversation source="${source}">\n${body}\n</agent-conversation>`;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): JsonRecord | undefined {
  return isRecord(value) ? value : undefined;
}

function stringField(
  record: JsonRecord | undefined,
  key: string,
): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' && value ? value : undefined;
}
