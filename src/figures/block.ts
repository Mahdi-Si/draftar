import { parse } from 'acorn';
import { normalizePath, parseYaml, type App, type MarkdownSectionInformation, type TFile } from 'obsidian';
import { scanPaper, type Block } from '../index/scan';
import { FigureError } from './problem';

export interface Param {
  min: number;
  max: number;
  value: number;
}

/** The settings and the code of a `live` block, checked. */
export interface LiveBlock {
  caption: string;
  /** Height in CSS pixels. The width is the width of the text. */
  height: number;
  /** Time of the still, in seconds. */
  still: number;
  /** Seconds until the figure starts again. 0 is a figure that does not depend on time. */
  duration: number;
  params: Record<string, Param>;
  /** Vault file that holds the code, in place of the block. */
  src?: string;
  /** Vault files that the code can read. */
  data: string[];
  /** Set for `type: widget`. */
  widget?: {
    /** What the model holds at the start. */
    values: Record<string, unknown>;
    /** Vault file with the still. */
    image?: string;
  };
  code: string;
  /** Number of block lines above the code. */
  codeStart: number;
}

/** What the author allows when a figure runs. */
export interface Program {
  code: string;
  /** Path of the vault file that holds the code, when it is not in the block. */
  file?: string;
  data: TFile[];
  /** A widget is visible itself and takes clicks and keys. */
  isWidget: boolean;
  /** What the model of a widget holds at the start, as JSON. A widget can run text from it as code. */
  values?: string;
}

const SETTINGS = new Set(['caption', 'height', 'still', 'span', 'duration', 'params', 'src', 'data', 'type', 'image']);
export const RULE = /^---\s*$/;
export const DEFAULT_HEIGHT = 240;
/** Every slider is drawn again for each picture. */
const MAX_PARAMS = 50;
const MAX_CODE_LENGTH = 1024 * 1024;
const MAX_VALUES_LENGTH = 1024 * 1024;
const MAX_DATA_FILES = 50;
const MAX_DATA_SIZE = 10 * 1024 * 1024;

