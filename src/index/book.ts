import { getLinkpath, MarkdownView, type App, type Plugin, type TFile } from 'obsidian';
import { papers } from '../paper';
import { referenceText } from './format';
import { readNote, type PaperNote } from './note';
import { joinIndexes, type Block } from './scan';

/** One note of a paper. Its lines count from the start of its own `text`. */
export interface BookPart {
  file: TFile;
  text: string;
  /** Its numbers go on from those of the parts before it. */
  note: PaperNote;
}

/** A main note and the notes that its `chapters` property lists, in this order. */
export interface Book {
  parts: BookPart[];
}

/** Many notes make the pages slow, and a list can come from somebody else. */
const MAX_PARTS = 200;
/** Problems with the parts that a title block shows. */
const MAX_PROBLEMS = 10;

const chaptersOf = ({ template, chapters }: PaperNote): unknown[] =>
  template === undefined ? [] : [chapters].flat().filter((item) => item !== undefined && item !== null && item !== '');

/** The main notes of each part, by the path of the part. Null until somebody asks after a change of the vault. */
let mains: Map<string, TFile[]> | null = null;

function findMains({ vault, metadataCache }: App, part: TFile): TFile[] {
  if (!mains) {
    mains = new Map();
    // The order must not depend on the order in which Obsidian finds the files.
    for (const file of vault.getMarkdownFiles().sort((a, b) => (a.path < b.path ? -1 : 1))) {
      const cache = metadataCache.getFileCache(file);
      if (cache?.frontmatter?.['chapters'] === undefined || cache.frontmatter['paper'] === undefined) continue;
      for (const { key, link } of cache.frontmatterLinks ?? []) {
        const target = /^chapters(?:\.|$)/.test(key) ? metadataCache.getFirstLinkpathDest(getLinkpath(link), file.path) : null;
        if (!target || target === file) continue;
        const known = mains.get(target.path) ?? [];
        if (!known.includes(file)) mains.set(target.path, [...known, file]);
      }
    }
  }
  return mains.get(part.path) ?? [];
}

const joined = new WeakMap<TFile, { notes: PaperNote[]; book: Book }>();

/**
 * Gives a note the numbers that it has in its book, or returns it as it is when it is in none. `load`
 * returns undefined for a note that is not there yet, and then the result is undefined, too.
 */
function join(app: App, own: BookPart, load: (file: TFile) => BookPart | undefined): PaperNote | undefined {
  // A note with parts is never a part itself, so two notes that list each other end here.
  const [main, other] = chaptersOf(own.note).length > 0 ? [own.file] : findMains(app, own.file);
  // Somebody else's note can list a note of the user, too. It must not decide which one counts.
  own.note.problems = other ? [`“${main!.basename}” and “${other.basename}” both list this note as a part, so it keeps its own numbers and settings.`] : [];
  if (!main || other) return own.note;
  const read = (file: TFile) => (file === own.file ? own : load(file));
  const first = read(main);
  if (!first) return undefined;

  const parts = [first];
  const chapters = chaptersOf(first.note);
  const problems: string[] = [];
  if (chapters.length > MAX_PARTS) problems.push(`A paper can have at most ${MAX_PARTS} parts. The list has ${chapters.length}, and only the first ${MAX_PARTS} count.`);
  let isComplete = true;
  for (const item of chapters.slice(0, MAX_PARTS)) {
    const link = typeof item === 'string' ? /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(item.trim())?.[1] : undefined;
    if (link === undefined) {
      problems.push('Each item of the property “chapters” must be a link in quotes, such as "[[Methods]]".');
      continue;
    }
    const file = app.metadataCache.getFirstLinkpathDest(getLinkpath(link), main.path);
    if (file?.extension !== 'md') {
      problems.push(`There is no note “${link}”, so this part is missing.`);
    } else if (parts.some((part) => part.file === file)) {
      problems.push(file === main ? `“${file.basename}” lists itself as a part.` : `“${file.basename}” is in the list of parts twice, and only the first one counts.`);
    } else {
      const part = read(file);
      if (!part) isComplete = false;
      else if (part.note.template === undefined) problems.push(`“${file.basename}” is not a part, because it has no property “paper”.`);
      else {
        if (chaptersOf(part.note).length > 0) problems.push(`“${file.basename}” lists parts of its own. They are not in this paper, because a part cannot have parts.`);
        parts.push(part);
      }
    }
  }
  if (!isComplete) return undefined;
  const place = parts.indexOf(own);
  if (place < 0) return own.note;

  const notes = parts.map(({ note }) => note);
  let known = joined.get(main);
  if (known?.notes.length !== notes.length || known.notes.some((note, n) => note !== notes[n])) {
    const { template, style, bibliography, authorYear } = first.note;
    const indexes = joinIndexes(notes.map(({ index }) => index));
    const book: Book = { parts: [] };
    book.parts = parts.map(({ note, ...part }, n) => ({ ...part, note: { ...note, index: indexes[n]!, template, style, bibliography, authorYear, book } }));
    known = { notes, book };
    joined.set(main, known);
  }
  const { note } = known.book.parts[place]!;
  const shown = [...new Set(problems)];
  const rest = shown.splice(MAX_PROBLEMS).length;
  known.book.parts[0]!.note.problems = rest > 0 ? [...shown, `The list of parts has ${rest} more ${rest === 1 ? 'problem' : 'problems'}.`] : shown;
  return note;
}

