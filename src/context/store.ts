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
    const context = this.settings.documentContexts[oldPath];
    if (context === undefined || oldPath === newPath) return;
    this.settings.documentContexts[newPath] = context;
    delete this.settings.documentContexts[oldPath];
    await this.save();
  }

  async delete(path: string): Promise<void> {
    if (!(path in this.settings.documentContexts)) return;
    delete this.settings.documentContexts[path];
    await this.save();
  }
}
