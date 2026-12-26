import { Component, getLinkpath, MarkdownRenderer, type App, type TFile } from 'obsidian';
import { loadBibliography, readCitations } from '../cite/library';
import { liveSections, type LiveSection } from '../figures/block';
import { referenceText } from '../index/format';
import { labelLink, linkedNote, readBook, type BookPart } from '../index/book';
import type { PaperNote } from '../index/note';
import { CITATION, CODE_SPAN, COMMENT_SPAN, FOOTNOTE_CALL, FOOTNOTE_TEXT, IMAGE_FILE, MATH_SPAN, REFERENCE, type Block } from '../index/scan';
import { unreadable } from '../reading/decorate';
import { expandMacros, type Macros } from '../math/macros';
import { exportMacros } from '../math/settings';
import { nameBlocks } from './latex';
import { fileName } from './safe';

/** An image of a paper. The export fills in the last two fields when it writes the image. */
export interface Picture {
  /** Name of the exported file without its extension. */
  name: string;
  from?: TFile | LiveSection;
  /** Path of the note that shows the image. */
  path: string;
  wide: boolean;
  /** Width in CSS pixels. */
  width?: number;
  /** Path of the exported file from the source file. It is missing when there is no image. */
  file?: string;
}

/** The parts of a paragraph, a title, a caption or a cell. */
export type Inline =
  | { kind: 'text' | 'code'; text: string }
  | { kind: 'strong' | 'emph' | 'strike' | 'mark' | 'sub' | 'super'; content: Inline[] }
  | { kind: 'break' }
  /** A display formula has its `block` when the index numbers it. */
  | { kind: 'math'; tex: string; display: boolean; block?: Block }
  | { kind: 'link'; href: string; content: Inline[] }
  /** A link to a block of the exported notes. Without `alias` it shows the name and the number of the block. */
  | { kind: 'reference'; block: Block; alias?: Inline[] }
  | { kind: 'page'; block: Block }
  | { kind: 'citation'; keys: string[] }
  /** Only the first call of a footnote has its `content`. */
  | { kind: 'note'; number: number; content?: Content[] }
  | { kind: 'image'; picture: Picture };

export type Content =
  | { kind: 'paragraph' | 'heading'; block?: Block; content: Inline[] }
  | { kind: 'figure'; block: Block; picture: Picture; caption: Inline[] }
  | { kind: 'table'; block?: Block; caption: Inline[]; align: Align[]; rows: Inline[][][]; header: number }
  /** A theorem, a proof, the abstract, or another callout. */
  | { kind: 'callout'; block?: Block; type: string; title: Inline[]; content: Content[] }
  | { kind: 'list'; block?: Block; ordered: boolean; start: number; items: Content[][] }
  | { kind: 'quote'; block?: Block; content: Content[] }
  | { kind: 'code'; block?: Block; language: string; text: string }
  | { kind: 'rule'; block?: Block };

export type Align = 'left' | 'center' | 'right';

/** A note as input for the writers of LaTeX and Typst. */
export interface PaperSource {
  note: PaperNote;
  content: Content[];
  pictures: Picture[];
  /** Blocks that a link leads to, so they need a label also when they have no number. */
  targets: Set<Block>;
  /** The label of each block. */
  labels: Map<Block, string>;
  /** The keys that the exported text cites and that have an entry. */
  cited: Set<string>;
  /** What the exported files cannot show. The writers add to it. */
  problems: Set<string>;
  /** The path of the note, and of each of its parts. */
  parts: string[];
}

