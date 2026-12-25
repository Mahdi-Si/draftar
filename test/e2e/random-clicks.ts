/**
 * A tool, not a part of the specs. It clicks at random in a paper, presses one key, and compares the whole text.
 * It repeats every change other than the typed key in a copy without the `paper` property, and says whether
 * plain Obsidian does the same. The same seed gives the same choices:
 *
 *   SEED=1 npx wdio run wdio.conf.mts --mochaOpts.timeout 590000 --spec test/e2e/random-clicks.ts
 *
 * COLUMNS=2 uses the template with two columns, and MINUTES sets the time for the clicks. The rounds go to
 * test/output/clicks-<seed>-<columns>.jsonl. The run fails if plain Obsidian does not make one of the changes, or
 * if the time was too short to repeat them all. A round in which somebody moved or resized the window counts as
 * disturbed, and its change is only in the log.
 */
import { appendFileSync, rmSync } from 'node:fs';
import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { Key } from 'webdriverio';

const SEED = Number(process.env['SEED'] ?? 1);
const COLUMNS = Number(process.env['COLUMNS'] ?? 1);
const MINUTES = Number(process.env['MINUTES'] ?? 6);
const LOG = `test/output/clicks-${SEED}-${COLUMNS}.jsonl`;

const live = (caption: string) => `\`\`\`live
caption: ${caption}
height: 160
params:
  gamma: { min: 0, max: 2, value: 0.4 }
---
export function frame({ ctx, w, h, t, p }) {
  ctx.fillRect(0, 0, w * Math.abs(Math.cos(t * p.gamma)), h);
}
\`\`\``;

/** Every kind of block, with its name. */
const BLOCKS: [name: string, text: string][] = [
  ['properties', `---\npaper: ${COLUMNS === 2 ? 'twocolumn' : 'article'}\ntitle: Waves on a string\nauthors:\n  - First Author\n  - Second Author\nbibliography: refs.bib\n---`],
  ['abstract', '> [!abstract]\n> We say in a few sentences what the note shows and why it matters.'],
  ['heading', '## Introduction ^sec-introduction'],
  ['paragraph', 'A line of the form $y = mx + b$ is the simplest model of a measurement, as [[#^eq-error]] and [[#^fig-photo]] show. Others did so before [@strand2021], and one note[^one] says more about it.'],
  ['equation', '$$\nE(m, b) = \\sum_{i=1}^{n} (y_i - m x_i - b)^2\n$$\n\n^eq-error'],
  ['paragraph', 'A short line of **bold** and *plain* words.'],
  ['picture', '![A string at rest in the room](photo.png)\n\n^fig-photo'],
  ['picture without an ID', '![[string.svg|A small string|300]]'],
  ['paragraph', 'The next picture has no caption.'],
  ['picture without a caption', '![](photo.png)\n\n^fig-empty'],
  ['picture with a link', '![A string, see [[#^eq-error]] for more](string.svg)\n\n^fig-link'],
  ['heading', '### Rates and limits'],
  ['table', 'Table: Decay of the strings\n\n| String | Decay |\n| ------ | ----- |\n| Steel  | 0.2   |\n| Nylon  | 0.4   |\n\n^tbl-decay'],
  ['theorem', '> [!theorem] Decay\n> Every string comes to rest.\n>\n> $$\n> \\lim_{t \\to \\infty} u = 0\n> $$\n\n^thm-decay'],
  ['proof', '> [!proof]\n> The air takes the energy.'],
  ['paragraph', 'See [[#^tbl-decay]], [[#^thm-decay]], and [[#^fig-wave]] for the details.'],
  ['live figure', `${live('A wave that comes to rest')}\n\n^fig-wave`],
  ['list', '- A steel string\n- A fixed support\n  - A slow camera\n\n1. First step\n2. Second step'],
  ['table without a caption', '| A   | B   |\n| --- | --- |\n| 1   | 2   |\n\n^tbl-empty'],
  ['live figure', `${live('A second wave')}\n\n^fig-second`],
  ['quote', '> A quote of one line.'],
  ['code', '```js\nconst a = 1;\nconst b = 2;\n```'],
  ['paragraph', 'In one paragraph an equation stands on its own line:\n$$ \\omega = c k $$\n^eq-omega'],
  ['remark for the screen', '> [!only-screen]\n> This remark is only on a screen.'],
  ['heading', '## Results'],
  ['footnote', '[^one]: The note says more here.'],
  ['paragraph', 'The strings come to rest. This is the last line.'],
];
const TEXT = `${BLOCKS.map(([, text]) => text).join('\n\n')}\n`;
/** The offsets stay the same without the property. */
const PLAIN = TEXT.replace('paper:', 'paged:');

