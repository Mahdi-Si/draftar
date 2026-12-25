import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { createRequire } from 'node:module';
import { runInThisContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
import { build } from 'esbuild';
import type { App, Plugin, TFile } from 'obsidian';
import type * as Library from '../src/cite/library.ts';
import type * as Blocks from '../src/figures/block.ts';
import type * as Problems from '../src/figures/problem.ts';
import type * as Books from '../src/index/book.ts';
import { formatCitation } from '../src/cite/bibliography.ts';
import { referenceText } from '../src/index/format.ts';
import { readExamples } from './format-examples.ts';
import { parseYaml } from './obsidian.ts';
import { program } from './program.ts';

type Readers = typeof Library & typeof Blocks & typeof Problems & typeof Books;

/** Bundles the readers of the plugin with a stand-in for Obsidian. Node cannot load them as they are. */
async function loadReaders(): Promise<Readers> {
  await build({
    stdin: {
      contents: ['cite/library', 'figures/block', 'figures/problem', 'index/book'].map((name) => `export * from './src/${name}';`).join('\n'),
      resolveDir: '.',
    },
    outfile: 'test/output/readers.cjs',
    bundle: true,
    format: 'cjs',
    platform: 'node',
    alias: { obsidian: './test/obsidian.ts' },
    loader: { '.css': 'empty', '.woff2': 'empty' },
    plugins: [
      program,
      {
        name: 'wasm',
        setup: (build) =>
          build.onLoad({ filter: /\.wasm$/ }, async ({ path }) => ({
            contents: `export default '${gzipSync(await readFile(path)).toString('base64')}';`,
          })),
      },
    ],
  });
  return createRequire(import.meta.url)('./output/readers.cjs') as Readers;
}

/** A worker of the browser, in the thread of the test. */
class Worker {
  onmessage?: (event: { data: unknown }) => void;
  private readonly program: Promise<string>;
  constructor(url: string) {
    this.program = resolveObjectURL(url)!.text();
  }
  async postMessage(data: unknown): Promise<void> {
    const self: Partial<Worker> = { postMessage: async (answer) => this.onmessage!({ data: answer }) };
    (runInThisContext(`(self) => {${await this.program}\n}`) as (self: Partial<Worker>) => void)(self);
    self.onmessage!({ data });
  }
  terminate(): void {}
}
Object.assign(globalThis, { window: globalThis, Worker });

const readers = await loadReaders();

/** A vault that holds only these files. A note without properties gets those of an article. */
function createVault(files: Map<string, string>): { app: App; open: (name: string) => TFile; shift: Map<string, number> } {
  const texts = new Map<string, string>();
  /** Lines that this added above each note. */
  const shift = new Map<string, number>();
  for (const [name, text] of files) {
    const isBare = name.endsWith('.md') && !text.startsWith('---\n');
    texts.set(name, isBare ? `---\npaper: article\n---\n${text}` : text);
    shift.set(name, isBare ? 3 : 0);
  }
  const handles = [...texts].map(([path, text]) => ({
    path,
    name: path.replace(/^.*\//, ''),
    basename: path.replace(/^.*\//, '').replace(/\.\w+$/, ''),
    extension: path.replace(/^.*\./, ''),
    stat: { mtime: 1, size: text.length },
  })) as TFile[];
  const find = (path: string) => handles.find((file) => file.path === path) ?? null;
  // Each event tells the plugin at once to forget the vault of the last example.
  const listen = (_: string, forget: () => void) => forget();
  const app = {
    vault: { on: listen, getFileByPath: find, getMarkdownFiles: () => handles.filter(({ extension }) => extension === 'md'), cachedRead: async (file: TFile) => texts.get(file.path)! },
    metadataCache: {
      getFirstLinkpathDest: (path: string) => find(path) ?? handles.find(({ name, basename }) => name === path || basename === path) ?? null,
      on: listen,
      // Obsidian lists the links of the properties like this.
      getFileCache: ({ path }: TFile) => {
        const frontmatter = parseYaml(/^---\n([^]*?)\n---/.exec(texts.get(path)!)?.[1] ?? '') as Record<string, unknown> | null;
        const links = [frontmatter?.['chapters']].flat().flatMap((item) => (typeof item === 'string' ? (/^\[\[([^|\]]+)/.exec(item)?.[1] ?? []) : []));
        return { frontmatter, frontmatterLinks: links.map((link) => ({ key: 'chapters', link })) };
      },
    },
    workspace: { getLeavesOfType: () => [] },
  } as unknown as App;
  readers.registerBooks({ app, registerEvent: () => undefined } as unknown as Plugin);
  return { app, open: (name) => find(name)!, shift };
}

const quote = (text: string) => `“${text}”`;

/** Says what the plugin reads in an example, with a line for each thing in the notes. */
async function describe(files: Map<string, string>): Promise<string> {
  const { app, open, shift } = createVault(files);
  const main = open([...files.keys()][0]!);
  const parts = await readers.readBook(app, main);
  const { note } = parts[0]!;
  await readers.loadBibliography(app, note, main.path);
  const output: string[] = note.problems.map((problem) => `problem: ${problem}`);
  const above = note.book?.parts[0];
  if (above && above.note !== note) output.push(`part of: ${above.file.basename}`);

  for (const { file, text, note } of parts) {
    const { index, title, authors, keywords, lang, style, authorYear } = note;
    if (parts.length > 1) output.push(`${file.name}:`);
    if (files.get(file.path)!.startsWith('---\n')) {
      output.push(`title: ${title}`);
      if (authors.length > 0) output.push(`authors: ${authors.join('; ')}`);
      if (keywords.length > 0) output.push(`keywords: ${keywords.join('; ')}`);
      output.push(`language: ${lang}`, `numbers: ${style.captions === 'ieee' ? 'IEEE' : 'plain'}`);
      if (authorYear) output.push('citations: author-year');
    }

    const found: { line: number; start: number; text: string }[] = [];
    const add = (line: number, start: number, text: string) => found.push({ line: line + 1 - shift.get(file.path)!, start, text });
    const sections = readers.liveSections(text);
    for (const block of index.blocks) {
      const { kind, id, callout, title: name, caption, wide, start } = block;
      const isShown = ['heading', 'equation', 'figure', 'table', 'theorem', 'callout'].includes(kind);
      if (!isShown && (id === undefined || kind === 'footnote')) continue;
      const words = [
        referenceText(block, style) ?? `${callout ?? kind} without a number`,
        ...(name ? [quote(name)] : []),
        ...(caption ? [quote(caption)] : []),
        ...(wide ? ['wide'] : []),
        ...(id === undefined ? [] : [`^${id}`]),
      ];
      add(start, -1, words.join(', '));
      const section = sections.find((one) => one.block.start === start);
      if (!section) continue;
      let live: Blocks.LiveBlock | undefined;
      try {
        live = readers.parseLive(section.source);
        const { height, still, duration, params, widget, src, data, code } = live;
        readers.checkSyntax(code);
        const settings = [
          widget ? 'widget' : 'scene',
          `height ${height}`,
          ...(widget ? [`values ${JSON.stringify(widget.values)}`] : [`still ${still}`, `duration ${duration}`]),
          ...Object.entries(params).map(([key, { min, max, value }]) => `${key} from ${min} to ${max} at ${value}`),
          ...(src === undefined ? [] : [`code in ${src}`]),
          ...data.map((path) => `data ${path}`),
          ...(widget?.image === undefined ? [] : [`picture ${widget.image}`]),
        ];
        add(start, 0, settings.join(', '));
      } catch (error) {
        const { message, line = 0 } = live ? readers.problemInCode(error, live) : (error as Problems.FigureError);
        add(start + line, 0, `error: ${message}`);
      }
    }
    for (const { line, start, end, path, id, alias } of index.references) {
      let label = readers.labelLink(app, note, file.path, path, id);
      for (let i = 0; path && !label.problem && !label.target && i < 10; i++) {
        await new Promise((resolve) => setImmediate(resolve)); // The other note loads.
        label = readers.labelLink(app, note, file.path, path, id);
      }
      const shown = label.problem ?? alias ?? label.text ?? 'its own text';
      add(line, start, `${text.split('\n')[line]!.slice(start, end)} shows ${label.problem ? `a warning: ${shown}` : shown}`);
    }
    const citations = readers.readCitations(app, note, file.path)!;
    for (const { line, start, end, keys } of index.citations) {
      const pieces = formatCitation(keys, citations);
      const problems = pieces.flatMap(({ problem }) => problem ?? []);
      add(line, start, [`${text.split('\n')[line]!.slice(start, end)} shows ${pieces.map((piece) => piece.text).join('')}`, ...problems].join(' and a warning: '));
    }
    for (const { line, start, name, number } of index.footnoteCalls) add(line, start, `${name === undefined ? 'inline footnote' : `[^${name}]`} is footnote ${number}`);
    found.sort((a, b) => a.line - b.line || a.start - b.start);
    output.push(...found.map(({ line, text }) => `${line}: ${text}`));
    if (file === parts.at(-1)!.file) {
      for (const { number, runs } of citations.list) output.push(`reference: ${number === undefined ? '' : `[${number}] `}${runs.map((run) => run.text).join('')}`);
    }
  }
  return output.map((line) => `${line}\n`).join('');
}

for (const { line, files, result } of readExamples()) {
  void test(`the example in line ${line} of the format gives its result`, async () => {
    assert.equal(await describe(files), result);
  });
}
