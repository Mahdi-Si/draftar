import parserWasm from '@retorquere/bibtex-parser/bibtex_parser_bg.wasm';
import { base64ToArrayBuffer, normalizePath, type App, type Plugin, type TAbstractFile, type TFile } from 'obsidian';
import type { PaperNote } from '../index/note';
import { papers } from '../paper';
import { citeEntries, numberCitations, type Entry, type PaperCitations } from './bibliography';
import type { Task } from './worker';
import program from './worker.ts?program';

let parser: Promise<WebAssembly.Module> | undefined;

/** Compiles the parser on the first use, so that it costs nothing at startup. */
function compileParser(): Promise<WebAssembly.Module> {
  return (parser ??= WebAssembly.compileStreaming(
    new Response(
      new Blob([base64ToArrayBuffer(parserWasm)]).stream().pipeThrough(new DecompressionStream('gzip')),
      { headers: { 'Content-Type': 'application/wasm' } },
    ),
  ));
}

/**
 * Reads the text of a `.bib` file in a worker of its own. A small file can keep the parser busy for hours, or
 * crash it, and both must end with that file.
 */
async function readEntries(text: string): Promise<Map<string, Entry>> {
  const task: Task = { module: await compileParser(), text };
  const url = URL.createObjectURL(new Blob([program]));
  const worker = new Worker(url);
  let timer: number | undefined;
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Map<string, Entry>>) => resolve(data);
      worker.onerror = ({ message }) => reject(new Error(message));
      // Several times what a library of normal entries needs.
      timer = window.setTimeout(() => reject(new Error('The bibliography takes too long to read.')), 10_000 + text.length / 200);
      worker.postMessage(task);
    });
  } finally {
    window.clearTimeout(timer);
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}

type Source = Pick<PaperNote, 'bibliography' | 'book'>;

/** The file that the `bibliography` property of the note at `path` names, or that of its main note. */
export function findBibliography(app: App, { bibliography: name, book }: Source, path: string): TFile | null {
  if (typeof name !== 'string' || name.trim() === '') return null;
  const parts = (book?.parts[0]!.file.path ?? path).split('/').slice(0, -1);
  for (const part of normalizePath(name.trim()).split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return app.vault.getFileByPath(parts.join('/'));
}

interface Loaded {
  mtime: number;
  /** Missing until the first version of the file is read. */
  entries?: Map<string, Entry>;
  /** The parser failed or took too long, so `entries` is empty. */
  isBroken?: boolean;
  ready: Promise<void>;
}

const loaded = new WeakMap<TFile, Loaded>();

/** Reads the file when it is new or changed. The `change` event of `papers` follows when the entries are there. */
function load(app: App, file: TFile): Loaded {
  const { mtime } = file.stat;
  const known = loaded.get(file);
  if (known?.mtime === mtime) return known;
  const read = async () => {
    const text = await app.vault.cachedRead(file);
    try {
      next.entries = await readEntries(text);
    } catch (error) {
      console.error(error);
      next.entries = new Map();
      next.isBroken = true;
    }
    papers.trigger('change');
  };
  // The old entries stay until the new ones are there, so that the text does not flicker.
  const next: Loaded = { mtime, ...(known?.entries && { entries: known.entries }), ready: Promise.resolve().then(read) };
  loaded.set(file, next);
  next.ready.catch((error: unknown) => {
    console.error(error);
    // A sync tool can hold the file for a moment. The delay keeps every key from reading a broken file again.
    window.setTimeout(() => {
      if (loaded.get(file) === next) loaded.delete(file);
    }, 5000);
  });
  return next;
}

/**
 * The entries of the bibliography of the note at `path` by key, or null when there is no such file.
 * After this, `readCitations` has its answer at once.
 */
export async function loadBibliography(app: App, note: Source, path: string): Promise<Map<string, Entry> | null> {
  const file = findBibliography(app, note, path);
  if (!file) return null;
  const found = load(app, file);
  await found.ready;
  return found.entries!;
}

const NO_ENTRIES = new Map<string, Entry>();
const known = new WeakMap<object, PaperCitations & { entries: Map<string, Entry> }>();

/**
 * The numbers and the reference list of the note at `path`, or undefined while its bibliography loads.
 * All parts of a paper have the same numbers and the same list, which is that of the whole paper.
 * After it loads, the `change` event of `papers` tells every surface to ask again.
 */
export function readCitations(app: App, note: PaperNote, path: string): PaperCitations | undefined {
  const { bibliography: name, book, authorYear } = note;
  const indexes = book?.parts.map((part) => part.note.index) ?? [note.index];
  const file = indexes.some(({ citations }) => citations.length > 0) ? findBibliography(app, note, path) : null;
  const found = file && load(app, file);
  const entries = found ? found.entries : NO_ENTRIES;
  if (!entries) return undefined;
  const paper = book ?? note;
  let citations = known.get(paper);
  if (citations?.entries !== entries) {
    const numbers = new Map<string, number>();
    for (const index of indexes) numberCitations(index, entries, numbers);
    let where = ', because the `bibliography` property names no file';
    if (typeof name === 'string') where = found?.isBroken ? `, because Obsidian cannot read “${name}”` : file ? ` in “${name}”` : `, because there is no file “${name}”`;
    citations = { entries, numbers, ...citeEntries(numbers, entries, authorYear), where };
    known.set(paper, citations);
  }
  return citations;
}

/** Shows a change of a bibliography at once in the papers that use it. */
export function registerBibliography(plugin: Plugin): void {
  const { vault, workspace } = plugin.app;
  const refresh = ({ path }: TAbstractFile, oldPath = '') => {
    if (/\.bib$/i.test(path) || /\.bib$/i.test(oldPath)) papers.trigger('change');
  };
  // While Obsidian starts, it reports every file as new.
  workspace.onLayoutReady(() => {
    plugin.registerEvent(vault.on('create', (file) => refresh(file)));
    plugin.registerEvent(vault.on('modify', (file) => refresh(file)));
    plugin.registerEvent(vault.on('delete', (file) => refresh(file)));
    plugin.registerEvent(vault.on('rename', refresh));
  });
}
