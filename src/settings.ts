import { STARTER_ACTIONS } from './actions/builtins';
import { validateAndJoinEndpoint } from './llm/endpoint';
import type { LoadedConversation } from './context/conversation';
import type {
  DocumentLlmOverride,
  PluginSettings,
  ReasoningEffort,
  UserAction,
} from './types';

export const SETTINGS_VERSION = 5 as const;
export const MIN_SUGGESTION_COUNT = 1;
export const MAX_SUGGESTION_COUNT = 5;

export const DEFAULT_SETTINGS: PluginSettings = {
  version: SETTINGS_VERSION,
  llm: {
    baseUrl: 'http://127.0.0.1:1234',
    endpoint: '/v1/chat/completions',
    model: '',
    apiKey: '',
    reasoningEffort: '',
  },
  defaults: {
    suggestionCount: 3,
  },
  ui: {
    showSelectionChip: true,
  },
  actions: STARTER_ACTIONS.map((action) => ({ ...action })),
  documentContexts: {},
  conversationContexts: {},
  documentLlmOverrides: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function boundedInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function reasoningEffortValue(value: unknown): ReasoningEffort {
  return typeof value === 'string' &&
    ['', 'none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value)
    ? (value as ReasoningEffort)
    : DEFAULT_SETTINGS.llm.reasoningEffort;
}

function optionalReasoningEffort(value: unknown): ReasoningEffort | undefined {
  return typeof value === 'string' &&
    ['', 'none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value)
    ? (value as ReasoningEffort)
    : undefined;
}

function migrateDocumentLlmOverrides(
  value: unknown,
): Record<string, DocumentLlmOverride> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([path, candidate]) => {
      if (!path || !isRecord(candidate)) return [];
      const override: DocumentLlmOverride = {};
      if (typeof candidate.model === 'string' && candidate.model.trim())
        override.model = candidate.model.trim();
      const effort = optionalReasoningEffort(candidate.reasoningEffort);
      if (effort !== undefined) override.reasoningEffort = effort;
      return Object.keys(override).length > 0 ? [[path, override]] : [];
    }),
  );
}

function defaultId(): string {
  return `action-${crypto.randomUUID()}`;
}

function migrateActions(value: unknown, makeId: () => string): UserAction[] {
  if (!Array.isArray(value))
    return DEFAULT_SETTINGS.actions.map((action) => ({ ...action }));

  const ids = new Set<string>();
  return value.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const name =
      typeof candidate.name === 'string' ? candidate.name.trim() : '';
    const prompt =
      typeof candidate.prompt === 'string' ? candidate.prompt.trim() : '';
    if (!name || !prompt || name.length > 80 || prompt.length > 4_000)
      return [];
    const candidateId =
      typeof candidate.id === 'string' ? candidate.id.trim() : '';
    let id = candidateId;
    if (!id || ids.has(id)) {
      const generated = makeId().trim() || 'action';
      id = generated;
      let suffix = 2;
      while (ids.has(id)) id = `${generated}-${suffix++}`;
    }
    ids.add(id);
    return [{ id, name, prompt }];
  });
}

function migrateContexts(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] =>
        entry[0].length > 0 && typeof entry[1] === 'string',
    ),
  );
}

function migrateConversationContexts(
  value: unknown,
): Record<string, LoadedConversation> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([notePath, candidate]) => {
      if (!notePath || !isRecord(candidate)) return [];
      const source = candidate.source;
      if (
        (source !== 'claude' && source !== 'pi') ||
        typeof candidate.path !== 'string' ||
        typeof candidate.transcript !== 'string' ||
        typeof candidate.messageCount !== 'number' ||
        typeof candidate.transcriptChars !== 'number' ||
        typeof candidate.estimatedTokens !== 'number' ||
        typeof candidate.sourceBytes !== 'number' ||
        typeof candidate.sourceModifiedAt !== 'number' ||
        typeof candidate.importedAt !== 'number'
      )
        return [];
      return [[notePath, candidate as unknown as LoadedConversation]];
    }),
  );
}

export function migrateSettings(
  stored: unknown,
  makeId: () => string = defaultId,
): PluginSettings {
  const root = isRecord(stored) ? stored : {};
  const llm = isRecord(root.llm) ? root.llm : {};
  const defaults = isRecord(root.defaults) ? root.defaults : {};
  const ui = isRecord(root.ui) ? root.ui : {};
  const candidateBaseUrl = stringValue(
    llm.baseUrl,
    DEFAULT_SETTINGS.llm.baseUrl,
  ).trim();
  const baseUrl = validateAndJoinEndpoint(
    candidateBaseUrl,
    DEFAULT_SETTINGS.llm.endpoint,
  ).valid
    ? candidateBaseUrl
    : DEFAULT_SETTINGS.llm.baseUrl;
  const candidateEndpoint = stringValue(
    llm.endpoint,
    DEFAULT_SETTINGS.llm.endpoint,
  ).trim();
  const endpoint = validateAndJoinEndpoint(baseUrl, candidateEndpoint).valid
    ? candidateEndpoint
    : DEFAULT_SETTINGS.llm.endpoint;

  return {
    version: SETTINGS_VERSION,
    llm: {
      baseUrl,
      endpoint,
      model: stringValue(llm.model, DEFAULT_SETTINGS.llm.model).trim(),
      apiKey: stringValue(llm.apiKey, DEFAULT_SETTINGS.llm.apiKey),
      reasoningEffort: reasoningEffortValue(llm.reasoningEffort),
    },
    defaults: {
      suggestionCount: boundedInteger(
        defaults.suggestionCount,
        DEFAULT_SETTINGS.defaults.suggestionCount,
        MIN_SUGGESTION_COUNT,
        MAX_SUGGESTION_COUNT,
      ),
    },
    ui: {
      showSelectionChip:
        typeof ui.showSelectionChip === 'boolean'
          ? ui.showSelectionChip
          : DEFAULT_SETTINGS.ui.showSelectionChip,
    },
    actions: migrateActions(root.actions, makeId),
    documentContexts: migrateContexts(root.documentContexts),
    conversationContexts: migrateConversationContexts(
      root.conversationContexts,
    ),
    documentLlmOverrides: migrateDocumentLlmOverrides(
      root.documentLlmOverrides,
    ),
  };
}
