import { EditorSelection, type Extension, type StateEffect, type StateField, type Text } from '@codemirror/state';
import { EditorView, keymap, runScopeHandlers, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { Block } from '../index/scan';
import { pointerRest } from './pointer';
import type { Sheet } from './sheet';

/** Where a caption is written. A figure without one also needs `before` and `after` around the first text. */
interface Place {
  at: number;
  before?: string;
  after?: string;
}

const IN_SHEET = '.cm-content > .lp-caption:not(.cm-line)';
/** Whether a place shows no text of the note: beside a drawn picture, in the blank that Obsidian leaves below its open source, or in the reference list. */
const hasNoText = (view: EditorView, el: Element, y: number): boolean =>
  el.closest('.lp-references') !== null ||
  el.matches('.lp-figure-line:has(> :is(.image-embed, .lp-figure))') ||
  (el === view.contentDOM &&
    view.contentDOM.findAll('.cm-image-reveal-gap').some((gap) => {
      const { top, bottom } = gap.getBoundingClientRect();
      return top <= y && y < bottom;
    }));

/** The place of a caption in the lines of an image. `letter` counts within the caption. */
function placeInImage({ from, text }: { from: number; text: string }, caption = '', letter = caption.length): Place {
  const open = text.indexOf('![');
  const isWiki = text.startsWith('![[', open);
  const end = text.lastIndexOf(isWiki ? ']]' : '](');
  const bar = text.indexOf('|', open);
  if (!caption) {
    if (isWiki) return { at: from + (bar < 0 ? end : bar), before: '|' };
    // A width such as `300` is not a caption, and it stays behind a bar.
    return { at: from + open + 2, after: end > open + 2 ? '|' : '' };
  }
  return { at: from + text.indexOf(caption, isWiki ? bar + 1 : open + 2) + letter };
}

/** The place of a caption in the settings of a `live` block. */
function placeInSettings(doc: Text, { start, end, caption }: Block, letter?: number): Place {
  const fence = doc.line(start + 1);
  let line = fence;
  do {
    if (line.number > end || /^\s*---\s*$/.test(line.text)) {
      return { at: fence.to, before: `\n${/^\s*/.exec(fence.text)![0]}caption: ` };
    }
    line = doc.line(line.number + 1);
  } while (!/^\s*caption:/.test(line.text));

  const value = line.text.indexOf(':') + 1;
  const known = caption ? line.text.indexOf(caption, value) : -1;
  if (known >= 0) return { at: line.from + known + (letter ?? caption!.length) };
  const quote = /^\s*(['"])/.exec(line.text.slice(value))?.[1];
  while (/^\s+\S/.test(doc.line(line.number + 1).text)) line = doc.line(line.number + 1);
  const text = line.text.trimEnd();
  if (quote && text.endsWith(quote)) return { at: line.from + text.length - 1 };
  return caption ? { at: line.from + text.length } : { at: line.to, before: /\s$/.test(line.text) ? '' : ' ' };
}

/** A caption paragraph has an empty line above it and below it. */
const placeAboveTable = (doc: Text, { start }: Block): Place => {
  const { to, text } = doc.line(start);
  return { at: to, before: `${text.trim() ? '\n\n' : '\n'}Table: `, after: '\n' };
};

/** The clicked letter of a caption, or undefined when the text on the screen is not the text in the note. */
function clickedLetter(el: Element, caption: string | undefined, { clientX, clientY }: MouseEvent): number | undefined {
  const shown = el.lastElementChild;
  const caret = el.doc.caretPositionFromPoint(clientX, clientY);
  if (!shown || shown.textContent !== caption || !caret || !shown.contains(caret.offsetNode)) return undefined;
  const range = el.doc.createRange();
  range.setStart(shown, 0);
  range.setEnd(caret.offsetNode, caret.offset);
  return range.toString().length;
}

/** Obsidian shows an image as one unit, and its text only through its own keys: one selects the image, and one its caption. */
export function revealImage(view: EditorView, at: number): void {
  let start = -1;
  for (const read of view.state.facet(EditorView.atomicRanges)) {
    read(view).between(at, at, (from, to) => {
      if (from < at && at < to) start = from;
    });
  }
  if (start < 0) return;
  const press = (key: string) => runScopeHandlers(view, new KeyboardEvent('keydown', { key }), 'editor');
  view.dispatch({ selection: { anchor: start } });
  press('ArrowRight');
  if (view.dom.closest('.mod-image-selected')) press('Tab');
}

/** A click on a caption below a figure puts the cursor into the text of that caption. */
export const captionPlugin = (sheet: StateField<Sheet | null>): Extension => {
  class Captions {
    /** Set until the first text of a new caption comes. */
    empty?: Place;

    constructor(private readonly view: EditorView) {
      view.contentDOM.addEventListener('click', this.click);
    }

    destroy(): void {
      this.view.contentDOM.removeEventListener('click', this.click);
    }

    update({ docChanged, state }: ViewUpdate): void {
      const { main } = state.selection;
      if (docChanged || !main.empty || main.head !== this.empty?.at) this.empty = undefined;
    }

    private click = (event: MouseEvent): void => {
      const { view } = this;
      const target = event.target as Element;
      const el = target.closest(`${IN_SHEET}, .draftar-figure figcaption`);
      const value = view.state.field(sheet);
      if (!el || !value || event.shiftKey || target.closest('a, .cm-callout')) return;
      const { doc } = view.state;
      const line = lineOf(view, el);
      const isTable = el.hasClass('lp-table-caption');
      const block = value.note.index.blocks.find(
        ({ kind, start, end }) => (isTable ? kind === 'table' && start === line + 1 : kind === 'figure' && start <= line && line <= end),
      );
      if (!block) return;
      const letter = clickedLetter(el, block.caption, event);
      let place: Place;
      if (isTable) place = placeAboveTable(doc, block);
      else if (block.start === block.end) place = placeInImage(doc.line(block.start + 1), block.caption, letter);
      else place = placeInSettings(doc, block, letter);

      const { top } = el.getBoundingClientRect();
      const rest = view.plugin(pointerRest)!;
      rest.isClick = true;
      view.focus();
      revealImage(view, place.at);
      view.dispatch({ selection: { anchor: place.at } });
      rest.isClick = false;
      // The clicked text stays under the pointer: the caption, or its source when that replaced the figure.
      let scroll: StateEffect<unknown>;
      if (el.isConnected) {
        view.scrollDOM.scrollTop += el.getBoundingClientRect().top - top;
        scroll = view.scrollSnapshot();
        if (Math.abs(el.getBoundingClientRect().top - top) > 1) rest.ignoreAfter(event);
      } else {
        const yMargin = event.clientY - view.scrollDOM.getBoundingClientRect().top - view.defaultLineHeight / 2;
        scroll = EditorView.scrollIntoView(place.at, { y: 'start', yMargin });
        rest.ignoreAfter(event);
      }
      view.dispatch({ effects: scroll });
      this.empty = block.caption ? undefined : place;
    };
  }

  return ViewPlugin.fromClass(Captions, {
    provide: (plugin) => [
      // Obsidian would delete the brackets around an empty caption, and the picture with them.
      keymap.of(['Backspace', 'Delete', 'Enter'].map((key) => ({ key, run: (view) => view.plugin(plugin)?.empty !== undefined }))),
      EditorView.inputHandler.of((view, from, to, text) => {
        const { main } = view.state.selection;
        // CodeMirror reads a letter at the end of a line as one that also replaces the line break, if a block
        // widget follows the line. Obsidian puts such widgets below open pictures and equations.
        const isBreakLost =
          text !== '' && from === main.from && to === main.to + 1 && view.state.sliceDoc(main.to, to) === '\n' && view.state.field(sheet) !== null;
        if (isBreakLost) to = main.to;
        const place = view.plugin(plugin)?.empty;
        const isEmpty = from === place?.at && to === place.at;
        if (!isBreakLost && !isEmpty) return false;
        const { before = '', after = '' } = (isEmpty && place) || {};
        view.dispatch({
          changes: { from, to, insert: before + text + after },
          selection: { anchor: from + before.length + text.length },
          userEvent: 'input.type',
        });
        return true;
      }),
      // The caption belongs to the line below its figure. A drag from it starts at the figure.
      // A double click where no text shows would select a mark beside it, and the next key would delete a picture.
      EditorView.mouseSelectionStyle.of((view, { button, target, clientX: x, clientY: y }) => {
        const el = target as Element;
        const caption = el.closest(IN_SHEET);
        if (button !== 0 || (!caption && !hasNoText(view, el, y))) return null;
        let start = caption ? view.state.doc.line(lineOf(view, caption) + 1).to : view.posAtCoords({ x, y }, false);
        return {
          get: ({ target, clientX: x, clientY: y }, extend) => {
            const head = caption?.contains(target as Node) ? start : view.posAtCoords({ x, y }, false);
            return EditorSelection.single(extend ? view.state.selection.main.anchor : start, head);
          },
          update: ({ changes }) => {
            start = changes.mapPos(start);
          },
        };
      }),
    ],
  });
};

/** The line of the figure of a caption, or the one above its table. A caption in the sheet stands at the start of the line below. */
function lineOf(view: EditorView, caption: Element): number {
  const at = view.posAtDOM(caption);
  const { number, from } = view.state.doc.lineAt(at);
  return caption.matches(IN_SHEET) && at === from ? number - 2 : number - 1;
}
