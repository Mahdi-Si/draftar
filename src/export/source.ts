import { normalizePath, Notice, TFile, type App, type Plugin } from 'obsidian';
import { findBibliography, loadBibliography } from '../cite/library';
import type { FigureHost } from '../figures/host';
import { readSource, type Picture } from './blocks';
import { addExportCommand, ExportDialog } from './dialog';
import { writeLatex } from './latex';
import { addFiles, figureFiles, nameSources, type NoteFiles } from './notes';
import { printPages } from './pdf';
import { bibName, cleanBib, fileName } from './safe';
import { writeTypst } from './typst';

const FORMATS = {
  latex: { name: 'LaTeX', extension: 'tex' },
  typst: { name: 'Typst', extension: 'typ' },
} as const;
type Format = keyof typeof FORMATS;

/** Widths of the text and of a column in CSS pixels, as in the exported files. */
const WIDTHS: Partial<Record<string, { text: number; column: number }>> = {
  twocolumn: { text: 688, column: 336 },
  lecture: { text: 592, column: 592 },
};
const ARTICLE = { text: 576, column: 576 };
/** Pixels of an image for each CSS pixel, which gives 288 per inch. */
const SCALE = 3;

export function registerSourceExport(plugin: Plugin, figures: FigureHost): void {
  for (const format of ['latex', 'typst'] as const) {
    addExportCommand(plugin, `export-${format}`, `Export ${FORMATS[format].name} source`, (file, text) => exportSource(plugin.app, figures, file, text, format));
  }
}

type Files = Map<string, string | ArrayBuffer>;

async function exportSource(app: App, figures: FigureHost, file: TFile, text: string, format: Format): Promise<void> {
  const { name, extension } = FORMATS[format];
  const source = await readSource(app, text, file);
  const { note, pictures, problems, cited } = source;
  const files: Files = new Map();
  const notes: NoteFiles = new Map(source.parts.map((path) => [path, new Set()]));
  for (const { path, from } of pictures) addFiles(notes, path, from instanceof TFile ? [from.path] : from ? figureFiles(app, from.source, path) : []);

  const template = String(note.template);
  const widths = Object.hasOwn(WIDTHS, template) ? WIDTHS[template]! : ARTICLE;
  const written = new Map<Picture['from'], Pick<Picture, 'file' | 'width'>>();
  for (const picture of pictures) {
    let result = written.get(picture.from);
    if (!result) {
      try {
        result = await writePicture(app, figures, picture, { format, files, width: widths[picture.wide ? 'text' : 'column'] });
      } catch (error) {
        problems.add(`The image “${picture.name}” is missing. ${(error as Error).message}`);
        result = {};
      }
      written.set(picture.from, result);
    }
    Object.assign(picture, { ...result, width: picture.width ?? result.width });
  }

  const bib = cited.size > 0 ? findBibliography(app, note, file.path) : null;
  const bibFile = bib ? bibName(bib.name) : undefined;
  const remarks: string[] = [];
  let entries = '';
  if (bib) {
    const { text: content, keys, dropped, remarks: found } = cleanBib(await app.vault.cachedRead(bib), cited);
    files.set(bibFile!, content);
    if (found.length > 0) remarks.push(`the notes in “${bib.path}”: ${found.join(', ')}`);
    if (dropped.size > 0) problems.add(`The export leaves out these commands of “${bib.name}”: ${[...dropped].join(', ')}`);
    for (const key of cited) if (!keys.has(key)) problems.add(`The entry “${key}” in “${bib.name}” has an error, so it is not in the export.`);
    const all = await loadBibliography(app, note, file.path);
    const used = new Set(JSON.stringify([...cited].map((key) => all?.get(key))));
    entries = [...new Set(content)].filter((char) => used.has(char)).join('');
  }
  const main = `${fileName(file.basename, 'paper')}.${extension}`;
  files.set(main, format === 'latex' ? writeLatex(source, bibFile, entries) : writeTypst(source, bibFile));

  if (bib) addFiles(notes, file.path, [bib.path]);
  const sources = nameSources(notes, file.path);
  new ExportDialog(app, {
    title: `Export ${name} source`,
    kind: 'folder',
    path: normalizePath(`${file.parent?.path ?? ''}/${file.basename} (${name})`),
    files: sources.files,
    notes: [...sources.notes, ...remarks],
    problems: [...problems],
    refuse: async (target) => {
      const stat = await app.vault.adapter.stat(target);
      if (stat?.type === 'file') return `“${target}” is a file.`;
      if (stat && (await hasOtherFiles(app, target, main))) return `“${target}” has files of its own. Choose another folder.`;
      return null;
    },
    replacing: (target) => `“${target}” has an older export. Replacing it moves all its files to the trash.`,
    write: async (target, signal) => {
      await writeFolder(app, target, files, signal);
      new Notice(`The ${name} source is in “${target}”.`);
    },
  }).open();
}

