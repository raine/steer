import type { PluginSettings } from '../types';

export class DocumentContextStore {
  constructor(
    private readonly settings: PluginSettings,
    private readonly save: () => Promise<void>,
  ) {}

  get(path: string): string {
    return this.settings.documentContexts[path] ?? '';
  }

  async set(path: string, context: string): Promise<void> {
    if (context) this.settings.documentContexts[path] = context;
    else delete this.settings.documentContexts[path];
    await this.save();
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    if (oldPath === newPath) return;
    const oldPrefix = `${oldPath}/`;
    const entries = Object.entries(this.settings.documentContexts).filter(
      ([path]) => path === oldPath || path.startsWith(oldPrefix),
    );
    if (entries.length === 0) return;

    for (const [path, context] of entries) {
      const target = `${newPath}${path.slice(oldPath.length)}`;
      if (!(target in this.settings.documentContexts))
        this.settings.documentContexts[target] = context;
      delete this.settings.documentContexts[path];
    }
    await this.save();
  }

  async delete(path: string): Promise<void> {
    const prefix = `${path}/`;
    const matches = Object.keys(this.settings.documentContexts).filter(
      (candidate) => candidate === path || candidate.startsWith(prefix),
    );
    if (matches.length === 0) return;
    for (const candidate of matches)
      delete this.settings.documentContexts[candidate];
    await this.save();
  }
}
