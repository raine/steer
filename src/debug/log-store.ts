import type { ChatMessage } from '../llm/client';

export interface LlmStreamDebug {
  chunks: number;
  contentUpdates: number;
  firstContentMs?: number;
  lastContentMs?: number;
}

export interface LlmDebugEntry {
  id: string;
  startedAt: number;
  durationMs: number;
  provider: string;
  model: string;
  messages: readonly ChatMessage[];
  response?: string;
  error?: string;
  stream?: LlmStreamDebug;
}

export interface LlmDebugResult {
  startedAt: number;
  durationMs: number;
  provider: string;
  model: string;
  messages: readonly ChatMessage[];
  response?: string;
  error?: string;
  stream?: LlmStreamDebug;
}

export class DebugLogStore {
  private readonly records: LlmDebugEntry[] = [];

  constructor(
    private readonly enabled: () => boolean,
    private readonly limit = 100,
  ) {}

  record(result: LlmDebugResult): void {
    if (!this.enabled()) return;
    this.records.unshift({
      ...result,
      id: crypto.randomUUID(),
      messages: result.messages.map((message) => ({ ...message })),
    });
    if (this.records.length > this.limit) this.records.length = this.limit;
  }

  entries(): readonly LlmDebugEntry[] {
    return this.records;
  }

  get(id: string): LlmDebugEntry | undefined {
    return this.records.find((entry) => entry.id === id);
  }

  clear(): void {
    this.records.length = 0;
  }
}
