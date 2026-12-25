import { MarkdownView, Modal, normalizePath, Notice, Setting, type App, type Plugin, type TFile } from 'obsidian';
import { isPaper } from '../paper';
import type { Sources } from './notes';

/** Adds a command that exports the active paper note. `run` gets the text with the words that Obsidian has not saved yet. */
export function addExportCommand(plugin: Plugin, id: string, name: string, run: (file: TFile, text: string) => Promise<void>): void {
  const { app } = plugin;
  const start = async (file: TFile) => {
    const view = app.workspace.getActiveViewOfType(MarkdownView);
    await run(file, view?.file === file ? view.getViewData() : await app.vault.cachedRead(file));
  };
  plugin.addCommand({
    id,
    name,
    checkCallback: (checking) => {
      const file = app.workspace.getActiveFile();
      if (!file || !isPaper(app, file)) return false;
      if (!checking) {
        start(file).catch((error: unknown) => {
          console.error(error);
          new Notice(`The export failed. ${error instanceof Error ? error.message : ''}`);
        });
      }
      return true;
    },
  });
}

export interface ExportTask extends Sources {
  title: string;
  /** What the author writes the path of. */
  kind: 'file' | 'folder';
  /** The path in the vault that the dialog suggests. */
  path: string;
  /** What the exported file cannot show. */
  problems: string[];
  /** A choice of the author, which is off at the start. */
  choice?: { name: string; description: string; change: (isOn: boolean) => void } | undefined;
  /** The reason why the export must not write to this path, or null. */
  refuse: (target: string) => Promise<string | null>;
  /** What happens to something that is already there. */
  replacing: (target: string) => string;
  /** Changes the target in its last step only. When `signal` aborts, it rejects and leaves the target as it was. */
  write: (target: string, signal: AbortSignal) => Promise<void>;
}

/** Asks for the path, and shows what the export cannot keep before it writes anything. */
export class ExportDialog extends Modal {
  private readonly closed = new AbortController();

  constructor(
    app: App,
    private readonly task: ExportTask,
  ) {
    super(app);
    const { title, kind, notes, files, problems, choice, write, replacing } = task;
    let { path } = task;
    this.setTitle(title);
    this.modalEl.addClass('draftar-export');
    const { contentEl } = this;
    const { signal } = this.closed;
    let replaces = '';
    const message = createEl('p', { cls: 'draftar-export-message', attr: { role: 'alert' } });
    new Setting(contentEl)
      .setName(kind === 'file' ? 'File in the vault' : 'Folder in the vault')
      .addText((text) => {
        text.setValue(path).onChange((value) => (path = value));
        text.inputEl.addEventListener('keydown', ({ key, isComposing, repeat }) => {
          // A key that is held down must not answer the question about a file that is already there.
          if (key === 'Enter' && !isComposing && !repeat) start.click();
        });
      });
    if (choice) {
      new Setting(contentEl).setName(choice.name).setDesc(choice.description).addToggle((toggle) => toggle.onChange(choice.change));
    }
    const holds = `${kind === 'file' ? 'This file' : 'This folder'} will also hold`;
    if (files.length > 0) contentEl.createEl('p', { cls: 'draftar-export-files', text: `${holds} what these files show: ${files.join(', ')}.` });
    if (notes.length > 0) {
      contentEl.createEl('p', { text: `${holds} text from:` });
      const list = contentEl.createEl('ul', { cls: 'draftar-export-notes' });
      for (const text of notes) list.createEl('li', { text });
    }
    if (problems.length > 0) {
      contentEl.createEl('p', { text: 'Check these places in the exported file:' });
      const list = contentEl.createEl('ul');
      for (const text of problems) list.createEl('li', { text });
    }
    contentEl.append(message);
    let start: HTMLButtonElement;
    new Setting(contentEl).addButton((button) => {
      start = button.buttonEl;
      button
        .setButtonText('Export')
        .setCta()
        .onClick(async () => {
          button.setDisabled(true);
          try {
            const target = normalizePath(path.trim());
            const refusal = await this.refuse(target);
            if (refusal) message.setText(refusal);
            else if (replaces !== target && (await app.vault.adapter.exists(target))) {
              replaces = target;
              message.setText(replacing(target));
              button.setButtonText('Replace');
              return;
            } else {
              await write(target, signal);
              this.close();
            }
            button.setButtonText('Export');
            replaces = '';
          } catch (error) {
            if (signal.aborted) return;
            console.error(error);
            message.setText(`The export failed. ${(error as Error).message}`);
          } finally {
            button.setDisabled(false);
          }
        });
    });
  }

  onClose(): void {
    this.closed.abort();
  }

  private async refuse(target: string): Promise<string | null> {
    const parts = target.split('/');
    if (target === '' || target === '/' || parts.includes('..') || parts[0] === this.app.vault.configDir) return `Write the path of a ${this.task.kind} in this vault.`;
    return await this.task.refuse(target);
  }
}