/** The block at an offset, or the blank line below it. */
function blockAt(offset: number): { name: string; from: number; to: number } {
  let from = 0;
  for (const [name, text] of BLOCKS) {
    if (offset <= from + text.length + 1) return { name, from, to: from + text.length };
    from += text.length + 2;
  }
  return { name: 'end', from: TEXT.length, to: TEXT.length };
}

let state = SEED;
/** Mulberry32, a small generator with a seed. */
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (from: number, to: number) => Math.floor(from + random() * (to - from + 1));

interface Click {
  dx: number;
  dy: number;
  /** Time since the click before. */
  gap: number;
  hold: number;
}

interface Point {
  x: number;
  y: number;
}

/** A place in a note that does not depend on the layout. */
interface Target {
  /** Text at an offset, a drawn block that starts at an offset, a picture, the properties, or a point of the window in Obsidian's view of a picture in full size. */
  kind: 'text' | 'block' | 'picture' | 'caption' | 'title' | 'properties' | 'full size';
  offset: number;
  end: number;
  /** Distance from the letter, or from the nearest edge of the picture. */
  dx: number;
  dy: number;
  /** Place within the block, from 0 to 1. */
  fx: number;
  fy: number;
  isCaption?: boolean;
  /** The place is within this part of the block, because the space around the part is not the same in both notes. */
  part?: string;
}

/** What a press of the mouse hit. */
interface Hit extends Point {
  name: string;
  detail: number;
  target: Target | null;
  /** What was at this point when the author aimed. */
  aim: Target | null;
  /** The plugin ignored the click, so that it did nothing. */
  isIgnored: boolean;
}

/** Where the cursor is. Obsidian can also select a picture as a whole, and then the cursor is before it. */
interface Cursor {
  anchor: number;
  head: number;
  isPicture?: boolean;
  /** The source of a picture is open. */
  isOpen?: boolean;
}

interface View extends Cursor {
  path: string;
  text: string;
  top: number;
  focus: string;
  /** A picture in full size, a menu, or a dialog. */
  isCovered: boolean;
}

interface Round {
  round: number;
  before: Cursor;
  properties: boolean;
  scroll: number;
  clicks: Click[];
  key: string;
  /** What was at the first point before the clicks. */
  first: Target;
  hits: Hit[];
  /** The cursor when the key came. */
  after: Cursor;
  selected: string;
  result: string;
  kind?: string;
  /** The window at the start and at the end of the round. */
  windows: string[];
}

/** The parts of CodeMirror's view that the tool uses. */
interface Cm {
  scrollDOM: HTMLElement;
  contentDOM: HTMLElement;
  posAtDOM(node: Node): number;
  posAtCoords(point: { x: number; y: number }, precise: false): number;
  coordsAtPos(at: number): { left: number; top: number; bottom: number } | null;
  state: { doc: { lineAt(at: number): { from: number; to: number } } };
}

interface Page extends Window {
  cm(): Cm;
  describePoint(x: number, y: number): Target | null;
  hits: Hit[];
  /** The points of the next clicks, and what was there at which time. */
  points: Point[];
  seen: { time: number; target: Target | null }[][];
  electronWindow: { setSize(width: number, height: number): void };
}

const pause = (ms: number) => browser.pause(ms);

/** The position and the size of the window. */
const readWindow = () => browser.execute(() => [screenX, screenY, innerWidth, innerHeight].join(' '));

