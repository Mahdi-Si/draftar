import { arrayBufferToBase64, Notice, type App, type Plugin, type TFile } from 'obsidian';
import { checkSyntax, parseLive, readProgram, type LiveSection } from '../figures/block';
import { GUEST_HASHES, GUEST_URL, scriptHash, WIDGET_URL } from '../figures/guest';
import type { FigureHost } from '../figures/host';
import { mathFonts } from '../fonts/math';
import { textFonts } from '../fonts/text';
import { mathCss } from '../pages/composer';
import { findProblems } from '../pages/problems';
import { NoteRenderer, showStills, type RenderedNote } from '../pages/render';
import { template as templateOf } from '../templates';
import base from '../templates/base.css';
import { addExportCommand, ExportDialog } from './dialog';
import { embedImages } from './embed';
import type { FileData, FileFigure } from './html/page';
import program from './html/page.ts?program';
import screenCss from './html/screen.css';
import { findSources, type Sources } from './notes';
import { replaceFile } from './pdf';

/** Width of the text in CSS pixels, which is the one of Reading view. */
const WIDTH = 700;
/** Pixels of a still for each CSS pixel. */
const STILL_SCALE = 2;

/** The text of a note is untrusted: its scripts must not run, and it must not load anything. */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";
/** The pages of the figures inherit this policy, so it also allows what they need. Their own policy is stricter. */
const FIGURE_POLICY = "worker-src blob:; frame-src data:; media-src data: blob:; webrtc 'block'";
/** Obsidian removes some of these from a note, but another plugin can add them. */
const REMOVED = 'iframe, frame, object, embed, video, audio';

export function registerHtmlExport(plugin: Plugin, figures: FigureHost): void {
  addExportCommand(plugin, 'export-html', 'Export HTML', (file, text) => exportNote(plugin.app, figures, file, text));
}

async function exportNote(app: App, figures: FigureHost, file: TFile, text: string): Promise<void> {
  const { write, widgets, from, problems } = await createHtml(app, figures, file, text);
  let withWidgets = false;
  new ExportDialog(app, {
    title: 'Export HTML',
    kind: 'file',
    path: file.path.replace(/\.md$/, '.html'),
    ...from,
    problems,
    choice:
      widgets > 0
        ? {
            name: widgets === 1 ? 'Let the widget run in the file' : `Let ${widgets} widgets run in the file`,
            description:
              'Without this, the file shows a picture of each widget. With it, the file holds the code and the data files of the widgets, and their code can send data from the file over the network. So use it only for widgets that you wrote.',
            change: (isOn) => (withWidgets = isOn),
          }
        : undefined,
    refuse: async (target) => {
      if (!/[^/]\.html$/i.test(target)) return 'The name of the file must end with “.html”.';
      return (await app.vault.adapter.stat(target))?.type === 'folder' ? `“${target}” is a folder.` : null;
    },
    replacing: (target) => `“${target}” already exists. The export replaces it.`,
    write: async (target, signal) => {
      await replaceFile(app, target, write(withWidgets), signal);
      new Notice(`The HTML file is in “${target}”.`);
    },
  }).open();
}

interface HtmlExport {
  /** The text of the file. Without widgets, it has only their pictures. */
  write: (withWidgets: boolean) => string;
  /** Number of the widgets that may run. */
  widgets: number;
  from: Sources;
  problems: string[];
}