interface PictureOptions {
  format: Format;
  files: Files;
  /** Width of the text or the column in CSS pixels. */
  width: number;
}

/** Puts the image in `files`, as a vector image where there is one, and returns its path and natural width. */
async function writePicture(
  app: App,
  figures: FigureHost,
  { name, from, path }: Picture,
  { format, files, width }: PictureOptions,
): Promise<Pick<Picture, 'file' | 'width'>> {
  if (!from) return {};
  let blob: Blob;
  if (from instanceof TFile) {
    const extension = from.extension.toLowerCase();
    blob = new Blob([await app.vault.readBinary(from)], { type: extension === 'svg' ? 'image/svg+xml' : `image/${extension.replace('jpg', 'jpeg')}` });
  } else {
    const still = await figures.renderStill({ path, source: from.source }, { width, scale: SCALE });
    if (still.notice !== undefined) throw new Error(still.notice);
    blob = await toBlob(still.url);
  }
  const { url, image } = await decode(blob);
  try {
    // A PNG of a live figure has more pixels than its place on the page.
    const natural = from instanceof TFile ? image.naturalWidth : width;
    const isSvg = blob.type === 'image/svg+xml';
    const save = async (extension: string, data: ArrayBuffer | Promise<ArrayBuffer>) => {
      const file = `images/${name}.${extension}`;
      files.set(file, await data);
      return { file, width: natural };
    };
    if (isSvg && format === 'typst') return await save('svg', blob.arrayBuffer());
    // LaTeX cannot read SVG.
    if (isSvg) return await save('pdf', printImage(app, blob, natural, (natural * image.naturalHeight) / image.naturalWidth));
    if (blob.type === 'image/png') return await save('png', blob.arrayBuffer());
    if (blob.type === 'image/jpeg') return await save('jpg', blob.arrayBuffer());
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return await save('png', canvas.convertToBlob().then((png) => png.arrayBuffer()));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The data of a `data:` URL, which Obsidian's policy does not allow `fetch` to read. */
async function toBlob(url: string): Promise<Blob> {
  const [, type = '', isBase64, data = ''] = /^data:([^;,]*)(;base64)?,([^]*)$/.exec(url) ?? [];
  if (!isBase64) return new Blob([decodeURIComponent(data)], { type });
  return new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type });
}

async function decode(blob: Blob): Promise<{ url: string; image: HTMLImageElement }> {
  const url = URL.createObjectURL(blob);
  const image = createEl('img', { attr: { src: url } });
  try {
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('The file gives no size.');
    return { url, image };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw new Error('Obsidian cannot read the file as an image.', { cause: error });
  }
}

/** One page with nothing but the image, so its lines stay vectors. */
async function printImage(app: App, blob: Blob, width: number, height: number): Promise<ArrayBuffer> {
  const image = createEl('img', { attr: { src: `data:image/svg+xml,${encodeURIComponent(await blob.text())}` } });
  const css = `@page { size: ${width}px ${height}px; margin: 0; } html, body { height: ${height}px; overflow: hidden; } img { display: block; width: ${width}px; height: ${height}px; }`;
  return await printPages(app, { pages: [image], css, pixelRatio: 1, warnings: [] }, 'Image');
}

/** Whether the folder has more than an export and what LaTeX adds to it. Then an export must not replace it. */
async function hasOtherFiles(app: App, folder: string, main: string): Promise<boolean> {
  const { files, folders } = await app.vault.adapter.list(folder);
  if (files.length + folders.length === 0) return false;
  return !files.includes(`${folder}/${main}`) || files.some((path) => path.endsWith('.md')) || folders.some((path) => path !== `${folder}/images`);
}

/** Writes a hidden folder first, so a file that cannot be written leaves the target as it was. An old export goes to the trash. */
async function writeFolder(app: App, target: string, files: Files, signal: AbortSignal): Promise<void> {
  const { adapter } = app.vault;
  const temporary = `.draftar-export-${Date.now()}`;
  try {
    await adapter.mkdir(temporary);
    if ([...files.keys()].some((path) => path.startsWith('images/'))) await adapter.mkdir(`${temporary}/images`);
    for (const [path, data] of files) {
      if (typeof data === 'string') await adapter.write(`${temporary}/${path}`, data);
      else await adapter.writeBinary(`${temporary}/${path}`, data);
    }
    signal.throwIfAborted();
    const parent = target.split('/').slice(0, -1).join('/');
    if (parent && !(await adapter.exists(parent))) await adapter.mkdir(parent);
    if ((await adapter.exists(target)) && !(await adapter.trashSystem(target))) await adapter.trashLocal(target);
    await adapter.rename(temporary, target);
  } finally {
    if (await adapter.exists(temporary)) await adapter.rmdir(temporary, true);
  }
}
