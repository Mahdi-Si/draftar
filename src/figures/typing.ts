import { Prec, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { editorInfoField, type App } from 'obsidian';
import { isPaper } from '../paper';
import { liveSections } from './block';

/** Obsidian types these in pairs, as Markdown needs them. In code, the second one is an error. */
const MARKS = new Set(['*', '_', '`']);

/** Types single marks inside `live` blocks. */
export const plainMarks = (app: App): Extension =>
  Prec.highest(
    EditorView.inputHandler.of((view, _from, _to, text) => {
      const { state } = view;
      if (!MARKS.has(text) || state.readOnly || view.composing || !isPaper(app, state.field(editorInfoField, false)?.file ?? null)) return false;
      const line = state.doc.lineAt(state.selection.main.head).number - 1;
      if (!liveSections(state.doc.toString()).some(({ block }) => block.start < line && line <= block.end)) return false;
      view.dispatch(state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true });
      return true;
    }),
  );