const loaded = new WeakMap<TFile, { mtime: number; part?: BookPart }>();

/** The saved text of a note, or undefined while it loads. The `change` event of `papers` then follows. */
function loadSaved(app: App, file: TFile): BookPart | undefined {
  const { mtime } = file.stat;
  const known = loaded.get(file);
  if (known?.mtime === mtime) return known.part;
  // The old numbers stay until the new ones are there, so that the text does not flicker.
  const entry = { mtime, ...(known?.part && { part: known.part }) };
  loaded.set(file, entry);
  app.vault.cachedRead(file).then((text) => {
    entry.part = { file, text, note: readNote(text, file.basename) };
    papers.trigger('change');
  }, console.error);
  return entry.part;
}

let last: (BookPart & { name: string }) | undefined;

/**
 * Reads the text of a note that a surface shows, with the numbers that it has in its book. The other
 * notes of the book count as they were last saved. While they load, the note has numbers of its own.
 */
export function readPaper(app: App, file: TFile, text: string): PaperNote {
  // Each figure of a note asks again with the same text.
  if (last?.file !== file || last.name !== file.basename || last.text !== text) {
    last = { file, text, name: file.basename, note: readNote(text, file.basename) };
  }
  // The small editor in a table cell holds only the text of the cell.
  if (last.note.index.frontmatterEnd < 0) return last.note;
  return join(app, last, (other) => loadSaved(app, other)) ?? last.note;
}

/**
 * The note that a link leads to, null when there is none, or undefined while it loads.
 * After it loads, the `change` event of `papers` tells every surface to ask again.
 */
export function linkedNote(app: App, path: string, source: string, book?: Book): PaperNote | null | undefined {
  const file = app.metadataCache.getFirstLinkpathDest(getLinkpath(path), source);
  if (file?.extension !== 'md') return null;
  const inside = book?.parts.find((part) => part.file === file);
  if (inside) return inside.note;
  const part = loadSaved(app, file);
  return part && join(app, part, (other) => loadSaved(app, other));
}

/** What a link to a block shows. A link with neither text nor problem keeps its own text and look. */
export interface LinkLabel {
  text?: string;
  /** Says why the link leads nowhere. */
  problem?: string;
  /** The block that the link leads to, and its note. */
  target?: { block: Block; note: PaperNote };
}

/** `path` and `id` come from a link such as `[[path#^id]]`, and `source` is the path of the note that holds it. */
export function labelLink(app: App, note: PaperNote, source: string, path: string, id: string): LinkLabel {
  const target = path ? linkedNote(app, path, source, note.book) : note;
  if (target === undefined) return {};
  if (target === null) return { problem: `There is no note “${path}”, so ^${id} cannot be found.` };
  const block = target.index.labels.get(id.toLowerCase());
  if (!block) return { problem: `There is no block with the ID ^${id} in ${path ? `“${path}”` : 'this note'}.` };
  const text = target.template === undefined ? null : referenceText(block, target.style);
  return { ...(text !== null && { text }), target: { block, note: target } };
}

/** The text of an open note, which can be newer than its file. */
export function openText(app: App, path: string): string | undefined {
  const views = app.workspace.getLeavesOfType('markdown').map(({ view }) => view);
  return views.filter((view) => view instanceof MarkdownView).find((view) => view.file?.path === path)?.getViewData();
}

/**
 * What the pages and the exports of `file` hold, with texts and numbers: a main note and then its parts,
 * or only `file`. A part alone keeps the numbers of its book. Open notes count with the text in their
 * editors. `note.problems` of the first item says what is wrong with the parts.
 */
export async function readBook(app: App, file: TFile, text?: string): Promise<BookPart[]> {
  const known = new Map<TFile, BookPart>();
  const read = async (next: TFile, given?: string) => {
    // A view that has just opened the note does not have its text yet.
    const found = given ?? (openText(app, next.path) || (await app.vault.cachedRead(next)));
    known.set(next, { file: next, text: found, note: readNote(found, next.basename) });
  };
  await read(file, text);
  const own = known.get(file)!;
  for (;;) {
    const missing: TFile[] = [];
    const note = join(app, own, (other) => {
      if (!known.has(other)) missing.push(other);
      return known.get(other);
    });
    if (note) return note.book?.parts[0]!.file === file ? note.book.parts : [{ ...own, note }];
    await Promise.all(missing.map((other) => read(other)));
  }
}

/** Keeps the list of main notes up to date. The surfaces ask again on the same events, so this must register first. */
export function registerBooks(plugin: Plugin): void {
  const { metadataCache, vault } = plugin.app;
  const forget = () => (mains = null);
  plugin.registerEvent(metadataCache.on('changed', forget));
  plugin.registerEvent(metadataCache.on('deleted', forget));
  plugin.registerEvent(metadataCache.on('resolved', forget));
  plugin.registerEvent(vault.on('rename', forget));
}
