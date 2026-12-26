/** Lines and columns count from 0. Columns count characters of the raw line, and `end` is exclusive. */
export interface Span {
  line: number;
  start: number;
  end: number;
}

export interface Block {
  /** `theorem` is every numbered callout; `caption` is the `Table:` paragraph above the next table. */
  kind:
    | 'paragraph'
    | 'heading'
    | 'equation'
    | 'figure'
    | 'table'
    | 'caption'
    | 'theorem'
    | 'callout'
    | 'footnote'
    | 'list'
    | 'quote'
    | 'code'
    | 'html'
    | 'comment'
    | 'rule';
  /** First and last source line. A block ID on a line of its own is not part of the block. */
  start: number;
  end: number;
  /** Changes when the block's own source text changes, and never when its number does. */
  hash: string;
  /** True for a block inside a callout, list, quote, footnote, or paragraph. */
  nested: boolean;
  id?: string;
  /** Line that holds the ID. It is after `end` when the ID has a line of its own. */
  idLine?: number;
  /** True when an earlier block has the same ID. A link goes to the last one, as in Obsidian. */
  duplicate?: boolean;
  /** Number of an equation, figure, table, theorem, or called footnote. */
  number?: number;
  /** Level of a heading, from 1 to 6. */
  level?: number;
  /** Raw section counters, outermost first, such as [2, 1]. A skipped level counts as 0, as in LaTeX. */
  counters?: number[];
  /** Markdown text of a heading or a callout title, which can be empty, or the name of a footnote. */
  title?: string;
  /** Markdown text of a figure or table caption. */
  caption?: string;
  /** Callout type in lower case, such as `lemma`, `proof`, or `abstract`. */
  callout?: string;
  /** True for a figure that spans both columns. */
  wide?: boolean;
}

/** A link to a block ID, such as `[[#^fig-wave]]`. `path` is empty for this note. */
export interface Reference extends Span {
  path: string;
  id: string;
  alias?: string;
}

export interface Citation extends Span {
  keys: string[];
}

/** `name` is the title of the footnote's block. An inline footnote has none; its text is inside the span. */
export interface FootnoteCall extends Span {
  number: number;
  name?: string;
}

export interface PaperIndex {
  /** Line that closes the frontmatter, or -1. */
  frontmatterEnd: number;
  /** Level of the headings that are sections. It is missing when no heading has a number. */
  top?: number;
  /** In document order, with a block before the blocks inside it. */
  blocks: Block[];
  /** Block of each ID that a link can use. The keys are in lower case, because links ignore case. */
  labels: Map<string, Block>;
  references: Reference[];
  citations: Citation[];
  footnoteCalls: FootnoteCall[];
}

/** Part of a source line without the markers of the containers around it. */
interface Line {
  n: number;
  col: number;
  text: string;
}

interface Node {
  block: Block;
  /** Lines that can hold references, citations, and footnote calls. */
  prose?: Line[];
  children?: Node[];
}

// These patterns follow Obsidian's parser, which is more lenient than CommonMark in several places.
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const SETEXT = /^(?:=+|-+)$/;
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})[ \t]*(\S*)/;
const MATH = /^ {0,3}\$\$(?!.*\S.*\$\$)/;
const MATH_END = /^(?:[^$]|\$(?!\$))*\$\$\s*$/;
const MATH_LINE = /^\s*\$\$(?!\s*\$\$)(?:(?!\$\$).)+\$\$\s*$/;
const COMMENT = /^ {0,3}%%(?!.*%%)/;
const QUOTE = /^ {0,3}> ?/;
const CALLOUT = /^\[!([^\]|]+)(?:\|[^\]]*)?\][+-]?(?:\s+(.*))?$/;
const LIST = /^( {0,3}(?:[-+*]|\d{1,9}[.)]))([ \t]+|$)/;
const LIST_IN_TEXT = /^ {0,3}(?:[-+*]|1[.)])[ \t]+\S/;
const FOOTNOTE = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*/;
const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const HTML_RAW = /^ {0,3}<(pre|script|style|textarea)(?=[\s>]|$)/i;
const HTML_BLOCK =
  /^ {0,3}<\/?(?:address|article|aside|blockquote|body|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|nav|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=\s|\/?>|$)/i;
