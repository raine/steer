import { ItemView } from 'obsidian';
import type { ViewStateResult, WorkspaceLeaf } from 'obsidian';
import type { DebugLogStore, LlmDebugEntry } from './log-store';

export const DEBUG_LOG_VIEW_TYPE = 'steer-debug-call';

export class DebugLogView extends ItemView {
  private entryId = '';

  constructor(
    leaf: WorkspaceLeaf,
    private readonly logs: DebugLogStore,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return DEBUG_LOG_VIEW_TYPE;
  }

  getDisplayText(): string {
    const entry = this.logs.get(this.entryId);
    return entry ? `LLM call · ${entry.model}` : 'LLM debug call';
  }

  override getIcon(): string {
    return 'bug';
  }

  override async setState(
    state: unknown,
    result: ViewStateResult,
  ): Promise<void> {
    this.entryId = entryIdFromState(state);
    await super.setState(state, result);
    this.render();
  }

  override onOpen(): Promise<void> {
    this.render();
    return Promise.resolve();
  }

  private render(): void {
    const content = this.containerEl.children[1] as HTMLElement;
    content.empty();
    content.addClass('steer-debug-view');
    const entry = this.logs.get(this.entryId);
    if (!entry) {
      content.createEl('p', { text: 'This debug entry is unavailable.' });
      return;
    }
    const header = content.createDiv({
      cls: 'steer-debug-header',
    });
    header.createEl('h2', { text: 'LLM call' });
    content.createEl('p', {
      cls: 'steer-debug-summary',
      text: entrySummary(entry),
    });
    if (entry.stream)
      content.createEl('p', {
        cls: 'steer-debug-summary',
        text: streamSummary(entry.stream),
      });
    for (const message of entry.messages) {
      content.createEl('h3', {
        text: message.role === 'system' ? 'System prompt' : 'User prompt',
      });
      content.createEl('pre', { text: message.content });
    }
    content.createEl('h3', { text: entry.error ? 'Error' : 'Response' });
    content.createEl('pre', {
      text: entry.error ?? entry.response ?? 'No response recorded.',
    });
  }
}

function entryIdFromState(state: unknown): string {
  if (typeof state !== 'object' || state === null) return '';
  const id = (state as { entryId?: unknown }).entryId;
  return typeof id === 'string' ? id : '';
}

function entrySummary(entry: LlmDebugEntry): string {
  const time = new Date(entry.startedAt).toLocaleString();
  const status = entry.error ? 'Failed' : 'Succeeded';
  return `${time} · ${entry.provider} · ${entry.model} · ${status} in ${Math.round(entry.durationMs)} ms`;
}

function streamSummary(stream: NonNullable<LlmDebugEntry['stream']>): string {
  const timing =
    stream.firstContentMs === undefined
      ? 'no content received'
      : `first content in ${Math.round(stream.firstContentMs)} ms, last content in ${Math.round(stream.lastContentMs ?? stream.firstContentMs)} ms`;
  return `Stream · ${stream.chunks} HTTP chunks · ${stream.contentUpdates} content updates · ${timing}`;
}
