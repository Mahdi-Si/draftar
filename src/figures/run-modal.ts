import { Modal, type App } from 'obsidian';
import type { Program } from './block';

/** A second click that was meant for the note must not reach the button. It counts from when the reader can see the code. */
const WAIT_MS = 500;

/**
 * Shows the code of a figure before it runs. The question in the note is not enough, because the
 * note can cover it with its own HTML.
 */
export class RunModal extends Modal {
  private readonly run: HTMLButtonElement;

  constructor(app: App, { code, data, isWidget, values = '{}' }: Program, onRun: () => void) {
    super(app);
    this.setTitle('Run this figure?');
    this.modalEl.addClass('draftar-run');
    const { contentEl } = this;
    contentEl.createEl('p', { text: 'This program came with the note. Run it only if you trust where the note came from.' });
    if (isWidget) contentEl.createEl('p', { text: 'It is a widget: it gets your clicks and keys inside its own box.' });
    if (data.length > 0) {
      contentEl.createEl('p', { text: 'It can read these files of your vault, also when their content changes later:' });
      const list = contentEl.createEl('ul');
      for (const { path } of data) list.createEl('li', { text: path });
    }
    if (values !== '{}') {
      contentEl.createEl('p', { text: 'It starts with these values:' });
      contentEl.createEl('pre', { text: JSON.stringify(JSON.parse(values), null, 2), cls: 'draftar-run-values', attr: { tabindex: 0 } });
      contentEl.createEl('p', { text: 'Its code:' });
    }
    contentEl.createEl('pre', { text: code, attr: { tabindex: 0 } });
    const buttons = contentEl.createDiv('modal-button-container');
    this.run = buttons.createEl('button', { text: 'Run', cls: 'mod-cta', attr: { disabled: true } });
    this.run.addEventListener('click', () => {
      this.close();
      onRun();
    });
    buttons.createEl('button', { text: 'Cancel' }).addEventListener('click', () => this.close());
  }

  onOpen(): void {
    const win = this.modalEl.win;
    // The second frame starts after the first one is on the screen, and very long code makes that late.
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => win.setTimeout(() => (this.run.disabled = false), WAIT_MS)));
  }
}
