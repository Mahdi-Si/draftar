import type { BreakToken, LayoutNode } from '@pagedjs/fragmentainers';
import type { PageBlock } from './composer';

/** A break token without its node, which belongs to one layout only. */
export interface SavedToken {
  type: object;
  data: Record<string, unknown>;
  /** Index of the node in its parent. */
  index: number;
  children: SavedToken[];
}

/** The state of a layout before the first column of a page. A later layout can start here. */
export interface PageStart {
  /** Index of the page. */
  page: number;
  /** Index of the block where the text goes on. */
  block: number;
  token: SavedToken;
  /** The floats without a place yet. */
  waiting: HTMLElement[];
  /** Names of the footnotes on the pages before. */
  notes: string[];
  /** Whether the pages before stay the same when only later text changes. */
  isFirm: boolean;
}

/** What differs between two versions of a note. */
export interface Change {
  /** The blocks before this one are the same, with their footnotes. */
  first: number;
  /** Count of the blocks at the end that are the same, with other line numbers. */
  same: number;
  /** The line in the new version of a line after the change. */
  shift: (line: number) => number;
}

const LINE = /(lp-line-|data-line=")(\d+)/g;
/** The attributes with a line number. The engine writes the last one. */
const PLACES = ['id', 'href', 'data-page-of', 'aria-owns'];

/** Compares two versions of a note. Returns null when they are equal. */
export async function findChange(old: PageBlock[], now: PageBlock[], pause: () => Promise<void>): Promise<Change | null> {
  /** The content without its line numbers. */
  const textOf = ({ el }: PageBlock) => el.outerHTML.replaceAll(LINE, '$1');
  /** The blocks where a line number differs, such as in a link to a later section. */
  const moved: number[] = [];
  const isSameKind = (a: PageBlock, b: PageBlock) => a.float === b.float && a.wide === b.wide && a.note === b.note;
  const least = Math.min(old.length, now.length);
  let first = 0;
  for (; first < least; first++) {
    const [a, b] = [old[first]!, now[first]!];
    if (a.line !== b.line || !isSameKind(a, b)) break;
    if (!a.el.isEqualNode(b.el)) {
      if (textOf(a) !== textOf(b)) break;
      moved.push(first);
    }
    await pause();
  }
  if (first === old.length && first === now.length && moved.length === 0) return null;

  const from = old[first]?.line ?? Infinity;
  // The footnotes stand at the end in the order of their calls.
  const lastLine = (blocks: PageBlock[]) => blocks.findLast(({ note }) => note === undefined)?.line ?? 0;
  const added = lastLine(now) - lastLine(old);
  const shift = (line: number) => (line > from ? line + added : line);
  const shiftHtml = (html: string) => html.replaceAll(LINE, (_, name: string, line: string) => name + shift(Number(line)));
  for (let i = 0; i < first; i++) {
    const [a, b] = [old[i]!.el, now[i]!.el];
    if ((moved.includes(i) || a.querySelector('[href^="#lp-line-"]')) && shiftHtml(a.outerHTML) !== b.outerHTML) first = i;
    await pause();
  }
  let same = 0;
  for (; same < least - first; same++) {
    const [a, b] = [old.at(-1 - same)!, now.at(-1 - same)!];
    if (shift(a.line) !== b.line || !isSameKind(a, b)) break;
    if (added === 0 ? !a.el.isEqualNode(b.el) : shiftHtml(a.el.outerHTML) !== b.el.outerHTML) break;
    await pause();
  }

  // A footnote stands on the page of its call, far before its own block.
  for (const blocks of [old, now]) {
    for (const { note } of blocks.slice(first, blocks.length - same)) {
      if (note === undefined) continue;
      const call = blocks.findIndex((block) => block.note === undefined && block.el.querySelector(`sup[data-note="${note}"]`));
      first = Math.min(first, Math.max(call, 0));
    }
  }
  return { first, same, shift };
}

/** Writes the new line numbers into finished pages. */
export function shiftLines(roots: HTMLElement[], shift: Change['shift']): void {
  for (const el of roots.flatMap((root) => [root, ...root.querySelectorAll<HTMLElement>('*')])) {
    const { line } = el.dataset;
    if (line !== undefined) el.dataset['line'] = String(shift(Number(line)));
    for (const name of PLACES) {
      const place = el.getAttribute(name);
      if (place?.includes('lp-line-')) el.setAttribute(name, place.replaceAll(/(lp-line-)(\d+)/g, (_, start: string, line: string) => start + shift(Number(line))));
    }
  }
}

/** The last page start that the change cannot have moved. */
export function lastStart(starts: PageStart[], blocks: PageBlock[], { first }: Change): PageStart | undefined {
  return starts.findLast(({ block, isFirm }) => {
    // A heading stays with the text after it, so that text also decides where the page before ends.
    let end = block;
    while (end < first && (blocks[end]!.float === true || blocks[end]!.wide === true || /^H\d$/.test(blocks[end]!.el.tagName))) end++;
    return isFirm && end < first;
  });
}

/** Returns null for a place that has more state than this knows, such as a grid. */
export function saveToken(token: BreakToken, index = 0): SavedToken | null {
  const { node, childBreakTokens = [], ...data } = token as BreakToken & Record<string, unknown>;
  if (Object.values(data).some((value) => typeof value === 'object' && value !== null)) return null;
  const children = childBreakTokens.map((child) => {
    const place = node.children.indexOf(child.node);
    return place < 0 ? null : saveToken(child, place);
  });
  return children.includes(null) ? null : { type: Object.getPrototypeOf(token) as object, data, index, children: children as SavedToken[] };
}

export function restoreToken({ type, data, children }: SavedToken, node: LayoutNode): BreakToken {
  const token = Object.assign(Object.create(type) as BreakToken, data, { node });
  // Only a block token has this list.
  if (children.length > 0 || 'consumedBlockSize' in data) token.childBreakTokens = children.map((child) => restoreToken(child, node.children[child.index]!));
  return token;
}

/** Whether the rest of two versions of a note gets the same pages from here on. */
export function isSameStart(old: PageStart, now: PageStart, shift: Change['shift']): boolean {
  // The outer two tokens count the text of all columns before.
  const placeOf = ({ token }: PageStart) => JSON.stringify(token.children[0]!.children);
  if (placeOf(old) !== placeOf(now) || old.notes.join() !== now.notes.join() || old.waiting.length !== now.waiting.length) return false;
  return copyFloats(old.waiting, shift).every((float, i) => float.isEqualNode(now.waiting[i]!));
}

/** Copies floats, with the line numbers of a new version. */
export function copyFloats(floats: HTMLElement[], shift?: Change['shift']): HTMLElement[] {
  const copies = floats.map((float) => float.cloneNode(true) as HTMLElement);
  if (shift) shiftLines(copies, shift);
  return copies;
}