/** Reads the text between the fences. Throws a FigureError whose line counts within that text. */
export function parseLive(source: string): LiveBlock {
  const lines = source.split('\n');
  const rule = lines.findIndex((line) => RULE.test(line));
  const settings = rule < 0 ? lines : lines.slice(0, rule);
  const fail = (key: string, message: string): never => {
    const name = settings.findIndex((text) => text.replace(/^[\s"']+/, '').startsWith(key));
    const line = name < 0 ? settings.findIndex((text) => text.includes(key)) : name;
    throw new FigureError(message, Math.max(line, 0) + 1);
  };

  let values: unknown;
  try {
    values = parseYaml(settings.join('\n')) ?? {};
  } catch (error) {
    const { message, linePos } = error as Error & { linePos?: { line: number }[] };
    throw new FigureError(message.replace(/ at line \d+, column \d+[^]*/, ''), linePos?.[0]?.line);
  }
  if (typeof values !== 'object' || Array.isArray(values)) {
    throw new FigureError('Write each setting as "name: value", and put a line with --- above the code.', 1);
  }
  const { type = 'scene', image, ...settingsOfAll } = values as Partial<Record<string, unknown>>;
  const isWidget = type === 'widget';
  const { caption = '', height = DEFAULT_HEIGHT, still = 0, span = 1, duration = isWidget ? 0 : 10, params, src, data } = settingsOfAll;
  for (const key of Object.keys(values as object)) {
    if (!SETTINGS.has(key)) fail(key, `There is no setting named "${key}".`);
  }

  const number = (key: string, value: unknown, min: number, max: number): number =>
    typeof value === 'number' && value >= min && value <= max
      ? value
      : fail(key, `"${key}" must be a number from ${min} to ${max}.`);
  const text = (key: string, value: unknown): string =>
    typeof value === 'string' || typeof value === 'number' ? String(value) : fail(key, `"${key}" must be text.`);

  if (!isWidget && type !== 'scene') fail('type', '"type" must be scene or widget.');
  for (const key of isWidget ? ['still', 'duration'] : ['image']) {
    if (key in (values as object)) fail(key, `A ${isWidget ? 'widget' : 'scene'} has no setting "${key}".`);
  }
  if (span !== 1 && span !== 2) fail('span', '"span" must be 1 or 2.');
  const block: LiveBlock = {
    caption: caption === null ? '' : text('caption', caption),
    height: number('height', height, 20, 2000),
    still: number('still', still, 0, 3600),
    duration: number('duration', duration, 0, 3600),
    params: {},
    ...(src !== undefined && { src: text('src', src) }),
    data: [data ?? []].flat().map((name) => text('data', name)),
    code: rule < 0 ? '' : lines.slice(rule + 1).join('\n'),
    codeStart: rule + 1,
  };
  if (params !== undefined && params !== null) {
    if (typeof params !== 'object' || Array.isArray(params)) fail('params', '"params" must list one parameter on each line.');
    if (Object.keys(params).length > MAX_PARAMS) fail('params', `"params" can have at most ${MAX_PARAMS} parameters.`);
  }
  if (isWidget) {
    try {
      let length = 0;
      // A few names in YAML can stand for gigabytes of text, so the count comes before the text is made.
      const json = JSON.stringify(params ?? {}, (name: string, value: unknown) => {
        length += name.length + (typeof value === 'string' ? value.length : 1);
        if (length > MAX_VALUES_LENGTH) throw new RangeError();
        return value;
      });
      block.widget = { values: JSON.parse(json) as Record<string, unknown>, ...(image !== undefined && { image: text('image', image) }) };
    } catch {
      fail('params', '"params" must hold plain values, with at most 1 MB of text.');
    }
  } else if (params) {
    block.params = Object.fromEntries(
      Object.entries(params as Record<string, Partial<Param> | null>).map(([name, param]) => {
        const { min, max, value } = param ?? {};
        const ordered =
          [min, max, value].every(Number.isFinite) && min! < max! && value! >= min! && value! <= max!;
        return ordered
          ? [name, { min: min!, max: max!, value: value! }]
          : fail(name, `"${name}" needs numbers for min, max and value, with the value between the other two.`);
      }),
    );
  }
  if (block.data.length > MAX_DATA_FILES) fail('data', `"data" can have at most ${MAX_DATA_FILES} files.`);
  if (block.src !== undefined && /\S/.test(block.code)) fail('src', 'Use either "src" or code in the block, not both.');
  if (block.src === undefined && rule < 0) throw new FigureError('Put a line with --- between the settings and the code.', 1);
  return block;
}

/** The vault file that a setting names, from the vault's root or from the note's folder. */
export function findFile(app: App, setting: 'src' | 'data' | 'image', name: string, notePath: string): TFile {
  // The vault's own list of files is the real limit: it holds nothing from outside the vault.
  if (/^[\\/]|^[a-z][a-z\d+.-]*:|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(name)) {
    throw new FigureError(`"${setting}" must be the path of a file inside this vault.`);
  }
  const path = normalizePath(name);
  const file = app.vault.getFileByPath(path) ?? app.metadataCache.getFirstLinkpathDest(path, notePath);
  if (!file) throw new FigureError(`The vault has no file "${path}".`);
  return file;
}

/** The data files of a block. The figure gets them by name, without the folder. */
export function findData(app: App, { data }: LiveBlock, notePath: string): TFile[] {
  const files = data.map((name) => findFile(app, 'data', name, notePath));
  if (new Set(files.map(({ name }) => name)).size < files.length) throw new FigureError('Two data files have the same name.');
  // The size comes first, because a very large file can stop Obsidian while it is read.
  const size = files.reduce((sum, { stat }) => sum + stat.size, 0);
  if (size > MAX_DATA_SIZE) throw new FigureError('The data files of a figure can have at most 10 MB together.');
  return files;
}

/** Reads the code of a figure. Its process reads the data when it starts. */
export async function readProgram(app: App, block: LiveBlock, notePath: string): Promise<Program> {
  const { src, code, widget } = block;
  const kind = widget ? { isWidget: true, values: JSON.stringify(widget.values) } : { isWidget: false };
  const data = findData(app, block, notePath);
  const file = src === undefined ? undefined : findFile(app, 'src', src, notePath);
  if ((file?.stat.size ?? code.length) > MAX_CODE_LENGTH) throw new FigureError('The code of a figure can have at most 1 MB.');
  return file ? { code: await app.vault.cachedRead(file), file: file.path, data, ...kind } : { code, data, ...kind };
}

/** Throws a FigureError with a position. The figure's own process gives none for a syntax error. */
export function checkSyntax(code: string): void {
  try {
    parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
  } catch (error) {
    const { message, loc } = error as Error & { loc?: { line: number; column: number } };
    throw new FigureError(`SyntaxError: ${message.replace(/ \(\d+:\d+\)$/, '')}`, loc?.line, loc && loc.column + 1);
  }
}

/** A `live` block in the text of a note. */
export interface LiveSection {
  block: Block;
  /** The text between the fences, without the marks of a callout or list around the block. */
  source: string;
  /** `^fig-wave` when the block has an ID of its own, or else its place among the live blocks. */
  key: string;
  /** Characters before the text of each line, such as the marks of a callout. */
  indent: number;
}

let last: { text: string; sections: LiveSection[] } = { text: '', sections: [] };

export function liveSections(text: string): LiveSection[] {
  if (last.text === text) return last.sections;
  const lines = text.split(/\r\n?|\n/);
  const sections: LiveSection[] = [];
  for (const block of text.includes('live') ? scanPaper(text).blocks : []) {
    if (block.kind !== 'figure') continue;
    // The lookbehinds keep a long row of fence marks from being tried once for each mark.
    const open = /^(.*?)(?:(?<!`)`{3,}|(?<!~)~{3,})[ \t]*live(?:\s|$)/.exec(lines[block.start]!);
    if (!open) continue;
    const indent = open[1]!.length;
    sections.push({
      block,
      source: lines.slice(block.start + 1, block.end).map((line) => line.slice(indent)).join('\n'),
      key: block.id && !block.duplicate ? `^${block.id.toLowerCase()}` : `${sections.length}`,
      indent,
    });
  }
  last = { text, sections };
  return sections;
}

/** Finds a rendered block in its note. `near` is the part of the note that Obsidian names for it, if any. */
export function findSection(
  text: string,
  source: string,
  near?: Pick<MarkdownSectionInformation, 'lineStart' | 'lineEnd'> | null,
): LiveSection | undefined {
  const sections = liveSections(text);
  const inside = near ? sections.filter(({ block }) => block.start >= near.lineStart && block.start <= near.lineEnd) : [];
  // shortcut: without lines, the first of several equal blocks counts; Obsidian gives none in an editor callout.
  return (
    inside.find((section) => section.source === source) ??
    (inside.length === 1 ? inside[0] : sections.find((section) => section.source === source))
  );
}
