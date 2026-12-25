import { referenceText } from '../index/format.ts';
import type { Block } from '../index/scan.ts';
import type { Content, Inline, PaperSource, Picture } from './blocks.ts';
import { checkMath, UnsafeMath } from './safe.ts';
import { mathCharacters } from './symbols.ts';

/**
 * Gives each block of the exported notes a label of its own. The file has one set of labels, but each
 * note has its own IDs and lines. No block ID has a dot.
 */
export function nameBlocks(blocks: Block[]): Map<Block, string> {
  const labels = new Map<Block, string>();
  const used = new Set<string>();
  for (const block of blocks) {
    const name = block.id !== undefined && !block.duplicate ? block.id.toLowerCase() : `line.${block.start + 1}`;
    let free = name;
    for (let n = 2; used.has(free); n++) free = `${name}.${n}`;
    used.add(free);
    labels.set(block, free);
  }
  return labels;
}

const ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '`': '\\textasciigrave{}',
  '☐': '$\\square$',
  '☑': '$\\boxtimes$',
};

/** Text without any meaning for LaTeX. The last pattern keeps pairs such as `--` from becoming one character. */
export const escapeLatex = (text: string) =>
  text
    .replace(/[\\~^`\u2610\u2611{}$&#_%]/g, (char) => ESCAPES[char] ?? `\\${char}`)
    .replace(/([-<>,'])(?=\1)/g, '$1{}');

/** An address as an argument of `\href`. */
const escapeUrl = (url: string) =>
  url.replace(/[^\x21-\x7E]|[\\{}^`"<>|]/gu, (char) => encodeURIComponent(char)).replace(/[%#&_~$]/g, (char) => (char === '~' || char === '_' ? char : `\\${char}`));

/** Characters that pdfTeX prints in text with the T1 fonts. */
const KNOWN =
  /[\n\t\x20-\x7E\u00A0-\u0125\u0128-\u0137\u0139-\u013E\u0141-\u0148\u014A-\u0165\u0168-\u017E\u0192\u01CD-\u01D4\u01E6-\u01EB\u0218-\u021B\u1E9E\u1EF2\u1EF3\u2010-\u2016\u2018-\u201A\u201C-\u201E\u2022\u2030\u2031\u2039\u203A\u2044\u20AC\u2116\u2117\u2122\uFB00-\uFB06]/u;
const SPACES: Record<string, string> = { '\u2002': '\\enspace', '\u2003': '\\quad', '\u2009': '\\,', '\u202F': '\\,' };

const PACKAGES: [RegExp, string][] = [
  [/\\begin\{tabularx\}/, 'tabularx'],
  [/\\makecell/, 'makecell'],
  [/\\captionof/, 'capt-of'],
  [/\\begin\{Verbatim\}/, 'fvextra'],
  [/\\sout/, '[normalem]{ulem}'],
  [/\\(?:ce|pu)\b/, '[version=4]{mhchem}'],
  [/\\[bx]?cancel/, 'cancel'],
  [/\\mathscr/, 'mathrsfs'],
  [/\\bm\b/, 'bm'],
];

const SECTIONS = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'];
const THEOREMS = ['lemma', 'proposition', 'corollary', 'definition', 'example', 'remark'];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** A bracket or a star at the start would belong to the command before it. */
const guard = (text: string) => (/^\s*[[*]/.test(text) ? `{}${text}` : text);

/** Fits a formula of MathJax to an environment of LaTeX, which has one number for the whole formula. */
function fitMath(tex: string, isNumbered: boolean): { tex: string; dropped: boolean } {
  // An environment for a whole display cannot stand inside another one.
  const inner = tex
    // A comment would also hide the end of the formula.
    .replace(/(\\[^])|%.*/g, '$1')
    .replace(/\\(begin|end)\{(align|alignat|flalign|gather|multline)\*?\}/g, (_, side: string, name: string) => `\\${side}{${name === 'gather' ? 'gathered' : name === 'multline' ? 'multlined' : name === 'alignat' ? 'alignedat' : 'aligned'}}`)
    .replace(/\\(?:begin|end)\{equation\*?\}/g, '')
    .replace(/\\(?:nonumber|notag)\b/g, '');
  const single = isNumbered ? inner.replace(/\\(?:tag\*?|label)\{[^{}]*\}/g, '') : inner.replace(/\\label\{[^{}]*\}/g, '');
  // LaTeX does not allow an empty line in a formula.
  return { tex: single.replace(/\n\s*(?=\n)/g, '').trim(), dropped: single !== inner };
}

/** The `.tex` file of a paper. `bibliography` is the name of its `.bib` file, and `entries` the text of the cited entries. */
export function writeLatex(source: PaperSource, bibliography?: string, entries = ''): string {
  const { note, targets, labels, problems } = source;
  const isIeee = note.template === 'twocolumn';
  const keysOf = (keys: string[]) => keys.filter((key) => !/[\\{}%#~^$&"]/.test(key));
  /** Texts of the footnotes in a box that cannot hold them, such as a caption. */
  let held: string[] | undefined;
  let isNote = false;
  /** Commands that the formulas of the note define. */
  const commands = new Set<string>();

  const label = (block: Block | undefined) => (block?.id !== undefined || (block && targets.has(block)) ? `\\label{${labels.get(block)!}}` : '');
  /** A place that a link can go to when the block has no number. */
  const anchor = (block: Block | undefined) => (block && targets.has(block) && block.number === undefined ? `\\phantomsection${label(block)}` : '');
  const included = ({ file, width, name }: Picture) => {
    if (file === undefined) return `\\fbox{Missing image: ${escapeLatex(name)}}`;
    return `\\includegraphics[${width === undefined ? '' : `width=${(width / 96).toFixed(3)}in,`}max width=\\linewidth]{${file}}`;
  };

  const writeMath = ({ tex, display, block }: Extract<Inline, { kind: 'math' }>): string => {
    const number = block?.number;
    const fitted = fitMath(tex, number !== undefined);
    let math: string;
    let hasOwn = false;
    try {
      ({ tex: math, hasOwn } = checkMath(fitted.tex, commands));
    } catch (error) {
      if (!(error instanceof UnsafeMath)) throw error;
      const code = tex.replace(/\s+/g, ' ');
      problems.add(`${number === undefined ? 'A formula' : `Equation (${number})`} is in the export as its code, because the export does not allow ${error.message} in it: ${code}`);
      math = `\\texttt{${escapeLatex(code)}}`;
      if (!display || held) return math;
    }
    // The group ends what a command of the note can take as its arguments.
    const group = (text: string) => (hasOwn ? `{${text}}` : text);
    if (fitted.dropped && number !== undefined) problems.add(`Equation (${number}) keeps its number in place of its own \\tag or \\label.`);
    if (/\\(?:re)?newcommand|\\def\b|\\DeclareMathOperator/.test(tex)) problems.add('A formula defines a command, which has “my” before its name in the export. Move the definition to the start of the .tex file.');
    if (!display) return group(`$${math}$`);
    if (held) return group(`$\\displaystyle ${math}$`);
    return `\n${number === undefined ? `${anchor(block)}${group(`\\[\n${math}\n\\]`)}` : group(`\\begin{equation}${label(block)}\n${math}\n\\end{equation}`)}\n`;
  };

  const writeNote = ({ number, content }: Extract<Inline, { kind: 'note' }>): string => {
    const name = `footnote.${number}`;
    const call = `\\textsuperscript{\\ref{${name}}}`;
    if (!content) return call;
    if (isNote) {
      problems.add(`Footnote ${number} is inside another footnote, so its text is in parentheses.`);
      return ` (${writeBlocks(content).trim()})`;
    }
    const outer = held;
    held = undefined;
    isNote = true;
    const text = `\\label{${name}}${writeBlocks(content).trim()}`;
    isNote = false;
    held = outer;
    if (!held) return `\\footnote{${text}}`;
    held.push(`\\stepcounter{footnote}\\footnotetext{${text}}`);
    return call;
  };

  const writeInline = (parts: Inline[], isStruck = false): string =>
    parts
      .map((part, n): string => {
        switch (part.kind) {
          case 'text':
            return isStruck ? `\\sout{${escapeLatex(part.text)}}` : parts[n - 1]?.kind === 'break' ? guard(escapeLatex(part.text)) : escapeLatex(part.text);
          case 'code':
            return `\\texttt{${escapeLatex(part.text).replace(/ (?= )/g, '~')}}`;
          case 'strong':
            return `\\textbf{${writeInline(part.content, isStruck)}}`;
          case 'emph':
            return `\\emph{${writeInline(part.content, isStruck)}}`;
          case 'strike':
            return writeInline(part.content, true);
          case 'mark':
            problems.add('Highlighted text is in the export without its colour.');
            return writeInline(part.content, isStruck);
          case 'sub':
            return `\\textsubscript{${writeInline(part.content, isStruck)}}`;
          case 'super':
            return `\\textsuperscript{${writeInline(part.content, isStruck)}}`;
          case 'break':
            return held ? ' ' : '\\\\\n';
          case 'math':
            return writeMath(part);
          case 'link': {
            const text = part.content.map((each) => (each.kind === 'text' ? each.text : '')).join('');
            return text === part.href ? `\\url{${escapeUrl(part.href)}}` : `\\href{${escapeUrl(part.href)}}{${writeInline(part.content)}}`;
          }
          case 'reference': {
            const name = labels.get(part.block)!;
            if (part.alias) return `\\hyperref[${name}]{${writeInline(part.alias)}}`;
            const text = referenceText(part.block, note.style)!;
            const word = text.slice(0, text.lastIndexOf(' '));
            return `${word}~${part.block.kind === 'equation' ? '\\eqref' : '\\ref'}{${name}}`;
          }
          case 'page':
            return `\\pageref{${labels.get(part.block)!}}`;
          case 'citation': {
            const keys = keysOf(part.keys);
            return keys.length > 0 ? `${note.authorYear ? '\\citep' : '\\cite'}{${keys.join(',')}}` : '[?]';
          }
          case 'note':
            return writeNote(part);
          case 'image':
            return included(part.picture);
        }
      })
      .join('');

  /** Writes text that LaTeX reads as an argument or sets in a box, and the footnotes to put after it. */
  const box = <Value>(write: () => Value): { value: Value; notes: string } => {
    const outer = held;
    const inner: string[] = (held = outer ?? []);
    const value = write();
    held = outer;
    return { value, notes: outer ? '' : inner.map((text) => `\n${text}`).join('') };
  };

  const writeFigure = ({ block, picture, caption }: Extract<Content, { kind: 'figure' }>, isTop: boolean): string => {
    const { value, notes } = box(() => writeInline(caption));
    const image = included(picture);
    if (block.number === undefined) return `\\begin{center}\n${anchor(block)}${image}\n\\end{center}`;
    const text = `{${value}}${label(block)}`;
    if (!isTop) return `\\begin{center}\n${image}\n\\captionof{figure}${text}\n\\end{center}${notes}`;
    const [name, place] = block.wide && isIeee ? ['figure*', 't'] : ['figure', 'tbp'];
    return `\\begin{${name}}[${place}]\n\\centering\n${image}\n\\caption${text}\n\\end{${name}}${notes}`;
  };

  const writeCell = (cell: Inline[]): string => {
    const lines: Inline[][] = [[]];
    for (const part of cell) {
      if (part.kind === 'break') lines.push([]);
      else lines.at(-1)!.push(part);
    }
    return lines.length === 1 ? writeInline(cell) : `\\makecell{${lines.map((line) => guard(writeInline(line))).join(' \\\\ ')}}`;
  };

  // shortcut: a table never breaks across pages; use longtable when an author has one that is longer than a page.
  const writeTable = ({ block, caption, align, rows, header }: Extract<Content, { kind: 'table' }>, isTop: boolean): string => {
    if (rows.length > 40) problems.add(`The table with ${rows.length} rows may be longer than a page.`);
    const { value, notes } = box(() => {
      const title = writeInline(caption);
      /** Long texts need a column that breaks its lines. */
      const isLong = align.map((_, n) => rows.some((row) => (row[n] ?? []).reduce((sum, part) => sum + ('text' in part ? part.text.length : 5), 0) > (isIeee ? 24 : 40)));
      const columns = align.map((side, n) => (isLong[n] ? `>{\\${side === 'left' ? 'raggedright' : side === 'right' ? 'raggedleft' : 'centering'}\\arraybackslash}X` : side.charAt(0))).join('');
      const lines = rows.map((row) => `${guard(row.map(writeCell).join(' & '))} \\\\`);
      const body = `\\toprule\n${lines.slice(0, header).join('\n')}\n\\midrule\n${lines.slice(header).join('\n')}\n\\bottomrule`;
      const table = isLong.includes(true)
        ? `\\begin{tabularx}{\\linewidth}{${columns}}\n${body}\n\\end{tabularx}`
        : `\\begin{adjustbox}{max width=\\linewidth}\n\\begin{tabular}{${columns}}\n${body}\n\\end{tabular}\n\\end{adjustbox}`;
      return { title, table };
    });
    const { title, table } = value;
    if (block?.number === undefined) return `\\begin{center}\n${anchor(block)}${table}\n\\end{center}${notes}`;
    const text = `{${title}}${label(block)}`;
    if (!isTop) return `\\begin{center}\n\\captionof{table}${text}\n${table}\n\\end{center}${notes}`;
    return `\\begin{table}[tbp]\n\\centering\n\\caption${text}\n${table}\n\\end{table}${notes}`;
  };

  const writeHeading = (block: Block, content: Inline[]): string => {
    const top = note.index.top ?? 1;
    const depth = Math.max(block.level! - top, 0);
    if (depth >= SECTIONS.length) problems.add(`The heading on line ${block.start + 1} is too deep for LaTeX.`);
    const { value, notes } = box(() => writeInline(content));
    return `\\${SECTIONS[Math.min(depth, SECTIONS.length - 1)]}${block.counters ? '' : '*'}{${value}}${label(block)}${notes}`;
  };

  const writeCallout = ({ block, type, title, content }: Extract<Content, { kind: 'callout' }>): string => {
    const { value, notes } = box(() => writeInline(title));
    const body = () => guard(writeBlocks(content));
    if (block?.kind === 'theorem') return `\\begin{${type}}${value && `[{${value}}]`}${label(block)}${notes}\n${body()}\n\\end{${type}}`;
    if (type === 'proof') return `${anchor(block)}\\begin{proof}${value && `[{${value}}]`}${notes}\n${body()}\n\\end{proof}`;
    if (type === 'abstract') {
      const keywords = note.keywords.map(escapeLatex).join(', ');
      const line = !keywords ? '' : isIeee ? `\n\n\\begin{IEEEkeywords}\n${keywords}\n\\end{IEEEkeywords}` : `\n\n\\noindent\\textbf{Keywords:} ${keywords}`;
      return `${anchor(block)}\\begin{abstract}\n${body()}${isIeee ? '' : line}\n\\end{abstract}${notes}${isIeee ? line : ''}`;
    }
    return `\\begin{quote}\n${anchor(block)}\\textbf{${value || escapeLatex(capitalize(type))}.} ${notes}${writeBlocks(content).trimStart()}\n\\end{quote}`;
  };

  let depth = 0;
  const counts = { ordered: 0, plain: 0 };
  const writeList = ({ block, ordered, start, items }: Extract<Content, { kind: 'list' }>): string => {
    const kind = ordered ? 'ordered' : 'plain';
    // LaTeX stops at a fifth level of one kind.
    if (counts[kind] === 4 || depth === 6) {
      problems.add('A list has more levels than LaTeX allows, so its last levels are paragraphs.');
      return items.map((item) => writeBlocks(item)).join('\n\n');
    }
    counts[kind]++;
    depth++;
    const counter = ordered && start !== 1 ? `\n\\setcounter{enum${['i', 'ii', 'iii', 'iv'][counts.ordered - 1]}}{${start - 1}}` : '';
    const text = items.map((item) => `\\item ${guard(writeBlocks(item))}`).join('\n');
    counts[kind]--;
    depth--;
    const name = ordered ? 'enumerate' : 'itemize';
    return `${anchor(block)}\\begin{${name}}${counter}\n${text || '\\item'}\n\\end{${name}}`;
  };

  const writeCode = (text: string): string => {
    // A footnote cannot hold an environment that switches off the commands of LaTeX.
    if (isNote) return text.split('\n').map((line) => `\\texttt{${escapeLatex(line).replaceAll(' ', '~')}}`).join('\\\\\n');
    // Code is escaped too, so that it stays text also where an error above it hides the start of the environment.
    const lines = text.replace(/[\\{}^]/g, (char) => (char === '^' || char === '\\' ? ESCAPES[char]! : `\\${char}`));
    return `\\begin{Verbatim}[breaklines,breakanywhere,fontsize=\\small,commandchars=\\\\\\{\\}]\n${lines}\n\\end{Verbatim}`;
  };

  const writeBlock = (content: Content, isTop: boolean): string => {
    switch (content.kind) {
      case 'paragraph':
        return `${content.block?.kind === 'equation' ? '' : anchor(content.block)}${writeInline(content.content)}`;
      case 'heading':
        return writeHeading(content.block!, content.content);
      case 'figure':
        return writeFigure(content, isTop);
      case 'table':
        return writeTable(content, isTop);
      case 'callout':
        return writeCallout(content);
      case 'list':
        return writeList(content);
      case 'quote':
        return `\\begin{quote}\n${anchor(content.block)}${writeBlocks(content.content)}\n\\end{quote}`;
      case 'code':
        return `${anchor(content.block)}${writeCode(content.text)}`;
      case 'rule':
        return '\\begin{center}\n\\rule{0.5\\linewidth}{0.4pt}\n\\end{center}';
    }
  };
  const writeBlocks = (contents: Content[], isTop = false): string => {
    let text = '';
    contents.forEach((content, n) => {
      const last = contents[n - 1];
      const next = writeBlock(content, isTop);
      // An equation belongs to the paragraph above it, and to the text below it that goes on in lower case.
      const isJoined =
        last?.kind === 'paragraph' && content.kind === 'paragraph' && (next.startsWith('\n') || (text.endsWith('\n') && /^[\p{Ll}]/u.test(next)));
      text = text ? `${text.trimEnd()}${isJoined ? '\n' : '\n\n'}${next.trimStart()}` : next.trimStart();
      if (next.endsWith('\n')) text = `${text.trimEnd()}\n`;
    });
    return text.trimEnd();
  };

  const main = writeBlocks(source.content, true);
  const hasAbstract = source.content.some(({ kind, ...content }) => kind === 'callout' && 'type' in content && content.type === 'abstract');
  const keywords = note.keywords.map(escapeLatex).join(', ');
  const authors = note.authors.map(escapeLatex);
  const used = `${note.title}${authors.join('')}${main}`;
  const text = used + keywords;

  const characters: string[] = [];
  const unknown = new Set<string>();
  for (const char of new Set(text + entries)) {
    if (mathCharacters.has(char)) characters.push(`\\newunicodechar{${char}}{\\ensuremath{${mathCharacters.get(char)}}}`);
    else if (char in SPACES) characters.push(`\\newunicodechar{${char}}{${SPACES[char]}}`);
    else if (/[\p{Cf}\uFE0F]/u.test(char) && !KNOWN.test(char)) characters.push(`\\newunicodechar{${char}}{}`);
    else if (!KNOWN.test(char)) {
      unknown.add(char);
      characters.push(`\\newunicodechar{${char}}{\\textbf{?}}`);
    }
  }
  if (unknown.size > 0) {
    problems.add(`pdfTeX has no letters for “${[...unknown].join(' ')}” and prints “?”. For XeLaTeX with a font that has them, remove their \\newunicodechar lines.`);
  }

  const packages = [
    '\\usepackage[T1]{fontenc}',
    ...(isIeee ? [] : ['\\usepackage{lmodern}', `\\usepackage[letterpaper,margin=${note.template === 'lecture' ? '1.17in' : '1.25in'}]{geometry}`]),
    // IEEEtran has a proof of its own.
    ...(isIeee ? ['\\let\\proof\\relax', '\\let\\endproof\\relax'] : []),
    '\\usepackage{mathtools,amssymb,amsthm}',
    '\\usepackage{graphicx,booktabs}',
    '\\usepackage[export]{adjustbox}',
    ...PACKAGES.filter(([use]) => use.test(main)).map(([, name]) => `\\usepackage${name.startsWith('[') ? name : `{${name}}`}`),
    ...(characters.length > 0 ? ['\\usepackage{newunicodechar}', ...characters] : []),
    ...(note.authorYear ? [...(isIeee ? ['\\makeatletter\\let\\NAT@parse\\undefined\\makeatother'] : []), '\\usepackage[authoryear,round]{natbib}'] : []),
    '\\usepackage[hidelinks]{hyperref}',
  ];
  const theorems = THEOREMS.map((name) => `${name === 'definition' ? '\\theoremstyle{definition}\n' : ''}\\newtheorem{${name}}[theorem]{${capitalize(name)}}`);
  const author = isIeee ? `\\IEEEauthorblockN{${authors.join(', ')}}` : authors.join(' \\and ');
  return `${[
    isIeee ? '\\documentclass[letterpaper,conference]{IEEEtran}' : `\\documentclass[letterpaper,${note.template === 'lecture' ? 12 : 11}pt]{article}`,
    ...packages,
    '\\newtheorem{theorem}{Theorem}',
    ...theorems,
    ...(isIeee ? [] : ['\\setcounter{secnumdepth}{5}', '\\setlength{\\belowcaptionskip}{4pt}']),
    '\\emergencystretch=3em',
    '',
    `\\title{${escapeLatex(note.title)}}`,
    `\\author{${author}}`,
    '\\date{}',
    '',
    '\\begin{document}',
    '\\maketitle',
    ...(keywords && !hasAbstract ? ['', isIeee ? `\\begin{IEEEkeywords}\n${keywords}\n\\end{IEEEkeywords}` : `\\noindent\\textbf{Keywords:} ${keywords}`] : []),
    '',
    main,
    // This author-year style sorts equal pairs by title, as the note does. Most others sort them by key.
    ...(bibliography && source.cited.size > 0 ? ['', `\\bibliographystyle{${note.authorYear ? 'elsarticle-harv' : 'IEEEtran'}}`, `\\bibliography{${bibliography.replace(/\.bib$/i, '')}}`] : []),
    '\\end{document}',
  ].join('\n')}\n`;
}
