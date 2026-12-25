import { Component, finishRenderMath, getLinkpath, MarkdownRenderer, type App, type TFile } from 'obsidian';
import { loadBibliography } from '../cite/library';
import { DEFAULT_HEIGHT, liveSections, parseLive, type LiveSection } from '../figures/block';
import type { FigureHost } from '../figures/host';
import type { Still } from '../figures/still';
import { captionLabel } from '../index/format';
import { readBook, type BookPart } from '../index/book';
import type { PaperNote } from '../index/note';
import type { Block, FootnoteCall } from '../index/scan';
import { createReferenceList } from '../reading/citations';
import { createTitleBlock, decorateBlock, decorateInline, removeForged, renderInline, unreadable, type Paper } from '../reading/decorate';
import { findAll } from '../reading/find';
import { hyphenate } from '../reading/hyphenate';
import { template as templateOf } from '../templates';
import { createPause, pageSize, type PageBlock, type Template } from './composer';
import type { Warning } from './fit';

/** Id of the element that a link to a source line jumps to. */
export const anchor = (line: number) => `lp-line-${line}`;
const noteAnchor = (number: number) => `lp-note-${number}`;

/** A note as input for `composePages`. The lines count on from one part to the next, so that each line has one block. */
export interface RenderedNote {
  note: PaperNote;
  /** The note, and the notes that are its parts. `first` is the line of the pages that is line 0 of the part. */
  parts: (BookPart & { first: number })[];
  blocks: PageBlock[];
  template: Template;
  /** Draws the still of each live figure. The keys are those of the images. */
  stills: Map<string, (scale: number) => Promise<Still>>;
  /** The live figures by the same keys, with the path of their note. */
  figures: Map<string, { path: string; section: LiveSection }>;
}

/** The HTML of one block. Its numbers are those of the last note that used it. */
interface Entry {
  el: HTMLElement;
  component: Component;
  ready: Promise<unknown>;
}

/** Text to render, and the live figures in it. */
interface Source {
  markdown: string;
  figures: (LiveSection & { id: string })[];
}

/**
 * Renders the blocks of a note and of its parts with Obsidian's own renderer. It keeps the HTML of each block by its
 * content, so after an edit only the changed blocks are rendered again. The numbers, which can change
 * without the content, are written each time.
 */
