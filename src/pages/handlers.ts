import {
  LayoutHandler,
  REMOVED,
  type BreakToken,
  type ConstraintSpace,
  type FlowContext,
  type Fragment,
  type LayoutNode,
  type NodeInput,
} from '@pagedjs/fragmentainers';
import type { ContentMeasureElement } from '@pagedjs/fragmentainers/components.js';
import { BlockBreakToken, Fragment as EmptyFragment, FragmentFlow, findChildBreakToken } from '@pagedjs/fragmentainers/fragmentation.js';
import { DOMLayoutNode } from '@pagedjs/fragmentainers/layout.js';
import { restoreToken, saveToken, type SavedToken } from './change';
import { fitWidth, type Warning } from './fit';
import { fixLines } from './linebreak';

/** The size of a column, in pixels. */
export interface Size {
  inlineSize: number;
  blockSize: number;
}

/** The page engine measures in Obsidian's main window only, also when another window has the focus. */
export const doc = window.document;

export function createBox(className: string, text = ''): HTMLElement {
  return Object.assign(doc.createElement('div'), { className, textContent: text });
}

/** The heading of the reference list. */
const REFERENCES = ':not(.lp-entry):has(+ .lp-entry)';

/**
 * Leaves a float in the text when it fits in the column there. It takes out the others, and tells the composer
 * where they were.
 */
export class Floats extends LayoutHandler {
  /** The floats in the text of the column that was laid out last which did not fit. */
  readonly reached = new Set<Element>();
  /** The composer's queue. */
  private waiting: readonly Element[] = [];
  /** A long table or the reference list, which starts in a later column, after the floats before it. */
  moved: Element | null = null;
  /** Floats after that table. */
  private later: Element[] = [];

  private columns = 1;

  init({ options }: { options: { waiting: readonly Element[]; columns: number } }): void {
    this.waiting = options.waiting;
    this.columns = options.columns;
  }

  /** Whether the reference list waits for the last floats. Then no text can come before them. */
  get isAtReferences(): boolean {
    return this.moved?.matches(REFERENCES) === true;
  }

  /** Whether floats wait for a long table. */
  get isBusy(): boolean {
    return this.moved !== null || this.later.length > 0;
  }

  /** Copies of the floats for the queue that the last column has added. */
  take(): HTMLElement[] {
    const floats = [...this.later, ...this.reached];
    const end = this.moved ? floats.findIndex((el) => isBefore(this.moved!, el)) : -1;
    this.later = end < 0 ? [] : floats.splice(end);
    this.reached.clear();
    return floats.map((el) => el.cloneNode(true) as HTMLElement);
  }

  layoutNode(input: NodeInput): object | void {
    const { node, constraintSpace, breakToken, isRoot } = input;
    if (isRoot) {
      // The engine starts the column again.
      this.reached.clear();
      this.moved = null;
    }
    const { element } = node;
    if (!element) return;
    const isFree = this.waiting.length === 0 && this.reached.size === 0;
    if (element.hasAttribute('data-float')) {
      // No float overtakes another one.
      if (isFree && !this.moved && !element.hasAttribute('data-wide') && this.fits(element, constraintSpace)) {
        const result = input.layout();
        if (!result.breakToken) return result;
      }
      this.reached.add(element);
      return REMOVED;
    }
    const isStart = !breakToken || breakToken.isBreakBefore;
    const isBarrier = element.matches(`[data-long], .lp-text > ${REFERENCES}`);
    if ((isStart && !isFree && isBarrier) || (this.isAtReferences && element.matches('.lp-entry'))) {
      this.moved ??= element;
      return { fragment: null, breakToken: BlockBreakToken.createBreakBefore(node) };
    }
  }

  private fits(element: Element, { availableBlockSize }: ConstraintSpace): boolean {
    let needed = heightOf([element]);
    if (this.columns > 1 && element.previousElementSibling?.matches('h1, h2, h3, h4, h5, h6')) {
      // The float moves to the top of the column, and then the heading needs lines of text below it.
      const next = element.nextElementSibling;
      const height = next?.getBoundingClientRect().height ?? 0;
      needed += next?.matches('p') ? Math.min(height, 3 * parseFloat(getComputedStyle(next).lineHeight)) : height;
    }
    return needed <= availableBlockSize;
  }

