import type { LayoutNode, MeasuredLines } from '@pagedjs/fragmentainers';
import { AnonymousBlockNode } from '@pagedjs/fragmentainers/layout.js';
import { doc } from './handlers';

/** A line of a paragraph, in pixels of the window. */
interface Line {
  /** Top of the line height of the text, without higher boxes. */
  strut: number;
  /** Top of the letters. */
  text: number;
  top: number;
  bottom: number;
}

/**
 * Measures the lines of a paragraph with formulas. The engine looks at every letter in a formula, so it
 * takes an exponent in a fraction for a line of its own, and it guesses where a high line starts. This
 * looks at the text and at the outer boxes of the formulas only.
 */
function readLines({ measuredItems, lineHeight }: LayoutNode): MeasuredLines {
  const lines: Line[] = [];
  const texts: DOMRect[] = [];
  const boxes: Element[] = [];
  const addLine = ({ top, height }: DOMRect) => {
    const strut = top + (height - lineHeight) / 2;
    const line = lines.find((other) => Math.abs(other.strut - strut) < lineHeight / 2);
    if (line) line.text = Math.min(line.text, top);
    else lines.push({ strut, text: top, top: strut, bottom: strut + lineHeight });
  };
  const range = doc.createRange();
  for (const { element, domNode } of measuredItems) {
    // The box around a formula is as high as the text beside it.
    if (element?.matches('mjx-container')) for (const rect of element.getClientRects()) if (rect.width > 0) addLine(rect);
    if (domNode?.nodeType === Node.TEXT_NODE) {
      const parent = domNode.parentElement!;
      if (parent.closest('mjx-container')) continue;
      range.selectNodeContents(domNode);
      const rects = [...range.getClientRects()].filter(({ width }) => width > 0);
      if (parent.closest('sup, sub')) texts.push(...rects);
      else rects.forEach(addLine);
    } else if (element?.checkVisibility() && getComputedStyle(element).display !== 'inline') {
      boxes.push(element);
    }
  }
  texts.forEach(addLine);
  for (const box of boxes) {
    const { top, bottom } = box.getBoundingClientRect();
    const overlap = ({ strut }: Line) => Math.min(bottom, strut + lineHeight) - Math.max(top, strut);
    const line = lines.reduce((best, next) => (overlap(next) > overlap(best) ? next : best), lines[0]!);
    if (!line) continue;
    const { marginTop, marginBottom } = getComputedStyle(box);
    line.top = Math.min(line.top, top - parseFloat(marginTop));
    line.bottom = Math.max(line.bottom, bottom + parseFloat(marginBottom));
  }
  lines.sort((a, b) => a.strut - b.strut);
  const starts = lines.map(({ text }) => text);
  return {
    count: lines.length,
    lineHeight: lines.length > 1 ? starts.at(-1)! - starts.at(-2)! : 0,
    firstLineHeight: lineHeight,
    blockStarts: starts,
    inkBlockStarts: lines.map(({ top }) => top),
    inkBlockSizes: lines.map(({ top, bottom }) => bottom - top),
  };
}

const hasFormula = ({ measuredItems }: LayoutNode) => measuredItems.some(({ element }) => element?.matches('mjx-container'));

const engine = AnonymousBlockNode.prototype;
const { measureLines, lineBlockStarts } = engine;
const known = new WeakMap<LayoutNode, { epoch: number; lines: MeasuredLines }>();

engine.measureLines = function () {
  if (!hasFormula(this)) return measureLines.call(this);
  const epoch = this.context.layoutEpoch;
  let entry = known.get(this);
  if (entry?.epoch !== epoch) known.set(this, (entry = { epoch, lines: readLines(this) }));
  return entry.lines;
};
engine.lineBlockStarts = function () {
  return hasFormula(this) ? readLines(this).blockStarts : lineBlockStarts.call(this);
};