export class NoteRenderer {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly app: App,
    private readonly figures: Pick<FigureHost, 'renderStill'>,
    private readonly file: TFile,
    /** Width of the text for a file on the screen. Without it, the text is for pages. */
    private readonly screenWidth?: number,
  ) {}

  /** Rejects with the reason of `signal` when that aborts. */
  async render(text: string, signal?: AbortSignal): Promise<RenderedNote> {
    const pause = createPause(signal);
    const sources: NoteSource[] = [];
    let first = 0;
    for (const part of await readBook(this.app, this.file, text)) {
      const source = new NoteSource(this.app, part, sources.length, first);
      sources.push(source);
      first += source.lines.length;
    }
    const { note } = sources[0]!;
    const template = templateOf(note);
    const widthOf = (block: Block) => this.screenWidth ?? pageSize(template)[block.wide ? 'text' : 'column'];
    const hidden = this.screenWidth === undefined ? 'only-screen' : 'only-print';
    await loadBibliography(this.app, note, this.file.path);
    const used = new Set<string>();
    const fetch = ({ paper }: NoteSource, part: Source, block: Block | undefined): Entry => {
      const figures = part.figures.map(({ block }) => [block.caption, widthOf(block)]);
      const key = JSON.stringify([block?.kind, paper.note.lang, paper.path, part.markdown, figures]);
      used.add(key);
      let entry = this.entries.get(key);
      if (!entry) this.entries.set(key, (entry = this.create(part, block, paper, widthOf)));
      return entry;
    };

    // Obsidian waits 0.1 s for more formulas before it draws one, so nothing waits for a single block.
    const found: { source: NoteSource; block: Block; entry: Entry }[] = [];
    const notes: { source: NoteSource; call: FootnoteCall; block: Block | undefined; entry: Entry }[] = [];
    for (const source of sources) {
      const { blocks } = source.note.index;
      for (const block of blocks) {
        if (block.nested || block.kind === 'footnote' || block.kind === 'comment' || block.callout === hidden) continue;
        await pause();
        found.push({ source, block, entry: fetch(source, source.read(block), block) });
      }
      for (const call of source.firstCalls()) {
        await pause();
        const block = blocks.find(({ kind, title }) => kind === 'footnote' && title === call.name);
        notes.push({ source, call, block, entry: fetch(source, source.readNote(call, block), block) });
      }
    }
    const entries = [...found, ...notes].map(({ entry }) => entry);
    await Promise.all(entries.map(({ ready }) => ready));
    // The promises do not cover the formulas of captions.
    if (entries.some(({ el }) => el.find('.math:not(.is-loaded)'))) await finishRenderMath();

    /** The text with its numbers. */
    const copy = (source: NoteSource, { el, component }: Entry, block: Block | undefined): HTMLElement => {
      // The text of an embedded note comes late, and the plugin adds nothing to it.
      for (const embed of el.findAll('.internal-embed')) removeForged(embed);
      decorate(el, block, { ...source.paper, component });
      const calls = block ? source.callsIn(block) : [];
      const copy = finish(el.cloneNode(true) as HTMLElement, calls, (link) => targetLine(link, source, sources), hidden);
      // Written with the numbers, so after the other text got its hyphens.
      for (const words of copy.findAll('.lp-words')) hyphenate(words, source.note.lang);
      return copy;
    };
    const blocks: PageBlock[] = [{ line: 0, el: createTitleBlock(note), wide: true }];
    let caption: PageBlock | undefined;
    let above: Block | undefined;
    for (const { source, block, entry } of found) {
      await pause();
      const next = shape(block, source.first, copy(source, entry, block), caption);
      caption = block.kind === 'caption' ? next : undefined;
      if (template.runIn && above?.kind === 'heading' && above.level! > 3 && block.kind === 'paragraph') runIn(blocks.at(-1)!, next, source.note.lang);
      else if (!caption) blocks.push(next);
      // Markdown always starts a new paragraph after an equation, so only the first letter shows that the sentence goes on.
      if (above?.kind === 'equation' && block.kind === 'paragraph' && /^[*_]*\p{Ll}/u.test(source.lineAt(block.start))) next.el.addClass('lp-continued');
      above = block;
    }
    for (const { source, call, block, entry } of notes) {
      await pause();
      const el = createDiv({ cls: 'lp-note', attr: { id: noteAnchor(call.number) } });
      el.append(...copy(source, entry, block).childNodes);
      (el.find('p') ?? el).prepend(createEl('sup', { text: String(call.number) }));
      blocks.push({ line: source.first + (block?.start ?? call.line), el, note: String(call.number) });
    }
    for (const { el, line } of blocks) {
      el.id ||= anchor(line);
      el.dataset['line'] = String(line);
    }
    // Each entry is a block, so that the list can go on in the next column. It has no line in the note.
    const cited = new Set(blocks.flatMap(({ el }) => findAll(el, '.lp-citation').flatMap(({ dataset }) => dataset['keys']?.split(';') ?? [])));
    const [title, ...list] = [...(createReferenceList(sources[0]!.paper)?.children ?? [])] as HTMLElement[];
    // A work that only text for the other medium cites is not in the list. The others keep the numbers that they have in the note.
    const shown = list.filter(({ dataset }) => cited.has(dataset['key']!));
    if (shown.length > 0) for (const el of [title!, ...shown]) blocks.push({ line: first - 1, el });
    this.clear(used);
    const figures: RenderedNote['figures'] = new Map(
      sources.flatMap(({ figures, stillKey, paper: { path } }) => figures.map((section) => [stillKey(section), { path, section }] as const)),
    );
    const stills: RenderedNote['stills'] = new Map(
      [...figures].map(([key, { path, section: { block, source } }]) => [
        key,
        (scale) => this.figures.renderStill({ path, source }, { width: widthOf(block), scale }),
      ]),
    );
    const parts = sources.map(({ part, first }) => ({ ...part, first }));
    return { note, parts, blocks, template, stills, figures };
  }

  /** Forgets all blocks except those with these keys. */
  clear(used = new Set<string>()): void {
    for (const [key, { component }] of this.entries) {
      if (used.has(key)) continue;
      this.entries.delete(key);
      component.unload();
    }
  }

  private create({ markdown, figures }: Source, block: Block | undefined, paper: Omit<Paper, 'component'>, widthOf: (block: Block) => number): Entry {
    const el = createDiv();
    const component = new Component();
    component.load();
    const { app, path } = paper;
    // The HTML is there when the call returns. The formulas and the embeds come later.
    const render = async () => await MarkdownRenderer.render(app, markdown, el, path, component);
    const rendered = render().catch((error: unknown) => {
      if (!(error instanceof RangeError)) throw error;
      el.empty();
      el.createEl('p', { cls: 'lp-broken', text: 'This block has too many levels.', attr: { 'aria-label': unreadable(markdown) } });
    });
    removeForged(el);
    for (const { block, id: key, source } of figures) {
      const place = el.find(`[data-still="${key}"]`);
      if (!place) continue;
      const image = createEl('img', { attr: { 'data-still': key, src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>' } });
      const height = heightOf(source);
      image.setAttribute('width', String(widthOf(block)));
      image.setAttribute('height', String(height));
      image.style.height = `${height}px`;
      const figure = createDiv({ cls: 'lp-figure' });
      figure.append(image);
      if (block.number !== undefined) {
        const caption = figure.createSpan({ cls: 'lp-caption' });
        caption.append(createSpan({ cls: 'lp-label' }), ' ');
        if (block.caption) renderInline(caption.createSpan(), block.caption, { app, path, component });
      }
      place.replaceWith(figure);
    }
    // Now, because this adds the captions, which must be complete before the layout.
    decorate(el, block, { ...paper, component });
    hyphenate(el, paper.note.lang);
    return { el, component, ready: rendered.then(() => setImageSizes(el)) };
  }
}

/** The part that a line of the pages comes from, and the line in it. */
export function partAt(parts: RenderedNote['parts'], line: number) {
  const part = parts.findLast(({ first }) => first <= line);
  return part && { ...part, line: line - part.first };
}

export function nameLine(parts: RenderedNote['parts'], line: number): string {
  const part = partAt(parts, line);
  return `Line ${(part?.line ?? line) + 1}${parts.length > 1 ? ` of “${part!.file.basename}”` : ''}`;
}

/** Shows the stills in the images that keep their place. Returns a warning for each figure that has only a notice in its place. */
export async function showStills(pages: HTMLElement[], stills: RenderedNote['stills'], scale: number): Promise<Warning[]> {
  const images = pages.flatMap((page) => [...page.querySelectorAll<HTMLImageElement>('img[data-still]')]);
  const notices = await Promise.all(
    images.map(async (image) => {
      const still = await stills.get(image.dataset['still']!)?.(scale);
      if (still && image.src !== still.url) image.src = still.url;
      if (still?.notice === undefined) return [];
      const line = Number(image.closest<HTMLElement>('[data-line]')!.dataset['line']);
      return { line, message: `${image.closest('figure')?.querySelector('.lp-label')?.textContent.replace(/\.$/, '') ?? 'A live figure'} has no picture. ${still.notice}` };
    }),
  );
  return notices.flat();
}

/** The text of a note, cut into the parts that are rendered alone. */
class NoteSource {
  readonly note: PaperNote;
  readonly paper: Omit<Paper, 'component'>;
  readonly figures: LiveSection[];
  readonly lines: string[];
  private readonly calls = new Map<Block, FootnoteCall[]>();
  private readonly marks = new Map<FootnoteCall, string>();

  constructor(
    app: App,
    readonly part: BookPart,
    /** Place of the note in the paper. */
    private readonly place: number,
    readonly first: number,
  ) {
    const { text, note, file } = part;
    this.lines = text.split(/\r\n?|\n/);
    this.figures = liveSections(text);
    for (const block of note.index.blocks) {
      if (block.nested) continue;
      const calls = note.index.footnoteCalls.filter(({ line }) => block.start <= line && line <= block.end);
      this.calls.set(block, calls);
      // The renderer leaves this element as it is. It has the place of the call and not its number.
      calls.forEach((call, i) => this.marks.set(call, `<sup data-call="${i}"></sup>`));
    }
    // The index gives a caption without its place in the source.
    const blocks = note.index.blocks.map((block) => {
      const calls = block.kind === 'figure' && block.caption ? note.index.footnoteCalls.filter(({ line }) => line === block.start) : [];
      if (calls.length === 0) return block;
      const caption = calls.reduce((value, { line, start, end }, i) => value.replace(this.lines[line]!.slice(start, end), this.marks.get(calls[i]!)!), block.caption!);
      const marked = { ...block, caption };
      this.calls.set(marked, this.calls.get(block) ?? []);
      return marked;
    });
    this.note = { ...note, index: { ...note.index, blocks } };
    this.paper = { app, note: this.note, path: file.path };
  }

  /** Two parts can have a figure with the same key. */
  readonly stillKey = ({ key }: LiveSection): string => (this.place === 0 ? key : `${this.place}/${key}`);

  lineAt(n: number): string {
    return this.lines[n]!.trimStart();
  }

  callsIn(block: Block): FootnoteCall[] {
    return this.calls.get(block) ?? [];
  }

  /** The first call of each footnote. */
  firstCalls(): FootnoteCall[] {
    return this.note.index.footnoteCalls.filter(({ number }, i, calls) => calls.findIndex((call) => call.number === number) === i);
  }

  read({ start, end, callout }: Block): Source {
    const figures: Source['figures'] = [];
    const lines: string[] = [];
    for (let n = start; n <= end; n++) {
      const figure = this.figures.find(({ block }) => block.start === n);
      if (figure) {
        // Its code must not run here, and the HTML must end before the next line.
        const indent = this.lines[n]!.slice(0, figure.indent);
        lines.push(`${indent}<div data-still="${this.stillKey(figure)}"></div>`, indent.replace(/[^>]/g, ' '));
        figures.push({ ...figure, id: this.stillKey(figure) });
        n = figure.block.end;
        continue;
      }
      let line = this.lines[n]!;
      for (const [call, mark] of [...this.marks].toReversed()) {
        if (call.line === n) line = line.slice(0, call.start) + mark + line.slice(call.end);
      }
      // Obsidian leaves out the text of a folded callout, but paper cannot unfold it.
      lines.push(callout === undefined ? line : line.replace(/^([ >]*\[![^\]]*\])-/, '$1'));
    }
    return { markdown: lines.join('\n'), figures };
  }

  readNote({ line, start, end }: FootnoteCall, block: Block | undefined): Source {
    if (!block) return { markdown: this.lines[line]!.slice(start + 2, end - 1), figures: [] };
    const { markdown, figures } = this.read(block);
    const [first = '', ...rest] = markdown.split('\n');
    return { markdown: [first.replace(/^.*?\]:[ \t]*/, ''), ...rest.map((next) => next.replace(/^(?: {4}|\t)/, ''))].join('\n'), figures };
  }
}

