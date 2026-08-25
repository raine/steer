import type {
  App,
  Editor,
  MarkdownFileInfo,
  Menu,
  WorkspaceLeaf,
} from 'obsidian';
import { DocumentContextView, CONTEXT_VIEW_TYPE } from './context/context-view';
import { DebugLogView, DEBUG_LOG_VIEW_TYPE } from './debug/log-view';
import type { DocumentContextStore } from './context/store';
import type SteerPlugin from './main';
import { registerHandoffCli } from './handoff/handler';
import { AssistantController } from './session/assistant-controller';

interface AppWithSettings extends App {
  setting: {
    open(): void;
    openTabById(id: string): void;
  };
}

export class AssistantRuntime {
  private readonly assistant: AssistantController;

  constructor(
    private readonly plugin: SteerPlugin,
    private readonly contexts: DocumentContextStore,
  ) {
    this.assistant = new AssistantController(plugin, contexts);
  }

  load(): void {
    this.plugin.registerEditorExtension(this.assistant.extension());
    this.plugin.registerView(
      DEBUG_LOG_VIEW_TYPE,
      (leaf) => new DebugLogView(leaf, this.plugin.debugLogs),
    );
    this.plugin.registerView(
      CONTEXT_VIEW_TYPE,
      (leaf) =>
        new DocumentContextView(
          leaf,
          this.contexts,
          () => this.openGlobalSettings(),
          () => this.assistant.selectionPopupSettingChanged(),
        ),
    );
    this.registerCommands();
    registerHandoffCli({
      plugin: this.plugin,
      contexts: this.contexts,
      openContextView: () => this.openContextView(),
      contextChanged: (path) => this.contextChanged(path),
    });
    this.plugin.registerEvent(
      this.plugin.app.workspace.on('editor-menu', (menu, editor, info) =>
        this.addEditorMenu(menu, editor, info),
      ),
    );
    this.plugin.registerEvent(
      this.plugin.app.workspace.on('file-open', (file) => {
        this.assistant.fileChanged(file?.path ?? null);
        this.bindContextViews();
      }),
    );
    this.plugin.registerEvent(
      this.plugin.app.workspace.on('active-leaf-change', () =>
        this.bindContextViews(),
      ),
    );
    this.plugin.registerEvent(
      this.plugin.app.vault.on('rename', (file, oldPath) => {
        void this.contexts.rename(oldPath, file.path);
        this.assistant.renamePath(oldPath, file.path);
        for (const leaf of this.plugin.app.workspace.getLeavesOfType(
          CONTEXT_VIEW_TYPE,
        )) {
          const view = leaf.view;
          if (view instanceof DocumentContextView) view.fileRenamed(file.path);
        }
      }),
    );
    this.plugin.registerEvent(
      this.plugin.app.vault.on('delete', (file) => {
        for (const leaf of this.plugin.app.workspace.getLeavesOfType(
          CONTEXT_VIEW_TYPE,
        )) {
          const view = leaf.view;
          if (view instanceof DocumentContextView) view.fileDeleted(file.path);
        }
        void this.contexts.delete(file.path);
      }),
    );
  }

  unload(): void {
    this.assistant.unload();
  }

  async openDebugEntry(entryId: string): Promise<void> {
    const leaf = this.plugin.app.workspace.openPopoutLeaf();
    await leaf.setViewState({
      type: DEBUG_LOG_VIEW_TYPE,
      active: true,
      state: { entryId },
    });
  }

