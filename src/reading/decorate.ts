import { MarkdownRenderer, type App, type Component } from 'obsidian';
import { blockName, captionLabel, sectionNumber } from '../index/format';
import { labelLink, type LinkLabel } from '../index/book';
import type { PaperNote } from '../index/note';
import { IMAGE_FILE, type Block } from '../index/scan';
import { decorateCitations } from './citations';
import { findAll } from './find';

/** What the functions in this file need besides the HTML. */
export interface Paper {
  app: App;
  note: PaperNote;
  /** Path of the note in the vault. */
  path: string;
  /** Owns what a rendered caption loads. */
  component: Component;
}

const BLOCK_LEVEL = 'br, p, div, ul, ol, table, blockquote, .math-block, .lp-caption, .list-bullet, .list-collapse-indicator';

/** The text or the element beside an image or an equation, or null when only a block or a line break is there. */
function besideInline(el: HTMLElement, side: 'previousSibling' | 'nextSibling'): Node | null {
  let next = el[side];
  while (next?.nodeType === Node.TEXT_NODE && /^[^\S\n]*$/.test(next.textContent!)) next = next[side];
  return next?.nodeType === Node.ELEMENT_NODE && (next as Element).matches(BLOCK_LEVEL) ? null : next;
}

/** Classes of the caption of a table. */
export const TABLE_CAPTION = 'lp-caption lp-table-caption';

/** Whether an equation fills its source line, as the index asks. */
function fillsLine(el: HTMLElement): boolean {
  const before = besideInline(el, 'previousSibling');
  if (before && !(before.nodeType === Node.TEXT_NODE && /\n[^\S\n]*$/.test(before.textContent!))) return false;
  // Obsidian drops the line break after an equation, so only a space shows that text follows on the same line.
  const after = besideInline(el, 'nextSibling');
  return after?.nodeType !== Node.TEXT_NODE || !/^[^\S\n]+\S/.test(after.textContent!);
}

/** Whether an image is the only content of its paragraph. */
const isAlone = (el: HTMLElement) =>
  (['previousSibling', 'nextSibling'] as const).every((side) => besideInline(el, side) === null) &&
  !el.parentElement!.find(':scope > br');

const isImage = (el: HTMLElement) => el.matches('img') || IMAGE_FILE.test(el.getAttribute('src') ?? '');

/** The direct child that holds a number or another added text. The first call creates it. */
const part = (parent: HTMLElement, cls: string, prepend = true): HTMLElement =>
  parent.find(`:scope > .${cls}`) ?? parent.createSpan({ cls, prepend });

/** Changes the text only when it is different, because a change makes the browser lay out again. */
const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

/** Attributes that the plugin reads as its own. `data-line` is not here, because Obsidian needs it for a task. */
const OWN_DATA = ['call', 'float', 'key', 'keys', 'later', 'lines', 'long', 'note', 'page-of', 'still', 'wide'].map((name) => `data-${name}`);
/** What `src/pages/render.ts` puts in the Markdown. */
const PLACEHOLDER = 'div[data-still], sup[data-call]';
const FORGED = ['[class*="lp-"]', '[id^="lp-"]', ...OWN_DATA.map((name) => `[${name}]`)].join();

/**
 * Takes the names of the plugin out of HTML that it did not write. With them, a note could show false warnings, or
 * hide an image from the list of the files in an export. Call it before the plugin adds something to `root`.
 */
export function removeForged(root: HTMLElement): void {
  for (const el of root.findAll(FORGED)) {
    el.removeClasses([...el.classList].filter((name) => name.startsWith('lp-')));
    if (el.id.startsWith('lp-')) el.removeAttribute('id');
    if (!el.matches(PLACEHOLDER)) for (const name of OWN_DATA) el.removeAttribute(name);
  }
}

/** Renders the Markdown of a caption into `el`, without the paragraph around it. */
export function renderInline(el: HTMLElement, markdown: string, { app, path, component }: Omit<Paper, 'note'>): void {
  // The HTML is there when the call returns. The promise waits for the math and the images in it.
  void MarkdownRenderer.render(app, markdown, el, path, component);
  removeForged(el);
  for (const paragraph of el.findAll(':scope > p')) paragraph.replaceWith(...Array.from(paragraph.childNodes));
}

/** Obsidian's renderer fails when a block has some hundreds of nested quotes or lists. */
export const unreadable = (markdown: string) => `Obsidian cannot read the block “${markdown.trim().slice(0, 40)}…”, because it has too many levels.`;

/**
 * The title and the authors, and the keywords when no abstract can hold them. Below, `forAuthor` adds a link
 * to the main note, because that note sets the look and the numbers of a part, and what is wrong with the parts.
 */