/** The height that `renderStill` will use. A block with a wrong setting gets a notice of the default height. */
function heightOf(source: string): number {
  try {
    return parseLive(source).height;
  } catch {
    return DEFAULT_HEIGHT;
  }
}

function decorate(el: HTMLElement, block: Block | undefined, paper: Paper): void {
  if (!block) {
    decorateInline(el, paper); // The text of an inline footnote is not a block.
    return;
  }
  decorateBlock(el, block, paper);
  const { blocks } = paper.note.index;
  const labels = el.findAll('.lp-figure > img[data-still] + .lp-caption > .lp-label');
  const numbered = blocks.filter(({ kind, number, start, end }) => kind === 'figure' && number !== undefined && end > start && block.start <= start && end <= block.end);
  if (labels.length === numbered.length) labels.forEach((label, i) => label.setText(captionLabel(numbered[i]!, paper.note.style)));
}

/** Makes a copy of the HTML of a block fit for paper or for a file. `hidden` is the callout for the other medium. */
function finish(el: HTMLElement, calls: FootnoteCall[], findLine: (link: string) => number | undefined, hidden: string): HTMLElement {
  for (const control of el.findAll(`.copy-code-button, .callout-icon, .callout-fold, .callout[data-callout="${hidden}"]`)) control.remove();
  // As plain text, because the outline of a PDF leaves out an element at the start of a heading that starts a page.
  for (const number of el.findAll(':is(h1, h2, h3, h4, h5, h6) > .lp-number')) number.replaceWith(`${number.textContent.trim()}\u2002`);
  for (const callout of el.findAll('.callout:is([data-callout="only-print"], [data-callout="only-screen"])')) callout.replaceWith(...(callout.find('.callout-content')?.childNodes ?? []));
  for (const list of el.findAll('ol') as HTMLOListElement[]) {
    // The engine counts an item again when it goes on in the next column.
    [...list.children].forEach((item, i) => ((item as HTMLLIElement).value ||= list.start + i));
  }
  // The space between the name and the text would come after the dash of an IEEE abstract.
  for (const box of el.findAll('.callout[data-callout="abstract"], .callout[data-callout="abstract"] > .callout-content')) {
    for (const node of [...box.childNodes]) if (node.nodeType === Node.TEXT_NODE && !node.textContent!.trim()) node.remove();
  }
  for (const formula of el.findAll('.math-inline')) {
    // The browser can break a line before a formula, also after a bracket.
    const [bracket] = /[\p{Ps}\p{Pi}]+$/u.exec(formula.previousSibling?.textContent ?? '') ?? [];
    if (!bracket || formula.previousSibling!.nodeType !== Node.TEXT_NODE) continue;
    const before = formula.previousSibling as Text;
    before.deleteData(before.length - bracket.length, bracket.length);
    const box = createSpan({ cls: 'lp-nobreak', text: bracket });
    formula.replaceWith(box);
    box.append(formula);
  }
  for (const mark of el.findAll('sup[data-call]')) {
    const call = calls[Number(mark.dataset['call'])];
    mark.removeAttribute('data-call');
    if (!call) continue; // The author wrote this element.
    const { number } = call;
    mark.dataset['note'] = String(number);
    if (mark.previousSibling?.nodeName === 'SUP') mark.append(',');
    mark.createEl('a', { text: String(number), href: `#${noteAnchor(number)}` });
  }
  for (const link of el.findAll('a.internal-link') as HTMLAnchorElement[]) {
    const target = findLine(link.dataset['href'] ?? '');
    link.removeAttribute('target');
    // A link to another note has no meaning on paper.
    if (target === undefined) {
      link.removeAttribute('href');
      continue;
    }
    link.setAttribute('href', `#${anchor(target)}`);
    if (link.textContent === 'page') link.dataset['pageOf'] = anchor(target);
  }
  for (const holder of el.findAll('.lp-figure')) {
    const images = holder.findAll('img');
    if (images.length === 0) continue; // The text says which file is missing.
    const caption = holder.find(':scope > .lp-caption');
    const figure = createEl('figure');
    // The image of a list item stands in the item itself.
    if (holder.matches('p, div')) holder.replaceWith(figure);
    else (images[0]!.closest('.internal-embed') ?? images[0]!).replaceWith(figure);
    figure.append(...images);
    if (caption) figure.createEl('figcaption').append(...caption.childNodes);
    caption?.remove();
  }
  return el;
}

