import { Fragmenter } from '@pagedjs/fragmentainers';
import { RegionConstraints } from '@pagedjs/fragmentainers/resolvers.js';
import { loadFonts } from '../fonts/text';
import { copyFloats, findChange, isSameStart, lastStart, shiftLines, type Change, type PageStart } from './change';
import { PageLinks, writeFurniture } from './furniture';
import type { Warning } from './fit';
import { createBox, doc, Floats, Footnotes, heightOf, RepeatedHeader, Supply, type Size } from './handlers';
import { fixLines } from './linebreak';
import './measure';
import pageCss from './page.css';

/** One block of the note as finished HTML. */
export interface PageBlock {
  /** First source line, from 0. Each part of `el` on the pages keeps it in `data-line`. */
  line: number;
  /** The composer copies it, so the caller can keep it for the next layout. */
  el: HTMLElement;
  /** Moves to the top of the next column, as a figure does, or to the top of this one when no text comes before it. */
  float?: boolean;
  /** A float that spans all columns, at the top of the next page. */
  wide?: boolean;
  /** Name of a footnote, which stands in the column of the first `sup[data-note]` with this name. */
  note?: string;
}

export interface Template {
  css: string;
  columns: number;
}

/** Finished pages. They need `css` and no other style, on screen and in print. */
export interface Layout {
  pages: HTMLElement[];
  css: string;
  /**
   * The device pixels per CSS pixel of the layout. The browser rounds widths to device pixels, so at
   * another ratio a few lines break one word earlier or later. To show the pages at another size, use
   * a transform, which does not break lines again.
   */
  pixelRatio: number;
  warnings: Warning[];
}

/** What the next layout of the same note needs. */
interface State {
  blocks: PageBlock[];
  template: Template;
  starts: PageStart[];
}
const states = new WeakMap<Layout, State>();
/** An older layout, and what changed after it. */
interface Previous extends State {
  layout: Layout;
  change: Change;
}

/** The share of a page or a column that floats can fill when text still follows, as in LaTeX. */
const MAX_FLOATS = 0.7;
/**
 * The columns of the last page get the same height when each one loses at least this share of its
 * height. They keep at least as much, because a lower column could have no room for a heading with two lines.
 */
const MIN_BALANCED = 0.1;
/**
 * After this time, the layout lets other work in before its next step. The longest steps take about
 * 5 ms, and the author must not wait more than 8 ms for a key.
 */
const STEP_MS = 1;

/**
 * Lays out blocks on real pages. Rejects with the reason of `signal` when that aborts.
 * The layout happens in Obsidian's main window; the pages can then move to any window.
 *
 * With the last layout of the same note, it lays out only the pages that change. It returns `last` itself
 * when nothing changed. Otherwise the new layout takes pages from it, so `last` is of no more use.
 */
export async function composePages(blocks: PageBlock[], template: Template, signal?: AbortSignal, last?: Layout): Promise<Layout> {
  const pause = createPause(signal);
  let previous: Previous | undefined;
  const state = last && states.get(last);
  if (state && state.template.css === template.css && state.template.columns === template.columns && last.pixelRatio === window.devicePixelRatio) {
    const change = await findChange(state.blocks, blocks, pause);
    if (!change) return last;
    previous = { ...state, layout: last, change };
  }
  let layout = await layOut(blocks, template, new Map(), pause, previous);
  if (last) states.delete(last);
  // A page link got more or fewer digits than the space that was kept for it.
  const known = PageLinks.write(layout.pages);
  if (known) {
    layout = await layOut(blocks, template, known, pause);
    PageLinks.write(layout.pages);
  }
  writeFurniture(layout.pages);
  return layout;
}

/** Returns a function that ends a step of long work, so that typing can come first. It rejects when `signal` aborts. */
export function createPause(signal?: AbortSignal): () => Promise<void> {
  let start = performance.now();
  return async () => {
    signal?.throwIfAborted();
    if (performance.now() - start < STEP_MS) return;
    await yieldThread();
    signal?.throwIfAborted();
    start = performance.now();
  };
}