const FENCE = '(?<=^[ \\t>]*(?:(?:[-+*]|\\d+[.)])[ \\t]+)*)(?<fence>`{3,}|~{3,})(?<info>[^`\\n]*)(?:\\n(?<code>[^]*?))??(?:\\n[ \\t>]*\\k<fence>[`~]*[ \\t]*$|(?![^]))';
const WIKI_EMBED = '!\\[\\[(?<embed>[^\\]|\\n]+)(?:\\\\?\\|(?<size>(?:(?!\\]\\]).)*))?\\]\\]';
const IMAGE = '!\\[(?<alt>(?:(?!\\]\\().)*)\\]\\((?<target><[^>\\n]+>|[^\\s[]+)(?:\\s+"[^"]*")?\\)';
/** What a marker replaces. Escapes, code and comments only hide the text inside them. */
const TOKENS = new RegExp(
  [
    FENCE,
    '\\\\[^|\\n]',
    CODE_SPAN,
    `(?<math>${MATH_SPAN})`,
    COMMENT_SPAN,
    WIKI_EMBED,
    IMAGE,
    REFERENCE,
    CITATION,
    FOOTNOTE_CALL,
    `\\^\\[(?<note>${FOOTNOTE_TEXT})\\]`,
  ].join('|'),
  'gm',
);
/** Private characters around the place of a token in `tokens`. Obsidian's renderer keeps them as text. */
const MARKER = /\uE000(\d+)\uE001/;
/** The same characters in a note, also as HTML, would make a marker that the note chooses. */
const FORGED = /[\uE000\uE001]|&#(?:0*5734[45](?!\d)|x0*e00[01](?![\da-f]));?/gi;

interface Token {
  groups: Record<string, string | undefined>;
  line: number;
  /** Characters of the source line before the token. */
  before: string;
}

/** Reads a note, and all its parts after it, into plain data. */
export async function readSource(app: App, text: string, file: TFile): Promise<PaperSource> {
  const parts = await readBook(app, file, text);
  const macros = exportMacros(parts.map((part) => part.text));
  const { note } = parts[0]!;
  await loadBibliography(app, note, file.path);
  const main = note.book?.parts[0]!.file;
  const source: PaperSource = {
    note,
    content: [],
    pictures: [],
    targets: new Set(),
    labels: nameBlocks(parts.flatMap((part) => part.note.index.blocks)),
    cited: new Set(),
    problems: new Set(note.problems),
    parts: parts.map((part) => part.file.path),
  };
  if (main && main !== file) {
    source.problems.add(`This is a part of “${main.basename}”. The export holds only this part, and its numbers start at 1. Export “${main.basename}” to get the whole paper.`);
  }
  for (const part of parts) await readPart(app, part, parts, source, macros);
  return source;
}

/**
 * Adds one note to `source`. Obsidian's own renderer parses the Markdown, so the export cannot
 * disagree with the note. Parts whose source its HTML loses, such as formulas, go in as markers.
 */
