import { MarkdownView, Modal, Setting, type App, type Editor, type Plugin } from 'obsidian';
import { freeLabel } from '../index/label';
import { scanPaper } from '../index/scan';
import { isPaper } from '../paper';
import { insertBlock } from './insert';

class TableModal extends Modal {
  private readonly rows: HTMLInputElement;

  constructor(app: App, choose: (rows: number, columns: number) => void) {
    super(app);
    this.setTitle('Insert numbered table');
    // The browser does not submit a form while a number in it is missing, broken or outside its limits.
    const form = this.contentEl.createEl('form');
    const addNumber = (name: string, description: string, max: number) => {
      const input = createEl('input', { type: 'number', value: '3', attr: { min: 1, max, required: true } });
      const { infoEl, controlEl } = new Setting(form).setName(name).setDesc(description);
      infoEl.id = `draftar-table-${name.toLowerCase()}`;
      input.setAttribute('aria-labelledby', infoEl.id);
      controlEl.append(input);
      return input;
    };
    this.rows = addNumber('Rows', 'From 1 to 50, without the head.', 50);
    const columns = addNumber('Columns', 'From 1 to 20.', 20);
    new Setting(form).addButton((button) => button.setButtonText('Insert').setCta());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      // Closing gives the focus back, so the new selection must come after it.
      this.close();
      choose(this.rows.valueAsNumber, columns.valueAsNumber);
    });
  }

  onOpen(): void {
    this.rows.select();
  }
}

function insert(editor: Editor, rows: number, columns: number): void {
  const row = (cell: string) => `\n|${` ${cell} |`.repeat(columns)}`;
  const caption = 'Table: Caption';
  const table = `${caption}\n${row('   ')}${row('---')}${row('   ').repeat(rows)}`;
  const label = freeLabel(scanPaper(editor.getValue()), 'tbl', editor.getCursor().line);
  insertBlock(editor, table, label, 'Table: '.length, caption.length);
  editor.focus();
}

export function registerInsertTable(plugin: Plugin): void {
  plugin.addCommand({
    id: 'insert-numbered-table',
    // Obsidian has a command “Insert table”, and the `/` list shows that one first.
    name: 'Insert numbered table',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!isPaper(plugin.app, file) || !(context instanceof MarkdownView)) return false;
      if (!checking) {
        new TableModal(plugin.app, (rows, columns) => {
          // The view can show another note by now.
          if (context.file === file) insert(editor, rows, columns);
        }).open();
      }
      return true;
    },
  });
}
