import { MarkdownView, type Editor, type Plugin } from 'obsidian';
import { freeLabel } from '../index/label';
import { scanPaper, THEOREMS } from '../index/scan';
import { isPaper } from '../paper';
import { openChooser } from './choose';
import { insertBlock } from './insert';

function insert(editor: Editor, type: string): void {
  // A label below the callout would go to the text that the author writes after leaving it. A proof has no number, so it needs none.
  const label = THEOREMS.has(type) ? `^${freeLabel(scanPaper(editor.getValue()), 'thm', editor.getCursor().line)}` : '';
  const block = `> [!${type}] ${label}\n> `;
  insertBlock(editor, block, '', block.length);
  editor.focus();
}

export function registerInsertTheorem(plugin: Plugin): void {
  plugin.addCommand({
    id: 'insert-theorem',
    name: 'Insert theorem',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!isPaper(plugin.app, file) || !(context instanceof MarkdownView)) return false;
      if (!checking) {
        openChooser(plugin.app, {
          items: [...THEOREMS, 'proof'],
          row: (type) => ({ title: type.charAt(0).toUpperCase() + type.slice(1) }),
          placeholder: 'Choose a theorem or a proof',
          choose: (type) => {
            // The view can show another note by now.
            if (context.file === file) insert(editor, type);
          },
        });
      }
      return true;
    },
  });
}