  discardLayout({ node }: { node: LayoutNode }): void {
    for (const element of this.reached) if (node.element?.contains(element)) this.reached.delete(element);
    if (this.moved && node.element?.contains(this.moved)) this.moved = null;
  }
}

const isBefore = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** Repeats the header of a table in each column. The engine does so on whole pages only. */
export class RepeatedHeader extends LayoutHandler {
  beforeChildren({ node, breakToken }: { node: LayoutNode; breakToken: BreakToken | null }): object | null {
    const header = breakToken && node.isTable && node.children.find((child) => child.isTableHeaderGroup);
    return header && !findChildBreakToken(breakToken, header) ? { child: header, isRepeated: true } : null;
  }
}

/** A block with this attribute has no box yet. */
const LATER = 'data-later';
/** About how many characters the browser measures at once. */
const BATCH = 6000;
/** About how many characters get their lines at once. */
const LINES_BATCH = 800;
/** How much text the engine sees beyond the end of the page, in columns. */
const AHEAD = 0.25;

/**
 * Lets the browser measure the text a few blocks at a time, just before the engine needs them. The
 * engine alone measures the whole note in its first step, which would hold the editor for too long.
 * All blocks stay in the document, because the engine reads their order and their siblings there.
 */
export class Supply extends LayoutHandler {
  readonly warnings: Warning[] = [];
  private text!: Element;
  private css = '';
  /** Count of the blocks that have their lines. */
  private fixed = 0;
  private readonly link = doc.createElement('link');
  private blocks: HTMLElement[] = [];
  private heights: number[] = [];
  private node?: LayoutNode;
  /** Index of the last block that the engine has laid out. */
  private reached = -1;
  /** Where the text starts, when the pages before are there already. The engine gives an empty column for it. */
  private start?: SavedToken;

  init({ options }: { options: { text: Element; css: string; start: object | undefined } }): void {
    this.text = options.text;
    this.css = options.css;
    this.start = options.start as SavedToken | undefined;
    if (this.start) this.reached = 0;
    // With a link in the content, the engine does not search all styles of Obsidian for `::first-letter`,
    // which takes 3 ms.
    this.text.before(this.link);
    this.blocks = [...this.text.children].filter((block) => !block.matches('.lp-before')) as HTMLElement[];
    for (const block of this.blocks) block.setAttribute(LATER, '');
  }

  prepareContent(): void {
    this.link.remove();
  }

  /** Whether the engine has laid out at least a part of every block. */
  get isAtEnd(): boolean {
    return this.reached === this.blocks.length - 1;
  }

  layoutNode({ node, isRoot }: { node: LayoutNode; isRoot: boolean }): object | void {
    if (isRoot && this.start) {
      const { start } = this;
      this.start = undefined;
      return { fragment: new EmptyFragment(node, 0), breakToken: restoreToken(start, node) };
    }
    if (node.element === this.text) this.node = node;
    else if (node.element?.parentNode === this.text) {
      this.reached = Math.max(this.reached, this.blocks.indexOf(node.element as HTMLElement, Math.max(this.reached, 0)));
    }
  }

  /** The blocks to measure next, or none when there is enough text for the next `count` columns of this size. */
  private batch({ inlineSize, blockSize }: Size, count: number): HTMLElement[] {
    const heights = this.heights.slice(this.reached + 1).filter((height) => height > 0);
    // The next column must end before the last block: the engine ignores blocks that come after it has
    // reached what it takes for the last one.
    const ahead = heights.slice(0, -1).reduce((sum, height) => sum + height, 0);
    if (ahead > blockSize * (count + AHEAD)) return [];
    const host = (this.text.getRootNode() as ShadowRoot).host as ContentMeasureElement;
    host.applyConstraintSpace({ availableInlineSize: inlineSize, availableBlockSize: blockSize });
    return this.take(this.heights.length, BATCH);
  }

