import { EditorView } from '@codemirror/view';
import {
  editorInfoField,
  EditorSuggest,
  prepareSimpleSearch,
  type App,
  type Editor,
  type EditorPosition,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
  type Plugin,
  type TFile,
} from 'obsidian';
import { openText, readPaper } from '../index/book';
import { scanPaper } from '../index/scan';
import { isPaper } from '../paper';
import { plainText, type Entry } from './bibliography';
import { loadBibliography } from './library';

/** An open citation up to the cursor. The query can hold spaces, because it can be part of a title. */
const OPEN_CITATION = /\[(?:@[^\s;,[\]@]+[ \t]*;[ \t]*)*@([^;,[\]@]*)$/;

const title = ({ fields }: Entry) => plainText(fields['title']);
const authors = ({ fields }: Entry) =>
  (fields.author ?? fields.editor ?? [])
    .map(({ name, prefix, lastName }) => name ?? [prefix, lastName].filter(Boolean).join(' '))
    .join(', ')
    .replace(/, others$/, ' et al.');

/** Removes accents, so that `Novak` finds `Novák`. */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '');

class CitationSuggest extends EditorSuggest<Entry> {
  onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
    const [open, query] = OPEN_CITATION.exec(editor.getLine(cursor.line).slice(0, cursor.ch)) ?? [];
    if (open === undefined || query === undefined || !isPaper(this.app, file)) return null;
    // Code, math, comments and properties hold no citations. The index knows this once the citation is complete.
    const before = editor.getRange({ line: 0, ch: 0 }, { line: cursor.line, ch: cursor.ch - query.length });
    const after = editor.getRange(cursor, { line: editor.lastLine() + 1, ch: 0 });
    const { citations } = scanPaper(`${before}key]${after}`);
    if (!citations.some(({ line, start }) => line === cursor.line && start === cursor.ch - open.length)) return null;
    return { start: { line: cursor.line, ch: cursor.ch - query.length }, end: cursor, query };
  }

  async getSuggestions({ file, query, editor }: EditorSuggestContext): Promise<Entry[]> {
    // The small editor in a table cell does not hold the properties of the note.
    const text = openText(this.app, file.path) ?? editor.getValue();
    const entries = await loadBibliography(this.app, readPaper(this.app, file, text), file.path);
    // A complete key needs no help. Without this check the list would open again after each choice.
    if (!entries || entries.has(query)) return [];
    const search = prepareSimpleSearch(fold(query));
    return [...entries.values()].filter((entry) => search(fold(`${entry.key} ${authors(entry)} ${title(entry)}`)));
  }

  renderSuggestion(entry: Entry, el: HTMLElement): void {
    el.createDiv({ cls: 'suggestion-title', text: title(entry) || entry.key });
    el.createDiv({ cls: 'suggestion-note', text: [entry.key, authors(entry)].filter(Boolean).join(' · ') });
  }

  selectSuggestion({ key }: Entry): void {
    if (!this.context) return;
    const { editor, start } = this.context;
    // The end of the query in the context can be older than the last letter.
    editor.replaceRange(key, start, editor.getCursor());
    const after = start.ch + key.length;
    editor.setCursor({ line: start.line, ch: editor.getLine(start.line)[after] === ']' ? after + 1 : after });
  }
}

/** Typing `; @` after a citation adds a key to it. Without the `@`, the semicolon belongs to the sentence. */
const addKey = (app: App) =>
  EditorView.inputHandler.of((view, from, to, text) => {
    const { state } = view;
    if (text !== '@' || from !== to || state.readOnly || !isPaper(app, state.field(editorInfoField, false)?.file ?? null)) return false;
    const line = state.doc.lineAt(from);
    const gap = /\](;[ \t]*)$/.exec(line.text.slice(0, from - line.from));
    if (!gap) return false;
    const end = gap.index + 1;
    if (!scanPaper(state.doc.toString()).citations.some((citation) => citation.line === line.number - 1 && citation.end === end)) return false;
    view.dispatch({
      changes: { from: line.from + gap.index, to: from, insert: `${gap[1]}@]` },
      selection: { anchor: from },
      userEvent: 'input.type',
      scrollIntoView: true,
    });
    return true;
  });

/** Offers the entries of the bibliography after `[@` in a paper note. */
export function registerCitationSuggest(plugin: Plugin): void {
  plugin.registerEditorSuggest(new CitationSuggest(plugin.app));
  plugin.registerEditorExtension(addKey(plugin.app));
}