/** One file that holds all it needs. Trusted figures run in it, and the others are pictures. */
async function createHtml(app: App, figures: FigureHost, file: TFile, text: string): Promise<HtmlExport> {
  const renderer = new NoteRenderer(app, figures, file, WIDTH);
  let rendered: RenderedNote;
  try {
    rendered = await renderer.render(text);
  } finally {
    renderer.clear();
  }
  const { note, blocks } = rendered;
  const { look, font } = templateOf(note);
  const page = app.workspace.containerEl.doc.implementation.createHTMLDocument(note.title);
  const create = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, attributes: Record<string, string>, content = '') => {
    const el = page.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    el.textContent = content;
    return el;
  };
  page.documentElement.lang = note.lang;

  const main = create('main', { class: 'lp-text' });
  const notes = create('section', { class: 'lp-notes', 'aria-label': 'Footnotes' });
  for (const { el, note } of blocks) (note === undefined ? main : notes).append(page.importNode(el, true));
  main.append(notes);
  page.body.append(main);
  linkNotes(main);
  clean(main);

  const notices = await showStills([main], rendered.stills, STILL_SCALE);
  await embedImages(app, main, base + screenCss);
  const live: Record<string, FileFigure> = {};
  for (const [i, image] of main.querySelectorAll<HTMLElement>('img[data-still]').entries()) {
    const figure = await readFigure(app, figures, rendered.figures.get(image.dataset['still']!));
    // The key in the note can be an ID that the author wrote.
    image.dataset['still'] = String(i);
    if (figure) live[i] = figure;
  }

  const faces = [
    ...textFonts.filter(({ family }) => Object.values<string>({ ...look }).some((value) => value.includes(`'${family}'`))),
    ...Object.entries(mathFonts).map(([family, url]) => ({ family, url, weight: '400', style: 'normal' })),
  ];
  // MathJax has a rule for each letter that it has drawn since Obsidian started, and none before the first formula.
  const math = mathCss()
    .split('\n')
    .filter((rule) => rule !== '' && main.querySelector(rule.slice(0, rule.indexOf('{')).replaceAll(/::?(?:before|after)/g, '')) !== null)
    .join('\n');
  const css = [
    `:root { ${Object.entries(look).map(([name, value]) => `${name}: ${value};`).join(' ')} }`,
    base,
    math,
    screenCss,
  ].join('\n');
  const used = faces.filter(({ family }) => !family.startsWith('MJX') || new RegExp(`\\b${family}\\b(?!-)`).test(math));
  const fonts = used.map(
    ({ family, url, weight, style }) =>
      `@font-face { font-family: '${family}'; font-weight: ${weight}; font-style: ${style}; src: url(${url}); }`,
  );

  const styles = [...fonts, css].join('\n');
  const isWidget = ({ block }: FileFigure) => block.widget !== undefined;

  const write = (withWidgets: boolean): string => {
    const running = Object.entries(live).filter(([, figure]) => withWidgets || !isWidget(figure));
    const isLive = running.length > 0;
    const policy = isLive ? `${POLICY}; ${FIGURE_POLICY}; script-src ${scriptHash(program)} ${GUEST_HASHES} blob:` : POLICY;
    const file = page.cloneNode(true) as Document;
    file.head.prepend(
      create('meta', { charset: 'utf-8' }),
      create('meta', { 'http-equiv': 'Content-Security-Policy', content: policy }),
      create('meta', { 'http-equiv': 'x-dns-prefetch-control', content: 'off' }),
      create('meta', { name: 'referrer', content: 'no-referrer' }),
      create('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }),
    );
    file.head.append(create('style', {}, styles));
    if (isLive) {
      const data: FileData = { guests: { scene: GUEST_URL, widget: withWidgets ? WIDGET_URL : '' }, font, figures: Object.fromEntries(running) };
      file.head.append(create('script', { type: 'application/json' }, JSON.stringify(data).replaceAll('<', '\\u003c')));
      file.body.append(create('script', {}, program));
    }
    return `<!doctype html>${file.documentElement.outerHTML}`;
  };
  return {
    write,
    widgets: Object.values(live).filter(isWidget).length,
    from: findSources(app, rendered),
    problems: findProblems(app, rendered, notices).map(({ text }) => text),
  };
}

/** Returns nothing for a figure that may not run. */
async function readFigure(app: App, figures: FigureHost, figure: { path: string; section: LiveSection } | undefined): Promise<FileFigure | undefined> {
  // Another plugin can add an image that looks like one of a figure.
  if (!figure) return undefined;
  const { path, section } = figure;
  try {
    const block = parseLive(section.source);
    const program = await readProgram(app, block, path);
    await figures.trust.load();
    if (!figures.trust.has(path, program)) return undefined;
    checkSyntax(program.code);
    const { height, still, duration, params, widget, codeStart } = block;
    const files = program.data.map(async (file) => ({ name: file.name, base64: arrayBufferToBase64(await app.vault.readBinary(file)) }));
    return {
      // Without the names of files of the vault.
      block: { caption: '', data: [], code: '', height, still, duration, params, codeStart, ...(widget && { widget: { values: widget.values } }) },
      code: program.code,
      files: await Promise.all(files),
    };
  } catch {
    return undefined;
  }
}

/** Links each footnote back to its first call. One without a call belongs to text that is only for print. */
function linkNotes(main: HTMLElement): void {
  for (const note of main.querySelectorAll('.lp-note')) {
    const mark = note.querySelector('sup')!;
    const number = mark.textContent;
    const call = main.querySelector(`sup[data-note="${number}"]`);
    if (!call) {
      note.remove();
      continue;
    }
    call.id = `lp-call-${number}`;
    const link = main.ownerDocument.createElement('a');
    link.href = `#${call.id}`;
    link.textContent = number;
    mark.replaceChildren(link);
  }
}

/** Takes out what can run or change something, and the names of other notes. The policy is the second guard. */
function clean(main: HTMLElement): void {
  for (const el of main.querySelectorAll(REMOVED)) el.remove();
  for (const el of main.querySelectorAll('*')) {
    for (const { name } of [...el.attributes]) {
      // An image with a `name` would stand in the place of a property of the document.
      if (/^on|^(?:name|target|data-href)$/.test(name)) el.removeAttribute(name);
    }
  }
}
