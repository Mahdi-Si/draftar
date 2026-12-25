import type { Block } from './scan.ts';

/** The settings of a template that change the text of its numbers. */
export interface NumberStyle {
  /** `arabic` gives 1 and 1.1. `roman` gives I. and A., as in IEEE papers. */
  sections: 'arabic' | 'roman';
  /** `full` gives Figure 1. and Table 1. `ieee` gives Fig. 1. and TABLE I. */
  captions: 'full' | 'ieee';
}

function roman(count: number): string {
  let rest = count;
  let text = '';
  for (const [value, digits] of [[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) {
    for (; rest >= value; rest -= value) text += digits;
  }
  return text || '0';
}

const letter = (count: number) => (count > 0 && count <= 26 ? String.fromCharCode(64 + count) : String(count));

/** The number of one level in an IEEE paper, such as `II`, `B`, `1`, and `a`. */
const romanLevels = [roman, letter, String, (count: number) => letter(count).toLowerCase()];
const romanLevel = (count: number, level: number) => (romanLevels[level] ?? String)(count);

/** The number in front of a heading: `2.1`, or `II.`, `B.`, `1)`, and `a)`. */
export function sectionNumber(counters: number[], { sections }: NumberStyle): string {
  if (sections === 'arabic') return counters.join('.');
  const level = counters.length - 1;
  return `${romanLevel(counters[level]!, level)}${level < 2 ? '.' : ')'}`;
}

/** The kind and number of a block, as in the text of a link, such as `Figure 1`, `Table II` or `Lemma 2`. */
export function blockName({ kind, callout, number }: Block, { captions }: NumberStyle): string {
  if (captions === 'ieee' && kind === 'figure') return `Fig. ${number}`;
  if (captions === 'ieee' && kind === 'table') return `Table ${roman(number!)}`;
  const name = kind === 'theorem' ? callout! : kind;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${number}`;
}

/** The start of the caption of a figure or a table, such as `Figure 1.` or `TABLE II`. */
export function captionLabel(block: Block, style: NumberStyle): string {
  const name = blockName(block, style);
  return style.captions === 'ieee' && block.kind === 'table' ? name.toUpperCase() : `${name}.`;
}

/** The text of a link to a block, such as `Eq. (1)`, or null when the block has no number. */
export function referenceText(block: Block, style: NumberStyle): string | null {
  const { kind, counters, number } = block;
  if (counters) {
    if (style.sections === 'arabic') return `Section ${counters.join('.')}`;
    const [first, second, ...rest] = counters.map(romanLevel);
    return `Section ${first}${second === undefined ? '' : `-${second}`}${rest.join('')}`;
  }
  if (number === undefined || kind === 'footnote') return null;
  return kind === 'equation' ? `Eq. (${number})` : blockName(block, style);
}
