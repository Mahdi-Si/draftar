import { arrayBufferToBase64, MarkdownView, Notice, parseYaml, type App, type EditorChange, type TFile } from 'obsidian';
import { checkSyntax, DEFAULT_HEIGHT, findFile, findSection, parseLive, readProgram, RULE, type LiveSection, type Program } from './block';
import type { FigureHost } from './host';
import type { DrawOptions } from './process';
import { dataKey } from './scene';
import { EDIT_ORIGIN } from './trust';

/** A live figure of a note, as text. `source` is the text between the fences. */
export interface LiveFigure {
  path: string;
  source: string;
}

export interface StillSize {
  /** Width of the text column in CSS pixels. */
  width: number;
  /** Pixels for each CSS pixel. */
  scale: number;
}

export interface Still {
  /** A `data:` URL, so it also works in another window and in an exported file. Show it only in an `img`. */
  url: string;
  /** The size in CSS pixels. */
  width: number;
  height: number;
  /** Set when the image is a framed notice in place of the figure, and says why. */
  notice?: string;
}

const MAX_CACHED = 100;
/** Busy machines can stop a good figure, so a failure is not final. */
const RETRY_MS = 30_000;
const MAX_VECTOR_LENGTH = 200_000;
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const IMAGE_TYPES = new Map(Object.entries({
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
}));
/**
 * Shapes, text and gradients only. Every other element, such as a filter, `use`, `style` or an animation,
 * can make a small file slow to paint or make it move. A comment or an entity also fails the test.
 */
const PLAIN_SVG =
  /^(?:\s*<\?xml[^<>]*>)?[^<]*(?:<\/?(?:svg|g|title|desc|defs|path|line|polyline|polygon|rect|circle|ellipse|text|tspan|linearGradient|radialGradient|stop)(?=[\s/>])[^<]*)+$/;

/** Draws the still of a figure, also when no view shows it. It never fails: it returns a framed notice instead. */
export async function renderStill(
  host: FigureHost,
  { path, source }: LiveFigure,
  { width, scale }: StillSize,
): Promise<Still> {
  let height = DEFAULT_HEIGHT;
  try {
    const block = parseLive(source);
    height = block.height;
    const { image } = block.widget ?? {};
    // A picture of the vault is no program, so it needs no permission.
    if (image !== undefined) return { url: await readImage(host, findFile(host.app, 'image', image, path)), width, height };
    const program = await readProgram(host.app, block, path);
    await host.trust.load();
    if (!host.trust.has(path, program)) throw new Error('This figure has not run yet. Press Run below it in the note.');
    checkSyntax(program.code);

    const params =
      block.widget?.values ?? Object.fromEntries(Object.entries(block.params).map(([name, { value }]) => [name, value]));
    const options = { t: block.still, params, width, height, pixelRatio: scale };
    const key = JSON.stringify([program.code, program.isWidget, dataKey(program), options, host.fonts(path)[0]?.family]);
    return { url: await cached(host, key, () => drawStill(host, path, program, options)), width, height };
  } catch (error) {
    // Half of a character pair would make `encodeURIComponent` throw below.
    const message = (error as Error).message.toWellFormed();
    return { url: drawNotice(message, width, height), width, height, notice: message };
  }
}

function cached({ stills }: FigureHost, key: string, make: () => Promise<string>): Promise<string> {
  let url = stills.get(key);
  if (!url) {
    url = make();
    url.catch(() => window.setTimeout(() => stills.delete(key), RETRY_MS));
  }
  // The map keeps the order of the last use.
  stills.delete(key);
  stills.set(key, url);
  if (stills.size > MAX_CACHED) stills.delete(stills.keys().next().value!);
  return url;
}

function readImage(host: FigureHost, file: TFile): Promise<string> {
  const { path, extension, stat } = file;
  const type = IMAGE_TYPES.get(extension.toLowerCase());
  if (type === undefined) throw new Error(`"image" must be a picture, and "${file.name}" is not one.`);
  if (stat.size > MAX_IMAGE_SIZE) throw new Error('The picture of a widget can have at most 10 MB.');
  return cached(host, JSON.stringify([path, stat.mtime, stat.size]), async () => {
    return `data:${type};base64,${arrayBufferToBase64(await host.app.vault.readBinary(file))}`;
  });
}

async function drawStill(host: FigureHost, path: string, program: Program, options: DrawOptions): Promise<string> {
  const picture = await host.snapshot(path, program, options);
  if (!picture) throw new Error('The plugin was turned off.');
  const { bitmap, svg } = picture;
  if (svg !== undefined && svg.length <= MAX_VECTOR_LENGTH && PLAIN_SVG.test(svg)) {
    bitmap.close();
    return svgUrl(svg);
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap);
  const png = await canvas.convertToBlob();
  return `data:image/png;base64,${arrayBufferToBase64(await png.arrayBuffer())}`;
}

const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