/** Sizes of a page in pixels. */
interface PageSize {
  width: number;
  height: number;
  /** The width of the text in one column, and across all columns. */
  column: number;
  text: number;
}
const sizes = new Map<string, PageSize>();

export function pageSize({ css, columns }: Template): PageSize {
  let known = sizes.get(css);
  if (!known) {
    const { host, root } = createHost([pageCss, css].join('\n'));
    const boxes = new PageBoxes(root, { css, columns });
    doc.body.append(host);
    boxes.open();
    const page = boxes.pages[0]!;
    const { width, height } = page.getBoundingClientRect();
    known = { width, height, column: boxes.plain.inlineSize, text: measure(page.querySelector('.lp-page-body')!).inlineSize };
    host.remove();
    sizes.set(css, known);
  }
  return known;
}

/** The place where the browser measures pages. Its shadow root keeps the theme's styles out. */
function createHost(css: string): { host: HTMLElement; root: ShadowRoot } {
  const host = createBox('lp-page-host');
  const root = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  return { host, root };
}

async function layOut(
  blocks: PageBlock[],
  template: Template,
  known: ReadonlyMap<string, string>,
  pause: () => Promise<void>,
  previous?: Previous,
): Promise<Layout> {
  const start = previous && lastStart(previous.starts, previous.blocks, previous.change);
  const css = [mathCss(), pageCss, template.css].join('\n');
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  const engineSheet = new CSSStyleSheet();

  // With a sheet of its own, because the engine rewrites the rules of the sheet that it gets.
  const { host, root } = createHost(css);
  const boxes = new PageBoxes(root, template);
  const text = createBox('lp-text');
  const notes = new Map<string, HTMLElement>();
  const links = new PageLinks(known);
  /** The index of the first block in the text. */
  let first = start?.block;
  if (start) {
    boxes.pages.push(...previous.layout.pages.slice(0, start.page));
    boxes.waiting.push(...copyFloats(start.waiting));
    text.append(createBox('lp-before')); // The next block is not the first one of the text.
  }
  for (const [i, { el, float, wide, note }] of blocks.entries()) {
    if (note === undefined ? i < (start?.block ?? 0) : start?.notes.includes(note)) continue;
    await pause();
    const copy = el.cloneNode(true) as HTMLElement;
    // With one column, only the title needs the whole width.
    const isWide = wide === true && (template.columns > 1 || i === 0);
    copy.toggleAttribute('data-wide', isWide);
    copy.toggleAttribute('data-float', isWide || float === true);
    links.add(copy);
    if (note !== undefined) notes.set(note, copy);
    else if (copy.hasAttribute('data-float') && !text.hasChildNodes()) boxes.waiting.push(copy); // Such as the title.
    else {
      first ??= i;
      text.append(copy);
    }
  }
  const content = doc.createDocumentFragment();
  content.append(text);

  // The engine also adds the styles to Obsidian's own document, which must not get them.
  const { adoptedStyleSheets } = doc;
  const adopted = [...adoptedStyleSheets];
  const flow = new Fragmenter(content, {
    styles: [sheet],
    styleSheet: engineSheet,
    resolver: {
      resolve: (index) => {
        // The engine makes an empty column first when the text does not start at the first page.
        const { el, size } = boxes.columns[start ? Math.max(index - 1, 0) : index]!;
        return new RegionConstraints({ regionIndex: index, element: el, contentArea: size });
      },
    },
    handlers: [Supply, Floats, RepeatedHeader, Footnotes],
    text,
    css: template.css,
    notes,
    start: start?.token,
    done: start?.notes ?? [],
    waiting: boxes.waiting,
    columns: template.columns,
  });
  doc.adoptedStyleSheets = adopted;

  doc.body.append(host);
  try {
    await loadFonts(doc);
    await flow.preloadFonts();
    /** The content of each column. */
    const filled: HTMLElement[] = [];
    await pause();
    flow.layout();
    const supply = flow.handlers.get(Supply)!;
    const floats = flow.handlers.get(Floats)!;
    const footnotes = flow.handlers.get(Footnotes)!;
    const starts = previous && start ? previous.starts.slice(0, previous.starts.indexOf(start) + 1) : [];
    /** The page of the old layout from which on nothing changes. */
    let rest: PageStart | undefined;
    do {
      boxes.waiting.push(...floats.take());
      const token = flow.fragments.at(-1)?.breakToken;
      if (token && boxes.free.length === 0 && !floats.isBusy && !footnotes.isBusy) {
        const saved = supply.save(token);
        if (saved) {
          const next = { page: boxes.pages.length, block: first! + saved.block, token: saved.token, waiting: copyFloats(boxes.waiting), notes: [...footnotes.done], isFirm: boxes.isFirm };
          rest = previous && findRest(previous, next, blocks.length);
          if (rest) break;
          starts.push(next);
        }
      }
      while (boxes.columns.length === filled.length) {
        await pause();
        // Without text to fill the columns, a long table could no longer let the floats go first.
        boxes.open(floats.isAtReferences || (floats.moved !== null && supply.isAtEnd));
      }
      do {
        await pause();
        links.guess(boxes.pages.length, (id) => {
          const place = `#${CSS.escape(id)}`;
          const page = boxes.pages.slice(0, start?.page ?? 0).findIndex((old) => old.querySelector(place)) + 1;
          return page || boxes.columns[filled.findIndex((part) => part.querySelector(place))]?.page;
        });
        while (supply.fixLines(boxes.plain, boxes.free.length + 1)) await pause();
      } while (supply.grow(boxes.plain, boxes.free.length + 1));
      if (start && filled.length === 0) flow.next();
      boxes.balance(supply.rest(flow.fragments.at(-1)?.breakToken ?? null, boxes.plain), footnotes);
      filled.push(flow.next().value!);
      boxes.columns.at(-1)!.used = flow.fragments.at(-1)!.blockSize + footnotes.height;
    } while (!flow.fragments.at(-1)!.isLast);
    if (!rest) boxes.waiting.push(...floats.take());
    if (!rest && boxes.waiting.length === 0) boxes.trim();
    while (!rest && boxes.waiting.length > 0) {
      await pause();
      boxes.open(true);
    }

    // Filled last, so that the browser does not lay out finished pages again for each new one.
    host.remove();
    for (const [i, part] of filled.entries()) {
      await pause();
      boxes.columns[i]!.el.append(...part.childNodes);
      if (template.columns > 1) boxes.lift(boxes.columns[i]!);
    }
    const { pages } = boxes;
    for (const page of pages) page.querySelectorAll('img').forEach((image) => image.removeAttribute('loading'));
    const warnings = [...supply.warnings];
    if (previous) {
      const { layout, change, starts: old } = previous;
      const added = blocks.length - previous.blocks.length;
      // The footnotes on these pages come from the end of the note.
      if (start) shiftLines(pages.slice(0, start.page), change.shift);
      if (start) warnings.unshift(...layout.warnings.filter(({ line }) => line < blocks[start.block]!.line));
      if (rest) {
        const from = previous.blocks[rest.block]!.line;
        for (const { line, message } of layout.warnings) if (line >= from) warnings.push({ line: change.shift(line), message });
        const last = layout.pages.slice(rest.page);
        shiftLines(last, change.shift);
        const moved = pages.length - rest.page;
        for (const next of old.slice(old.indexOf(rest))) {
          starts.push({ ...next, page: next.page + moved, block: next.block + added, waiting: copyFloats(next.waiting, change.shift) });
        }
        pages.push(...last);
      }
    }
    const result = { pages, css: finalCss([sheet, engineSheet]), pixelRatio: window.devicePixelRatio, warnings };
    states.set(result, { blocks, template, starts });
    return result;
  } finally {
    host.remove();
    flow.destroy();
  }
}

