import { adjustmentRatios, breakLines, forcedBreak, MAX_COST, type InputItem } from 'tex-linebreak';
import { doc } from './handlers';

/** The space between two words in em: the best width, and what a line can add or take away. These are the values of the IEEE class for LaTeX. */
const SPACE = { width: 0.35, stretch: 0.15, shrink: 0.12 };
/** What a break costs. TeX uses 50 for a hyphen; a formula has 500 or 700 there, but it stands in wider lines. */
const COST = { hyphen: 50, address: 100, formula: 200 };
/** What two lines cost that both end with a hyphen, or that differ much in their spaces. As in TeX. */
const UNEVEN = { doubleHyphenPenalty: 10_000, adjacentLooseTightPenalty: 10_000 };

const SOFT_HYPHEN = '\u00AD';
/** Scripts that need other rules: the browser breaks their lines. */
const OTHER_SCRIPT =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** A part of a text: a space, or letters with at most one place at the end where a line can break. */
const PART = /[\t\n\f\r ]+|[^\t\n\f\r ]+?(?:(?<=[\p{L}\p{N}\p{Pe}])[-\u2010\u2013\u2014](?=[\p{L}\p{Ps}])|(?=[\t\n\f\r ]|$))/gu;
/** The same in an address, which has no spaces. */
const ADDRESS_PART = /[\t\n\f\r ]+|[^\t\n\f\r ]+?(?:[/.?&=_#%:-]+(?=[^\t\n\f\r ])|(?=[\t\n\f\r ]|$))/gu;

/** What can stand after a hyphen, as in TeX. */
const LONG_ENOUGH = /^\p{L}{3}/u;
/** A space that does not break a line is a letter here. */
const SPACES = /^[\t\n\f\r ]/;

/** A place where a line ends: before a character of a text, or at a gap in a formula. */
type Spot = { text: number; at: number; hyphen?: boolean } | { gap: number };

/** The lines of one block. Texts, gaps and elements count in the order of the block. */
interface Lines {
  spots: Spot[];
  /** Elements with fixed lines, and what `word-spacing` they need. The browser makes spaces wider, but not narrower. */
  fixed: { element: number; spacing: number }[];
  /** Elements whose lines the browser breaks. */
  free: number[];
  /** The texts, from a character on, of last lines that keep their normal spaces. */
  last: { text: number; at: number }[];
}

/** One paragraph, or the text of a list item before a list in it. */
interface Run {
  items: InputItem[];
  /** The place in the block of each item that can end a line. */
  spots: Map<number, Spot>;
  /** The texts, with the count of items before each part. */
  parts: { text: number; at: number; item: number }[];
  /** Width of the widest space, because each font has its own. It is 0 without a space. */
  space: number;
  em: number;
}

/** The results by the content of a block. `css` is the template that they belong to. */
const known = { css: '', lines: new Map<string, Lines>() };
/** shortcut: it forgets all blocks at once, when a book-length paper needs more than these. */
const MOST = 5000;
const DONE = 'data-lines';

/**
 * Chooses the lines of each paragraph in `blocks` as TeX does, for the whole paragraph at once, and fixes
 * them. It also takes out all soft hyphens: a line that ends in a word gets a real hyphen. The blocks must
 * have boxes with the width that they have on the page; `width` only names it.
 */
export function fixLines(blocks: HTMLElement[], css: string, width: number): void {
  if (known.css !== css || known.lines.size > MOST) {
    Object.assign(known, { css, lines: new Map() });
    fonts.clear();
  }
  const added: { block: HTMLElement; key: string }[] = [];
  for (const block of blocks) {
    if (block.hasAttribute(DONE)) continue;
    const key = keyOf(block, width);
    block.setAttribute(DONE, '');
    const lines = known.lines.get(key);
    if (lines) {
      takeHyphens(block);
      write(block, lines);
    } else {
      added.push({ block, key });
    }
  }
  if (added.length === 0) return;
  // First all changes and then all reads, because a read after a change makes the browser lay out the text again.
  const readers = added.map(({ block }) => new Reader(block));
  for (const reader of readers) reader.prepare();
  const results = readers.map((reader) => reader.read());
  added.forEach(({ block, key }, i) => {
    known.lines.set(key, results[i]!);
    write(block, results[i]!);
  });
}

/** The width and the content of a block. Its line numbers change when lines above do. */
const keyOf = (block: HTMLElement, width: number) => `${width} ${block.outerHTML.replaceAll(/lp-line-\d+|(?<=data-line=")\d+/g, '')}`;

const elementsOf = (block: HTMLElement) => [block, ...block.querySelectorAll<HTMLElement>('*')];
const gapsOf = (block: HTMLElement) => [...block.querySelectorAll<HTMLElement>('mjx-break')];

function textsOf(block: HTMLElement): Text[] {
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  return texts;
}

/** Takes out the soft hyphens. Returns the places in each text where they were. */
function takeHyphens(block: HTMLElement): Map<Text, number[]> {
  const places = new Map<Text, number[]>();
  for (const text of textsOf(block)) {
    if (!text.data.includes(SOFT_HYPHEN)) continue;
    const parts = text.data.split(SOFT_HYPHEN);
    let at = 0;
    places.set(text, parts.slice(0, -1).map((part) => (at += part.length)));
    text.data = parts.join('');
  }
  return places;
}

/** Fixes the lines of a block. It works from the end, so that the numbers of the texts before stay right. */
function write(block: HTMLElement, { spots, fixed, free, last }: Lines): void {
  const [texts, gaps, elements] = [textsOf(block), gapsOf(block), elementsOf(block)];
  for (const { element, spacing } of fixed) {
    elements[element]!.classList.add('lp-lines');
    if (spacing < 0) elements[element]!.style.wordSpacing = `${spacing.toFixed(3)}px`;
  }
  for (const element of free) {
    elements[element]!.classList.remove('lp-lines');
    if (elements[element]!.closest('.lp-lines')) elements[element]!.classList.add('lp-free');
  }
  for (const { text, at } of last) {
    const node = texts[text]!;
    const end = at > 0 ? node.splitText(at) : node;
    const box = doc.createElement('span');
    box.className = 'lp-last';
    end.replaceWith(box);
    box.append(end);
  }
  for (const spot of spots.toReversed()) {
    if ('gap' in spot) {
      gaps[spot.gap]!.classList.add('lp-break');
      continue;
    }
    const node = texts[spot.text]!;
    if (spot.at < node.length) node.splitText(spot.at);
    const hyphen = doc.createElement('span');
    hyphen.className = 'lp-hyphen';
    hyphen.textContent = '-';
    // With a class of its own, because the text of the note can hold this element too.
    const end = doc.createElement('wbr');
    end.className = 'lp-break';
    node.after(...(spot.hyphen ? [hyphen] : []), end);
  }
}

/** The widths of the hyphen and of the parts of words that were measured before, by font. */
const fonts = new Map<string, { hyphen: number; parts: Map<string, number> }>();

function fontOf({ fontStyle, fontWeight, fontSize, fontFamily, fontKerning, fontVariant, letterSpacing, textTransform }: CSSStyleDeclaration): { hyphen: number; parts: Map<string, number> } {
  const name = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
  const key = [name, fontKerning, fontVariant, letterSpacing, textTransform].join();
  let font = fonts.get(key);
  if (!font) {
    const canvas = doc.createElement('canvas').getContext('2d')!;
    canvas.font = name;
    fonts.set(key, (font = { hyphen: canvas.measureText('-').width, parts: new Map() }));
  }
  return font;
}

/** Measures the paragraphs of a block on one long line each, and chooses their lines. */
class Reader {
  private hyphens = new Map<Text, number[]>();
  private readonly texts: Map<Text, number>;
  private readonly gaps: Map<Element, number>;
  private readonly elements: Map<Element, number>;
  /** Elements that hold text, and whether their lines can be fixed. */
  private readonly boxes = new Map<HTMLElement, boolean>();
  private readonly range = doc.createRange();
  private readonly lines: Lines = { spots: [], fixed: [], free: [], last: [] };

  constructor(private readonly block: HTMLElement) {
    this.texts = new Map(textsOf(block).map((text, i) => [text, i]));
    this.gaps = new Map(gapsOf(block).map((gap, i) => [gap, i]));
    this.elements = new Map(elementsOf(block).map((element, i) => [element, i]));
    for (const text of this.texts.keys()) {
      if (!/\S/.test(text.data) || text.parentElement!.closest('mjx-container, svg')) continue;
      let box = text.parentElement!;
      while (box !== block && getComputedStyle(box).display.startsWith('inline')) box = box.parentElement!;
      const { textAlign, whiteSpace } = getComputedStyle(box);
      if (whiteSpace !== 'normal') continue; // Such as code.
      const canFix = textAlign === 'justify' && !OTHER_SCRIPT.test(text.data);
      this.boxes.set(box, canFix && this.boxes.get(box) !== false);
    }
  }

  /** Puts each paragraph on one long line. */
  prepare(): void {
    this.hyphens = takeHyphens(this.block);
    for (const [box, canFix] of this.boxes) if (canFix) box.classList.add('lp-lines');
  }

  read(): Lines {
    for (const [box, canFix] of this.boxes) {
      const element = this.elements.get(box)!;
      const spacing = canFix ? this.readBox(box) : undefined;
      if (spacing === undefined) this.lines.free.push(element);
      else this.lines.fixed.push({ element, spacing });
    }
    this.lines.spots.sort((a, b) => ('gap' in a || 'gap' in b ? 0 : a.text - b.text || a.at - b.at));
    return this.lines;
  }

  /** Chooses the lines in an element. Returns the space to add between words, or undefined when a word is wider than the line. */
  private readBox(box: HTMLElement): number | undefined {
    const style = getComputedStyle(box);
    const width = box.getBoundingClientRect().width - sum(style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth);
    const em = parseFloat(style.fontSize);
    const runs: Run[] = [];
    const start = (): Run => {
      const run: Run = { items: [], spots: new Map(), parts: [], space: 0, em };
      runs.push(run);
      return run;
    };
    let run = start();
    const indent = parseFloat(style.textIndent);
    if (indent) run.items.push({ type: 'box', width: indent });
    const walk = (nodes: Iterable<Node>): void => {
      for (const node of nodes) {
        if (node.nodeType === Node.TEXT_NODE) this.readText(run, node as Text);
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const element = node as HTMLElement;
        const { display, position, float } = getComputedStyle(element);
        if (display === 'none' || position === 'absolute') continue;
        if (element.matches('br')) run.items.push({ type: 'glue', width: 0, stretch: MAX_COST, shrink: 0 }, forcedBreak());
        else if (element.matches('mjx-container')) this.readFormula(run, element);
        else if (display !== 'inline' && !display.startsWith('inline-') && float === 'none') run = start();
        else this.readElement(run, element, display === 'inline' && element.hasChildNodes() ? walk : undefined);
      }
    };
    walk(box.childNodes);

    const chosen = runs.map((next) => chooseLines(next, width));
    let spacing = 0;
    for (const [i, result] of chosen.entries()) {
      if (!result) return undefined;
      const { space } = runs[i]!;
      if (result.least < space) spacing = Math.min(spacing, result.least - space);
    }
    for (const [i, result] of chosen.entries()) {
      const { spots, parts, space } = runs[i]!;
      const { breaks, isLastTight } = result!;
      this.lines.spots.push(...breaks.flatMap((item) => spots.get(item) ?? []));
      if (spacing === 0 || space === 0 || isLastTight) continue;
      const end = breaks.at(-1) ?? -1;
      const seen = new Set<number>();
      for (const { text, at, item } of parts) {
        if (item <= end || seen.has(text)) continue;
        seen.add(text);
        this.lines.last.push({ text, at });
      }
    }
    return spacing;
  }

  private readElement(run: Run, element: HTMLElement, walk?: (nodes: Iterable<Node>) => void): void {
    const { marginLeft, paddingLeft, borderLeftWidth, marginRight, paddingRight, borderRightWidth } = getComputedStyle(element);
    if (!walk) {
      run.items.push({ type: 'box', width: element.getBoundingClientRect().width + sum(marginLeft, marginRight) });
      return;
    }
    const [before, after] = [sum(marginLeft, paddingLeft, borderLeftWidth), sum(marginRight, paddingRight, borderRightWidth)];
    if (before) run.items.push({ type: 'box', width: before });
    walk(element.childNodes);
    if (after) run.items.push({ type: 'box', width: after });
  }

  private readFormula(run: Run, container: HTMLElement): void {
    const { left, right } = container.getBoundingClientRect();
    let from = left;
    for (const gap of container.querySelectorAll('mjx-math[breakable] > mjx-break')) {
      const box = gap.getBoundingClientRect();
      run.items.push({ type: 'box', width: box.left - from });
      run.spots.set(run.items.length, { gap: this.gaps.get(gap)! });
      run.items.push({ type: 'penalty', width: 0, cost: COST.formula, flagged: false }, { type: 'glue', width: box.width, stretch: 0, shrink: 0 });
      from = box.right;
    }
    run.items.push({ type: 'box', width: right - from });
  }

  private readText(run: Run, text: Text): void {
    const { items, spots, em } = run;
    const style = getComputedStyle(text.parentElement!);
    const font = fontOf(style);
    const measure = (start: number, end: number): number => {
      const part = text.data.slice(start, end);
      // The start of a word can end inside a ligature. It is then narrower than a word with the same letters.
      const key = SPACES.test(text.data[end] ?? ' ') ? part : `${part}${SOFT_HYPHEN}`;
      let width = font.parts.get(key);
      // A space at the end of a text can have no width, next to another one.
      if (width === undefined || (SPACES.test(part) && (start === 0 || end === text.length))) font.parts.set(key, (width = this.measure(text, start, end)));
      return width;
    };
    const isAddress = style.wordBreak === 'break-all' || /^\w+:\/\/[^\s]+$/.test(text.data);
    const index = this.texts.get(text)!;
    const hyphens = this.hyphens.get(text) ?? [];
    const canBreak = style.whiteSpace === 'nowrap' && !text.parentElement!.closest('.lp-nobreak');
    let hyphen = 0;
    for (const { 0: part, index: at } of text.data.matchAll(isAddress ? ADDRESS_PART : PART)) {
      const end = at + part.length;
      run.parts.push({ text: index, at, item: items.length });
      if (SPACES.test(part)) {
        const width = measure(at, end);
        if (width === 0) continue;
        run.space = Math.max(run.space, width);
        if (!canBreak) items.push({ type: 'penalty', width: 0, cost: MAX_COST, flagged: false });
        else spots.set(items.length, { text: index, at: end });
        items.push({ type: 'glue', width: SPACE.width * em, stretch: SPACE.stretch * em, shrink: SPACE.shrink * em });
        continue;
      }
      let done = 0;
      for (; hyphens[hyphen]! < end; hyphen++) {
        if (!LONG_ENOUGH.test(text.data.slice(hyphens[hyphen], end))) continue;
        const width = measure(at, hyphens[hyphen]!);
        items.push({ type: 'box', width: width - done });
        spots.set(items.length, { text: index, at: hyphens[hyphen]!, hyphen: true });
        items.push({ type: 'penalty', width: font.hyphen, cost: COST.hyphen, flagged: true });
        done = width;
      }
      items.push({ type: 'box', width: measure(at, end) - done });
      if (end === text.length || SPACES.test(text.data[end]!)) continue;
      spots.set(items.length, { text: index, at: end });
      items.push({ type: 'penalty', width: 0, cost: isAddress ? COST.address : COST.hyphen, flagged: !isAddress });
    }
  }

  private measure(text: Text, start: number, end: number): number {
    this.range.setStart(text, start);
    this.range.setEnd(text, end);
    return this.range.getBoundingClientRect().width;
  }
}

const sum = (...lengths: string[]) => lengths.reduce((total, length) => total + parseFloat(length), 0);

/** The items that end a line, without the last one, and the narrowest space that a line needs. */
function chooseLines({ items, space, em }: Run, width: number): { breaks: number[]; least: number; isLastTight: boolean } | undefined {
  if (space === 0) return { breaks: [], least: Infinity, isLastTight: true };
  // The last word stays whole, because a part of a word on a line of its own looks like a mistake.
  const end = items.findLastIndex(({ type }) => type === 'glue');
  const all: InputItem[] = items.map((item, i) => (i > end && item.type === 'penalty' && item.flagged ? { ...item, cost: MAX_COST } : item));
  all.push({ type: 'glue', width: 0, stretch: MAX_COST, shrink: 0 }, forcedBreak());
  const breaks = breakLines(all, width, UNEVEN);
  const ratios = adjustmentRatios(all, width, breaks);
  if (ratios.some((ratio) => ratio < -1.001)) return undefined;
  const narrowest = Math.min(...ratios);
  const last = ratios.at(-1)!;
  return {
    breaks: breaks.slice(1, -1),
    least: narrowest < 0 ? (SPACE.width + SPACE.shrink * narrowest - 0.01) * em : (SPACE.width - 0.01) * em,
    isLastTight: last < 0,
  };
}