function drawNotice(message: string, width: number, height: number): string {
  const lines = [''];
  // XML has no control characters, and the message can come from the figure.
  for (const word of `This figure is missing. ${message}`.split(/[\s\p{Cc}\uFFFE\uFFFF]+/u)) {
    const line = `${lines.at(-1)} ${word}`.trim();
    if (line.length * 6.5 > width - 40) lines.push(word);
    else lines[lines.length - 1] = line;
  }
  const svg = createSvg('svg', { attr: { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${width} ${height}` } });
  svg.createSvg('rect', {
    attr: { x: 1, y: 1, width: width - 2, height: height - 2, fill: 'none', stroke: '#666', 'stroke-dasharray': '6 4' },
  });
  const text = { x: width / 2, 'text-anchor': 'middle', 'font-family': 'serif', 'font-size': 13, fill: '#333' };
  lines.forEach((line, i) => {
    svg.createSvg('text', { attr: { ...text, y: height / 2 + (i - (lines.length - 1) / 2) * 18 } }).textContent = line;
  });
  return svgUrl(new XMLSerializer().serializeToString(svg));
}

/** Writes the time and the parameter values into the block, as one step of the undo history. */
export function useAsStill(
  app: App,
  figure: LiveFigure & { section?: LiveSection },
  el: HTMLElement,
  time: number,
  params: Record<string, number>,
): void {
  const views = app.workspace
    .getLeavesOfType('markdown')
    .map(({ view }) => view)
    .filter((view) => view instanceof MarkdownView && view.file?.path === figure.path) as MarkdownView[];
  const view = views.find(({ containerEl }) => containerEl.contains(el)) ?? views[0];
  if (!view) {
    new Notice('Open the note of this figure to choose its still.');
    return;
  }
  const { editor } = view;
  const isReading = view.getMode() === 'preview';
  // In Reading view the hidden editor can be older than the note.
  if (isReading && editor.getValue() !== view.getViewData()) editor.setValue(view.getViewData());

  const start = figure.section?.block.start;
  const section = findSection(editor.getValue(), figure.source, start === undefined ? null : { lineStart: start, lineEnd: start });
  const changes = section && settingsChanges(editor.getValue(), section, time, params);
  if (!changes) {
    new Notice('The settings of this figure could not be changed. Write the still and the values by hand.');
    return;
  }
  if (changes.length === 0) return;
  editor.transaction({ changes }, EDIT_ORIGIN);
  if (isReading) {
    view.previewMode.set(editor.getValue(), false);
    view.requestSave();
  }
}

/**
 * Finds the smallest changes that give the settings their new values. Each one is tried and read
 * back, so every way to write YAML works, and nothing else in the block can change.
 */
function settingsChanges(
  note: string,
  { block, source, indent }: LiveSection,
  time: number,
  params: Record<string, number>,
): EditorChange[] | undefined {
  const old = source.split('\n');
  const rule = old.findIndex((line) => RULE.test(line));
  const lines = rule < 0 ? old : old.slice(0, rule);
  const settings = [...lines];
  const read = (texts: string[]): unknown => {
    try {
      return parseYaml(texts.join('\n'));
    } catch {
      return undefined;
    }
  };
  const wanted = (read(settings) ?? {}) as { still?: number; params?: Record<string, { value: number }> };
  const isDone = (texts: string[]) => JSON.stringify(read(texts)) === JSON.stringify(wanted);

  const replace = (name: string, value: number): boolean => {
    const pattern = new RegExp(`\\b${name}["']?\\s*:\\s*([-+.\\w]+)`, 'gd');
    for (const [i, line] of settings.entries()) {
      for (const { indices } of line.matchAll(pattern)) {
        const [from, to] = indices![1]!;
        const trial = settings.with(i, line.slice(0, from) + value + line.slice(to));
        if (!isDone(trial)) continue;
        settings[i] = trial[i]!;
        return true;
      }
    }
    return false;
  };
  for (const [name, value] of Object.entries(params)) {
    const param = wanted.params?.[name];
    if (!param || param.value === value) continue;
    param.value = value;
    if (!replace('value', value)) return undefined;
  }

  const changes: EditorChange[] = [];
  if ((wanted.still ?? 0) !== time) {
    const isNew = wanted.still === undefined;
    wanted.still = time;
    if (isNew) {
      if (!isDone([...settings, `still: ${time}`])) return undefined;
      const line = block.start + 1 + lines.length;
      const mark = note.split('\n')[line]!.slice(0, indent);
      changes.push({ from: { line, ch: 0 }, text: `${mark}still: ${time}\n` });
    } else if (!replace('still', time)) {
      return undefined;
    }
  }
  for (const [i, text] of settings.entries()) {
    const before = lines[i]!;
    if (text === before) continue;
    let from = 0;
    while (text[from] === before[from]) from++;
    let end = 0;
    while (end < Math.min(text.length, before.length) - from && text.at(-1 - end) === before.at(-1 - end)) end++;
    const at = (ch: number) => ({ line: block.start + 1 + i, ch: indent + ch });
    changes.push({ from: at(from), to: at(before.length - end), text: text.slice(from, text.length - end) });
  }
  return changes;
}