/** The page of the last layout that starts as the next one does now, when the text after it is the same. */
function findRest({ blocks, change, starts }: Previous, now: PageStart, count: number): PageStart | undefined {
  if (now.block < count - change.same) return undefined;
  const block = now.block + blocks.length - count;
  return starts.find((old) => old.block === block && isSameStart(old, now, change.shift));
}

/** The empty pages of a layout. They grow column by column, with the floats at the top. */
class PageBoxes {
  readonly pages: HTMLElement[] = [];
  /** The columns that take text. `cut` is what `balance` took away, and `used` is the height of the content. */
  readonly columns: { el: HTMLElement; size: Size; page: number; cut?: number; used?: number }[] = [];
  /** Floats without a place yet, in the order of the text. No float overtakes another one. */
  readonly waiting: HTMLElement[] = [];
  /** The size of a column without floats. */
  plain!: Size;
  /** The columns of the last page that are still free, and the size of a column below its wide floats. */
  free: HTMLElement[] = [];
  private size!: Size;
  /** The space below each kind of float. */
  private readonly margins = new Map<string, number>();

  constructor(private readonly root: ShadowRoot, private readonly template: Template) {}

  /**
   * Whether `balance` would leave the newest page as it is, also when less text follows. It would not when
   * some of its columns have much empty space, such as above a high equation.
   */
  get isFirm(): boolean {
    const page = this.columns.filter((column) => column.page === this.pages.length);
    return this.columns.every(({ cut }) => cut === undefined) && page.slice(0, -1).every((_, i) => {
      const last = page.slice(i);
      return last.reduce((sum, { size, used = 0 }) => sum + size.blockSize - used, 0) < this.plain.blockSize * MIN_BALANCED * last.length;
    });
  }