async function open(path: string): Promise<void> {
  await browser.executeObsidian(async ({ app, obsidian }, path) => {
    await app.workspace.getLeaf(false).openFile(app.vault.getFileByPath(path)!, { active: true, state: { mode: 'source', source: false } });
    (window as unknown as Page).cm = () =>
      (app.workspace.getMostRecentLeaf()!.view as InstanceType<typeof obsidian.MarkdownView> & { editor: { cm: Cm } }).editor.cm;
    await sleep(500);
  }, path);
}

const read = (): Promise<View> =>
  browser.executeObsidian(({ app, obsidian }) => {
    const view = app.workspace.getMostRecentLeaf()!.view as InstanceType<typeof obsidian.MarkdownView>;
    const { editor } = view;
    if (!editor) return { path: '', text: '', anchor: 0, head: 0, top: 0, focus: '', isCovered: false };
    const { activeElement } = document;
    return {
      path: view.file?.path ?? '',
      text: editor.getValue(),
      anchor: editor.posToOffset(editor.getCursor('anchor')),
      head: editor.posToOffset(editor.getCursor('head')),
      top: (window as unknown as Page).cm().scrollDOM.scrollTop,
      isPicture: document.querySelector('.workspace-leaf.mod-active .mod-image-selected') !== null,
      isOpen: document.querySelector('.workspace-leaf.mod-active .cm-image-reveal-gap') !== null,
      focus: `${activeElement?.tagName}.${activeElement?.className}`.slice(0, 40),
      isCovered: document.querySelector('.modal-container, .menu, .suggestion-container, [class*="lightbox"]') !== null,
    };
  });

const show = (offset: number) =>
  browser.executeObsidian(async ({ app, obsidian }, offset) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    const at = editor.offsetToPos(offset);
    editor.scrollIntoView({ from: at, to: at }, true);
    await sleep(300);
  }, offset);

const scrollBy = (dy: number) =>
  browser.execute((dy) => {
    (window as unknown as Page).cm().scrollDOM.scrollTop += dy;
  }, dy);

/** Scrolls, and adds blank space above a note that is too short there, because a point of the window has a meaning in the view of a picture in full size. */
const moveBy = (dy: number) =>
  browser.execute((dy) => {
    const { scrollDOM } = (window as unknown as Page).cm();
    const sizer = scrollDOM.querySelector<HTMLElement>('.cm-sizer')!;
    const missing = -dy - scrollDOM.scrollTop;
    if (missing > 0) sizer.style.paddingTop = `${parseFloat(getComputedStyle(sizer).paddingTop) + missing}px`;
    scrollDOM.scrollTop += dy;
  }, dy);