  /** Blocks from an index on, with about this count of characters. */
  private take(from: number, most: number): HTMLElement[] {
    let end = from;
    for (let length = 0; end < this.blocks.length && length < most; end++) length += this.blocks[end]!.textContent.length;
    return this.blocks.slice(from, end);
  }

  /** Fixes the lines of some of the blocks that `grow` measures next. Returns false when all of them have their lines. */
  fixLines(column: Size, count: number): boolean {
    const needed = this.heights.length + this.batch(column, count).length;
    if (this.fixed >= needed) return false;
    const blocks = this.take(this.fixed, LINES_BATCH);
    this.fixed += blocks.length;
    const added = [...blocks.filter((block) => !block.hasAttribute('data-wide')), ...this.context.handlers.get(Footnotes)!.notesOf(blocks, column)];
    for (const block of added) block.removeAttribute(LATER);
    fixLines(added, this.css, column.inlineSize);
    for (const block of added) block.setAttribute(LATER, '');
    return true;
  }

  /** Measures some more blocks for columns of this size. Returns false when there is enough text for the next `count` columns. */
  grow(column: Size, count: number): boolean {
    const added = this.batch(column, count);
    if (added.length === 0) return false;
    const { blockSize } = column;
    for (const block of added) block.removeAttribute(LATER);
    // In the same step as their calls, because the browser lays out both at once.
    this.context.handlers.get(Footnotes)!.show(added);
    this.warnings.push(...fitWidth(added));
    for (const block of added) {
      const { height } = block.getBoundingClientRect();
      // A table that is higher than a column stays in the text, where it can continue in the next column.
      if (height > blockSize && block.matches('.lp-table[data-float]')) {
        block.removeAttribute('data-float');
        block.setAttribute('data-long', '');
      }
      const isFloat = block.hasAttribute('data-float');
      if (isFloat) block.setAttribute('data-float', String(height));
      // A long table can also let the text after it go first.
      this.heights.push(isFloat || block.hasAttribute('data-long') ? 0 : height);
    }
    // Without a list yet, the engine finds the blocks itself.
    this.node?.children.push(...added.map((block) => createNode(block, this.context)));
    this.context.layoutEpoch++; // The boxes around the new blocks have a new size.
    return true;
  }

  /** Where the text goes on, for a later layout. Returns null when that place has more state. */
  save(token: BreakToken): { block: number; token: SavedToken } | null {
    const saved = saveToken(token);
    const block = saved?.children.length === 1 ? saved.children[0]!.children : [];
    if (block.length !== 1) return null;
    const { index } = block[0]!;
    // This block is the first one of the later layout.
    block[0] = { ...block[0]!, index: 0 };
    return { block: index, token: saved! };
  }

  /**
   * About the height of all text after `token`, with its footnotes and floats, but without wide floats.
   * Infinite while the end of the text has no box yet.
   */
  rest(token: BreakToken | null, column: Size): number {
    if (this.heights.length < this.blocks.length) return Infinity;
    const top = token ? topOf(token) : this.text.getBoundingClientRect().top;
    const wide = this.blocks.slice(this.reached + 1).filter((block) => block.hasAttribute('data-wide'));
    return this.text.getBoundingClientRect().bottom - top - heightOf(wide) + this.context.handlers.get(Footnotes)!.rest(column);
  }
}

/** The height of floats that the browser has measured. */
export const heightOf = (floats: Element[]) => floats.reduce((sum, float) => sum + Number(float.getAttribute('data-float')), 0);

/** Where the text continues in the next column. */
function topOf(token: BreakToken): number {
  const child = token.childBreakTokens?.at(-1);
  if (child) return topOf(child);
  const { node, textOffset } = token;
  return (node.isInlineNode ? firstRect(node, textOffset ?? 0) : node.element!.getBoundingClientRect()).top;
}

