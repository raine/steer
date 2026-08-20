import { STARTER_ACTIONS } from './actions/builtins';
import { DEFAULT_PROMPTS } from './prompts/templates';
import { validateAndJoinEndpoint } from './llm/endpoint';
import type { LoadedConversation } from './context/conversation';
import {
  isReasoningEffort,
  type DocumentLlmOverride,
  type LlmProvider,
  type PluginSettings,
  type PromptSettings,
  type ProviderHeader,
  type ReasoningEffort,
  type UserAction,
} from './types';

export const SETTINGS_VERSION = 11 as const;
export const DEFAULT_PROVIDER_ID = 'default-provider';
export const MIN_SUGGESTION_COUNT = 1;
export const MAX_SUGGESTION_COUNT = 5;

export const DEFAULT_PROVIDER: LlmProvider = {
  id: DEFAULT_PROVIDER_ID,
  name: 'Default',
  baseUrl: 'http://127.0.0.1:1234',
  endpoint: '/v1/chat/completions',
  model: '',
  reasoningEffort: '',
  headers: [],
};

export const DEFAULT_SETTINGS: PluginSettings = {
  version: SETTINGS_VERSION,
  providers: [{ ...DEFAULT_PROVIDER, headers: [] }],
  defaultProviderId: DEFAULT_PROVIDER_ID,
  defaults: {
    suggestionCount: 3,
  },
  ui: {
    showSelectionChip: true,
  },
  debug: {
    enabled: false,
  },
  prompts: structuredClone(DEFAULT_PROMPTS),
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
  return isReasoningEffort(value) ? value : DEFAULT_PROVIDER.reasoningEffort;
}

function optionalReasoningEffort(value: unknown): ReasoningEffort | undefined {
  return isReasoningEffort(value) ? value : undefined;
}

function migrateDocumentLlmOverrides(
  value: unknown,
  providerIds: ReadonlySet<string>,
): Record<string, DocumentLlmOverride> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([path, candidate]) => {
      if (!path || !isRecord(candidate)) return [];
      const override: DocumentLlmOverride = {};
      if (
        typeof candidate.providerId === 'string' &&
        providerIds.has(candidate.providerId)
      )
        override.providerId = candidate.providerId;
      if (typeof candidate.model === 'string' && candidate.model.trim())
        override.model = candidate.model.trim();
      const effort = optionalReasoningEffort(candidate.reasoningEffort);
      if (effort !== undefined) override.reasoningEffort = effort;
      return Object.keys(override).length > 0 ? [[path, override]] : [];
    }),
  );
}

function validHeaders(value: unknown): ProviderHeader[] {
  if (!Array.isArray(value)) return [];
  const names = new Set<string>(['content-type']);
  return value.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const name = stringValue(candidate.name, '').trim();
    const normalized = name.toLowerCase();
    const secretId = stringValue(candidate.secretId, '').trim();
    if (
      !name ||
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
      !/^[a-z0-9-]+$/.test(secretId) ||
      names.has(normalized)
    )
      return [];
    names.add(normalized);
    return [{ name, secretId }];
  });
}

function migrateProvider(
  value: unknown,
  fallbackId: string,
  fallbackName: string,
): LlmProvider | undefined {
  if (!isRecord(value)) return undefined;
  const candidateBaseUrl = stringValue(
    value.baseUrl,
    DEFAULT_PROVIDER.baseUrl,
  ).trim();
  const baseUrl = validateAndJoinEndpoint(
    candidateBaseUrl,
    DEFAULT_PROVIDER.endpoint,
  ).valid
    ? candidateBaseUrl
    : DEFAULT_PROVIDER.baseUrl;
  const candidateEndpoint = stringValue(
    value.endpoint,
    DEFAULT_PROVIDER.endpoint,
  ).trim();
  const endpoint = validateAndJoinEndpoint(baseUrl, candidateEndpoint).valid
    ? candidateEndpoint
    : DEFAULT_PROVIDER.endpoint;
  return {
    id: stringValue(value.id, fallbackId).trim() || fallbackId,
    name: stringValue(value.name, fallbackName).trim() || fallbackName,
    baseUrl,
    endpoint,
    model: stringValue(value.model, '').trim(),
    reasoningEffort: reasoningEffortValue(value.reasoningEffort),
    headers: validHeaders(value.headers),
  };
}

function migrateProviders(root: Record<string, unknown>): LlmProvider[] {
  const candidates = Array.isArray(root.providers)
    ? root.providers
    : root.llm === undefined
      ? []
      : [root.llm];
  const ids = new Set<string>();
  const providers = candidates.flatMap((candidate, index) => {
    const provider = migrateProvider(
      candidate,
      index === 0 ? DEFAULT_PROVIDER_ID : `provider-${index + 1}`,
      index === 0 ? 'Default' : `Provider ${index + 1}`,
    );
    if (!provider) return [];
    let id = provider.id;
    let suffix = 2;
    while (ids.has(id)) id = `${provider.id}-${suffix++}`;
    provider.id = id;
    ids.add(id);
    return [provider];
  });
  return providers.length > 0
    ? providers
    : [{ ...DEFAULT_PROVIDER, headers: [] }];
}

function migratePrompts(value: unknown): PromptSettings {
  const candidate = isRecord(value) ? value : {};
  const refinements = isRecord(candidate.refinements)
    ? candidate.refinements
    : {};
  const prompt = (key: keyof Omit<PromptSettings, 'refinements'>): string =>
    typeof candidate[key] === 'string'
      ? candidate[key].slice(0, 12_000)
      : DEFAULT_PROMPTS[key];
  const refinement = (key: keyof PromptSettings['refinements']): string =>
    typeof refinements[key] === 'string'
      ? refinements[key].slice(0, 12_000)
      : DEFAULT_PROMPTS.refinements[key];
  return {
    system: prompt('system'),
    alternatives: prompt('alternatives'),
    continuation: prompt('continuation'),
    custom: prompt('custom'),
    fill: prompt('fill'),
    suggestionOutput: prompt('suggestionOutput'),
    fillOutput: prompt('fillOutput'),
    refinements: {
      simpler: refinement('simpler'),
      shorter: refinement('shorter'),
      'more-natural': refinement('more-natural'),
      'something-else': refinement('something-else'),
    },
  };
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
  const defaults = isRecord(root.defaults) ? root.defaults : {};
  const ui = isRecord(root.ui) ? root.ui : {};
  const debug = isRecord(root.debug) ? root.debug : {};
  const providers = migrateProviders(root);
  const providerIds = new Set(providers.map(({ id }) => id));
  const candidateDefault = stringValue(root.defaultProviderId, '');
  const defaultProviderId = providerIds.has(candidateDefault)
    ? candidateDefault
    : providers[0]!.id;

  return {
    version: SETTINGS_VERSION,
    providers,
    defaultProviderId,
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
    debug: {
      enabled:
        typeof debug.enabled === 'boolean'
          ? debug.enabled
          : DEFAULT_SETTINGS.debug.enabled,
    },
    prompts: migratePrompts(root.prompts),
    actions: migrateActions(root.actions, makeId),
    documentContexts: migrateContexts(root.documentContexts),
    conversationContexts: migrateConversationContexts(
      root.conversationContexts,
    ),
    documentLlmOverrides: migrateDocumentLlmOverrides(
      root.documentLlmOverrides,
      providerIds,
    ),
  };
}