  /**
   * Starts a page or a column, with the floats at its top that fit. Not every call gives a column for
   * text, because a large float gets a page or a column of its own. With `isFlush`, the floats can fill
   * everything, and only a column after the last of them takes text.
   */
  open(isFlush = false): void {
    if (this.free.length === 0 || (isFlush && isWide(this.waiting[0]))) {
      this.addPage(isFlush);
      return;
    }
    const [top, el] = this.free.shift()!.children as unknown as [HTMLElement, HTMLElement];
    const size = this.place(top, el, this.size, isFlush);
    if (size && this.waiting.length > 0 && isFlush) return;
    // Below the last floats, the references can start in a little room.
    if (size && size.blockSize >= this.size.blockSize * (isFlush ? MIN_BALANCED : 1 - MAX_FLOATS)) this.columns.push({ el, size, page: this.pages.length });
  }

  /**
   * Shortens the newest column when the rest of the text does not need the whole page, so that the
   * columns end at the same height. The last column of the page keeps its size, because `rest` is an estimate.
   * Each column keeps room for the highest footnote and some lines, so that no line has to stand alone above it.
   */
  balance(rest: number, footnotes: Footnotes): void {
    const column = this.columns.at(-1)!;
    const { size } = column;
    const next = this.waiting.findIndex(isWide);
    const needed = rest + heightOf(next < 0 ? this.waiting : this.waiting.slice(0, next));
    const least = this.plain.blockSize * MIN_BALANCED;
    const excess = Math.min((size.blockSize + this.free.length * this.size.blockSize - needed) / (this.free.length + 1), size.blockSize - least - footnotes.highest);
    if (this.free.length === 0 || excess < least) return;
    column.size = { ...size, blockSize: size.blockSize - excess };
    column.cut = excess;
  }

  /** Moves the floats in the text of a column to its top, or below the text when the title is above it. */
  lift({ el }: { el: HTMLElement }): void {
    const top = el.previousElementSibling!;
    const page = el.closest('.lp-page')!;
    const isFirst = page === this.pages[0] && el.closest('.lp-page-cell')!.matches(':first-child');
    for (const float of el.querySelectorAll('.lp-text > [data-float]')) {
      float.classList.toggle('lp-bottom', isFirst);
      if (isFirst) float.parentElement!.append(float);
      else top.append(float);
    }
  }

  /** Moves the footnotes of balanced columns up to the text. */
  trim(): void {
    const last = this.columns.at(-1)!;
    const others = this.columns.filter((column) => column !== last && column.page === last.page);
    const spare = ({ size, cut = 0, used = 0 }: (typeof this.columns)[number]) => size.blockSize + cut - used;
    // The browser can make a line a fraction of a pixel higher than the engine has measured.
    const cut = Math.min(...[last, ...others].map(spare)) - 1;
    if (others.length === 0 || others.some((column) => column.cut === undefined) || cut <= 0) return;
    const body = this.pages.at(-1)!.querySelector<HTMLElement>('.lp-page-body')!;
    body.style.maxHeight = `${(body.getBoundingClientRect().height - cut).toFixed(1)}px`;
  }

