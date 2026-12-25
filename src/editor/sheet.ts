import { EditorSelection, Prec, StateEffect, StateField, type EditorState, type Range, type Text, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view';
import {
  Component,
  editorInfoField,
  editorLivePreviewField,
  Keymap,
  MarkdownView,
  type App,
  type Plugin,
} from 'obsidian';
import { captionLabel, sectionNumber } from '../index/format';
import { readPaper } from '../index/book';
import type { PaperNote } from '../index/note';
import { rescanLine } from '../index/scan';
import { isPaper, papers, tryBlock, turnOff } from '../paper';
import { goToEntry, handleCitations } from '../reading/citations';
import { createTitleBlock, decorateBlock, decorateInline, renderInline, TABLE_CAPTION } from '../reading/decorate';
import { captionPlugin } from './captions';
import { citationPlugin, referenceList } from './citations';
import { pointerRest, shownSelection } from './pointer';
import { footnoteNumber, footnotePlugin, referencePlugin } from './references';

export interface Sheet {
  note: PaperNote;
  /** Path of the note in the vault. */
  path: string;
  /** The selection that decides what is raw text. It can stay behind that of the editor, see `shownSelection`. */
  selection: EditorSelection;
  decorations: DecorationSet;
}

class TitleBlock extends WidgetType {
  constructor(private el: HTMLElement) {
    super();
  }

  override eq({ el }: TitleBlock): boolean {
    return el.isEqualNode(this.el);
  }

  toDOM(view: EditorView): HTMLElement {
    const el = this.el.cloneNode(true) as HTMLElement;
    el.addEventListener('click', (event) => {
      const info = view.state.field(editorInfoField);
      const link = (event.target as Element).closest('a')?.dataset['href'];
      if (link !== undefined) {
        event.preventDefault();
        void info.app.workspace.openLinkText(link, '', Keymap.isModEvent(event));
        return;
      }
      // Opens the properties of the note, where the title and the authors come from, or closes them.
      const rest = view.plugin(pointerRest)!;
      rest.ignoreAfter(event);
      if (rest.closeProperties()) return;
      if (info instanceof MarkdownView) info.setEphemeralState({ focusMetadata: true });
    });
    return el;
  }

  /** A click also sets the cursor, which shows the raw lines when Obsidian shows properties as source. The link needs no cursor. */
  override ignoreEvent({ target }: Event): boolean {
    return (target as Element).closest('a') !== null;
  }
}

class Label extends WidgetType {
  constructor(private text: string) {
    super();
  }

  override eq({ text }: Label): boolean {
    return text === this.text;
  }

  toDOM(): HTMLElement {
    return createSpan({ cls: 'lp-label', text: this.text });
  }

  /** A click sets the cursor, which shows the raw line. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** Components of the captions on the screen. The widget that is destroyed can be a later copy of the one that drew. */
const components = new WeakMap<HTMLElement, Component>();

class Caption extends WidgetType {
  constructor(
    private app: App,
    private path: string,
    private cls: string,
    private label: string,
    private markdown = '',
  ) {
    super();
  }

  override eq({ cls, label, markdown }: Caption): boolean {
    return cls === this.cls && label === this.label && markdown === this.markdown;
  }

  toDOM(): HTMLElement {
    const { app, path, cls, label, markdown } = this;
    const el = createDiv({ cls });
    if (label) el.append(createSpan({ cls: 'lp-label', text: label }), ' ');
    if (markdown) {
      const component = new Component();
      component.load();
      components.set(el, component);
      renderInline(el.createSpan(), markdown, { app, path, component });
    }
    return el;
  }

  override destroy(el: HTMLElement): void {
    components.get(el)?.unload();
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

const HIDDEN_LINE = Decoration.line({ class: 'lp-hidden' });
const FIGURE_LINE = Decoration.line({ class: 'lp-figure-line' });
const CAPTION_LINE = Decoration.line({ class: TABLE_CAPTION });

function decorate(app: App, path: string, note: PaperNote, doc: Text, selection: EditorSelection): DecorationSet {
  const { blocks, frontmatterEnd } = note.index;
  const ranges: Range<Decoration>[] = [];
  const line = (n: number) => doc.line(n + 1);
  const hasCursor = (first: number, last: number) =>
    selection.ranges.some(({ from, to }) => from <= line(last).to && to >= line(first).from);

  const { to: titleEnd } = line(frontmatterEnd);
  // A note opens with its cursor at 0, which is not yet a wish to edit the properties.
  if (!selection.ranges.some(({ from, to }) => from <= titleEnd && to > 0)) {
    ranges.push(Decoration.replace({ widget: new TitleBlock(createTitleBlock(note, true)), block: true }).range(0, titleEnd));
  }

  let calloutEnd = -1;
  for (const [n, block] of blocks.entries()) {
    const { kind, start, end, idLine, number, callout, counters } = block;
    if (start <= calloutEnd) continue; // The lines of a callout show only while the cursor is in it.
    if (callout !== undefined) calloutEnd = end;

    if (idLine !== undefined && !hasCursor(start, Math.max(end, idLine))) {
      if (idLine > end) {
        for (let hidden = end + 1; hidden <= idLine; hidden++) ranges.push(HIDDEN_LINE.range(line(hidden).from));
      } else if (callout === undefined) {
        const { from, to, text } = line(idLine);
        ranges.push(Decoration.replace({}).range(from + text.search(/\s*\^[A-Za-z0-9-]+\s*$/), to));
      }
    }
    if (kind === 'heading' && counters) {
      const attributes = { 'data-lp-number': sectionNumber(counters, note.style) };
      ranges.push(Decoration.line({ attributes }).range(line(start).from));
    } else if (kind === 'figure' && start === end) {
      // A `live` block has several lines and makes its own caption.
      const { from, text } = line(start);
      ranges.push(FIGURE_LINE.range(from));
      if (number === undefined) continue;
      if (/!\[(?!\[)/.test(text) && block.caption?.includes('[') && !hasCursor(start, end)) {
        // Obsidian's editor does not see an image when its caption has a link or a citation.
        const widget = new Caption(app, path, 'lp-figure', '', text);
        ranges.push(Decoration.replace({ widget }).range(from + text.indexOf('!['), from + text.lastIndexOf(')') + 1));
      }
      const widget = new Caption(app, path, 'lp-caption', captionLabel(block, note.style), block.caption);
      // At the end of the line, the widget would take over its line break, and CodeMirror loses that break when it reads a typed letter.
      const isLast = end + 1 === doc.lines;
      ranges.push(Decoration.widget({ widget, block: true, side: isLast ? 1 : -1 }).range(isLast ? line(end).to : line(end + 1).from));
    } else if (kind === 'table' && number !== undefined && !block.caption) {
      const widget = new Caption(app, path, TABLE_CAPTION, captionLabel(block, note.style));
      ranges.push(Decoration.widget({ widget, block: true, side: -1 }).range(line(start).from));
    } else if (kind === 'footnote' && number !== undefined && !hasCursor(start, start)) {
      const { from, text } = line(start);
      ranges.push(footnoteNumber(number).range(from + text.indexOf('[^'), from + text.indexOf(']:') + 2));
    } else if (kind === 'caption') {
      for (let each = start; each <= end; each++) ranges.push(CAPTION_LINE.range(line(each).from));
      if (!hasCursor(start, end)) {
        const from = line(start).from + line(start).text.indexOf('Table:');
        const widget = new Label(captionLabel(blocks[n + 1]!, note.style));
        ranges.push(Decoration.replace({ widget }).range(from, from + 'Table:'.length));
      }
    }
  }
  const list = referenceList(app, note, path);
  if (list) ranges.push(list.range(doc.length));
  return Decoration.set(ranges, true);
}

/** The sheet after a change in the line of the cursor that leaves all numbers and links as they are, or null after any other change. */
function follow({ note, path, selection, decorations }: Sheet, { startState, state, changes }: Transaction): Sheet | null {
  const { number, text } = state.doc.lineAt(state.selection.main.head);
  if (startState.doc.lines !== state.doc.lines) return null;
  const isInLine = ({ doc, selection }: EditorState) => {
    const { from, to } = doc.line(number);
    return selection.ranges.every((range) => from <= range.from && range.to <= to);
  };
  // What the cursor shows or hides also stays the same.
  if (!selection.eq(startState.selection) || !isInLine(startState) || !isInLine(state)) return null;
  const old = startState.doc.line(number);
  if (changes.touchesRange(0, old.from - 1) || changes.touchesRange(old.to + 1, startState.doc.length)) return null;
  const line = (n: number) => (n < 1 || n > state.doc.lines ? '' : state.doc.line(n).text);
  const index = rescanLine(note.index, number - 1, text, line(number - 1), line(number + 1));
  return index && { note: { ...note, index }, path, selection: state.selection, decorations: decorations.map(changes) };
}

/** Adds the numbers inside the equations, callouts and tables that Obsidian draws, and inside captions. */
function decorateWidgets(app: App, view: EditorView, { note, path }: Sheet, component: Component): void {
  const { blocks } = note.index;
  const decorateWidget = (el: HTMLElement) => {
    for (const link of el.findAll('a.footnote-link')) {
      const number = blocks.find(({ kind, title }) => kind === 'footnote' && title === link.dataset['footref'])?.number;
      if (number !== undefined) link.setText(String(number));
    }
    if (el.matches('.cm-table-widget, .lp-caption')) {
      decorateInline(el, { app, note, path });
      return;
    }
    const line = view.state.doc.lineAt(view.posAtDOM(el)).number - 1;
    if (el.hasClass('cm-callout')) {
      const block = blocks.find(({ callout, start }) => callout !== undefined && start === line);
      if (block) decorateBlock(el, block, { app, note, path, component });
    } else {
      const block = blocks.find(({ kind, start, end }) => kind === 'equation' && start <= line && line <= end);
      if (block?.number === undefined) el.removeAttribute('data-lp-number');
      else el.setAttribute('data-lp-number', `(${block.number})`);
    }
  };
  for (const el of view.contentDOM.findAll('.math-block, .cm-callout, .cm-table-widget, .lp-caption:not(.cm-line)')) {
    if (!el.parentElement!.closest('.cm-callout, .cm-table-widget')) tryBlock(() => decorateWidget(el));
  }
}

/** Shows papers as a sheet with live numbers in Live Preview. */
export function registerSheet(plugin: Plugin): void {
  const { app } = plugin;
  const refresh = StateEffect.define();
  const isRefresh = (tr: Transaction) => tr.reconfigured || tr.effects.some((effect) => effect.is(refresh));

  /** Reads the sheet. What the transaction did not change comes from the old one. */
  const read = (state: EditorState, old?: Sheet | null, tr?: Transaction): Sheet | null => {
    const file = state.field(editorInfoField, false)?.file ?? null;
    if (!state.field(editorLivePreviewField, false) || !isPaper(app, file)) return null;
    try {
      const known = old?.path === file.path && !(tr && isRefresh(tr)) ? old : null;
      const selection = old && tr ? shownSelection(old.selection, tr) : state.selection;
      const next = known && tr?.docChanged && selection.eq(state.selection) ? follow(known, tr) : null;
      if (next) return next;
      // A refresh reads the note again, because the numbers can come from another part of the paper.
      const note = known && !tr?.docChanged ? known.note : readPaper(app, file, state.doc.toString());
      // The small editor inside a table cell holds only the text of the cell.
      if (note.index.frontmatterEnd < 0) return null;
      return { note, path: file.path, selection, decorations: decorate(app, file.path, note, state.doc, selection) };
    } catch (error) {
      turnOff(file, error);
      return null;
    }
  };

  const sheet = StateField.define<Sheet | null>({
    create: (state) => read(state),
    update: (old, tr) => {
      if (tr.docChanged || isRefresh(tr)) return read(tr.state, old, tr);
      return old && !old.selection.eq(shownSelection(old.selection, tr)) ? read(tr.state, old, tr) : old;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value?.decorations ?? Decoration.none),
  });

  const widgets = ViewPlugin.define((view) => {
    const component = new Component();
    component.load();
    const change = papers.on('change', () => view.dispatch({ effects: refresh.of(null) }));
    const request = {
      read: () => null,
      write: () => {
        const value = view.state.field(sheet);
        try {
          if (value) decorateWidgets(app, view, value, component);
        } catch (error) {
          turnOff(app.vault.getFileByPath(value!.path)!, error);
        }
      },
    };
    view.requestMeasure(request);
    const source = () => {
      const value = view.state.field(sheet);
      return value && { app, note: value.note, path: value.path };
    };
    const stopCitations = handleCitations(view.dom, source, (key) => void goToEntry(view.scrollDOM, key));
    return {
      // Obsidian draws its widgets during any update, also one without an edit, and the numbers follow before the next frame.
      update: () => view.requestMeasure(request),
      destroy: () => {
        papers.offref(change);
        stopCitations();
        component.unload();
      },
    };
  });

  /** Moves up onto a hidden ID line. It has no height, so the usual motion would jump over it and its block. */
  const moveUp = (view: EditorView, extend: boolean): boolean => {
    const { main, ranges } = view.state.selection;
    const above = view.state.doc.lineAt(main.head).number - 2;
    const isId = view.state.field(sheet)?.note.index.blocks.some(({ end, idLine }) => idLine === above && idLine > end);
    if (!isId || ranges.length > 1) return false;
    const head = view.state.doc.line(above + 1).to;
    view.dispatch({
      selection: extend ? EditorSelection.range(main.anchor, head) : EditorSelection.cursor(head),
      scrollIntoView: true,
      userEvent: 'select',
    });
    return true;
  };
  /** A click after the text of a line puts the cursor before its ID. A new line there would take the ID away from the text. */
  const newLine = (view: EditorView): boolean => {
    const { main, ranges } = view.state.selection;
    const { to } = view.state.doc.lineAt(main.head);
    if (!view.state.field(sheet) || !main.empty || ranges.length > 1 || !/^\s+\^[A-Za-z0-9-]+\s*$/.test(view.state.sliceDoc(main.head, to))) return false;
    view.dispatch({ changes: { from: to, insert: '\n' }, selection: { anchor: to + 1 }, scrollIntoView: true, userEvent: 'input' });
    return true;
  };
  const keys = keymap.of([
    { key: 'ArrowUp', run: (view) => moveUp(view, false), shift: (view) => moveUp(view, true) },
    { key: 'Enter', run: newLine },
  ]);

  // The title block has to win over Obsidian's own way to hide the properties.
  plugin.registerEditorExtension(Prec.highest([sheet, pointerRest, keys, captionPlugin(sheet), widgets, referencePlugin(app, sheet), citationPlugin(app, sheet), footnotePlugin(sheet)]));
}