const createNode = (element: Element, context: FlowContext) => Object.assign(new DOMLayoutNode(element), { context });

/**
 * Places footnotes at the bottom of the column of their call, through the engine's parallel flow. The
 * flow also keeps headings with their text, because it can end a column earlier.
 */
export class Footnotes extends LayoutHandler {
  private flow!: NoteFlow;
  private notes: ReadonlyMap<string, HTMLElement> = new Map();
  /** Names of the notes on the pages so far. */
  readonly done = new Set<string>();

  init({ options }: { options: { notes: ReadonlyMap<string, HTMLElement>; done: string[] } }): void {
    this.notes = options.notes;
    for (const name of options.done) this.done.add(name);
    this.flow = new NoteFlow(this.context);
  }

  prepareContent({ content }: { content: DocumentFragment }): void {
    const seen = new Set(this.done);
    /** A footnote stands at its first call. The notes that it calls itself follow it. */
    const collect = (call: Element): HTMLElement[] => {
      const key = call.getAttribute('data-note')!;
      const note = this.notes.get(key);
      if (!note || seen.has(key)) return [];
      seen.add(key);
      return [note, ...[...note.querySelectorAll(CALL)].flatMap(collect)];
    };
    for (const call of content.querySelectorAll(CALL)) this.flow.add(call, collect(call));
  }

  getFlow(): NoteFlow {
    return this.flow;
  }

  /** Notes these elements as shown. */
  finish(elements: Element[]): void {
    for (const [name, note] of this.notes) if (elements.includes(note)) this.done.add(name);
  }

  /** Whether a part of a note waits for the next column. */
  get isBusy(): boolean {
    return this.flow.hasPending;
  }

  /** Height of the notes in the newest column, with the line above them. */
  get height(): number {
    return this.flow.height;
  }

  /** The height of the notes, or their parts, that have no column yet. */
  rest(column: Size): number {
    return this.flow.rest(column);
  }

  /** The height of the highest note that has no column yet. */
  get highest(): number {
    return Math.max(0, ...[...this.notes].map(([name, note]) => (this.done.has(name) ? 0 : note.offsetHeight)));
  }

  /** The notes that stand at a call in these blocks, in the width that they have in a column. */
  notesOf(blocks: Element[], column: Size): HTMLElement[] {
    const notes = blocks.flatMap((block) => [...block.querySelectorAll(CALL)]).flatMap((call) => this.flow.notesOf(call));
    if (notes.length > 0) this.flow.measure({ availableInlineSize: column.inlineSize, availableBlockSize: column.blockSize });
    return notes;
  }

  /** Lets the browser measure the notes of these blocks. */
  show(blocks: Element[]): void {
    for (const call of blocks.flatMap((block) => [...block.querySelectorAll(CALL)])) this.flow.show(call);
  }
}

/** The call of a footnote. The value of its `data-note` is a key of the `notes` option. */
const CALL = 'sup[data-note]';

/** A footnote call in the current column, in pixels from the top of the column. */
interface Call {
  element: Element;
  /** Top of its line. */
  top: number;
  /** The last place above its line where the column can end. */
  before: number;
  /** The first place below its line where the column can end. */
  end: number;
}

/**
 * The engine shortens the column by the height of the notes, fills it again, and carries long notes
 * over. This class says which notes belong to a column, and how much room they can take there
 * without pushing out the line of their call.
 */
class NoteFlow extends FragmentFlow {
  private readonly area = doc.createElement('aside');
  private readonly notes = new Map<Element, LayoutNode[]>();
  private measurer?: ContentMeasureElement;
  /** Height of the line above the notes, with its margins. */
  private rule = 0;
  /** Height of all notes in the columns so far. */
  private placed = 0;
  height = 0;
  private space!: ConstraintSpace;
  private room = 0;
  private limit: number | null = null;

  constructor(context: FlowContext) {
    super(context);
    this.area.className = 'lp-notes lp-text';
  }

