import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { Platform, TFile, TFolder } from 'obsidian';
import type { CliData, Plugin, WorkspaceLeaf } from 'obsidian';
import type { DocumentContextStore } from '../context/store';
import {
  MAX_HANDOFF_REQUEST_BYTES,
  parseHandoffRequest,
  type HandoffRequest,
} from './request';

export const HANDOFF_CLI_COMMAND = 'inline-writing-assistant:handoff';

interface HandoffResult {
  ok: boolean;
  path?: string;
  created?: boolean;
  error?: string;
}

interface HandoffDependencies {
  plugin: Plugin;
  contexts: DocumentContextStore;
  openContextView: () => Promise<void>;
  contextChanged: (path: string) => void;
}

function result(value: HandoffResult): string {
  return JSON.stringify(value);
}

async function readRequest(path: string): Promise<HandoffRequest> {
  if (!isAbsolute(path)) throw new Error('request must be an absolute path');
  const metadata = await stat(path);
  if (!metadata.isFile()) throw new Error('request must reference a file');
  if (metadata.size > MAX_HANDOFF_REQUEST_BYTES)
    throw new Error(
      `request exceeds ${MAX_HANDOFF_REQUEST_BYTES.toLocaleString()} bytes`,
    );
  const source = await readFile(path, 'utf8');
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error('request must contain valid JSON');
  }
  return parseHandoffRequest(value);
}

async function ensureParentFolders(
  plugin: Plugin,
  path: string,
): Promise<void> {
  const segments = path.split('/').slice(0, -1);
  let current = '';
  for (const segment of segments) {
    current = current ? `${current}/${segment}` : segment;
    const entry = plugin.app.vault.getAbstractFileByPath(current);
    if (entry instanceof TFolder) continue;
    if (entry) throw new Error(`parent path is not a folder: ${current}`);
    await plugin.app.vault.createFolder(current);
  }
}

async function resolveNote(
  plugin: Plugin,
  request: HandoffRequest,
): Promise<{ file: TFile; created: boolean }> {
  const existing = plugin.app.vault.getAbstractFileByPath(request.path);
  if (existing) {
    if (!(existing instanceof TFile))
      throw new Error(`path is not a file: ${request.path}`);
    if (request.content !== undefined)
      throw new Error(`note already exists: ${request.path}`);
    return { file: existing, created: false };
  }

  await ensureParentFolders(plugin, request.path);
  const file = await plugin.app.vault.create(
    request.path,
    request.content ?? '',
  );
  return { file, created: true };
}

async function openNote(
  plugin: Plugin,
  file: TFile,
  openContextView: () => Promise<void>,
): Promise<WorkspaceLeaf> {
  const leaf = plugin.app.workspace.getLeaf(false);
  await leaf.openFile(file, { active: true });
  plugin.app.workspace.setActiveLeaf(leaf, { focus: true });
  await openContextView();
  plugin.app.workspace.setActiveLeaf(leaf, { focus: true });
  window.focus();
  return leaf;
}

export function registerHandoffCli({
  plugin,
  contexts,
  openContextView,
  contextChanged,
}: HandoffDependencies): void {
  if (!Platform.isDesktop) return;
  plugin.registerCliHandler(
    HANDOFF_CLI_COMMAND,
    'Create or open a note with writing context from an agent handoff',
    {
      request: {
        value: '<absolute-path>',
        description: 'Absolute path to a versioned handoff JSON file',
        required: true,
      },
    },
    async (params: CliData): Promise<string> => {
      try {
        const requestPath = params.request;
        if (!requestPath || requestPath === 'true')
          throw new Error('request parameter is required');
        const request = await readRequest(requestPath);
        const { file, created } = await resolveNote(plugin, request);
        if (request.context !== undefined) {
          await contexts.set(file.path, request.context);
          contextChanged(file.path);
        }
        await openNote(plugin, file, openContextView);
        return result({ ok: true, path: file.path, created });
      } catch (error) {
        return result({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },
  );
}
