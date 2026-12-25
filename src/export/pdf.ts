import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { remote, type Remote } from 'electron';
import { FileSystemAdapter, Notice, type App, type Plugin, type TFile } from 'obsidian';
import type { FigureHost } from '../figures/host';
import { mathFonts } from '../fonts/math';
import { textFonts } from '../fonts/text';
import { composePages, type Layout } from '../pages/composer';
import { findProblems } from '../pages/problems';
import { NoteRenderer, showStills } from '../pages/render';
import { addExportCommand, ExportDialog } from './dialog';
import { embedImages } from './embed';
import { findSources, type Sources } from './notes';

const PARTITION = 'draftar-print';
/** Pixels of a still for each CSS pixel, which gives 288 per inch. */
const STILL_SCALE = 3;
/** The text of a note is untrusted: its scripts must not run, and it must not load anything. */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'";

export function registerPdfExport(plugin: Plugin, figures: FigureHost): void {
  addExportCommand(plugin, 'export-pdf', 'Export PDF', (file, text) => exportNote(plugin.app, figures, file, text));
}

async function exportNote(app: App, figures: FigureHost, file: TFile, text: string): Promise<void> {
  const renderer = new NoteRenderer(app, figures, file);
  let layout: Layout;
  let title: string;
  let from: Sources;
  let problems: string[];
  try {
    const rendered = await renderer.render(text);
    const { note, blocks, template } = rendered;
    title = note.title;
    from = findSources(app, rendered);
    layout = await composePages(blocks, template);
    const notices = await showStills(layout.pages, rendered.stills, STILL_SCALE);
    problems = findProblems(app, rendered, [...layout.warnings, ...notices]).map(({ text }) => text);
  } finally {
    renderer.clear();
  }
  new ExportDialog(app, {
    title: 'Export PDF',
    kind: 'file',
    path: file.path.replace(/\.md$/, '.pdf'),
    ...from,
    problems,
    refuse: async (target) => {
      if (!/[^/]\.pdf$/i.test(target)) return 'The name of the file must end with “.pdf”.';
      return (await app.vault.adapter.stat(target))?.type === 'folder' ? `“${target}” is a folder.` : null;
    },
    replacing: (target) => `“${target}” already exists. The export replaces it.`,
    write: async (target, signal) => {
      await replaceFile(app, target, new Uint8Array(await printPages(app, layout, title)), signal);
      new Notice(`The PDF is in “${target}”.`);
    },
  }).open();
}

/** Writes a hidden file first, so that an export that fails or is cancelled leaves the target as it was. */
export async function replaceFile({ vault: { adapter } }: App, target: string, data: string | Uint8Array, signal: AbortSignal): Promise<void> {
  if (!(adapter instanceof FileSystemAdapter)) throw new Error('The vault is not in a folder of this computer.');
  const file = adapter.getFullPath(target);
  // In the same folder, because only a rename on one disk replaces a file in one step.
  const temporary = path.join(path.dirname(file), `.draftar-export-${Date.now()}${path.extname(file)}`);
  try {
    signal.throwIfAborted();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(temporary, data);
    signal.throwIfAborted();
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Prints finished pages in a hidden process that has no Node, no scripts of the note, and no network. */
export async function printPages(app: App, layout: Layout, title: string): Promise<ArrayBuffer> {
  // Electron does not document `remote`, so a later version can lack it.
  if ((remote as Remote | undefined) === undefined) {
    throw new Error('The PDF export cannot run here, because this version of Obsidian lacks the part that keeps the pages off the network.');
  }
  // Port 9 is the discard port, so every connection fails.
  await remote.session
    .fromPartition(PARTITION)
    .setProxy({ proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' });
  const folder = await mkdtemp(path.join(tmpdir(), 'draftar-'));
  const view = app.workspace.containerEl.createEl('webview');
  try {
    const file = path.join(folder, 'pages.html');
    await writeFile(file, await createHtml(app, layout, title));
    const loaded = new Promise<void>((resolve, reject) => {
      view.addEventListener('did-finish-load', () => resolve(), { once: true });
      view.addEventListener('did-fail-load', () => reject(new Error('The pages did not load.')), { once: true });
      view.addEventListener('render-process-gone', () => reject(new Error('The print process ended.')), { once: true });
    });
    for (const [name, value] of Object.entries({
      partition: PARTITION,
      webpreferences: 'sandbox=yes,contextIsolation=yes',
      // Electron does not load a view that has `display: none`.
      style: 'position: fixed; width: 0; height: 0; visibility: hidden',
      'aria-hidden': 'true',
      src: pathToFileURL(file).href,
    })) {
      view.setAttribute(name, value);
    }
    await loaded;
    await view.executeJavaScript('document.fonts.ready.then(() => true)');
    const pdf = await view.printToPDF({
      // Print has one device pixel per CSS pixel. This and the `zoom` give it the ratio of the layout.
      scale: 1 / layout.pixelRatio,
      preferCSSPageSize: true,
      printBackground: true,
      generateTaggedPDF: true,
      generateDocumentOutline: true,
    });
    return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength);
  } finally {
    view.remove();
    await rm(folder, { recursive: true, force: true });
  }
}

/** One file that holds all it needs: the pages, their styles, the fonts, and the images. */
async function createHtml(app: App, { pages, css, pixelRatio }: Layout, title: string): Promise<string> {
  const page = app.workspace.containerEl.doc.implementation.createHTMLDocument(title);
  const charset = page.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const policy = page.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = POLICY;
  page.head.prepend(charset, policy);

  const mathFaces = Object.entries(mathFonts).map(([family, url]) => ({ family, url, weight: '400', style: 'normal' }));
  const style = page.createElement('style');
  style.textContent = [
    ...[...textFonts, ...mathFaces].map(
      ({ family, url, weight, style }) =>
        `@font-face { font-family: '${family}'; font-weight: ${weight}; font-style: ${style}; src: url(${url}); }`,
    ),
    `body { margin: 0; zoom: ${pixelRatio}; }`,
    css,
  ].join('\n');
  page.head.append(style);

  page.body.append(...pages.map((el) => page.importNode(el, true)));
  await embedImages(app, page.body, css);
  return `<!doctype html>${page.documentElement.outerHTML}`;
}
