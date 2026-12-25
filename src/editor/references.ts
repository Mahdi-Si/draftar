import type { Extension, Range, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import type { App } from 'obsidian';
import { labelLink } from '../index/book';
import type { PaperNote } from '../index/note';
import type { Span } from '../index/scan';
import { nativeHref } from '../reading/decorate';
import type { Sheet } from './sheet';

/** A link element like those in a rendered callout, which Obsidian opens on click and previews on hover. */
class Reference extends WidgetType {
  constructor(
    private text: string,
    private href: string,
  ) {
    super();
  }

  override eq({ text, href }: Reference): boolean {
    return text === this.text && href === this.href;
  }

  toDOM(): HTMLElement {
    const { text, href } = this;
    return createEl('a', { cls: 'internal-link lp-reference', text, href, attr: { 'data-href': href } });
  }
}

/**
 * Decorates the visible parts of the text that `find` returns. `decorate` gets each one, and whether
 * the cursor is on it, which must show the text as it is.
 */
export function inlinePlugin<T extends Span>(
  sheet: StateField<Sheet | null>,
  find: (note: PaperNote) => T[],
  decorate: (sheet: Sheet, span: T, hasCursor: boolean) => Decoration | null,
): Extension {
  const read = ({ state, visibleRanges }: EditorView): DecorationSet => {
    const value = state.field(sheet);
    if (!value) return Decoration.none;
    const ranges: Range<Decoration>[] = [];
    // A comparison of line numbers is much faster than a look at the text for each span of a long note.
    const visible = visibleRanges.map(({ from, to }) => [from, to].map((at) => state.doc.lineAt(at).number - 1));
    for (const span of find(value.note)) {
      const { line, start, end } = span;
      if (!visible.some(([top, bottom]) => top! <= line && line <= bottom!)) continue;
      const { from } = state.doc.line(line + 1);
      const [first, last] = [from + start, from + end];
      // The caption of a figure is shown elsewhere, and here its text is code or an address.
      if (value.note.index.blocks.some((block) => block.kind === 'figure' && block.start <= line && line <= block.end)) continue;
      const hasCursor = value.selection.ranges.some(({ from, to }) => from <= last && first <= to);
      const decoration = decorate(value, span, hasCursor);
      if (decoration) ranges.push(decoration.range(first, last));
    }
    return Decoration.set(ranges, true);
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = read(view);
      }

      update({ view, state, startState, viewportChanged }: ViewUpdate): void {
        if (viewportChanged || state.field(sheet) !== startState.field(sheet, false)) this.decorations = read(view);
      }
    },
    { decorations: ({ decorations }) => decorations },
  );
}

/** Shows links to blocks as `Figure 1` while the cursor is elsewhere. */
export const referencePlugin = (app: App, sheet: StateField<Sheet | null>): Extension =>
  inlinePlugin(
    sheet,
    ({ index }) => index.references,
    ({ note, path: source }, { path, id, alias }, hasCursor) => {
      const label = labelLink(app, note, source, path, id);
      if (label.problem !== undefined) return Decoration.mark({ class: 'lp-broken', attributes: { 'aria-label': label.problem } });
      if (label.text === undefined || alias || hasCursor) return null;
      return Decoration.replace({ widget: new Reference(label.text, nativeHref(label, `${path}#^${id}`)) });
    },
  );

/** Shows a number in place of the name of a footnote. The name stays in the document, so that Obsidian's click and hover work. */
export const footnoteNumber = (number: number): Decoration =>
  Decoration.mark({ class: 'lp-footnote', attributes: { style: `--lp-footnote: '${number}'` } });

/** Shows the numbers of footnotes in the text while the cursor is elsewhere. */
export const footnotePlugin = (sheet: StateField<Sheet | null>): Extension =>
  inlinePlugin(
    sheet,
    ({ index }) => index.footnoteCalls.filter(({ name }) => name !== undefined),
    (_, { number }, hasCursor) => (hasCursor ? null : footnoteNumber(number)),
  );
