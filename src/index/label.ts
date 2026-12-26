import { scanPaper, type Block, type PaperIndex } from './scan.ts';

/** The first four words of a text, as a part of a label. It is empty when the text has no Latin letter or digit. */
const slug = (text: string) =>
  (text.normalize('NFD').replace(/[\p{M}'\u2019]/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map((word) => word.replace(/[^a-z0-9]/g, ''))
    .filter((word) => word !== '')
    .slice(0, 4)
    .join('-');

/** A label such as `eq-methods` that the note does not use, from the words or else from the nearest heading above the line. */
export function freeLabel({ blocks, labels }: PaperIndex, start: 'eq' | 'fig' | 'tbl' | 'thm' | 'sec', line: number, words = ''): string {
  const heading = blocks.findLast((block) => block.kind === 'heading' && block.start <= line);
  const label = `${start}-${slug(words) || slug(heading?.title ?? '') || 'a'}`;
  let free = label;
  for (let n = 2; labels.has(free); n++) free = `${label}-${n}`;
  return free;
}

/**
 * What a new line in the container of the block starts with: each `>` around the block stays, and the marker of
 * a list item or a footnote becomes the indent of its other lines.
 */
function containerStart({ kind, nested }: Pick<Block, 'kind' | 'nested'>, line: string): string {
  if (!nested) return '';
  let markers = /^(?:\s*(?:>|(?:[-+*]|\d+[.)])(?=\s)|\[\^[^\]\s]+\]:))*\s*/.exec(line)![0];
  // The last `>` belongs to the callout itself.
  if (kind === 'theorem' || kind === 'callout') markers = markers.replace(/>\s*$/, '');
  return markers.replace(/\[.+?\]:\s*|[^>\s]/g, (marker) => (marker.startsWith('[') ? '    ' : ' '));
}

/**
 * The text to insert, and its place, that gives the block its first label. It is null when no place is safe.
 * The block comes from a scan of this note, and lines end with `\n`.
 */
export function labelChange(note: string, { kind, nested, start, end }: Block, label: string): { line: number; ch: number; text: string } | null {
  const old = scanPaper(note);
  const target = old.blocks.findIndex((block) => block.kind === kind && block.start === start);
  const lines = note.split('\n');
  // The last line of a heading can be the row of `=` or `-` below its text.
  const line = kind === 'heading' ? start : end;
  const last = lines[line]!;

  const places: { ch: number; text: string }[] = [];
  // An own line below `$$x$$` would split its paragraph, and the scan does not show paragraphs inside other blocks.
  if (kind !== 'heading' && !(kind === 'equation' && start === end)) {
    const container = containerStart({ kind, nested }, lines[start]!);
    // A block can stand up to three spaces deeper than its container, and a label cannot.
    for (let extra = 0; extra <= 3 && container.endsWith(' '.repeat(extra)); extra++) {
      const from = container.slice(0, container.length - extra);
      const empty = `\n${from.trimEnd()}`;
      places.push({ ch: last.length, text: `${empty}\n${from}^${label}${/^[\s>]*$/.test(lines[line + 1] ?? '') ? '' : empty}` });
    }
  }
  // The `##` that can close a heading must stay last.
  if (kind === 'heading') places.push({ ch: last.search(/(?:[ \t]+#+)?[ \t]*$/), text: ` ^${label}` });
  places.push({ ch: last.length, text: ` ^${label}` });

  const key = label.toLowerCase();
  const place = places.find(({ ch, text }) => {
    const { blocks, labels } = scanPaper(lines.with(line, last.slice(0, ch) + text + last.slice(ch)).join('\n'));
    const added = text.split('\n').length - 1;
    return (
      blocks.length === old.blocks.length &&
      blocks.every((block, n) => {
        const before = old.blocks[n]!;
        return (
          block.kind === before.kind &&
          block.start === before.start + (before.start > line ? added : 0) &&
          block.nested === before.nested &&
          block.title === before.title &&
          block.caption === before.caption &&
          block.id === (n === target ? label : before.id)
        );
      }) &&
      // A label in a list belongs to the whole list, which has no ID of its own.
      labels.size === old.labels.size + 1 &&
      [...labels].every(([id, block]) => blocks.indexOf(block) === (id === key ? target : old.blocks.indexOf(old.labels.get(id)!)))
    );
  });
  return place ? { line, ...place } : null;
}