const HTML_TAG_LINE = /^ {0,3}<\/?[a-z][\w-]*(?:\s[^<>]*)?>\s*$/i;
const INDENTED = /^(?: {4}| {0,3}\t)/;

const BLOCK_ID = /(?:^|\s)\^([A-Za-z0-9-]+)$/;
export const IMAGE_FILE = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i;
const WIKI_IMAGE = /^!\[\[([^\]|]+)(?:\|((?:(?!\]\]).)*))?\]\]$/;
const MARKDOWN_IMAGE = /^!\[((?:(?!\]\().)*)\]\((<[^>]+>|[^\s[]+)(?:\s+"[^"]*")?\)$/;

export const THEOREMS = new Set(['theorem', 'lemma', 'proposition', 'corollary', 'definition', 'example', 'remark']);
/** Kinds that the index keeps when they are inside another block. */
const NESTED = new Set<Block['kind']>(['equation', 'figure', 'table', 'caption', 'theorem', 'callout', 'footnote']);

const isBlank = (text: string) => !/\S/.test(text);

/** Whether a line ends the paragraph above it. */
const startsBlock = (text: string) =>
  HEADING.test(text) ||
  FENCE.test(text) ||
  RULE.test(text) ||
  MATH.test(text) ||
  COMMENT.test(text) ||
  QUOTE.test(text) ||
  LIST_IN_TEXT.test(text) ||
  text.trimStart().startsWith('<!--') ||
  HTML_RAW.test(text) ||
  HTML_BLOCK.test(text);

/** Whether a line that is not indented ends the list item above it. */
const endsItem = (text: string) =>
  HEADING.test(text) || FENCE.test(text) || RULE.test(text) || COMMENT.test(text) || LIST.test(text);

/**
 * Whether a line without a marker ends the quote above it. Obsidian adds an ID line to the quote,
 * but there it could label the last equation inside, and the link would still go to the quote.
 */
const endsQuote = (text: string) => startsBlock(text) || INDENTED.test(text) || /^\^[A-Za-z0-9-]+$/.test(text);

/** Whether a line that is not indented ends the footnote above it. */
const endsFootnote = (text: string) => startsBlock(text) || FOOTNOTE.test(text);

/** Drops the first `count` characters. */
const drop = (line: Line, count: number): Line => ({
  n: line.n,
  col: line.col + count,
  text: line.text.slice(count),
});

/** Number of characters that make up at most `width` columns of indentation, and the columns they fill. */
function measureIndent(text: string, width: number): { count: number; columns: number } {
  let count = 0;
  let columns = 0;
  while (columns < width && (text[count] === ' ' || text[count] === '\t')) {
    columns += text[count] === '\t' ? 4 - (columns % 4) : 1;
    count++;
  }
  return { count, columns };
}

/** Splits the text of a heading or a callout title from its block ID. */
function readTitle(text: string, line: number): Pick<Block, 'title' | 'id' | 'idLine'> {
  const id = BLOCK_ID.exec(text.trimEnd());
  if (!id) return { title: text.trim() };
  return { title: text.slice(0, id.index).trim(), id: id[1]!, idLine: line };
}

/** Splits an image alias or alt text into its caption and its layout parts. */
function readAlias(alias: string): Pick<Block, 'caption' | 'wide'> {
  let caption = alias;
  let wide = false;
  for (let part; (part = /^\s*(wide|\d+(?:x\d+)?)\s*$/.exec(caption.slice(caption.lastIndexOf('|') + 1))); ) {
    wide ||= part[1] === 'wide';
    caption = caption.slice(0, Math.max(caption.lastIndexOf('|'), 0));
  }
  return { caption: caption.trim(), wide };
}

/** Reads a paragraph that holds only an image. */
function readImage(text: string): Pick<Block, 'caption' | 'wide'> | null {
  const wiki = WIKI_IMAGE.exec(text);
  if (wiki) return IMAGE_FILE.test(wiki[1]!) ? readAlias(wiki[2] ?? '') : null;
  const [, alt, target] = MARKDOWN_IMAGE.exec(text) ?? [];
  if (target === undefined) return null;
  return IMAGE_FILE.test(target.replace(/>$/, '')) || /^https?:/.test(target) ? readAlias(alt!) : null;
}

/**
 * Reads the caption and the span from the settings of a `live` block.
 * shortcut: reads these two keys only, without a YAML parser; use one when the index needs more settings.
 */
function readLive(lines: Line[]): Pick<Block, 'caption' | 'wide'> & { prose: Line[] } {
  const rule = lines.findIndex(({ text }) => /^---\s*$/.test(text));
  const settings = rule < 0 ? lines : lines.slice(0, rule);
  const wide = settings.some(({ text }) => /^span:\s*2(?:\s|$)/.test(text));
  const from = settings.findIndex(({ text }) => text.startsWith('caption:'));
  if (from < 0) return { wide, prose: [] };
  let to = from + 1;
  while (/^\s+\S/.test(settings[to]?.text ?? '')) to++;
  const prose = settings.slice(from, to);
  let caption = prose.map(({ text }) => text.trim()).join(' ').slice('caption:'.length).trim();
  caption = caption.replace(/^[>|][+-]?(?:\s+|$)/, '');
  if (/^'.*'$/.test(caption)) {
    caption = caption.slice(1, -1).replaceAll("''", "'");
  } else if (/^".*"$/.test(caption)) {
    try {
      caption = JSON.parse(caption) as string;
    } catch {
      caption = caption.slice(1, -1);
    }
  }
  return { caption, wide, prose };
}

/** One line can open thousands of quotes or lists, and each level is a call on the stack. */
const MAX_DEPTH = 100;

/** Splits the lines of one container into blocks. Containers that are nested too deep stay empty. */
function parse(lines: Line[], depth = 0): Node[] {
  const nodes: Node[] = [];
  if (depth > MAX_DEPTH) return nodes;
  const text = (i: number) => lines[i]?.text ?? '';
  let i = 0;

  /** Adds a block that ends before line `next`, and continues there. */
  const add = (next: number, kind: Block['kind'], fields: Partial<Block> = {}, rest: Omit<Node, 'block'> = {}): Block => {
    const block: Block = { kind, start: lines[i]!.n, end: lines[next - 1]!.n, hash: '', nested: false, ...fields };
    nodes.push({ block, ...rest });
    i = next;
    return block;
  };

  /** First line at or after `from` that matches, plus one, or the end of the container. */
  const after = (from: number, matches: (text: string) => boolean): number => {
    let next = from;
    while (next < lines.length && !matches(text(next))) next++;
    return Math.min(next + 1, lines.length);
  };

  /** Collects the indented lines below `from`, and the unindented lines that directly follow text. */
  const collect = (from: number, indent: number, ends: (text: string) => boolean): { content: Line[]; next: number } => {
    const content: Line[] = [];
    let size = 0;
    let next = from;
    for (; next < lines.length; next++) {
      const line = lines[next]!;
      if (isBlank(line.text)) {
        content.push(line);
        continue;
      }
      const { count, columns } = measureIndent(line.text, indent);
      if (columns < indent && (isBlank(text(next - 1)) || ends(line.text))) break;
      content.push(columns < indent ? line : drop(line, count));
      size = content.length;
    }
    return { content: content.slice(0, size), next: from + size };
  };

  while (i < lines.length) {
    const line = lines[i]!;
    let match: RegExpExecArray | null;

    if (isBlank(line.text)) {
      i++;
    } else if (INDENTED.test(line.text)) {
      let next = i + 1;
      for (let j = next; j < lines.length && (isBlank(text(j)) || INDENTED.test(text(j))); j++) {
        if (!isBlank(text(j))) next = j + 1;
      }
      add(next, 'code');
    } else if ((match = HEADING.exec(line.text))) {
      const title = (match[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '');
      add(i + 1, 'heading', { ...readTitle(title, line.n), level: match[1]!.length }, { prose: [line] });
    } else if ((match = FENCE.exec(line.text))) {
      const fence = match[1]!;
      const close = new RegExp(`^ {0,3}\\${fence[0]!}{${fence.length},}[ \\t]*$`);
      const next = after(i + 1, (t) => close.test(t));
      if (match[2] === 'live') {
        const { prose, ...fields } = readLive(lines.slice(i + 1, next));
        add(next, 'figure', fields, { prose });
      } else {
        add(next, 'code');
      }
    } else if (MATH.test(line.text)) {
      add(after(i + 1, (t) => MATH_END.test(t)), 'equation');
    } else if (COMMENT.test(line.text)) {
      const next = after(i + 1, (t) => t.includes('%%'));
      const last = lines[next - 1]!;
      const rest = next - 1 > i ? last.text.indexOf('%%') + 2 : 0;
      add(next, 'comment');
      if (rest > 1 && !isBlank(last.text.slice(rest))) {
        i = next - 1;
        lines[i] = drop(last, rest);
      }
    } else if (RULE.test(line.text)) {
      add(i + 1, 'rule');
    } else if (line.text.trimStart().startsWith('<!--')) {
      add(after(i, (t) => t.includes('-->')), 'html');
    } else if ((match = HTML_RAW.exec(line.text))) {
      const close = `</${match[1]!.toLowerCase()}>`;
      add(after(i, (t) => t.toLowerCase().includes(close)), 'html');
    } else if (HTML_BLOCK.test(line.text) || HTML_TAG_LINE.test(line.text)) {
      let next = i + 1;
      while (!isBlank(text(next))) next++;
      add(next, 'html');
    } else if (QUOTE.test(line.text)) {
      const content: Line[] = [];
      let next = i;
      for (; next < lines.length; next++) {
        const marker = QUOTE.exec(text(next));
        if (!marker && (isBlank(text(next)) || endsQuote(text(next)))) break;
        content.push(marker ? drop(lines[next]!, marker[0].length) : lines[next]!);
      }
      const head = content[0]!;
      const callout = CALLOUT.exec(head.text);
      if (callout) {
        const type = callout[1]!.trim().toLowerCase();
        const full = callout[2] ?? '';
        add(
          next,
          THEOREMS.has(type) ? 'theorem' : 'callout',
          { callout: type, ...readTitle(full, head.n) },
          { prose: [drop(head, head.text.length - full.length)], children: parse(content.slice(1), depth + 1) },
        );
      } else {
        add(next, 'quote', {}, { children: parse(content, depth + 1) });
      }
    } else if ((match = LIST.exec(line.text))) {
      const type = match[1]!.at(-1);
      const children: Node[] = [];
      let next = i;
      for (let item = i; (match = LIST.exec(text(item))) && match[1]!.at(-1) === type && !RULE.test(text(item)); ) {
        const marker = match[1]!.length;
        const { columns } = measureIndent(' '.repeat(marker) + match[2]!, Infinity);
        // More than four spaces after the marker start indented code inside the item.
        const indent = match[2] && columns <= marker + 4 ? columns : marker + 1;
        const first = drop(lines[item]!, indent === columns ? match[0].length : Math.min(marker + 1, text(item).length));
        const rest = collect(item + 1, indent, endsItem);
        children.push(...parse([first, ...rest.content], depth + 1));
        next = item = rest.next;
        while (item < lines.length && isBlank(text(item))) item++;
      }
      add(next, 'list', {}, { children });
    } else if ((match = FOOTNOTE.exec(line.text))) {
      const { content, next } = collect(i + 1, 4, endsFootnote);
      add(next, 'footnote', { title: match[1]! }, { children: parse([drop(line, match[0].length), ...content], depth + 1) });
    } else if (line.text.includes('|') && text(i + 1).includes('|') && TABLE_RULE.test(text(i + 1))) {
      const above = nodes.at(-1);
      let next = i + 2;
      while (text(next).includes('|')) next++;
      const table = add(next, 'table', {}, { prose: lines.slice(i, next) });
      if (above?.block.kind === 'paragraph' && above.prose?.[0]!.text.startsWith('Table:')) {
        above.block.kind = 'caption';
        table.caption = above.prose.map((part) => part.text.trim()).join(' ').slice('Table:'.length).trim();
      }
    } else if (SETEXT.test(text(i + 1))) {
      add(i + 2, 'heading', { ...readTitle(line.text, line.n), level: text(i + 1).startsWith('=') ? 1 : 2 }, { prose: [line] });
    } else {
      let next = i + 1;
      while (!isBlank(text(next)) && !startsBlock(text(next))) next++;
      const content = lines.slice(i, next);
      const last = content.at(-1)!;
      const id = BLOCK_ID.exec(last.text);
      const label = id && { id: id[1]!, idLine: last.n };
      const above = nodes.at(-1);

      if (label && id.index === 0 && id[0].startsWith('^') && content.length === 1) {
        // An ID on a line of its own belongs to the block above it.
        if (above) Object.assign(above.block, label);
        else add(next, 'paragraph', label);
        i = next;
        continue;
      }
      if (id) {
        content[content.length - 1] = { ...last, text: last.text.slice(0, id.index) };
        if (content.length > 1 && isBlank(content.at(-1)!.text)) content.pop();
      }

      const end = content.at(-1)!.n;
      const image = content.length === 1 ? readImage(content[0]!.text.trim()) : null;
      if (image) {
        add(next, 'figure', { end, ...image, ...label }, { prose: content });
      } else if (content.length === 1 && MATH_LINE.test(content[0]!.text)) {
        add(next, 'equation', { end, ...label });
      } else {
        const children = content
          .filter((part) => MATH_LINE.test(part.text))
          .map((part): Node => ({ block: { kind: 'equation', start: part.n, end: part.n, hash: '', nested: true } }));
        const equation = children.at(-1)?.block;
        const labelsEquation = equation?.start === end && isEquationId(label?.id);
        if (labelsEquation) Object.assign(equation, label);
        add(next, 'paragraph', { end, ...(!labelsEquation && label) }, { prose: content, children });
      }
    }
  }
  return nodes;
}

const isEquationId = (id: string | undefined) => id?.toLowerCase().startsWith('eq-') ?? false;

export const CODE_SPAN = '(?<!`)(?<ticks>`+)(?!`)[^]*?(?<!`)\\k<ticks>(?!`)|`+';
export const MATH_SPAN = '\\$\\$[^]+?\\$\\$|\\$(?!\\s)(?:\\\\[^]|[^$\\\\])+?(?<!\\s)\\$(?!\\d)';
export const COMMENT_SPAN = '%%.*?%%|<!--[^]*?-->';
// The caption of an image stays readable for the scan, but its target does not.
const EMBED = '!\\[\\[[^\\]|]*';
// The limits keep a long row of open brackets from being read to its end once for each bracket.
export const REFERENCE = '\\[\\[(?<path>[^\\]|#\\n]{0,1000})#\\^(?<id>[^\\]|\\n]{1,1000}?)(?:\\\\?\\|(?<alias>.{0,1000}?))?\\]\\]';
const LINK = '\\[\\[.{0,2000}?\\]\\]';
export const CITATION = '\\[(?<keys>@[^\\s;,\\[\\]@]+(?:[ \\t]*;[ \\t]*@[^\\s;,\\[\\]@]+)*)[ \\t]*\\](?!\\()';
export const FOOTNOTE_CALL = '\\[\\^(?<call>[^\\]\\s]{1,1000})\\]';
export const FOOTNOTE_TEXT = '(?:[^\\[\\]]|\\[(?:[^\\[\\]]|\\[[^\\[\\]]*\\])*\\])*';
const INLINE_FOOTNOTE = `\\^\\[(?=(?<note>${FOOTNOTE_TEXT})\\])`;

/** Tokens without a named group, such as code and math, only hide the text inside them. */
const TOKENS = new RegExp(
  [
    // A table writes the separator of an alias as `\|`.
    '\\\\[^|\\n]',
    CODE_SPAN,
    MATH_SPAN,
    COMMENT_SPAN,
    EMBED,
    REFERENCE,
    LINK,
    CITATION,
    FOOTNOTE_CALL,
    INLINE_FOOTNOTE,
  ].join('|'),
  'g',
);

/** 53-bit cyrb53 hash (public domain, by bryc). */
function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The counters of a heading that comes after a heading with `counters`. */
const nextCounters = (counters: number[], depth: number): number[] =>
  Array.from({ length: depth + 1 }, (_, level) => (counters[level] ?? 0) + (level === depth ? 1 : 0));

interface Spans {
  references: Reference[];
  citations: Citation[];
  calls: Omit<FootnoteCall, 'number'>[];
}

/**
 * Adds the links, citations and footnote calls in the lines of one block.
 * shortcut: a citation or link that a hard line break splits is not found; allow it when a real note needs it.
 */
function readInline(lines: Line[], { references, citations, calls }: Spans): void {
  let at = 0;
  let offset = 0;
  for (const { 0: token, index: from, groups } of lines.map(({ text }) => text).join('\n').matchAll(TOKENS)) {
    while (from > offset + lines[at]!.text.length) offset += lines[at++]!.text.length + 1;
    const start = lines[at]!.col + from - offset;
    const span = { line: lines[at]!.n, start, end: start + token.length };
    const { path, id, alias, keys, call, note } = groups!;
    if (id !== undefined) references.push({ ...span, path: path!.trim(), id: id.trim(), ...(alias && { alias }) });
    else if (keys !== undefined) citations.push({ ...span, keys: keys.split(';').map((key) => key.trim().slice(1)) });
    else if (call !== undefined) calls.push({ ...span, name: call });
    else if (note !== undefined) calls.push({ ...span, end: span.end + note.length + 1 });
  }
}

/** Reads the text of a note into the one index that all surfaces take their numbers from. */
export function scanPaper(source: string): PaperIndex {
  const raw = source.split(/\r\n?|\n/);
  const frontmatterEnd = raw[0] === '---' ? raw.findIndex((text, n) => n > 0 && /^---\s*$/.test(text)) : -1;
  const index: PaperIndex = {
    frontmatterEnd,
    blocks: [],
    labels: new Map(),
    references: [],
    citations: [],
    footnoteCalls: [],
  };
  const { blocks, labels, references, citations } = index;
  const calls: Spans['calls'] = [];
  const counts = { equation: 0, figure: 0, table: 0, theorem: 0 };

  const label = (id: string, block: Block) => {
    const key = id.toLowerCase();
    if (labels.has(key)) block.duplicate = true;
    labels.set(key, block);
  };

  const visit = ({ block, prose, children }: Node, host?: Block) => {
    const kept = !host || NESTED.has(block.kind);
    if (kept) {
      block.nested = host !== undefined;
      block.hash = hash(raw.slice(block.start, block.end + 1).join('\n'));
      blocks.push(block);
      const { kind } = block;
      if (
        kind === 'theorem' ||
        (kind === 'equation' && isEquationId(block.id)) ||
        (kind === 'figure' && (block.caption || block.id?.toLowerCase().startsWith('fig-'))) ||
        (kind === 'table' && (block.caption || block.id?.toLowerCase().startsWith('tbl-')))
      ) {
        block.number = ++counts[kind];
      }
    } else if (block.id !== undefined) {
      if (host.callout === undefined) {
        label(block.id, host);
      } else if (host.idLine === undefined || host.idLine <= host.end) {
        // Obsidian gives the last ID inside a callout to the whole callout, unless an ID follows the callout.
        host.id = block.id;
        host.idLine = block.idLine!;
      }
    }
    if (prose) readInline(prose, { references, citations, calls });
    for (const child of children ?? []) visit(child, kept ? block : host);
    if (kept && block.id !== undefined) label(block.id, block);
  };
  for (const node of parse(raw.map((text, n) => ({ n, col: 0, text })).slice(frontmatterEnd + 1))) visit(node);

  const headings = blocks.filter(({ kind, id }) => kind === 'heading' && !id?.toLowerCase().startsWith('nonum'));
  if (headings.length > 0) index.top = Math.min(...headings.map(({ level }) => level!));
  let counters: number[] = [];
  for (const heading of headings) heading.counters = counters = nextCounters(counters, heading.level! - index.top!);

  const footnotes = new Map<string, Block>();
  for (const block of blocks) {
    if (block.kind === 'footnote' && !footnotes.has(block.title!)) footnotes.set(block.title!, block);
  }
  let footnoteCount = 0;
  for (const call of calls) {
    const footnote = call.name === undefined ? undefined : footnotes.get(call.name);
    if (footnote) index.footnoteCalls.push({ ...call, number: (footnote.number ??= ++footnoteCount) });
    else if (call.name === undefined) index.footnoteCalls.push({ ...call, number: ++footnoteCount });
  }
  return index;
}

/**
 * Runs the numbers of several notes on from one note to the next, as if they were one text. The notes
 * share one scale of headings: the highest numbered heading in any of them is a section.
 */
export function joinIndexes(indexes: PaperIndex[]): PaperIndex[] {
  const top = Math.min(...indexes.map((index) => index.top ?? Infinity));
  const counts: Partial<Record<Block['kind'], number>> = {};
  let counters: number[] = [];
  return indexes.map((index) => {
    const before = { ...counts };
    const copies = new Map(index.blocks.map((block) => [block, { ...block }]));
    for (const block of copies.values()) {
      if (block.counters) block.counters = counters = nextCounters(counters, block.level! - top);
      if (block.number === undefined) continue;
      block.number += before[block.kind] ?? 0;
      counts[block.kind] = Math.max(counts[block.kind] ?? 0, block.number);
    }
    const footnoteCalls = index.footnoteCalls.map((call) => ({ ...call, number: call.number + (before.footnote ?? 0) }));
    // An inline footnote has a number, but no block.
    counts.footnote = Math.max(before.footnote ?? 0, ...footnoteCalls.map(({ number }) => number));
    return {
      ...index,
      ...(top < Infinity && { top }),
      blocks: [...copies.values()],
      labels: new Map([...index.labels].map(([id, block]) => [id, copies.get(block)!])),
      footnoteCalls,
    };
  });
}

/** Moves the spans on one line to their new places, or returns null when they are not the same links any more. */
function moveSpans<T extends Span>(old: T[], line: number, found: Span[]): T[] | null {
  const meaning = (spans: Span[]) => JSON.stringify(spans.map((span) => ({ ...span, line, start: 0, end: 0, number: 0 })));
  const from = old.findIndex((span) => span.line === line);
  if (from < 0) return found.length === 0 ? old : null;
  const inLine = old.filter((span) => span.line === line);
  if (meaning(inLine) !== meaning(found)) return null;
  return old.toSpliced(from, inLine.length, ...inLine.map((span, n) => ({ ...span, start: found[n]!.start, end: found[n]!.end })));
}

/**
 * The index after a change inside one line, which now has this text. Returns null when the change can
 * do more than move the links in a paragraph of one line, and then only `scanPaper` knows the numbers.
 * `above` and `below` are the texts of the lines around it.
 */
export function rescanLine(old: PaperIndex, line: number, text: string, above: string, below: string): PaperIndex | null {
  const at = old.blocks.findIndex(({ start }) => start === line);
  const block = old.blocks[at];
  if (block?.kind !== 'paragraph' || block.end !== line || block.idLine === line) return null;
  if (old.blocks[at - 1]?.end === line) return null; // A comment above ends in this line.
  // Without blank lines around it, or with an indent, the paragraph can join another block.
  if (!isBlank(above) || !isBlank(below) || !/^(?!Table:)\S/.test(text)) return null;
  const [node, ...rest] = parse([{ n: line, col: 0, text }]);
  if (node?.block.kind !== 'paragraph' || node.block.id !== undefined || rest.length > 0) return null;

  const found: Spans = { references: [], citations: [], calls: [] };
  readInline(node.prose!, found);
  const references = moveSpans(old.references, line, found.references);
  const citations = moveSpans(old.citations, line, found.citations);
  const footnoteCalls = moveSpans(old.footnoteCalls, line, found.calls);
  if (!references || !citations || !footnoteCalls) return null;

  const next = { ...block, hash: hash(text) };
  const labels = new Map(old.labels);
  for (const [key, labelled] of labels) if (labelled === block) labels.set(key, next);
  return { ...old, blocks: old.blocks.with(at, next), labels, references, citations, footnoteCalls };
}
