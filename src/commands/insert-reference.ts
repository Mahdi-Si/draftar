import { MarkdownView, Notice, type Editor, type Plugin } from 'obsidian';
import { EDIT_ORIGIN } from '../figures/trust';
import { readPaper } from '../index/book';
import { referenceText } from '../index/format';
import { freeLabel, labelChange } from '../index/label';
import type { PaperNote } from '../index/note';
import { scanPaper, type Block, type PaperIndex } from '../index/scan';
import { isPaper } from '../paper';
import { openChooser, type Row } from './choose';

/** The start of an automatic label for each kind of block that a link can show. */
const STARTS = { heading: 'sec', equation: 'eq', figure: 'fig', table: 'tbl', theorem: 'thm' } as const;
type Target = Block & { kind: keyof typeof STARTS };

/** A heading has no counters when its author took its number away. */
const isTarget = (block: Block): block is Target => block.kind in STARTS && (block.kind !== 'heading' || block.counters !== undefined);

/** A block of another chapter gets no label from here, so it must have one that leads to it and shows a number. */
const canLink = (block: Target, { index, style }: PaperNote) =>
  block.id !== undefined && index.labels.get(block.id.toLowerCase()) === block && referenceText(block, style) !== null;

/** The caption or the title, or else the text of the block. */
function contentOf({ kind, title, caption, start, end }: Target, lines: string[]): string {
  if (kind === 'heading') return title!;
  if (caption) return caption;
  const source = lines.slice(start, end + 1).map((line) => line.replace(/^[\s>]+/, '')).join(' ');
  if (kind === 'equation') return (/\$\$(.*)\$\$/.exec(source)?.[1] ?? source).trim();
  return source.replace(/^\[![^\]]*\][+-]?\s*/, '');
}

function rowOf(block: Target, { style }: PaperNote, lines: string[]): Row {
  const name = `${block.kind.charAt(0).toUpperCase()}${block.kind.slice(1)}`;
  return { title: referenceText(block, style) ?? `${name}, no number yet`, note: contentOf(block, lines) };
}

/** What a link in a wrong place would change, such as a formula that loses its end or a label that moves to another block. */
const structure = ({ frontmatterEnd, blocks, labels, citations, footnoteCalls }: PaperIndex) =>
  JSON.stringify([
    frontmatterEnd,
    blocks.filter(({ kind }) => kind in STARTS).map(({ kind, id, number }) => [kind, id, number]),
    [...labels].map(([id, { kind }]) => [id, kind]),
    citations.length,
    footnoteCalls.length,
  ]);

/** Whether the place is in a link such as `[text](address)`, which the scan does not report. */
const isInLink = (line: string, ch: number) =>
  [...line.matchAll(/(?<!!)\[[^\]]*\]\([^)]*\)/g)].some(({ 0: link, index }) => index < ch && ch < index + link.length);

/**
 * Writes the link behind the cursor or the selection, and a label when the block has none. Returns why it cannot.
 * `path` leads to the chapter that holds the block, and is empty for this note.
 */
function insertReference(editor: Editor, note: string, { index, style }: PaperNote, block: Target, path: string): string | undefined {
  // Obsidian allows these characters in a name, but they end the path of a link.
  if (/[#^|[\]]/.test(path)) return `A link cannot lead to “${path}”, because the name has one of the characters # ^ | [ ]. Rename the note or its folder.`;
  const { kind, id, start, title, caption } = block;
  if (id !== undefined) {
    const change = 'Change it with the command “Change label”.';
    if (index.labels.get(id.toLowerCase()) !== block) return `A later block has the label ^${id} too, and a link would go there. ${change}`;
    if (referenceText(block, style) === null) return `The label ^${id} gives this ${kind} no number. ${change}`;
  }
  const label = id ?? freeLabel(index, STARTS[kind], start, title || caption);
  const added = id === undefined ? labelChange(note, block, label) : undefined;
  if (added === null) return `Draftar found no safe place for a label of this ${kind}. Put empty lines around it, and try again.`;

  const cursor = editor.getCursor('to');
  const link = `[[${path}#^${label}]]`;
  const at = editor.posToOffset(cursor);
  const labelAt = added ? editor.posToOffset(added) : 0;
  const text = added?.text ?? '';
  const labelled = note.slice(0, labelAt) + text + note.slice(labelAt);
  // At the same place, the link comes first, because a label must be last in its line.
  const linkAt = labelAt < at ? at + text.length : at;
  const next = labelled.slice(0, linkAt) + link + labelled.slice(linkAt);

  const before = next.slice(0, linkAt).split('\n');
  const [line, ch] = [before.length - 1, before.at(-1)!.length];
  const after = scanPaper(next);
  const isLink = after.references.some((found) => found.line === line && found.start === ch && found.end === ch + link.length);
  if (!isLink || structure(after) !== structure(scanPaper(labelled)) || isInLink(editor.getLine(cursor.line), cursor.ch)) {
    return 'Draftar cannot add a reference here. Put the cursor in normal text, and not in code, a formula, a label or another link.';
  }
  const changes = [{ from: cursor, text: link }, ...(added ? [{ from: added, text }] : [])];
  editor.transaction({ changes, selection: { from: { line, ch: ch + link.length } } }, EDIT_ORIGIN);
  return undefined;
}

export function registerInsertReference(plugin: Plugin): void {
  const { app } = plugin;
  plugin.addCommand({
    id: 'insert-reference',
    name: 'Insert reference',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!isPaper(app, file) || !(context instanceof MarkdownView)) return false;
      if (!checking) {
        const text = editor.getValue();
        const note = readPaper(app, file, text);
        const parts = note.book?.parts ?? [{ file, text, note }];
        openChooser(app, {
          items: parts.flatMap((part) => {
            const isOwn = part.file === file;
            // The saved text of a chapter can have the line ends of Windows.
            const lines = part.text.split(/\r\n?|\n/);
            const blocks = part.note.index.blocks.filter(isTarget).filter((block) => isOwn || canLink(block, part.note));
            return blocks.map((block) => ({ block, part, isOwn, lines }));
          }),
          row: ({ block, part, isOwn, lines }) => {
            const row = rowOf(block, part.note, lines);
            return isOwn ? row : { ...row, note: `${part.file.basename} · ${row.note}` };
          },
          placeholder: 'Search for a number or a part of the content',
          empty: 'This note has no section, equation, figure, table or theorem yet.',
          choose: ({ block, part, isOwn }) => {
            // The view can show another note by now, and a sync can change the text.
            const isSame = context.file === file && editor.getValue() === text;
            const path = isOwn ? '' : app.metadataCache.fileToLinktext(part.file, file.path, true);
            const problem = isSame ? insertReference(editor, text, part.note, block, path) : 'The note changed while the list was open. Run the command again.';
            if (problem !== undefined) new Notice(problem);
          },
        });
      }
      return true;
    },
  });
}