/** Adds a function to the page that says what is at a point, or null for a control that changes the note, saves a file, or opens a list. */
const addDescribe = () =>
  browser.execute(() => {
    const page = window as unknown as Page;
    page.describePoint = (x, y) => {
      const cm = page.cm();
      const el = document.elementFromPoint(x, y);
      const none = { offset: 0, end: 0, dx: 0, dy: 0, fx: 0, fy: 0 };
      if (el?.closest('[class*="lightbox"]')) return { ...none, kind: 'full size', dx: x, dy: y };
      if (!el || !cm.scrollDOM.contains(el)) return null;
      if (el.closest('button, select, input, .multi-select-pill-remove-button, .metadata-property-icon, .metadata-add-button')) return null;
      const within = ({ left, top, width, height }: DOMRect) => ({ fx: (x - left) / width, fy: (y - top) / height });
      const properties = el.closest('.metadata-container');
      if (properties) return { ...none, kind: 'properties', ...within(properties.getBoundingClientRect()) };
      const child = [...cm.contentDOM.children].find((child) => {
        const { top, bottom } = child.getBoundingClientRect();
        return top <= y && y < bottom;
      });
      if (!child) return null;
      if (child.matches('.lp-title-block')) return { ...none, kind: 'title', ...within(child.getBoundingClientRect()) };
      const offset = cm.posAtDOM(child);
      const picture = child.querySelector(':scope > :is(.image-embed, .lp-figure)')?.getBoundingClientRect();
      if (picture) {
        const { left, right, top, bottom } = picture;
        const dx = Math.min(0, x - left) || Math.max(0, x - right);
        return { ...none, kind: 'picture', offset, ...within(picture), dx, dy: Math.min(0, y - top) || Math.max(0, y - bottom) };
      }
      const part = child.matches('.cm-callout') ? '.callout' : el.closest('.math-block') ? 'mjx-container' : undefined;
      const inner = part ? el.closest(part) : null;
      const place = within((inner ?? child).getBoundingClientRect());
      if (child.matches('.lp-caption:not(.cm-line)')) return { ...none, kind: 'caption', offset, ...place };
      if (inner || !child.matches('.cm-line')) {
        const next = child.nextElementSibling;
        return { ...none, kind: 'block', offset, end: next ? cm.posAtDOM(next) - 1 : offset, ...place, isCaption: el.closest('figcaption') !== null, part: inner ? part : undefined };
      }
      const at = cm.posAtCoords({ x, y }, false);
      const box = cm.coordsAtPos(at);
      return box && { ...none, kind: 'text', offset: at, dx: x - box.left, dy: y - box.top };
    };
    window.setInterval(() => {
      for (const [n, { x, y }] of (page.points ?? []).entries()) {
        const target = page.describePoint(x, y);
        const seen = page.seen[n]!;
        if (JSON.stringify(seen.at(-1)?.target) !== JSON.stringify(target)) seen.push({ time: performance.now(), target });
      }
    }, 40);
    document.addEventListener(
      'mousedown',
      (event) => {
        if (!page.points) return;
        const { target, detail, clientX, clientY } = event;
        const el = target as Element;
        const name = `${el.tagName}.${el.getAttribute('class') ?? ''}`.slice(0, 40);
        const seen = page.seen[page.points.findIndex(({ x, y }) => x === clientX && y === clientY)] ?? [];
        // A person needs this time to see what is there, to aim, and to press.
        const aimed = performance.now() - 600;
        const { target: aim = null } = seen.findLast(({ time }) => time <= aimed) ?? seen[0] ?? {};
        const hit: Hit = { name, detail, x: clientX, y: clientY, target: page.describePoint(clientX, clientY), aim, isIgnored: page.cm().scrollDOM.contains(el) };
        page.hits.push(hit);
        // An ignored press does not come to its element.
        el.addEventListener('mousedown', (press) => (hit.isIgnored &&= press !== event), { capture: true });
      },
      { capture: true },
    );
  });

/** What is at each point of a chain of clicks. */
const describeAll = (points: Point[]) =>
  browser.execute((points) => points.map(({ x, y }) => (window as unknown as Page).describePoint(x, y)), points);

/** The point of a target in the open note, or null when this note has nothing like it. */
const locate = (target: Target): Promise<Point | null> =>
  browser.execute((target) => {
    const { kind, offset, end, dx, dy, fx, fy, part } = target;
    const cm = (window as unknown as Page).cm();
    const inside = ({ left, top, width, height }: DOMRect) => ({
      x: Math.max(left + 2, Math.min(left + fx * width, left + width - 2)),
      y: Math.max(top + 2, Math.min(top + fy * height, top + height - 2)),
    });
    if (kind === 'title') return null;
    if (kind === 'full size') return document.querySelector('[class*="lightbox"]') && { x: dx, y: dy };
    if (kind === 'properties') return inside(cm.scrollDOM.querySelector('.metadata-container')!.getBoundingClientRect());
    if (kind === 'text') {
      const box = cm.coordsAtPos(offset);
      // Another line can be shorter in this note, and the click stays beside it.
      const { left, right } = cm.contentDOM.getBoundingClientRect();
      return box && { x: Math.max(left + 2, Math.min(box.left + dx, right - 10)), y: box.top + dy };
    }
    const children = [...cm.contentDOM.children].filter((child) => {
      const at = cm.posAtDOM(child);
      return at >= offset && at <= Math.max(offset, end) && child.getBoundingClientRect().height > 0;
    });
    if (kind === 'picture') {
      const box = children[0]?.querySelector('.image-embed')?.getBoundingClientRect();
      if (!box) return null;
      if (dx === 0 && dy === 0) return inside(box);
      return { x: dx < 0 ? box.left + dx : dx > 0 ? box.right + dx : inside(box).x, y: dy < 0 ? box.top + dy : dy > 0 ? box.bottom + dy : inside(box).y };
    }
    const [first] = children;
    if (!first) return null;
    // An open equation shows its formula below the source.
    const found = part && children.map((child) => child.querySelector(part)).find((el) => el !== null);
    if (found) return inside(found.getBoundingClientRect());
    const box = first.getBoundingClientRect();
    // Below a picture or above a table, plain Obsidian has a line in the place of the caption.
    if (kind === 'caption') return inside(box);
    // A drawn block can be several lines of code in the other note.
    const { bottom } = first.matches('.cm-line') ? children.at(-1)!.getBoundingClientRect() : box;
    return { x: box.left + fx * box.width, y: box.top + fy * (bottom - box.top) };
  }, target);