async function readPart(app: App, { file, text, note }: BookPart, exported: BookPart[], source: PaperSource, macros: Macros): Promise<void> {
  const { content, pictures, targets, problems } = source;
  const { index } = note;
  for (const { path } of index.references) {
    // Another note loads in the background.
    for (let n = 0; path && linkedNote(app, path, file.path, note.book) === undefined && n < 100; n++) await sleep(20);
  }
  const lines = text.split(/\r\n?|\n/);
  const live = liveSections(text);
  const citations = readCitations(app, note, file.path);
  const tokens: (Token | undefined)[] = [];
  /** Each token counts once, so that no text can hold itself. */
  const take = (marker: string | undefined): Token | undefined => {
    const token = tokens[Number(marker)];
    tokens[Number(marker)] = undefined;
    return token;
  };
  const seen = new Set<number>();
  /** A title that a link shows can have a link to a title too, also to its own. */
  let isInTitle = false;
  const component = new Component();
  component.load();

  /** Renders Markdown whose first line is `line` of the note. */
  const render = async (source: string, line: number): Promise<HTMLElement> => {
    const markdown = source.replace(FORGED, '\uFFFD');
    const value = markdown.replace(TOKENS, (token: string, ...rest: unknown[]) => {
      const groups = rest.at(-1) as Token['groups'];
      if (!['fence', 'math', 'embed', 'target', 'id', 'keys', 'call', 'note'].some((name) => groups[name] !== undefined)) return token;
      const above = markdown.slice(0, rest.at(-3) as number).split('\n');
      tokens.push({ groups, line: line + above.length - 1, before: above.at(-1)! });
      return `\uE000${tokens.length - 1}\uE001`;
    });
    const el = createDiv();
    try {
      await MarkdownRenderer.render(app, value, el, file.path, component);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      el.empty();
      problems.add(unreadable(source));
    }
    // HTML in the note can also embed a note, or run the code block of a plugin that shows other notes.
    for (const embed of el.findAll('.internal-embed, [class*="block-language-"]')) {
      const name = embed.getAttribute('src');
      problems.add(name === null ? 'A code block in HTML is not in the export.' : `The embedded file “${name}” is not in the export.`);
      embed.replaceWith(name ?? '');
    }
    return el;
  };
  /** Lines of a block inside a token, without the marks of the callouts and lists around it. */
  const strip = (value: string, before: string) =>
    before ? value.replace(new RegExp(`(?<=\\n)[ \\t>]{0,${before.length}}`, 'g'), '') : value;
  const readCode = ({ groups, before }: Token) => strip(`\n${groups['code'] ?? ''}`, before).slice(1);

  const createPicture = (name: string, from: Picture['from'], alias: string, wide = false): Picture => {
    const width = /(?:^|\|)\s*(\d+)(?:x\d+)?\s*$/.exec(alias)?.[1];
    const clean = fileName(name, 'image');
    const known = pictures.find((picture) => from !== undefined && picture.from === from);
    let free = known?.name ?? clean;
    for (let n = 2; !known && pictures.some((picture) => picture.name.toLowerCase() === free.toLowerCase()); n++) free = `${clean}-${n}`;
    const picture = { name: free, path: file.path, wide, ...(from && { from }), ...(width && { width: Math.min(Number(width), 10_000) }) };
    pictures.push(picture);
    return picture;
  };
  const findFigure = (line: number) => index.blocks.find(({ kind, start }) => kind === 'figure' && start === line);

  const readImage = ({ groups, line }: Token): Picture => {
    const path = groups['embed'] ?? groups['target']!.replace(/^<|>$/g, '');
    const alias = (groups['size'] ?? groups['alt'] ?? '').replaceAll('\\|', '|');
    let link = path;
    try {
      if (groups['target']) link = decodeURIComponent(path);
    } catch {
      // The name of the file has a percent sign of its own.
    }
    const found = app.metadataCache.getFirstLinkpathDest(link.split('#')[0]!, file.path);
    if (!found) {
      problems.add(/^https?:/.test(path) ? `The image ${path} is on the web, and the export does not load it.` : `There is no image “${path}”.`);
    }
    return createPicture(found?.basename ?? 'missing', found ?? undefined, alias, findFigure(line)?.wide);
  };

  const readToken = async (token: Token, isCell: boolean): Promise<Inline[]> => {
    const { groups, line, before } = token;
    if (groups['math'] !== undefined) {
      const display = groups['math'].startsWith('$$');
      const code = groups['math'].slice(display ? 2 : 1, display ? -2 : -1);
      // A table writes `|` as `\|`, also in a formula.
      const tex = expandMacros((isCell ? code.replaceAll('\\|', '|') : strip(code, before)).trim(), macros);
      const block = display ? index.blocks.find(({ kind, start, end }) => kind === 'equation' && start <= line && line <= end) : undefined;
      return tex ? [{ kind: 'math', tex, display, ...(block && { block }) }] : [];
    }
    if (groups['embed'] !== undefined || groups['target'] !== undefined) {
      if (groups['target'] !== undefined || IMAGE_FILE.test(groups['embed']!)) return [{ kind: 'image', picture: readImage(token) }];
      problems.add(`The embedded file “${groups['embed']}” is not in the export.`);
      return [{ kind: 'text', text: groups['embed']! }];
    }
    if (groups['id'] !== undefined) {
      const { path = '', id, alias } = groups;
      const { target, problem, text } = labelLink(app, note, file.path, path.trim(), id.trim());
      if (target && exported.some((part) => part.note === target.note)) {
        const { block } = target;
        targets.add(block);
        if (alias === 'page') return [{ kind: 'page', block }];
        if (alias !== undefined) return [{ kind: 'reference', block, alias: await readText(alias, line) }];
        if (referenceText(block, note.style) !== null) return [{ kind: 'reference', block }];
        if (isInTitle) return [{ kind: 'reference', block, alias: [{ kind: 'text', text: id }] }];
        isInTitle = true;
        const title = await readText(block.title ?? id, line);
        isInTitle = false;
        return [{ kind: 'reference', block, alias: title }];
      }
      if (problem) problems.add(problem);
      return alias !== undefined ? await readText(alias, line) : [{ kind: 'text', text: text ?? '??' }];
    }
    if (groups['keys'] !== undefined) {
      const keys = groups['keys'].split(';').map((key) => key.trim().slice(1));
      for (const key of keys) {
        if (citations?.numbers.has(key)) source.cited.add(key);
        else problems.add(`There is no entry “${key}”${citations?.where ?? ''}.`);
      }
      return [{ kind: 'citation', keys }];
    }
    if (groups['fence'] !== undefined) return [{ kind: 'code', text: readCode(token) }];

    // A footnote.
    const calls = index.footnoteCalls.filter((call) => call.line === line);
    const name = groups['call'];
    const inside = calls.filter((call) => call.name === undefined);
    const call = name === undefined ? inside.find(({ number }) => !seen.has(number)) : index.footnoteCalls.find((each) => each.name === name);
    if (!call) return [{ kind: 'text', text: name === undefined ? '' : `[^${name}]` }];
    if (seen.has(call.number)) return [{ kind: 'note', number: call.number }];
    seen.add(call.number);
    const block = name === undefined ? undefined : index.blocks.find(({ kind, title }) => kind === 'footnote' && title === name);
    if (!block) return [{ kind: 'note', number: call.number, content: [{ kind: 'paragraph', content: await readText(groups['note'] ?? '', line) }] }];
    const [first = '', ...rest] = lines.slice(block.start, block.end + 1);
    const body = [first.replace(/^.*?\]:[ \t]*/, ''), ...rest.map((next) => next.replace(/^(?: {4}|\t)/, ''))].join('\n');
    return [{ kind: 'note', number: call.number, content: await readBlocks(await render(body, block.start), block) }];
  };

  /** Inline Markdown, such as a caption. */
  const readText = async (markdown: string, line: number): Promise<Inline[]> => {
    const el = await render(markdown, line);
    const parts: Inline[] = [];
    for (const child of Array.from(el.childNodes)) {
      if (parts.length > 0) parts.push({ kind: 'text', text: ' ' });
      parts.push(...(await readInline(child)));
    }
    return tidy(parts);
  };

  const readInline = async (node: Node, isCell = false): Promise<Inline[]> => {
    if (node.nodeType === Node.TEXT_NODE) {
      const parts: Inline[] = [];
      for (const [n, part] of node.textContent!.split(MARKER).entries()) {
        const token = n % 2 === 1 ? take(part) : undefined;
        if (token) parts.push(...(await readToken(token, isCell)));
        else if (n % 2 === 0 && part) parts.push({ kind: 'text', text: part.replace(/[ \t\n]+/g, ' ') });
      }
      return parts;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === 'BR') return [{ kind: 'break' }];
    if (tag === 'CODE') {
      // A marker can stand in code when a line of the note breaks it. The renderer's text is right there.
      return [{ kind: 'code', text: el.textContent }];
    }
    if (tag === 'INPUT') return [{ kind: 'text', text: (el as HTMLInputElement).checked ? '☑ ' : '☐ ' }];
    if (el.matches('script, style, .copy-code-button, .list-bullet, .callout-icon, .callout-fold')) return [];
    const content: Inline[] = [];
    for (const child of Array.from(el.childNodes)) content.push(...(await readInline(child, isCell)));
    if (tag === 'A') {
      const href = el.dataset['href'] ?? el.getAttribute('href') ?? '';
      if (/^(?:https?|mailto):/i.test(href)) return [{ kind: 'link', href, content }];
      const at = href.indexOf('#');
      const linked = at === 0 ? file : app.metadataCache.getFirstLinkpathDest(getLinkpath(href), file.path);
      const blocks = exported.find((part) => part.file === linked)?.note.index.blocks;
      const heading = at < 0 ? blocks?.find(({ kind }) => kind === 'heading') : blocks?.findLast(({ kind, title }) => kind === 'heading' && title === href.split('#').at(-1));
      if (!heading) return content;
      targets.add(heading);
      return [{ kind: 'reference', block: heading, alias: content }];
    }
    const kinds = { STRONG: 'strong', B: 'strong', EM: 'emph', I: 'emph', DEL: 'strike', S: 'strike', MARK: 'mark', SUB: 'sub', SUP: 'super' } as const;
    return Object.hasOwn(kinds, tag) && content.length > 0 ? [{ kind: kinds[tag as keyof typeof kinds], content }] : content;
  };

  /** Turns the HTML of `host`, or of a part of it, into content. */
  const readBlocks = async (root: HTMLElement, host: Block): Promise<Content[]> => {
    const inside = index.blocks.filter(({ start, end }) => host.start <= start && end <= host.end);
    /** The blocks of the elements. When the counts differ, a number would be a guess. */
    const pair = (selector: string, ...kinds: Block['kind'][]): Map<Element, Block> => {
      const elements = root.findAll(selector);
      const blocks = inside.filter(({ kind }) => kinds.includes(kind));
      if (elements.length !== blocks.length) {
        if (elements.length > 0) problems.add(`The ${kinds[0]} blocks from line ${host.start + 1} have no numbers, because the export could not find them.`);
        return new Map();
      }
      return new Map(elements.map((el, n) => [el, blocks[n]!]));
    };
    const callouts = pair('.callout', 'theorem', 'callout');
    const tables = pair('table', 'table');

    const readTable = async (el: HTMLElement): Promise<Content> => {
      const block = tables.get(el);
      const rows: Inline[][][] = [];
      for (const row of el.findAll('tr')) {
        const cells: Inline[][] = [];
        for (const cell of row.findAll('th, td')) cells.push(tidy(await readInline(cell, true)));
        rows.push(cells);
      }
      const align = el.find('tr')?.findAll('th, td').map((cell): Align => {
        const side = cell.getAttribute('align') || cell.style.textAlign;
        // The writers put the side in the code of the table.
        return side === 'left' || side === 'right' ? side : 'center';
      }) ?? [];
      const caption = block?.caption ? await readText(block.caption, index.blocks[index.blocks.indexOf(block) - 1]!.start) : [];
      return { kind: 'table', ...(block && { block }), caption, align, rows, header: el.findAll('thead tr').length };
    };

    const readFigure = async (block: Block, picture: Picture): Promise<Content> => ({
      kind: 'figure',
      block,
      picture,
      caption: block.caption ? await readText(block.caption, block.start) : [],
    });

    /** Splits a paragraph at the figures and the code blocks in it. */
    const readParagraph = async (nodes: Node[], block?: Block): Promise<Content[]> => {
      const contents: Content[] = [];
      let parts: Inline[] = [];
      const flush = () => {
        const content = tidy(parts);
        if (content.length > 0) contents.push({ kind: 'paragraph', content, ...(block && { block }) });
        parts = [];
      };
      for (const node of nodes) {
        const pieces = node.nodeType === Node.TEXT_NODE ? node.textContent!.split(/(\uE000\d+\uE001)/).map((text) => activeDocument.createTextNode(text)) : [node];
        for (const piece of pieces) {
          const marker = piece.nodeType === Node.TEXT_NODE ? MARKER.exec(piece.textContent!)?.[1] : undefined;
          const token = tokens[Number(marker)];
          const figure = token && (token.groups['fence'] ?? token.groups['embed'] ?? token.groups['target']) !== undefined ? findFigure(token.line) : undefined;
          if (token && figure && inside.includes(figure)) {
            flush();
            take(marker);
            const section = live.find(({ block: { start } }) => start === token.line);
            const picture = section ? createPicture(figure.id ?? 'figure', section, '', figure.wide) : readImage(token);
            contents.push(await readFigure(figure, picture));
          } else if (token?.groups['fence'] !== undefined) {
            flush();
            take(marker);
            const language = /^\s*([\w+#-]*)/.exec(token.groups['info']!)![1]!;
            if (language === 'mermaid') problems.add(`The Mermaid diagram on line ${token.line + 1} is in the export as its code.`);
            contents.push({ kind: 'code', language, text: readCode(token), ...(block && { block }) });
          } else {
            parts.push(...(await readInline(piece)));
          }
        }
      }
      flush();
      return contents;
    };

    const readChildren = async (parent: HTMLElement, block?: Block): Promise<Content[]> => {
      const contents: Content[] = [];
      let run: Node[] = [];
      const flush = async () => {
        contents.push(...(await readParagraph(run, block)));
        run = [];
      };
      const own = block && { block };
      for (const node of Array.from(parent.childNodes)) {
        const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : null;
        if (!el?.matches('p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, table, pre, hr, div, details, section')) {
          run.push(node);
          continue;
        }
        await flush();
        if (el.matches('p')) {
          contents.push(...(await readParagraph(Array.from(el.childNodes), block)));
        } else if (el.matches('h1, h2, h3, h4, h5, h6')) {
          const content = tidy(await readInline(el));
          // A heading in a list or a callout has no number.
          contents.push(block?.kind === 'heading' ? { kind: 'heading', block, content } : { kind: 'paragraph', content: [{ kind: 'strong', content }], ...own });
        } else if (el.matches('ul, ol')) {
          const items: Content[][] = [];
          for (const item of el.findAll(':scope > li')) items.push(await readChildren(item));
          contents.push({ kind: 'list', ordered: el.matches('ol'), start: el.matches('ol') ? el.start : 1, items, ...own });
        } else if (el.matches('blockquote')) {
          contents.push({ kind: 'quote', content: await readChildren(el), ...own });
        } else if (el.matches('table')) {
          contents.push(await readTable(el));
        } else if (el.matches('pre')) {
          contents.push({ kind: 'code', language: '', text: el.textContent.replace(/\n$/, ''), ...own });
        } else if (el.matches('hr')) {
          contents.push({ kind: 'rule', ...own });
        } else if (el.matches('.callout')) {
          const found = callouts.get(el);
          const type = found?.callout ?? el.dataset['callout'] ?? 'note';
          const body = el.find(':scope > .callout-content');
          const content = body && type !== 'only-screen' ? await readChildren(body) : [];
          if (type === 'only-print') contents.push(...content);
          else if (type !== 'only-screen') {
            const title = found?.title ? tidy(await readInline(el.find('.callout-title-inner'))) : [];
            contents.push({ kind: 'callout', type, title, content, ...(found && { block: found }) });
          }
        } else {
          contents.push(...(await readChildren(el, block)));
        }
      }
      await flush();
      return contents;
    };

    const contents = await readChildren(root, host);
    // The paragraph above a table is its caption.
    return contents.filter((content, n) => {
      const next = contents[n + 1];
      return !(content.kind === 'paragraph' && next?.kind === 'table' && next.block?.caption && index.blocks[index.blocks.indexOf(next.block) - 1]?.kind === 'caption');
    });
  };

  try {
    for (const block of index.blocks) {
      if (block.nested || ['footnote', 'comment', 'caption'].includes(block.kind)) continue;
      // Obsidian leaves out the text of a folded callout, but paper cannot unfold it.
      const markdown = lines.slice(block.start, block.end + 1).map((line) => (block.callout ? line.replace(/^([ >]*\[![^\]]*\])-/, '$1') : line)).join('\n');
      content.push(...(await readBlocks(await render(markdown, block.start), block)));
    }
  } finally {
    component.unload();
  }
}

/** Joins neighbouring texts, and drops the spaces and the line breaks that nothing needs. */
function tidy(parts: Inline[]): Inline[] {
  const result: Inline[] = [];
  const isEdge = (part: Inline | undefined) => !part || part.kind === 'break' || (part.kind === 'math' && part.display);
  parts.forEach((part) => {
    const last = result.at(-1);
    if (part.kind === 'text') {
      const text = isEdge(last) || (last?.kind === 'text' && last.text.endsWith(' ')) ? part.text.trimStart() : part.text;
      if (last?.kind === 'text') last.text += text;
      else if (text) result.push({ ...part, text });
      return;
    }
    if (isEdge(part) && last?.kind === 'text') {
      last.text = last.text.trimEnd();
      if (!last.text) result.pop();
    }
    if (part.kind === 'break' && isEdge(result.at(-1))) return;
    if (part.kind === 'math' && part.display && result.at(-1)?.kind === 'break') result.pop();
    result.push(part);
  });
  const last = result.at(-1);
  if (last?.kind === 'break') result.pop();
  if (last?.kind === 'text') last.text = last.text.trimEnd();
  return result;
}