/** Gives a finished block its place in the layout. `first` is the line of the pages where its note starts, and `caption` the caption of the table. */
function shape({ kind, start: own, number, wide }: Block, first: number, el: HTMLElement, caption?: PageBlock): PageBlock {
  const start = first + own;
  if (kind === 'equation') return { line: start, el: el.find(number === undefined ? '.math-block' : '.lp-equation') ?? el };
  // Without a needless box, because the engine keeps the bottom margin in a box at the end of a column.
  const only = el.childNodes.length === 1 ? (el.firstElementChild as HTMLElement) : el;
  if (kind === 'figure') return { line: start, el: only, float: number !== undefined, wide };
  if (kind !== 'table' || number === undefined) return { line: start, el: only };

  const box = createDiv({ cls: 'lp-table' });
  const label = caption?.el ?? el.find('.lp-caption');
  if (label) box.createDiv({ cls: label.className }).append(...label.childNodes);
  const table = el.find('table');
  table.id = anchor(start);
  table.dataset['line'] = String(start);
  box.append(table);
  return { line: caption?.line ?? start, el: box, float: true };
}

/** Puts a heading in the first line of its paragraph. */
function runIn(heading: PageBlock, { line, el: paragraph }: PageBlock, lang: string): void {
  const { el } = heading;
  hyphenate(el, lang, 'a, code, .math');
  paragraph.id = anchor(line);
  paragraph.dataset['line'] = String(line);
  heading.el = createDiv({ cls: 'lp-run-in' });
  heading.el.append(el, createEl('em', { text: /\p{Po}$/u.test(el.textContent) ? '' : ':' }), ' ', paragraph);
}

