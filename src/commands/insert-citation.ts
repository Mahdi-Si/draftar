import type { EditorView } from '@codemirror/view';
import { MarkdownView, Notice, type App, type Editor, type Plugin, type TFile } from 'obsidian';
import { loadBibliography } from '../cite/library';
import { readPaper } from '../index/book';
import { scanPaper } from '../index/scan';
import { isPaper } from '../paper';

/** Writes `[@]` behind the cursor or the selection, so that the list of the bibliography opens there. */
async function insertCitation(app: App, editor: Editor, view: MarkdownView, file: TFile): Promise<void> {
  const text = editor.getValue();
  const offset = editor.posToOffset(editor.getCursor('to'));
  const note = readPaper(app, file, text);
  // The console already shows why a file could not be read.
  const entries = await loadBibliography(app, note, file.path).catch(() => null);
  if (!entries?.size) {
    const main = note.book?.parts[0]!.file ?? file;
    new Notice(`Draftar found no entries to cite. Add the property “bibliography” to “${main.basename}”, with the name of a .bib file such as “refs.bib”.`);
    return;
  }
  // The author can go on working while a large file loads.
  if (
    app.workspace.getActiveViewOfType(MarkdownView) !== view ||
    view.file !== file ||
    view.getMode() !== 'source' ||
    editor.getValue() !== text ||
    editor.posToOffset(editor.getCursor('to')) !== offset
  ) {
    new Notice('Draftar added no citation, because the note or the cursor changed while the bibliography loaded.');
    return;
  }
  const old = scanPaper(text);
  const next = scanPaper(`${text.slice(0, offset)}[@key]${text.slice(offset)}`);
  // Inside another citation the new one would replace it, and a label can lose its block.
  if (next.citations.length !== old.citations.length + 1 || next.labels.size !== old.labels.size) {
    new Notice('Draftar cannot add a citation here. Put the cursor in normal text, outside code, formulas, comments, labels and other citations.');
    return;
  }
  // The list opens only after typing, and only in the editor that has the focus. In a table, that is the editor
  // of the cell, which is not in the public API.
  const { activeCM, cm } = editor as Editor & { activeCM: EditorView; cm: EditorView };
  // Obsidian keeps the editor of a cell also after another note replaced the table.
  const target = activeCM.dom.isConnected ? activeCM : cm;
  const from = target.state.selection.main.to;
  target.focus();
  target.dispatch({ changes: { from, insert: '[@]' }, selection: { anchor: from + 2 }, userEvent: 'input.type', scrollIntoView: true });
}

export function registerInsertCitation(plugin: Plugin): void {
  plugin.addCommand({
    id: 'insert-citation',
    name: 'Insert citation',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!isPaper(plugin.app, file) || !(context instanceof MarkdownView)) return false;
      if (!checking) void insertCitation(plugin.app, editor, context, file);
      return true;
    },
  });
}