/** The points of a chain of clicks. */
function pointsOf({ x, y }: Point, clicks: Click[]): Point[] {
  [x, y] = [Math.round(x), Math.round(y)];
  return clicks.map(({ dx, dy }) => ({ x: (x += dx), y: (y += dy) }));
}

/** Clicks with one pointer chain, so that a fast second click is a double click. */
async function click(point: Point, clicks: Click[]): Promise<Hit[]> {
  const points = pointsOf(point, clicks);
  await browser.execute((points) => {
    const page = window as unknown as Page;
    page.hits = [];
    page.seen = points.map(({ x, y }) => [{ time: 0, target: page.describePoint(x, y) }]);
    page.points = points;
  }, points);
  let { x, y } = { x: Math.round(point.x), y: Math.round(point.y) };
  const pointer = browser.action('pointer');
  for (const [n, { dx, dy, gap, hold }] of clicks.entries()) {
    [x, y] = [x + dx, y + dy];
    if (n === 0) pointer.move({ x, y }).pause(30);
    else if (dx !== 0 || dy !== 0) pointer.pause(gap - 30).move({ x, y, duration: 30 });
    else pointer.pause(gap);
    pointer.down().pause(hold).up();
  }
  await pointer.perform();
  await pause(250);
  return browser.execute(() => {
    const page = window as unknown as Page;
    page.points = [];
    return page.hits;
  });
}

/** The cells of a table get new spaces when Obsidian writes them. */
const normalize = (text: string) => text.replace(/^(\|.*)$/gm, (row) => row.replace(/ +/g, ' ').replace(/-+/g, '-'));

