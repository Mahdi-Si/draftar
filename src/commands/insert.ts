import { MarkdownView, Notice, type Editor, type Plugin } from 'obsidian';
import { EDIT_ORIGIN } from '../figures/trust';
import { freeLabel } from '../index/label';
import { scanPaper } from '../index/scan';
import { isPaper } from '../paper';

/** The markers of a callout, such as `> > `. A callout that starts in the line of a list item has other text there. */
const MARKERS = /^[ >]+(?=\[!)/;

/**
 * Puts the block and its label below the block that holds the cursor, or in the empty line of the cursor.
 * Then it selects the text from `start` to `end`, which count from the start of the new block. Without them,
 * the cursor goes to the line below the label. With `inCallout`, a block stays inside the callout at the cursor.
 * An empty `label` adds none.
 */
export function insertBlock(
  editor: Editor,
  block: string,
  label: string,
  start = `${block}\n\n^${label}\n`.length,
  end = start,
  inCallout = false,
): void {
  const note = editor.getValue();
  const raw = note.split('\n');
  let index = scanPaper(note);
  const cursor = editor.getCursor().line;
  const callout = index.blocks.findLast(
    ({ callout, start, end }) => inCallout && callout !== undefined && start <= cursor && cursor <= end && MARKERS.test(raw[start]!),
  );
  const marker = callout ? MARKERS.exec(raw[callout.start]!)![0] : '';
  const empty = marker.trimEnd();
  const markers = new RegExp(`^(?: *> ?){0,${marker.split('>').length - 1}}`);
  const inside = raw.map((line) => line.replace(markers, ''));
  if (callout) {
    // The index has no paragraphs of a callout, so its text is read as a note. There, a heading stands for its title.
    const text = inside.slice(0, callout.end + 1).fill('', 0, callout.start).with(callout.start, '#');
    index = scanPaper(text.join('\n'));
  }
  const { blocks, frontmatterEnd } = index;
  const outer = blocks.filter(({ nested }) => !nested);
  let at = outer.findLastIndex(({ start }) => start <= cursor);
  // A caption belongs to the table below it, and a block between them would part them.
  if (outer[at]?.kind === 'caption') at++;
  const line = Math.max(cursor, frontmatterEnd, outer[at]?.end ?? 0, outer[at]?.idLine ?? 0);

  const lineAt = (n: number) => inside[n]?.trim();
  const above = (lineAt(line) ? `\n${empty}\n` : lineAt(line - 1) ? `${empty}\n` : '') + marker;
  const marked = (text: string) => text.replaceAll('\n', `\n${marker}`);
  // A label needs an empty line below it. At the end of a note, a callout needs none.
  const below = lineAt(line + 1) ?? (callout && '');
  const labelText = label && `\n${empty}\n${marker}^${label}`;
  // Text that the author types in the last line of the note must not join the label.
  const last = !callout && !below && lineAt(line + 2) === undefined ? '\n' : '';
  const text = `${above}${marked(block)}${labelText}${below === '' ? '' : `\n${empty}`}${last}`;
  // The spaces of an empty line go, because they would indent the block.
  const to = { line, ch: editor.getLine(line).length };
  const from = lineAt(line) ? to : { line, ch: 0 };

  const offset = editor.posToOffset(from);
  const next = note.slice(0, offset) + text + note.slice(editor.posToOffset(to));
  /** The place in the changed note, which the editor does not know yet. */
  const place = (at: number) => {
    const markersAbove = marker.length * (block.slice(0, at).split('\n').length - 1);
    const lines = next.slice(0, offset + above.length + at + markersAbove).split('\n');
    return { line: lines.length - 1, ch: lines.at(-1)!.length };
  };
  const changed = scanPaper(next);
  const top = place(0).line;
  const added = label ? changed.labels.get(label) : changed.blocks.find(({ start, nested }) => start === top && !nested);
  if (!added || added.start < top) {
    new Notice('Draftar cannot add a block here, because a formula, code block or comment above has no end.');
    return;
  }
  editor.transaction({ changes: [{ from, to, text }], selection: { from: place(start), to: place(end) } }, EDIT_ORIGIN);
}

export function registerInsertEquation(plugin: Plugin): void {
  plugin.addCommand({
    id: 'insert-equation',
    name: 'Insert equation',
    editorCheckCallback: (checking, editor, context) => {
      if (!isPaper(plugin.app, context.file) || !(context instanceof MarkdownView)) return false;
      if (!checking) {
        const label = freeLabel(scanPaper(editor.getValue()), 'eq', editor.getCursor().line);
        insertBlock(editor, '$$\n\n$$', label, '$$\n'.length, undefined, true);
      }
      return true;
    },
  });
}
