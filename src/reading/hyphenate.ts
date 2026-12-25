import createHyphenator from 'hyphen';
import enGb from 'hyphen/patterns/en-gb';
import enUs from 'hyphen/patterns/en-us';
import es from 'hyphen/patterns/es';
import fr from 'hyphen/patterns/fr';
import it from 'hyphen/patterns/it';
import pt from 'hyphen/patterns/pt';

/** shortcut: six languages, because the patterns of all of them add megabytes; add one when a paper needs it. */
const LANGUAGES = new Map(Object.entries({
  en: enUs,
  'en-us': enUs,
  'en-gb': enGb,
  es,
  fr,
  it,
  pt,
}));

const hyphenators = new Map<string, (text: string) => string>();

/** Reads the patterns on the first use, so that they cost nothing at startup. */
function findHyphenator(lang: string): ((text: string) => string) | undefined {
  const patterns = LANGUAGES.get(lang) ?? LANGUAGES.get(lang.split('-')[0]!);
  if (patterns === undefined) return undefined;
  let hyphenator = hyphenators.get(patterns);
  if (!hyphenator) hyphenators.set(patterns, (hyphenator = createHyphenator(JSON.parse(patterns))));
  return hyphenator;
}

const SOFT_HYPHEN = '\u00AD';
/** Links and citations keep whole words, because their text changes with the numbers. */
const SKIPPED =
  'pre, code, a, .math, h1, h2, h3, h4, h5, h6, button, label, .lp-label, .lp-number, .lp-title-block, ' +
  '.lp-citation, .draftar-figure-label, .draftar-figure-picture, .draftar-figure-controls, .draftar-figure-error';

function* textNodes(el: HTMLElement): Generator<Text> {
  const walker = el.doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) yield walker.currentNode as Text;
}

/** A word of more than 100 letters, by the word breaks of `hyphen`. The time for a word grows with the square of its length. */
const LONG_WORD = /([^\s!-&(-@[-`{-~\u2013-\u203C]{101,})/;

/** Adds soft hyphens to the prose in `el`, without the text in `skipped`. A language without patterns gets none. */
export function hyphenate(el: HTMLElement, lang: string, skipped = SKIPPED): void {
  const hyphenator = findHyphenator(lang);
  if (!hyphenator) return;
  for (const node of textNodes(el)) {
    if (/\p{L}{5}/u.test(node.data) && !node.parentElement?.closest(skipped)) {
      // The odd parts are the long words.
      node.data = node.data
        .split(LONG_WORD)
        .map((part, i) => (i % 2 === 0 ? hyphenator(part) : part))
        .join('');
    }
  }
}

const withoutHyphens = (text: string) => text.replaceAll(SOFT_HYPHEN, '');

/** Takes the soft hyphens out again. */
export function unhyphenate(el: HTMLElement): void {
  for (const node of textNodes(el)) {
    if (node.data.includes(SOFT_HYPHEN)) node.data = withoutHyphens(node.data);
  }
}

/** Handles a `copy` event, so that the copied text has no soft hyphens. */
export function copyWithoutHyphens(event: ClipboardEvent): void {
  const selection = (event.target as Node).win.getSelection();
  if (!event.clipboardData || !selection?.rangeCount) return;
  const text = selection.toString();
  if (!text.includes(SOFT_HYPHEN)) return;
  const html = createDiv();
  html.append(selection.getRangeAt(0).cloneContents());
  unhyphenate(html);
  event.clipboardData.setData('text/plain', withoutHyphens(text));
  event.clipboardData.setData('text/html', html.innerHTML);
  event.preventDefault();
}
