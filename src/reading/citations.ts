import { HoverPopover, type HoverParent } from 'obsidian';
import { formatCitation, type CitationPart, type Run } from '../cite/bibliography';
import { readCitations } from '../cite/library';
import type { PaperNote } from '../index/note';
import { CITATION } from '../index/scan';
import type { Paper } from './decorate';
import { EMBED, findAll } from './find';

type Source = Omit<Paper, 'component'>;

/** Id of an entry of the reference list. A link with `%` in it does not work in a PDF, so other characters become `.3a.`. */
const anchor = (key: string) => `lp-ref-${key.replace(/[^\w-]/gu, (char) => `.${char.codePointAt(0)!.toString(16)}.`)}`;

/** An element with the text of a citation. The part of each key links to its entry. */
export function createCitation(parts: CitationPart[]): HTMLElement {
  const el = createSpan({ cls: 'lp-citation' });
  for (const { text, key, problem } of parts) {
    if (key === undefined) el.append(text);
    else if (problem !== undefined) el.createSpan({ cls: 'lp-broken', text, attr: { 'aria-label': problem } });
    else el.createEl('a', { cls: 'lp-cite', text, href: `#${anchor(key)}`, attr: { 'data-key': key } });
  }
  return el;
}

function appendRuns(el: HTMLElement, runs: Run[]): void {
  for (const { text, italic, href } of runs) {
    const parent = italic ? el.createEl('em') : el;
    if (href) parent.createEl('a', { cls: 'external-link', text, href, attr: { target: '_blank', rel: 'noopener nofollow' } });
    else parent.append(text);
  }
}

/** Level of the headings that the heading of the reference list looks like. */
export const listLevel = ({ index }: PaperNote) => index.top ?? 2;

/** The reference list with its heading, or null when the note cites nothing. */
export function createReferenceList({ app, note, path }: Source): HTMLElement | null {
  const list = readCitations(app, note, path)?.list ?? [];
  if (list.length === 0) return null;
  const el = createDiv({ cls: 'lp-references' });
  el.createEl(`h${listLevel(note)}` as 'h2', { text: 'References' });
  for (const { key, number, runs } of list) {
    const entry = el.createDiv({ cls: 'lp-entry', attr: { id: anchor(key), 'data-key': key } });
    if (number !== undefined) entry.append(createSpan({ cls: 'lp-entry-number', text: `[${number}]` }), ' ');
    appendRuns(entry, runs);
  }
  return el;
}

const SKIPPED = `code, pre, a, .math, .lp-citation, ${EMBED}`;

/**
 * Shows citations in rendered HTML as numbers, or as authors and years. A later call with a newer note updates them.
 * shortcut: `\\[@key]` also becomes a citation when the note cites the same keys elsewhere, because the
 * HTML does not show the backslash; compare the places with the index when somebody needs it.
 */
export function decorateCitations(el: HTMLElement, { app, note, path }: Source): void {
  const cited = new Set(note.index.citations.map(({ keys }) => keys.join(';')));
  if (cited.size > 0) {
    const walker = el.doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    for (const node of texts) {
      if (!node.data.includes('[@') || node.parentElement?.closest(SKIPPED)) continue;
      const parts: (string | HTMLElement)[] = [];
      let from = 0;
      for (const { 0: text, index, groups } of node.data.matchAll(new RegExp(CITATION, 'g'))) {
        const keys = groups!['keys']!.split(';').map((key) => key.trim().slice(1)).join(';');
        if (!cited.has(keys)) continue;
        parts.push(node.data.slice(from, index), createSpan({ cls: 'lp-citation', text, attr: { 'data-keys': keys } }));
        from = index + text.length;
      }
      if (parts.length > 0) node.replaceWith(...parts, node.data.slice(from));
    }
  }
  const found = findAll(el, '.lp-citation');
  const citations = found.length > 0 ? readCitations(app, note, path) : undefined;
  if (!citations) return;
  for (const old of found) {
    const { keys } = old.dataset;
    const next = createCitation(formatCitation(keys!.split(';'), citations));
    next.dataset['keys'] = keys;
    if (!old.isEqualNode(next)) old.replaceWith(next);
  }
}

/** Scrolls to an entry of the reference list. The end of a long note is not in the document until it comes near the window. */
export async function goToEntry(scroller: HTMLElement, key: string): Promise<void> {
  for (let tries = 0; tries < 20; tries++) {
    const entry = scroller.findAll('.lp-entry').find(({ dataset }) => dataset['key'] === key);
    if (entry) {
      entry.scrollIntoView({ block: 'center' });
      entry.addClass('is-flashing');
      window.setTimeout(() => entry.removeClass('is-flashing'), 1500);
      return;
    }
    scroller.scrollTop = scroller.scrollHeight;
    await sleep(50);
  }
}

/**
 * Shows the entry of a citation in `root` in a card on hover, and calls `open` with its key on click.
 * Returns a function that ends this.
 */
export function handleCitations(
  root: HTMLElement | ShadowRoot,
  read: () => Source | null | undefined,
  open: (key: string) => void,
): () => void {
  const parent: HoverParent = { hoverPopover: null };
  // Obsidian closes the card of an element in a shadow root, so an element outside it stands for the link.
  const standIn = root instanceof ShadowRoot ? (root.host as HTMLElement).createSpan() : null;
  const find = ({ target }: Event) => (target as Element).closest<HTMLElement>('a.lp-cite');
  const onHover = (event: Event) => {
    const link = find(event);
    const source = link && read();
    if (!source) return;
    const entry = readCitations(source.app, source.note, source.path)?.list.find(({ key }) => key === link.dataset['key']);
    if (!entry) return;
    let place = null;
    if (standIn) {
      const { left, top, bottom } = link.getBoundingClientRect();
      place = { x: left, y: (top + bottom) / 2 };
      standIn.contains = () => link.matches(':hover');
      link.addEventListener('mouseout', () => standIn.dispatchEvent(new MouseEvent('mouseout')), { once: true });
    }
    const card = new HoverPopover(parent, standIn ?? link, undefined, place);
    appendRuns(card.hoverEl.createDiv({ cls: 'draftar-card' }), entry.runs);
  };
  const onClick = (event: Event) => {
    const key = find(event)?.dataset['key'];
    if (key === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    open(key);
  };
  root.addEventListener('mouseover', onHover);
  root.addEventListener('click', onClick, true);
  return () => {
    root.removeEventListener('mouseover', onHover);
    root.removeEventListener('click', onClick, true);
    standIn?.remove();
  };
}