  add(call: Element, notes: HTMLElement[]): void {
    if (notes.length === 0) return;
    for (const note of notes) note.setAttribute(LATER, '');
    this.area.append(...notes);
    this.notes.set(call, notes.map((note) => createNode(note, this.context)));
  }

  notesOf(call: Element): HTMLElement[] {
    return (this.notes.get(call) ?? []).map(({ element }) => element as HTMLElement);
  }

  show(call: Element): void {
    for (const note of this.notesOf(call)) note.removeAttribute(LATER);
  }

  rest({ inlineSize, blockSize }: Size): number {
    this.measure({ availableInlineSize: inlineSize, availableBlockSize: blockSize });
    const height = this.area.offsetHeight - this.rule - this.placed;
    return height > 1 ? height + this.rule : 0;
  }

  measure(space: ConstraintSpace): void {
    if (!this.measurer) {
      this.measurer = doc.createElement('content-measure') as ContentMeasureElement;
      const content = doc.createDocumentFragment();
      content.append(this.area);
      this.measurer.injectFragment(content, this.context.styles);
      doc.body.append(this.measurer);
    }
    this.measurer.applyConstraintSpace(space);
    this.rule ||= parseFloat(getComputedStyle(this.area).paddingTop);
  }

  prepareFragmentainer({ constraintSpace }: { constraintSpace: ConstraintSpace }): void {
    this.measure(constraintSpace);
    this.space = constraintSpace;
    this.room = constraintSpace.availableBlockSize;
  }

  releaseMeasurement(): void {
    this.measurer?.remove();
    this.measurer = undefined;
  }

  extractChildren({ fragment, breakToken }: { fragment: Fragment; breakToken: BreakToken | null }): {
    children: LayoutNode[];
    pushForward: Element[];
  } {
    const start = fragment.breakToken ? startOfHeadings(fragment) : null;
    if (start) {
      this.limit = start;
      return { children: [], pushForward: [this.area] };
    }
    const inFloats = [...this.context.handlers.get(Floats)!.reached]
      .flatMap((block) => [...block.querySelectorAll(CALL)])
      .map((element): Call => ({ element, top: 0, before: 0, end: 0 }));
    const inText = findCalls(fragment, breakToken).filter(({ element }) => this.notes.has(element));
    const calls = [...inFloats.filter(({ element }) => this.notes.has(element)), ...inText].sort((a, b) =>
      isBefore(a.element, b.element) ? -1 : 1,
    );
    const children = calls.flatMap(({ element }) => this.notes.get(element)!);
    // Only the calls in the text can move on. A float is in a later column in any case.
    const last = inText.at(-1);
    if (!last) return { children, pushForward: [] };

    // Keeps a rounding error from pushing the line of the call to the next column.
    const slack = 0.05;
    this.room = this.space.availableBlockSize - Math.max(...calls.map(({ end }) => end)) - slack;
    const before = this.snapshot();
    this.enqueue(children);
    const { fragment: placed } = this.layoutFragmentainer(this.getLayoutSpace({ maxBlockSize: Infinity }));
    this.restore(before);
    const [first] = this.notes.get(last.element)!;
    if (placed.childFragments.some(({ node, blockSize }) => node === first && blockSize > 0)) {
      return { children, pushForward: [] };
    }
    // The note cannot start here, so its call moves to the next column.
    // A note in the column of its call matters more than a line that stands alone.
    this.limit = last.before || last.top;
    return { children, pushForward: [last.element] };
  }

  getBreak(): number | null {
    return this.limit;
  }

  getLayoutSpace({ maxBlockSize }: { maxBlockSize: number }): ConstraintSpace {
    return {
      availableInlineSize: this.space.availableInlineSize,
      availableBlockSize: Math.min(maxBlockSize, this.room) - this.rule,
    };
  }

  getReservation({ fragment }: { fragment: Fragment }): number {
    return fragment.blockSize > 0 ? fragment.blockSize + this.rule : 0;
  }