export function createTitleBlock(note: PaperNote, forAuthor = false): HTMLElement {
  const { title, authors, keywords, index, book, problems } = note;
  const el = createDiv({ cls: 'lp-title-block', attr: { dir: 'auto' } });
  el.createDiv({ cls: 'lp-title', text: title });
  if (authors.length > 0) {
    const line = el.createDiv({ cls: 'lp-authors' });
    for (const text of authors) line.createSpan({ cls: 'lp-author', text });
  }
  if (!index.blocks.some(({ callout }) => callout === 'abstract')) setKeywords(el, keywords);
  if (!forAuthor) return el;
  const main = book?.parts[0];
  if (main && main.note !== note) {
    const { path, basename } = main.file;
    const line = el.createDiv({ cls: 'lp-part', text: 'Part of ' });
    line.createEl('a', { cls: 'internal-link', text: `“${basename}”`, href: path, attr: { 'data-href': path } });
  }
  for (const text of problems) el.createDiv({ cls: 'lp-problem' }).createSpan({ cls: 'lp-broken', text });
  return el;
}

function setKeywords(el: HTMLElement, keywords: string[]): void {
  const known = el.find(':scope > .lp-keywords');
  if (keywords.length === 0) {
    known?.remove();
    return;
  }
  const line = known ?? el.createEl('p', { cls: 'lp-keywords' });
  if (!known) line.append(createSpan({ cls: 'lp-label', text: 'Keywords: ' }), createSpan({ cls: 'lp-words' }));
  setText(line.find('.lp-words'), keywords.join(', '));
}

function decorateHeading(el: HTMLElement, { counters }: Block, { note }: Paper): void {
  let number = el.find(':scope > .lp-number');
  if (!counters) {
    number?.remove();
    return;
  }
  if (!number) {
    number = createSpan({ cls: 'lp-number' });
    // The fold arrow takes its position from its place in the text.
    const arrow = el.find(':scope > .heading-collapse-indicator');
    if (arrow) arrow.after(number);
    else el.prepend(number);
  }
  setText(number, `${sectionNumber(counters, note.style)} `);
}

function decorateEquation(el: HTMLElement, { number }: Block): void {
  let row = el.parentElement!;
  if (!row.hasClass('lp-equation')) {
    if (number === undefined) return;
    // The number stays outside the math element, because Obsidian reads and replaces its content later.
    row = createSpan({ cls: 'lp-equation' });
    el.replaceWith(row);
    row.append(el);
  }
  setText(part(row, 'lp-number', false), number === undefined ? '' : `(${number})`);
}

function decorateFigure(el: HTMLElement, block: Block, paper: Paper): void {
  const parent = el.parentElement!;
  parent.addClass('lp-figure');
  parent.toggleClass('lp-wide', block.wide === true);
  let caption = parent.find(':scope > .lp-caption');
  if (block.number === undefined) {
    caption?.remove();
    return;
  }
  if (!caption) {
    caption = parent.createSpan({ cls: 'lp-caption' });
    caption.append(createSpan({ cls: 'lp-label' }), ' ');
    if (block.caption) renderInline(caption.createSpan(), block.caption, paper);
  }
  setText(part(caption, 'lp-label'), captionLabel(block, paper.note.style));
}

/** A table without a caption paragraph still shows its number. */
function decorateTable(el: HTMLElement, block: Block, { note }: Paper): void {
  const parent = el.parentElement!;
  let caption = parent.find(':scope > .lp-caption');
  if (block.number === undefined || block.caption) {
    caption?.remove();
    return;
  }
  if (!caption) {
    caption = createDiv({ cls: TABLE_CAPTION });
    el.before(caption);
  }
  setText(part(caption, 'lp-label'), captionLabel(block, note.style));
}

/** Puts the number of the table below in place of the word `Table:` at the start of a caption paragraph. */
function decorateCaption(el: HTMLElement, table: Block | undefined, { note }: Paper): void {
  if (table?.number === undefined) return;
  if (!el.hasClass('lp-caption')) {
    const text = el.firstChild;
    if (text?.nodeType !== Node.TEXT_NODE || !text.textContent!.startsWith('Table:')) return;
    text.textContent = text.textContent!.slice('Table:'.length);
    el.addClasses(TABLE_CAPTION.split(' '));
  }
  setText(part(el, 'lp-label'), captionLabel(table, note.style));
}

function decorateCallout(el: HTMLElement, block: Block, { note }: Paper): void {
  const { callout, kind, title } = block;
  const inner = el.find('.callout-title-inner');
  const content = el.find('.callout-content');
  if (kind === 'theorem' || callout === 'proof') {
    if (!el.hasClass('lp-theorem')) {
      el.addClass('lp-theorem');
      // Obsidian takes a label off the end of the title, but leaves the space before it.
      const last = inner.lastChild;
      if (last?.nodeType === Node.TEXT_NODE) last.textContent = last.textContent!.trimEnd();
      // Without a title, Obsidian shows the name of the callout, which the label replaces.
      const name = title ? [' ', createSpan({ cls: 'lp-name' })] : [];
      (name[1] as HTMLElement | undefined)?.append(...Array.from(inner.childNodes));
      inner.replaceChildren(createSpan({ cls: 'lp-label' }), ...name);
      if (callout === 'proof') {
        const paragraph = content?.lastElementChild;
        const end = paragraph?.matches('p') ? (paragraph as HTMLElement) : (content ?? inner);
        end.createSpan({ cls: 'lp-qed', attr: { role: 'img', 'aria-label': 'End of proof' } });
      }
    }
    const label = kind === 'theorem' ? blockName(block, note.style) : title ? '' : 'Proof';
    setText(inner.find(':scope > .lp-label'), label);
  } else if (callout === 'abstract' && content) {
    setKeywords(content, note.keywords);
  }
}