/** What a key did: `same`, `key`, or the kind of the other change. */
function judge(before: string, after: string, key: string, { anchor, head }: Cursor): { result: string; kind?: string } {
  if (before === after) return { result: 'same' };
  let [a, b] = [before, after];
  if (blockAt(Math.min(anchor, head)).name.startsWith('table') || normalize(a) === normalize(b)) [a, b] = [normalize(a), normalize(b)];
  if (a === b) return { result: 'same' };
  const differ = (limit: number) => {
    let start = 0;
    while (start < limit && start < a.length && start < b.length && a[start] === b[start]) start++;
    let tail = 0;
    while (tail < a.length - start && tail < b.length - start && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
    return { start, tail, removed: a.slice(start, a.length - tail), added: b.slice(start, b.length - tail) };
  };
  const isTyped = ({ removed, added }: { removed: string; added: string }) =>
    key === Key.Backspace
      ? added === '' && [...removed].length === 1
      : removed === '' && (key === Key.Enter ? /^\n[\s>\-\d.]*$/ : /^(\n*Table: |\n?caption: |\|)?q(\||\n)?$/).test(added);
  // A change is ambiguous beside equal letters, and the cursor says where it was.
  const from = Math.min(anchor, head);
  const { start, tail, removed, added } = differ(a === before ? from : Infinity);
  const isKey = isTyped({ removed, added }) || isTyped(differ(Infinity));
  const { name, from: blockStart, to: blockEnd } = blockAt(a === before ? start : from);
  const change = `${JSON.stringify(a.slice(Math.max(0, start - 20), start))} -${JSON.stringify(removed)} +${JSON.stringify(added)}`;
  if (isKey) return { result: 'key' };
  const selected = before.slice(from, Math.max(anchor, head));
  let what = `text ${JSON.stringify(removed)}`;
  if (selected !== '' && (removed === selected || removed === `${selected}\n`)) {
    if (from <= blockStart && from + selected.length >= blockEnd) what = 'selected source';
    else if (/^\S+$/.test(selected)) what = 'selected word';
    else what = selected.includes('\n') ? 'selected lines' : 'selected part of a line';
    if (removed !== selected) what += ' and a line break';
  } else if (removed === '\n') what = 'line break';
  else if (removed === '') what = `added ${JSON.stringify(added)}`;
  else if (start <= blockStart && a.length - tail >= blockEnd - 20) what = 'whole block';
  return { result: change, kind: `${name}: ${what}` };
}

async function restore(path: string, text: string): Promise<string | undefined> {
  for (let tries = 0; ; tries++) {
    const view = await read();
    if (view.isCovered) await browser.keys(Key.Escape);
    else if (view.path !== path) await open(path);
    else if (view.text === text) return undefined;
    else if (tries < 8) await browser.keys([Key.Ctrl, 'z']);
    else {
      await browser.executeObsidian(({ app, obsidian }, text) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setValue(text), text);
      await pause(300);
      return 'undo failed';
    }
    await pause(80);
  }
}

/** Presses a key, and leaves the properties, which write their value only then. */
async function press(key: string): Promise<void> {
  await browser.keys(key);
  await browser.executeObsidian(({ app, obsidian }) => {
    if (document.activeElement?.closest('.metadata-container')) app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.editor.focus();
  });
  await pause(150);
}

/** Clicks at one place, or near it. */
interface Group {
  target: Target | null;
  y: number;
  clicks: Click[];
}

/** Repeats clicks in the note without the property, each group at its place, and returns the kind of the change. */
async function repeat(before: Cursor, key: string, groups: Group[]): Promise<{ kind: string; result: string }> {
  await restore('plain.md', PLAIN);
  const select = ({ anchor, head }: Cursor) =>
    browser.executeObsidian(
      ({ app, obsidian }, anchor, head) => {
        const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        editor.focus();
        editor.setSelection(editor.offsetToPos(anchor), editor.offsetToPos(head));
      },
      anchor,
      head,
    );
  const { name, from } = blockAt(before.anchor);
  if (before.isOpen && name.startsWith('picture')) {
    // Obsidian opens the source of a picture only through its own keys.
    await select({ anchor: from, head: from });
    await browser.keys(Key.ArrowRight);
    await browser.keys(Key.Tab);
  }
  await select(before);
  if (before.isPicture) await browser.keys(Key.ArrowRight);
  for (const { target, y, clicks } of groups) {
    if (!target) return { kind: 'no such place', result: '' };
    let point = await locate(target);
    if (target.kind !== 'full size') {
      if (!point || point.y < 100 || point.y > 900) await show(target.offset);
      for (let tries = 0; tries < 3; tries++) {
        point = await locate(target);
        if (point) await moveBy(point.y - y);
        await pause(60);
      }
      point = await locate(target);
    }
    if (!point || point.y < 60 || point.y > 960) return { kind: 'no such place', result: '' };
    await click(point, clicks);
  }
  const view = await read();
  if (view.text !== PLAIN) return { kind: 'a click changed the text', result: '' };
  await press(key);
  const { result, kind } = judge(PLAIN, (await read()).text, key, view);
  return { result, kind: kind ?? result };
}

/**
 * Whether plain Obsidian makes the same change. First the pointer makes the same moves from the first place. If that
 * gives another change, each click goes to the text that it hit. This counts only if the last click, which decides what
 * the key replaces, hit what was at that point when the author aimed. Without a selection, only the cursor counts then,
 * if the author clicked text that the other note has too. A click that the plugin ignored is left out.
 */
async function compare({ before, after, selected, key, first, clicks, hits: allHits, kind }: Round): Promise<{ side: string; plain: unknown[] }> {
  const plain: { kind: string; result: string }[] = [];
  const hits = allHits.map((hit, n) => ({ ...hit, click: clicks[n]! })).filter(({ isIgnored }) => !isIgnored);
  const isSame = async (from: Cursor, groups: Group[]) => {
    plain.push(await repeat(from, key, groups));
    return plain.at(-1)!.kind.startsWith(kind!);
  };
  // A double click is one group. The other note has no title.
  const groups: Group[] = [];
  for (const { target, detail, y, click } of hits) {
    if (target?.part) [target.offset, target.end] = [blockAt(target.offset).from, blockAt(target.offset).to];
    if (detail === 1) groups.push({ target, y, clicks: [{ ...click, dx: 0, dy: 0 }] });
    // Near its limit in time, a double click is sometimes two clicks.
    else groups.at(-1)?.clicks.push({ ...click, gap: Math.min(click.gap, 300) });
  }
  const others = groups.filter(({ target }) => target?.kind !== 'title');
  const last = hits.at(-1);
  // A click in the view of a picture in full size closes only that view.
  const aimed = hits.findLast(({ target }) => target?.kind !== 'full size');
  const isAimed = aimed !== undefined && allHits.length === clicks.length && isSamePlace(aimed.aim, aimed.target);
  // The text of the other note can move when the block at the old cursor closes.
  const end = { anchor: TEXT.length, head: TEXT.length };
  // The first click of a double click can open the source, which then is at another place in the other note.
  const { clicks: double = [] } = groups.at(-1) ?? {};
  const inSource = [
    ...others.slice(0, -1),
    ...others.slice(-1).map((group) => ({ ...group, clicks: double.slice(0, 1) })),
    { target: last?.target ?? null, y: last?.y ?? 0, clicks: double.map((each) => ({ ...each, dx: 0, dy: 0 })) },
  ];
  const same =
    (await isSame(before, [{ target: first, y: allHits[0]?.y ?? 500, clicks }])) ||
    (isAimed && selected === '' && aimed.target?.kind !== 'caption' && !aimed.target?.isCaption && (await isSame(after, []))) ||
    (isAimed && ((await isSame(before, others)) || (await isSame(end, others)) || (double.length > 1 && (await isSame(end, inSource)))));
  return { side: same ? 'Obsidian does the same' : 'only the plugin', plain };
}

/** Whether a click hit what was at its point before, or the source of that. */
function isSamePlace(aim: Target | null, hit: Target | null): boolean {
  if (!aim || !hit) return aim === hit;
  if (aim.kind === hit.kind && aim.offset === hit.offset) return true;
  if (aim.kind === 'title' || aim.kind === 'properties' || hit.kind === 'title' || hit.kind === 'properties') return false;
  // The marks that open in a line move its letters a little. Another line is another place.
  if (aim.kind === 'text' && hit.kind === 'text' && Math.abs(aim.offset - hit.offset) > 45) return false;
  const block = blockAt(aim.offset);
  if (block.from !== blockAt(hit.offset).from) return false;
  // The source of a caption is one line of the block.
  const source = TEXT.slice(TEXT.lastIndexOf('\n', hit.offset - 1) + 1).split('\n')[0]!;
  return !(aim.kind === 'caption' || aim.isCaption) || /^(caption:|!\[)/.test(source);
}

describe('random clicks', () => {
  it(`change only what the key writes (seed ${SEED}, ${COLUMNS} columns)`, async function () {
    this.timeout(595_000);
    rmSync(LOG, { force: true });
    const log = (entry: object) => appendFileSync(LOG, `${JSON.stringify(entry)}\n`);
    await browser.executeObsidian(async ({ app }) => {
      (window as unknown as Page).electronWindow.setSize(1400, 1000);
      const canvas = createEl('canvas', { attr: { width: '1200', height: '680' } });
      const context = canvas.getContext('2d')!;
      context.fillStyle = 'white';
      context.fillRect(0, 0, 1200, 680);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      await app.vault.createBinary('photo.png', await blob!.arrayBuffer());
    });
    await obsidianPage.write('random.md', TEXT);
    await obsidianPage.write('plain.md', PLAIN);
    await open('random.md');
    await addDescribe();
    // Both figures have the same code, so one permission makes them run during the clicks.
    await show(TEXT.indexOf('```live'));
    await browser.waitUntil(() =>
      browser.execute(() => {
        const run = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .draftar-figure-prompt .mod-cta');
        run?.click();
        return run !== null;
      }),
    );
    await browser.$('.draftar-run .mod-cta').waitForEnabled();
    await browser.$('.draftar-run .mod-cta').click();
    await pause(500);

    const changes: Round[] = [];
    const counts: Record<string, number> = {};
    const count = (name: string) => (counts[name] = (counts[name] ?? 0) + 1);
    const end = Date.now() + MINUTES * 60_000;
    const { innerWidth: width, innerHeight: height } = await browser.execute(() => ({ innerWidth, innerHeight }));
    for (let round = 1; Date.now() < end; round++) {
      const windows = [await readWindow()];
      const how = random();
      const toTop = how < 0.3;
      await scrollBy(toTop ? -1e5 : how < 0.8 ? between(200, 900) * (random() < 0.5 ? -1 : 1) : 0);
      // Figures and pictures appear.
      await pause(300);
      const properties = toTop && random() < 0.6;
      const title = browser.$('.workspace-leaf.mod-active .cm-content .lp-title');
      const before = await read();
      if (properties && (await title.isExisting())) {
        await title.click();
        await pause(between(200, 700));
      }
      const clicks: Click[] = Array.from({ length: between(1, 3) }, (_, n) => {
        const length = n > 0 && random() < 0.6 ? between(1, 40) : 0;
        const angle = random() * 2 * Math.PI;
        return { dx: Math.round(length * Math.cos(angle)), dy: Math.round(length * Math.sin(angle)), gap: between(60, 900), hold: between(40, 110) };
      });
      const key = [Key.Enter, Key.Backspace, 'q', 'q'][between(0, 3)]!;
      let first: Target | null = null;
      let point = { x: 0, y: 0 };
      for (let tries = 0; !first && tries < 30; tries++) {
        point = { x: between(Math.round(width * 0.2), Math.round(width * 0.9)), y: between(90, height - 40) };
        const found = await describeAll(pointsOf(point, clicks));
        if (!found.includes(null)) first = found[0]!;
      }
      if (!first) continue;
      count('rounds');
      const hits = await click(point, clicks);
      const view = await read();
      const cursor = ({ anchor, head, isPicture, isOpen }: View): Cursor => ({ anchor, head, isPicture, isOpen });
      const entry: Round = { round, before: cursor(before), after: cursor(view), properties, scroll: before.top, clicks, key, first, hits, selected: view.text.slice(Math.min(view.anchor, view.head), Math.max(view.anchor, view.head)), result: '', windows };
      if (view.path !== 'random.md') {
        entry.result = 'another note';
      } else if (view.text !== TEXT) {
        // Clicks alone never change the text.
        Object.assign(entry, judge(TEXT, view.text, '', view), { kind: 'a click changed the text' });
      } else {
        await press(key);
        const after = await read();
        Object.assign(entry, after.path === 'random.md' ? judge(TEXT, after.text, key, view) : { result: 'another note' });
      }
      windows.push(await readWindow());
      const isDisturbed = windows[0] !== windows[1];
      count(isDisturbed ? 'disturbed' : entry.kind ? 'other change' : entry.result);
      if (entry.kind && !isDisturbed) changes.push(entry);
      const undo = await restore('random.md', TEXT);
      if (undo) count(undo);
      log({ ...entry, isDisturbed, undo });
    }

    const kinds: Record<string, Record<string, number>> = { 'Obsidian does the same': {}, 'only the plugin': {}, 'not repeated': {} };
    for (const entry of changes) {
      let side = 'not repeated';
      let plain;
      // If somebody moves the window during a repeat, the repeat starts again.
      let [old, now] = ['', await readWindow()];
      while (old !== now && Date.now() < end + (9.4 - MINUTES) * 60_000) {
        ({ side, plain } = await compare(entry));
        [old, now] = [now, await readWindow()];
      }
      kinds[side]![entry.kind!] = (kinds[side]![entry.kind!] ?? 0) + 1;
      log({ round: entry.round, side, kind: entry.kind, result: entry.result, plain });
    }
    log({ seed: SEED, columns: COLUMNS, counts, kinds });
    console.log(JSON.stringify({ seed: SEED, columns: COLUMNS, counts, kinds }, null, 1));
    expect(kinds).toEqual({ ...kinds, 'only the plugin': {}, 'not repeated': {} });
  });
});
