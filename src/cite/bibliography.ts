import { parse, type Entry as ParsedEntry, type Name } from '@retorquere/bibtex-parser';
import type { PaperIndex, Span } from '../index/scan.ts';

export type Entry = Pick<ParsedEntry, 'key' | 'type' | 'fields'>;

/** Text with one format. The note, the pages and the exports all build their output from runs. */
export interface Run {
  text: string;
  italic?: boolean;
  /** Always an http or https address. */
  href?: string;
}

export interface CitedEntry {
  key: string;
  /** Missing in the author-year style. */
  number?: number;
  runs: Run[];
}

/** One key of a citation, or the text between two keys, which has no `key`. */
export interface CitationPart {
  text: string;
  key?: string;
  /** Says why the key has no number. */
  problem?: string;
}

/** What the author-year style shows for an entry, such as `Lee et al.` and `2020a`. */
interface Label {
  names: string;
  year: string;
}

/** The citations of one note. */
export interface PaperCitations {
  /** Number of each cited key that has an entry. */
  numbers: Map<string, number>;
  /** The names and the year of each of these keys, only in the author-year style. */
  labels?: Map<string, Label>;
  list: CitedEntry[];
  /** Ends the warning about a missing key, such as ` in “refs.bib”`. */
  where: string;
}

const MARKS: Record<string, string> = {
  '`': '\u0300',
  "'": '\u0301',
  '^': '\u0302',
  '~': '\u0303',
  '=': '\u0304',
  u: '\u0306',
  '.': '\u0307',
  '"': '\u0308',
  h: '\u0309',
  r: '\u030A',
  H: '\u030B',
  v: '\u030C',
  d: '\u0323',
  c: '\u0327',
  k: '\u0328',
  b: '\u0331',
};
const ACCENT = /\\(?:([`'^~=."urHvdckb])\{(\p{L}\p{M}*)\}|(h)(\p{L}\p{M}+))/gu;

/** The parser leaves an accent on an accented letter as LaTeX, such as `\\~{\\^{e}}` for `ễ`. */
function readAccents(text: string): string {
  let next = text;
  for (let last = ''; last !== next; ) {
    last = next;
    next = last.replace(ACCENT, (_, accent: string, letter: string, hook: string, below: string) => (letter ?? below) + MARKS[accent ?? hook]!);
  }
  // The parser writes `é` as `e` with a combining accent, which fonts draw badly and searches miss.
  return next.replace(/\u0131(?=\p{M})/gu, 'i').normalize();
}

/**
 * Reads the text of a `.bib` file. As in BibTeX, the first entry with a key wins.
 * The parser's WebAssembly must be initialised first. Throws when the entries are much longer than the file,
 * because strings of strings can make a text of any length.
 */
export function readBib(text: string): Map<string, Entry> {
  // The parser does not know the hook and the horn of Vietnamese letters.
  const known = text.replace(/\\h\{([a-z])\}/gi, '$1\u0309').replace(/\\([ou])horn(?![a-z])/gi, '$1\u031B');
  const { entries, strings } = parse(known, { fieldMode: { booktitle: 'richtext' } });
  const found = new Map<string, Entry>();
  let room = 1_000_000 + 10 * text.length;
  for (const { key, type, fields, input } of entries) {
    if (found.has(key)) continue;
    if (type === 'book') {
      // The parser puts every title in sentence case, but the title of a book keeps its capitals.
      const title = parse(input, { strings, fieldMode: { title: 'richtext' } }).entries[0]?.fields['title'];
      if (title) fields['title'] = title;
    }
    const entry = JSON.stringify({ key, type, fields });
    room -= entry.length;
    if (room < 0) throw new RangeError('The entries are much longer than the file.');
    found.set(key, JSON.parse(entry, (_, value: unknown) => (typeof value === 'string' ? readAccents(value) : value)) as Entry);
  }
  return found;
}

/**
 * Numbers the keys that have an entry, by first use. The map keeps that order. A footnote counts at
 * its first call, as in LaTeX, and a footnote without a call counts at the end.
 */
export function numberCitations(
  { citations, footnoteCalls, blocks }: Pick<PaperIndex, 'citations' | 'footnoteCalls' | 'blocks'>,
  entries: Map<string, Entry>,
  /** Numbers from the parts of the paper before this one, which this call adds to. */
  numbers = new Map<string, number>(),
): Map<string, number> {
  /** The footnote that each line belongs to. */
  const footnotes = new Map<number, string>();
  for (const { kind, title, start, end } of blocks) {
    if (kind === 'footnote') for (let line = start; line <= end; line++) footnotes.set(line, title!);
  }
  const uses: (Span & { keys?: string[]; name?: string })[] = [...citations, ...(footnotes.size > 0 ? footnoteCalls : [])];
  uses.sort((a, b) => a.line - b.line || a.start - b.start);
  /** The uses in the text, under undefined, and in each footnote. */
  const parts = Map.groupBy(uses, ({ line }) => footnotes.get(line));
  const visit = (part: string | undefined) => {
    const inside = parts.get(part) ?? [];
    parts.delete(part); // A footnote counts once, also when it calls itself.
    for (const { keys, name } of inside) {
      for (const key of keys ?? []) if (entries.has(key) && !numbers.has(key)) numbers.set(key, numbers.size + 1);
      if (name !== undefined) visit(name);
    }
  };
  visit(undefined);
  for (const name of [...parts.keys()]) visit(name);
  return numbers;
}

/** The text of one citation, such as `[1], [2]` or `(Smith, 2024; Lee et al., 2020)`. A missing key shows as `?`, as in LaTeX. */
export function formatCitation(keys: string[], { numbers, labels, where }: Omit<PaperCitations, 'list'>): CitationPart[] {
  const parts = keys.flatMap((key, n): CitationPart[] => {
    const number = numbers.get(key);
    const label = labels?.get(key);
    // The comma goes inside the quotes of a title that stands for the names.
    const text = labels ? (label ? `${label.names}, ${label.year}`.replace('”,', ',”') : '?') : `[${number ?? '?'}]`;
    const part = { text, key, ...(number === undefined && { problem: `There is no entry “${key}”${where}.` }) };
    return n === 0 ? [part] : [{ text: labels ? '; ' : ', ' }, part];
  });
  return labels ? [{ text: '(' }, ...parts, { text: ')' }] : parts;
}

/** Labels entries and sorts them by author, year and title. Equal labels get the letters a, b, and so on. */
function labelEntries(entries: Entry[]): Map<string, Label> {
  const { compare } = new Intl.Collator('en');
  const sorted = entries
    .map(({ key, fields }) => {
      const names = fields.author ?? fields.editor ?? [];
      const families = names.map(({ name, prefix, lastName }) => name ?? [prefix, lastName].filter(Boolean).join(' '));
      const title = plainText(fields['title']);
      const many = families.length > 2 || families.at(-1) === 'others';
      const short = many ? `${families[0]} et al.` : families.join(' and ') || (title ? `“${title}”` : key);
      const year = fields['year'] ?? /^\d{4}/.exec(fields['date'] ?? '')?.[0] ?? 'n.d.';
      return { key, names: short, year, order: [names.map(invertedName).join(', ') || title || key, year, title] };
    })
    .sort((a, b) => a.order.reduce((result, part, n) => result || compare(part, b.order[n]!), 0));
  const equal = Map.groupBy(sorted, ({ names, year }) => `${names}, ${year}`);
  return new Map(
    sorted.map((entry) => {
      const { key, names, year } = entry;
      const group = equal.get(`${names}, ${year}`)!;
      const letter = group.length > 1 ? (/\d$/.test(year) ? '' : '-') + String.fromCharCode(97 + group.indexOf(entry)) : '';
      return [key, { names, year: year + letter }];
    }),
  );
}

const formatted = new WeakMap<Entry, { year?: string; runs: Run[] }>();
const cited = new WeakMap<Map<string, Entry>, Pick<PaperCitations, 'labels' | 'list'> & { order: string }>();

/** The reference list of a paper. The result has the same list until the order of the citations changes. */
export function citeEntries(
  numbers: Map<string, number>,
  entries: Map<string, Entry>,
  authorYear = false,
): Pick<PaperCitations, 'labels' | 'list'> {
  const order = [authorYear, ...numbers.keys()].join('\n');
  const known = cited.get(entries);
  if (known?.order === order) return known;
  const labels = authorYear ? labelEntries([...numbers.keys()].map((key) => entries.get(key)!)) : undefined;
  const list = [...(labels ?? numbers).keys()].map((key) => {
    const entry = entries.get(key)!;
    const year = labels?.get(key)!.year;
    let format = formatted.get(entry);
    if (!format || format.year !== year) formatted.set(entry, (format = { year, runs: formatEntry(entry, year) }));
    return { key, ...(!labels && { number: numbers.get(key)! }), runs: format.runs };
  });
  const result = { order, ...(labels && { labels }), list };
  cited.set(entries, result);
  return result;
}

const TAG = /<(\/?)(i|b|a|code|sub|sup|span|smallcaps|nocase)(?: [a-z]+="([^"]*)")?>/;

/**
 * Turns a field of an entry, in which the parser marks formats with HTML tags, into runs.
 * shortcut: keeps only italic text and links; add bold, small capitals and scripts when a real entry needs them.
 */
function readRuns(field: string, italic = false): Run[] {
  const runs: Run[] = [];
  let depth = 0;
  let href: string | undefined;
  // The capture groups of the pattern come between the pieces of text.
  const parts = field.split(TAG);
  for (let n = 0; n < parts.length; n += 4) {
    if (parts[n]) runs.push({ text: parts[n]!, ...((italic || depth > 0) && { italic: true }), ...(href && { href }) });
    const [closing, tag, value] = parts.slice(n + 1, n + 4);
    if (tag === 'i') depth += closing ? -1 : 1;
    else if (tag === 'a') href = !closing && value && /^https?:\/\//i.test(value) ? value : undefined;
  }
  return runs;
}

/** The text of a field without its formats. */
export const plainText = (field: string | undefined) => readRuns(field ?? '').map(({ text }) => text).join('');

const initials = (name: string) => name.replace(/(\p{L})[\p{L}\p{M}'\u2019]*\.?\s*/gu, '$1. ').replaceAll(' -', '-').trim();

const fullName = ({ name, firstName, prefix, lastName, suffix }: Name) =>
  name ?? [firstName && initials(firstName), prefix, lastName, suffix].filter(Boolean).join(' ');

const invertedName = ({ name, firstName, prefix, lastName, suffix }: Name) =>
  name ?? [[prefix, lastName].filter(Boolean).join(' '), firstName && initials(firstName), suffix].filter(Boolean).join(', ');

function readNames(names: Name[], format: (name: Name) => string): Run[] {
  const list = names.filter(({ lastName }) => lastName !== 'others').map(format);
  if (list.length < names.length) return [{ text: `${list.join(', ')} ` }, { text: 'et al.', italic: true }];
  const last = list.pop()!;
  return [{ text: list.length > 0 ? `${list.join(', ')}${list.length > 1 ? ',' : ''} and ${last}` : last }];
}

const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

function readDate({ year, month, date }: Entry['fields']): string {
  const [, isoYear, isoMonth] = /^(\d{4})(?:-(\d\d))?/.exec(date ?? '') ?? [];
  const name = month ?? isoMonth;
  return [name && (MONTHS[Number(name) - 1] ?? name), year ?? isoYear].filter(Boolean).join(' ');
}

const ORDINALS: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' };
const ordinal = (count: string) =>
  /^\d+$/.test(count) ? count + (ORDINALS[new Intl.PluralRules('en', { type: 'ordinal' }).select(Number(count))] ?? 'th') : count;

/**
 * Formats one entry of the reference list in IEEE style, and leaves out what the entry does not have.
 * With `year`, the entry starts with the family name and this year, as the author-year style needs.
 */
export function formatEntry({ key, type, fields }: Entry, year?: string): Run[] {
  const { title, booktitle, volume, number, pages, edition, howpublished, note, url } = fields;
  const text = (value: string | undefined, before = '') => (value ? readRuns(before + value) : []);
  const journal = fields['journal'] ?? fields['journaltitle'];
  const quoted = title && year !== undefined ? readRuns(title) : title ? [{ text: '“' }, ...readRuns(title), { text: '”' }] : [];
  const vol = text(volume, 'vol. ');
  const no = text(number, 'no. ');
  const pp = text(pages?.replace(/(?<!\s)\s*-+\s*/g, '–'), pages && /[-\u2013,]/.test(pages) ? 'pp. ' : 'p. ');
  const address = (fields.address ?? fields.location)?.join(', ');
  const publisher = fields.publisher?.join(' and ');
  const date = year === undefined ? text(readDate(fields)) : [];
  const container = booktitle ? [{ text: 'in ' }, ...readRuns(booktitle, true)] : readRuns(journal ?? '', true);

  let parts: Run[][];
  /** Parts that start a new sentence. */
  const starts = new Set<Run[]>();
  if (type === 'book') {
    const imprint = text([address, publisher].filter(Boolean).join(': '));
    starts.add(imprint);
    parts = [title ? readRuns(title, true) : [], vol, text(edition && `${ordinal(edition)} ed.`), imprint, date];
  } else if (type === 'article') {
    parts = [quoted, container, vol, no, pp, date];
  } else if (type === 'inproceedings' || type === 'conference') {
    parts = [quoted, container, vol, text(fields.organization?.join(' and ')), text(address), date, pp];
  } else {
    const owner = (fields.institution ?? fields.school ?? fields.organization)?.join(' and ');
    parts = [quoted, container, vol, no, text(howpublished), text(owner), text(publisher), text(address), date, pp, text(note)];
  }

  const { author, editor } = fields;
  const format = year === undefined ? fullName : invertedName;
  let names: Run[] = [];
  if (author?.length) names = readNames(author, format);
  else if (editor?.length) names = [...readNames(editor, format), { text: editor.length > 1 ? ', Eds.' : ', Ed.' }];
  if (year !== undefined) {
    const after = parts.slice(1).find(({ length }) => length > 0);
    if (after && type !== 'book') starts.add(after);
    starts.add(parts[0]!);
    // Without names, the title takes their place.
    if (names.length === 0) names = parts.shift()!;
    if (names.length === 0) names = [{ text: key }];
    names = [...names, { text: ` (${year})` }];
  }
  parts.unshift(names);

  const doi = fields['doi']?.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '').replace(/\\(?=[_%&#])/g, '');
  if (doi) {
    const href = `https://doi.org/${encodeURIComponent(doi).replaceAll('%2F', '/')}`;
    parts.push([{ text: 'doi: ' }, { text: doi, href }]);
  }

  const runs: Run[] = [];
  const push = (run: Run) => {
    const last = runs.at(-1);
    if (last && last.italic === run.italic && last.href === run.href) last.text += run.text;
    else runs.push({ ...run });
  };
  const stop = () => {
    if (!/[.?!]$/.test(runs.at(-1)!.text)) push({ text: '.' });
  };
  for (const part of parts.filter(({ length }) => length > 0)) {
    if (starts.has(part) && runs.length > 0) stop();
    else if (runs.length > 0) push({ text: ',' });
    if (runs.length > 0) push({ text: ' ' });
    part.forEach(push);
  }
  if (runs.length === 0) push({ text: key });
  stop();
  // The mark after a title goes inside the quotes, and a title that ends with its own mark gets no second one.
  for (const run of runs) run.text = run.text.replace(/([.?!]?)\u201D([,.])/g, (_, own: string, mark: string) => `${own || mark}”`);
  if (url && !doi) {
    push({ text: ' [Online]. Available: ' });
    push({ text: url, ...(/^https?:\/\//i.test(url) && { href: url }) });
  }
  return runs;
}