/** The layout needs the size of every image, also of one that the pages have not loaded yet. */
async function setImageSizes(el: HTMLElement): Promise<void> {
  await Promise.all(
    el.findAll('img:not([data-still])').map(async (found) => {
      const image = found as HTMLImageElement;
      await image.decode().catch(() => undefined);
      const { naturalWidth, naturalHeight } = image;
      if (!naturalWidth) return;
      const width = Number(image.getAttribute('width')) || naturalWidth;
      const height = Number(image.getAttribute('height')) || (width * naturalHeight) / naturalWidth;
      image.setAttribute('width', String(width));
      image.setAttribute('height', String(Math.round(height)));
    }),
  );
}

/** First line of the block on the page that a link such as `#^eq-wave`, `#Results`, or `Methods#^eq-wave` goes to. */
function targetLine(link: string, from: NoteSource, sources: NoteSource[]): number | undefined {
  const at = link.indexOf('#');
  const { app, path } = from.paper;
  const file = at === 0 ? from.part.file : app.metadataCache.getFirstLinkpathDest(getLinkpath(link), path);
  const source = sources.find(({ part }) => part.file === file);
  if (!source) return undefined;
  const { blocks, labels } = source.note.index;
  let target: Block | undefined;
  if (at < 0) target = blocks[0];
  else if (link[at + 1] === '^') target = labels.get(link.slice(at + 2).toLowerCase());
  else target = blocks.find(({ kind, title }) => kind === 'heading' && title === link.split('#').at(-1));
  const block = target && blocks.findLast(({ nested, start }) => !nested && start <= target.start);
  return block && source.first + block.start;
}