  private registerCommands(): void {
    this.plugin.addCommand({
      id: 'open-assistant',
      name: 'Open assistant',
      editorCheckCallback: (checking, editor, view) =>
        this.selectionCommand(checking, editor, view, false),
    });
    this.plugin.addCommand({
      id: 'suggest-alternatives',
      name: 'Suggest alternatives',
      editorCheckCallback: (checking, editor, view) =>
        this.selectionCommand(checking, editor, view, true),
    });
    this.plugin.addCommand({
      id: 'run-action',
      name: 'Run action',
      editorCheckCallback: (checking, editor, view) =>
        this.selectionCommand(checking, editor, view, false),
    });
    this.plugin.addCommand({
      id: 'custom-instruction',
      name: 'Custom instruction',
      editorCheckCallback: (checking, editor, view) => {
        if (!view.file) return false;
        if (!checking) this.assistant.custom(editor, view.file.path);
        return true;
      },
    });
    this.plugin.addCommand({
      id: 'continue-sentence',
      name: 'Continue sentence',
      editorCheckCallback: (checking, editor, view) => {
        if (!view.file || editor.somethingSelected()) return false;
        if (!checking) this.assistant.continueSentence(editor, view.file.path);
        return true;
      },
    });
    this.plugin.addCommand({
      id: 'continue-sentence-directly',
      name: 'Continue sentence directly',
      editorCheckCallback: (checking, editor, view) => {
        if (!view.file || editor.somethingSelected()) return false;
        if (!checking)
          this.assistant.continueSentenceDirectly(editor, view.file.path);
        return true;
      },
    });
    this.plugin.addCommand({
      id: 'fill-blanks',
      name: 'Fill blanks',
      editorCheckCallback: (checking, editor, view) => {
        if (!view.file || !this.assistant.hasBlanks(editor)) return false;
        if (!checking) this.assistant.fill(editor, view.file.path);
        return true;
      },
    });
    this.plugin.addCommand({
      id: 'open-document-context',
      name: 'Steer',
      checkCallback: (checking) => {
        if (!this.plugin.app.workspace.getActiveFile()) return false;
        if (!checking) void this.openContextView();
        return true;
      },
    });
  }

  private selectionCommand(
    checking: boolean,
    editor: Editor,
    view: MarkdownFileInfo,
    suggest: boolean,
  ): boolean {
    if (!view.file || !editor.somethingSelected()) return false;
    if (!checking)
      this.assistant.openSelection(editor, view.file.path, suggest);
    return true;
  }

  private addEditorMenu(
    menu: Menu,
    editor: Editor,
    info: MarkdownFileInfo,
  ): void {
    if (!info.file) return;
    if (editor.somethingSelected()) {
      menu.addItem((item) =>
        item
          .setTitle('Open writing assistant')
          .setIcon('wand-sparkles')
          .onClick(() =>
            this.assistant.openSelection(editor, info.file?.path ?? ''),
          ),
      );
      menu.addItem((item) =>
        item
          .setTitle('Suggest alternatives')
          .onClick(() =>
            this.assistant.openSelection(editor, info.file?.path ?? '', true),
          ),
      );
    }
    menu.addItem((item) =>
      item
        .setTitle('Custom instruction')
        .setIcon('message-square-text')
        .onClick(() => this.assistant.custom(editor, info.file?.path ?? '')),
    );
    if (!editor.somethingSelected()) {
      menu.addItem((item) =>
        item
          .setTitle('Continue sentence')
          .setIcon('forward')
          .onClick(() =>
            this.assistant.continueSentence(editor, info.file?.path ?? ''),
          ),
      );
      menu.addItem((item) =>
        item
          .setTitle('Continue sentence directly')
          .setIcon('text-cursor-input')
          .onClick(() =>
            this.assistant.continueSentenceDirectly(
              editor,
              info.file?.path ?? '',
            ),
          ),
      );
    }
    if (this.assistant.hasBlanks(editor))
      menu.addItem((item) =>
        item
          .setTitle('Fill blanks')
          .onClick(() => this.assistant.fill(editor, info.file?.path ?? '')),
      );
    menu.addItem((item) =>
      item.setTitle('Steer').onClick(() => void this.openContextView()),
    );
  }

  private openGlobalSettings(): void {
    const settings = (this.plugin.app as AppWithSettings).setting;
    settings.open();
    settings.openTabById(this.plugin.manifest.id);
  }

  private async openContextView(): Promise<void> {
    const leaf =
      this.plugin.app.workspace.getLeavesOfType(CONTEXT_VIEW_TYPE)[0] ??
      (await this.plugin.app.workspace.ensureSideLeaf(
        CONTEXT_VIEW_TYPE,
        'right',
        { active: true, reveal: true },
      ));
    await this.plugin.app.workspace.revealLeaf(leaf);
    this.bindContextView(leaf);
  }

  private contextChanged(path: string): void {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType(
      CONTEXT_VIEW_TYPE,
    )) {
      const view = leaf.view;
      if (view instanceof DocumentContextView) view.contextChanged(path);
    }
  }

  private bindContextViews(): void {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType(
      CONTEXT_VIEW_TYPE,
    ))
      this.bindContextView(leaf);
  }

  private bindContextView(leaf: WorkspaceLeaf): void {
    const view = leaf.view;
    if (view instanceof DocumentContextView)
      view.bindFile(this.plugin.app.workspace.getActiveFile());
  }
}