  compose({ element, fragment, breakToken }: { element: Element; fragment: Fragment; breakToken: BreakToken | null }): void {
    this.height = this.getReservation({ fragment });
    if (fragment.blockSize === 0) return;
    this.placed += fragment.blockSize;
    this.context.handlers.get(Footnotes)!.finish(fragment.childFragments.map(({ node }) => node!.element!));
    const area = this.area.cloneNode(false) as Element;
    area.append(fragment.build(breakToken));
    element.append(area);
  }
}

/**
 * Where the headings at the end of a column start, in pixels from its top. The engine leaves them there
 * when the text after them has no room because of footnotes or a margin.
 */
function startOfHeadings(fragment: Fragment, top = 0): number | null {
  let start: number | null = null;
  for (const child of fragment.childFragments.toReversed()) {
    const { node, blockSize, blockOffset, breakToken } = child;
    if (!node || blockSize === 0) continue;
    const offset = top + blockOffset;
    const isHeading = node.breakAfter === 'avoid';
    const next: number | null = isHeading ? offset : start === null && breakToken ? startOfHeadings(child, offset) : null;
    if (next === null) break;
    start = next;
    if (next > offset) break;
  }
  return start;
}

/** Finds the footnote calls in one column, in reading order. */
function findCalls(fragment: Fragment, token: BreakToken | null, top = 0): Call[] {
  return fragment.childFragments.flatMap((child): Call[] => {
    const { node } = child;
    if (!node) return [];
    const start = top + child.blockOffset;
    const childToken = findChildBreakToken(token, node);
    if (node.isInlineNode) return findCallsInLines(child, node, childToken, start);
    const calls = child.childFragments.length > 0
      ? findCalls(child, childToken, start)
      : [...(node.element?.querySelectorAll(CALL) ?? [])].map((element) => ({ element, top: start, before: start, end: start }));
    const isWhole = child.childFragments.length === 0 || node.breakInside === 'avoid' || node.isTableRow;
    return isWhole ? calls.map((call) => ({ ...call, top: start, before: start, end: start + child.blockSize })) : calls;
  });
}

function findCallsInLines(fragment: Fragment, node: LayoutNode, token: BreakToken | null, start: number): Call[] {
  const calls = [...fragment.inlineElements(token)].filter(
    ({ element, isContinuation }) => !isContinuation && element.matches(CALL),
  );
  if (calls.length === 0) return [];

  const lines = fragment.childFragments;
  const tops = [start];
  for (const { blockSize } of lines) tops.push(tops.at(-1)! + blockSize);
  const starts = node.lineBlockStarts();
  const lineOf = (rect: DOMRect) => starts.findLastIndex((y) => y <= (rect.top + rect.bottom) / 2);
  const first = lineOf(firstRect(node, token?.textOffset ?? 0));
  // A paragraph that continues in the next column has enough lines there.
  const after = fragment.breakToken ? node.widows : 0;
  const canEnd = (count: number) =>
    count === lines.length || (count >= node.orphans && lines.length - count + after >= node.widows);

  return calls.map(({ element }) => {
    const line = Math.min(Math.max(lineOf(element.getBoundingClientRect()) - first, 0), lines.length - 1);
    let count = line + 1;
    while (!canEnd(count)) count++;
    let before = line;
    while (before > 0 && !canEnd(before)) before--;
    return { element, top: tops[line]!, before: tops[before]!, end: tops[count]! };
  });
}

/** Where the text from `offset` on starts. */
function firstRect(node: LayoutNode, offset: number): DOMRect {
  for (const { domNode, element, startOffset, endOffset } of node.measuredItems) {
    if (endOffset <= offset) continue;
    const range = doc.createRange();
    if (domNode?.nodeType === Node.TEXT_NODE) {
      range.setStart(domNode, Math.max(offset - startOffset, 0));
      range.setEnd(domNode, endOffset - startOffset);
    } else {
      range.selectNode(element ?? domNode!);
    }
    // A range at the start of a line can also have an empty box at the end of the line above.
    const rect = [...range.getClientRects()].find(({ width }) => width > 0);
    if (rect) return rect;
  }
  return new DOMRect();
}