const originals = new WeakMap<HTMLElement, { href: string; text: string; tooltip: string | null }>();

/**
 * The ID that Obsidian resolves for a block. It knows only one ID for a callout and everything inside it:
 * the one below the callout, or else the last one inside.
 */
function nativeId({ index }: PaperNote, block: Block): string | undefined {
  const host = index.blocks.findLast(({ nested, start, end }) => !nested && start <= block.start && block.end <= end);
  if (host?.callout === undefined) return block.id;
  if (host.id !== undefined && host.idLine! > host.end) return host.id;
  const inside = index.blocks.filter(({ id, start, end }) => id !== undefined && host.start <= start && end <= host.end);
  return inside.reduce((last, next) => (next.idLine! > last.idLine! ? next : last), block).id;
}

/** The address that makes Obsidian go to the block of a link. */
export function nativeHref({ target }: LinkLabel, href: string): string {
  const id = target && nativeId(target.note, target.block);
  return id === undefined ? href : `${href.slice(0, href.indexOf('#^'))}#^${id}`;
}

/**
 * Shows links to blocks as `Figure 1`, and marks links that lead nowhere. The link element stays, so
 * that click and hover keep working.
 */
export function decorateLinks(el: HTMLElement, { app, note, path }: Omit<Paper, 'component'>): void {
  for (const link of findAll(el, 'a.internal-link')) {
    let original = originals.get(link);
    if (!original) {
      original = { href: link.dataset['href'] ?? '', text: link.textContent, tooltip: link.getAttribute('aria-label') };
      originals.set(link, original);
    }
    const { href, text, tooltip } = original;
    const at = href.indexOf('#^');
    if (at < 0) continue;
    const label = labelLink(app, note, path, href.slice(0, at), href.slice(at + 2));
    // Obsidian gives a tooltip only to a link with an alias, and an alias stays.
    if (tooltip === null) setText(link, label.text ?? text);
    link.toggleClass('lp-reference', tooltip === null && label.text !== undefined);
    link.toggleClass('lp-broken', label.problem !== undefined);
    const shown = label.problem ?? tooltip;
    if (shown === null) link.removeAttribute('aria-label');
    else link.setAttribute('aria-label', shown);
    const target = nativeHref(label, href);
    link.setAttribute('href', target);
    link.dataset['href'] = target;
  }
}

/** Adds the texts of links and citations to HTML that is not a whole block, such as a caption. */
export function decorateInline(el: HTMLElement, paper: Omit<Paper, 'component'>): void {
  decorateLinks(el, paper);
  decorateCitations(el, paper);
}

/** Calls `decorate` for each element with its block. When the counts differ, a number would be a guess. */
function pair(elements: HTMLElement[], blocks: Block[], decorate: (el: HTMLElement, block: Block) => void): void {
  if (elements.length === blocks.length) elements.forEach((el, n) => decorate(el, blocks[n]!));
}

/**
 * Adds the numbers, captions and link texts to the rendered HTML of one block that is not nested. `el`
 * holds the HTML, as `MarkdownRenderer.render` makes it. A later call with a newer note updates the numbers.
 */
export function decorateBlock(el: HTMLElement, block: Block, paper: Paper): void {
  const { blocks } = paper.note.index;
  const inside = blocks.filter(({ start, end }) => block.start <= start && end <= block.end);
  const ofKind = (...kinds: Block['kind'][]) => inside.filter(({ kind }) => kinds.includes(kind));

  if (block.kind === 'heading') decorateHeading(el.find('h1, h2, h3, h4, h5, h6'), block, paper);
  if (block.kind === 'caption') decorateCaption(el.find('p'), blocks[blocks.indexOf(block) + 1], paper);
  pair(findAll(el, '.callout'), ofKind('theorem', 'callout'), (callout, found) => decorateCallout(callout, found, paper));
  pair(findAll(el, '.math-block').filter(fillsLine), ofKind('equation'), decorateEquation);
  pair(
    findAll(el, '.internal-embed, img').filter((image) => !image.parentElement!.closest('.internal-embed') && isImage(image) && isAlone(image)),
    // A `live` block has several lines and makes its own caption.
    ofKind('figure').filter(({ start, end }) => start === end),
    (image, found) => decorateFigure(image, found, paper),
  );
  pair(findAll(el, 'table'), ofKind('table'), (table, found) => decorateTable(table, found, paper));
  decorateInline(el, paper);
}