  private addPage(isFlush: boolean): void {
    const page = createBox('lp-page');
    const top = createBox('lp-page-top lp-text');
    const body = createBox('lp-page-body');
    this.free = Array.from({ length: this.template.columns }, () => {
      const cell = createBox('lp-page-cell');
      cell.append(createBox('lp-column-top lp-text'), createBox('lp-page-column'));
      return cell;
    });
    body.append(...this.free);
    page.append(createBox('lp-page-header'), top, body, createBox('lp-page-footer'));
    this.pages.push(page);
    this.root.replaceChildren(page);

    const column = this.free[0]!.lastElementChild!;
    this.plain ??= measure(column);
    const size = this.place(top, column, this.plain, isFlush);
    if (size) this.size = size;
    else this.free = [];
  }

  /** Moves waiting floats into `top`. Returns the size that is left for `column`, or null when one float fills it. */
  private place(top: HTMLElement, column: Element, full: Size, isFlush: boolean): Size | null {
    const least = isFlush ? 1 : full.blockSize * (1 - MAX_FLOATS);
    let size = full;
    while (this.waiting[0] && isWide(this.waiting[0]) === top.matches('.lp-page-top')) {
      const float = this.waiting[0];
      top.append(float);
      fixLines([float], this.template.css, full.inlineSize);
      const next = this.below(float, size) ?? measure(column);
      if (next.blockSize < least) {
        // It gets more room in the next column or on the next page.
        if (size !== full || full !== this.plain) {
          float.remove();
          break;
        }
        this.waiting.shift();
        const excess = top.offsetHeight - full.blockSize;
        for (const image of float.querySelectorAll('img')) {
          if (excess > 0) image.style.maxHeight = `${image.offsetHeight - excess}px`;
        }
        return null;
      }
      this.waiting.shift();
      size = next;
    }
    return size;
  }

  /**
   * The size of a column below one more float that the browser has measured in the text, which has the
   * same width. Each read of a size or a style after a change takes the browser 1 to 2 ms.
   */
  private below(float: HTMLElement, { inlineSize, blockSize }: Size): Size | null {
    const height = isWide(float) ? 0 : heightOf([float]);
    if (height === 0) return null;
    const kind = `${float.localName} ${float.className}`;
    const margin = this.margins.get(kind) ?? parseFloat(getComputedStyle(float).marginBottom);
    this.margins.set(kind, margin);
    return { inlineSize, blockSize: blockSize - height - margin };
  }
}

const isWide = (float: HTMLElement | undefined) => float?.hasAttribute('data-wide') === true;

function measure(column: Element): Size {
  const { width, height } = column.getBoundingClientRect();
  return { inlineSize: width, blockSize: height };
}

/** Lets other work in, such as typing. A timer would add a wait of 4 ms each time. */
function yieldThread(): Promise<unknown> {
  const { port1, port2 } = new MessageChannel();
  port2.postMessage(null);
  return new Promise((resolve) => {
    port1.onmessage = resolve;
  }).finally(() => port1.close());
}

/**
 * The rules as the engine left them, for columns instead of its own elements. It has rewritten
 * selectors such as `:last-child`, which would match other elements when a list or a table is split.
 */
function finalCss(sheets: CSSStyleSheet[]): string {
  return sheets
    .flatMap(({ cssRules }) => [...cssRules])
    .map(({ cssText }) => cssText.replaceAll(/fragment-container \*, :host \*|fragment-container/g, (engine) =>
      engine === 'fragment-container' ? '.lp-page-column' : '.lp-page-column *'))
    .join('\n');
}

/** The rules that MathJax has made for the formulas so far. Its fonts belong to the document, not to a page. */
export function mathCss(): string {
  const style = doc.querySelector<HTMLStyleElement>('#MJX-CHTML-styles');
  return [...(style?.sheet?.cssRules ?? [])]
    .filter((rule) => rule instanceof CSSStyleRule)
    .map(({ cssText }) => cssText)
    .join('\n');
}
