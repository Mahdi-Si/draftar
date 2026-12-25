import { referenceText } from '../index/format.ts';
import type { Block } from '../index/scan.ts';
import type { Content, Inline, PaperSource, Picture } from './blocks.ts';
import { quote as quoteMath, translateMath, UnsupportedMath } from './typst-math.ts';

/** Text without any meaning for Typst. A mark at the start of a line would make a heading or a list. */
export const escapeTypst = (text: string) =>
  text
    .replace(/[\\*_`$#@<>[\]~/"']/g, '\\$&')
    .replace(/-(?=[-?\d])|\.(?=\.\.)/g, '\\$&')
    .replace(/^(\s*\d*)([=+.-])(?=[=\s]|$)/, '$1\\$2')
    // Without the selector, some fonts draw a coloured picture.
    .replace(/[\u2610\u2611]/g, '$&\uFE0E');

/** A string in the code of Typst. */
const quote = (text: string) => quoteMath(text).replaceAll('\n', '\\n').replaceAll('\t', '\\t');
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const FUNCTIONS = { strong: 'strong', emph: 'emph', strike: 'strike', mark: 'highlight', sub: 'sub', super: 'super' } as const;

const PREAMBLE = `
#set par(justify: true)
#set smartquote(enabled: false)
#set figure.caption(separator: [. ])
#show figure.where(kind: table): set figure.caption(position: top)
#show figure.where(kind: "theorem"): it => align(left, block(width: 100%, breakable: true)[*#it.supplement #context it.counter.display(it.numbering)*#if it.caption != none [ (#it.caption.body)]*.* #it.body])
#let theorem(name, title: none, body) = figure(kind: "theorem", supplement: name, numbering: "1", caption: title, body)
#let eqref(target) = link(target, [Eq. (#context numbering("1", ..counter(math.equation).at(target)))])
#let picture(path, width) = layout(size => image(path, width: if width == none { 100% } else { calc.min(width, size.width) }))
#let missing(name) = rect[Missing image: #name]
`.trim();
const ARABIC = `
#set heading(numbering: "1.1")
#let secref(target) = link(target, [Section #context numbering("1.1", ..counter(heading).at(target))])
`.trim();
const ROMAN = `
#set heading(numbering: (..n) => numbering(("I.", "A.", "1)", "a)").at(calc.min(n.pos().len(), 4) - 1), n.pos().last()))
#let secref(target) = link(target, [Section #context {
  let n = counter(heading).at(target)
  numbering("I", n.first())
  if n.len() > 1 [-#numbering("A", n.at(1))]
  if n.len() > 2 { numbering("1", n.at(2)) }
  if n.len() > 3 { numbering("a", n.at(3)) }
}])
#show figure.where(kind: image): set figure(supplement: [Fig.])
#show figure.where(kind: table): set figure(numbering: "I")
`.trim();

/** The `.typ` file of a paper. `bibliography` is the name of its `.bib` file. */
export function writeTypst(source: PaperSource, bibliography?: string): string {
  const { note, targets, labels, problems, cited } = source;
  const isIeee = note.template === 'twocolumn';

  const label = (block: Block | undefined) => (block?.id !== undefined || (block && targets.has(block)) ? ` <${labels.get(block)!}>` : '');
  /** A place that a link can go to when the block has no number. */
  const anchor = (block: Block | undefined) =>
    block && targets.has(block) && block.number === undefined ? `#metadata(none)${label(block)}\n` : '';
  const included = ({ file, width, name }: Picture) =>
    file === undefined ? `missing(${quote(name)})` : `picture(${quote(file)}, ${width === undefined ? 'none' : `${(width / 96).toFixed(3)}in`})`;

  const writeMath = ({ tex, display, block }: Extract<Inline, { kind: 'math' }>): string => {
    let math: string;
    try {
      math = translateMath(tex) || '""';
    } catch (error) {
      if (!(error instanceof UnsupportedMath)) throw error;
      const place = block?.number === undefined ? 'A formula' : `Equation (${block.number})`;
      problems.add(`${place} has no translation because of ${error.message}: ${tex.replace(/\s+/g, ' ')}`);
      // The TeX code in its place shows what to translate.
      math = quote(tex.replace(/\s+/g, ' '));
    }
    if (!display) return `$${math}$`;
    if (block?.number === undefined) return `\n${anchor(block)}$ ${math} $\n`;
    return `\n#math.equation(block: true, numbering: "(1)", $ ${math} $)${label(block)}\n`;
  };

  const writeInline = (parts: Inline[]): string =>
    parts
      .map((part): string => {
        // The semicolon ends the code, so that no text after it can belong to it.
        switch (part.kind) {
          case 'text':
            return escapeTypst(part.text);
          case 'code':
            return `#raw(${quote(part.text)});`;
          case 'break':
            return ' \\\n';
          case 'math':
            return writeMath(part);
          case 'link':
            return `#link(${quote(part.href)})[${writeInline(part.content)}];`;
          case 'reference': {
            const { block, alias } = part;
            const name = `<${labels.get(block)!}>`;
            if (alias) return `#link(${name})[${writeInline(alias)}];`;
            if (block.kind === 'equation') return `#eqref(${name});`;
            if (block.kind === 'heading') return `#secref(${name});`;
            const text = referenceText(block, note.style)!;
            return `#ref(${name}, supplement: [${text.slice(0, text.lastIndexOf(' '))}]);`;
          }
          case 'page':
            return `#context counter(page).at(<${labels.get(part.block)!}>).first();`;
          case 'citation':
            return part.keys.map((key) => (cited.has(key) && bibliography ? `#cite(label(${quote(key)}));` : '\\[?\\]')).join('');
          case 'note': {
            const name = `<footnote.${part.number}>`;
            return part.content ? `#[#footnote[${writeBlocks(part.content)}] ${name}];` : `#footnote(${name});`;
          }
          case 'image':
            return part.picture.file === undefined
              ? `#box(${included(part.picture)});`
              : `#box(image(${quote(part.picture.file)}, width: ${((part.picture.width ?? 96) / 96).toFixed(3)}in));`;
          default:
            return `#${FUNCTIONS[part.kind]}[${writeInline(part.content)}];`;
        }
      })
      .join('');

  const writeTable = ({ align, rows, header }: Extract<Content, { kind: 'table' }>): string => {
    const cells = (part: Inline[][][]) => part.map((row) => `  ${row.map((cell) => `[${writeInline(cell)}]`).join(', ')},`).join('\n');
    return `table(
  columns: ${align.length}, align: (${align.map((side) => `${side},`).join(' ')}), stroke: none,
  table.hline(),
  table.header(
${cells(rows.slice(0, header))}
  ),
  table.hline(stroke: 0.5pt),
${cells(rows.slice(header))}
  table.hline(),
)`;
  };

  const writeHeading = (block: Block, content: Inline[]): string => {
    const top = note.index.top ?? 1;
    const level = Math.max(block.level! - top, 0) + 1;
    const text = writeInline(content);
    return `${block.counters ? `${'='.repeat(level)} ${text}` : `#heading(level: ${level}, numbering: none)[${text}]`}${label(block)}`;
  };

  const writeCallout = ({ block, type, title, content }: Extract<Content, { kind: 'callout' }>): string => {
    const name = title.length > 0 ? writeInline(title) : '';
    const body = writeBlocks(content);
    if (block?.kind === 'theorem') return `#theorem([${capitalize(type)}]${name && `, title: [${name}]`})[\n${body}\n]${label(block)}`;
    if (type === 'proof') return `${anchor(block)}_${name || 'Proof'}._ ${body} #h(1fr) $□$`;
    if (type === 'abstract') {
      const keywords = note.keywords.map(escapeTypst).join(', ');
      return `${anchor(block)}#block(inset: (x: ${isIeee ? 0 : 2}em))[\n*Abstract.* ${body}${keywords && `\n\n*Keywords:* ${keywords}`}\n]`;
    }
    return `${anchor(block)}#block(inset: (left: 1em), stroke: (left: 1pt))[\n*${name || escapeTypst(capitalize(type))}.* ${body}\n]`;
  };

  const writeCode = (language: string, text: string): string => {
    const fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map(({ length }) => length + 1)));
    return `${fence}${/^\w+$/.test(language) ? language : ''}\n${text}\n${fence}`;
  };

  const writeBlock = (content: Content, isTop: boolean): string => {
    switch (content.kind) {
      case 'paragraph':
        return `${content.block?.kind === 'equation' ? '' : anchor(content.block)}${writeInline(content.content)}`;
      case 'heading':
        return writeHeading(content.block!, content.content);
      case 'figure': {
        const { block, picture, caption } = content;
        if (block.number === undefined) return `${anchor(block)}#align(center, ${included(picture)})`;
        const place = block.wide && isIeee && isTop ? ', placement: auto, scope: "parent"' : '';
        return `#figure(\n  ${included(picture)},\n  kind: image, caption: [${writeInline(caption)}]${place},\n)${label(block)}`;
      }
      case 'table':
        if (content.block?.number === undefined) return `${anchor(content.block)}#align(center, ${writeTable(content)})`;
        return `#figure(\n${writeTable(content)},\n  kind: table, caption: [${writeInline(content.caption)}],\n)${label(content.block)}`;
      case 'callout':
        return writeCallout(content);
      case 'list': {
        const { ordered, start, items } = content;
        const options = ordered && start !== 1 ? `start: ${start}, ` : '';
        return `${anchor(content.block)}#${ordered ? 'enum' : 'list'}(${options}\n${items.map((item) => `[${writeBlocks(item)}],`).join('\n')}\n)`;
      }
      case 'quote':
        return `${anchor(content.block)}#quote(block: true)[\n${writeBlocks(content.content)}\n]`;
      case 'code':
        return `${anchor(content.block)}${writeCode(content.language, content.text)}`;
      case 'rule':
        return '#align(center, line(length: 50%, stroke: 0.4pt))';
    }
  };
  const writeBlocks = (contents: Content[], isTop = false): string => contents.map((content) => writeBlock(content, isTop).trim()).join('\n\n');

  const main = writeBlocks(source.content, true);
  const hasAbstract = source.content.some((content) => content.kind === 'callout' && content.type === 'abstract');
  const authors = note.authors.map(escapeTypst);
  const head = `align(center)[
  #text(size: ${isIeee ? '24pt' : '1.75em'})[${escapeTypst(note.title)}]

  ${authors.join(' #h(1.5em) ')}
]`;
  const [size, side, font] = isIeee ? ['10pt', '48pt', '("TeX Gyre Termes", "Times New Roman", "Libertinus Serif")'] : note.template === 'lecture' ? ['12pt', '84pt', '"New Computer Modern"'] : ['11pt', '90pt', '"New Computer Modern"'];
  return `${[
    `#set document(title: ${quote(note.title)}, author: (${note.authors.map((name) => `${quote(name)},`).join(' ')}))`,
    `#set page(paper: "us-letter", margin: (x: ${side}, y: 72pt), numbering: "1"${isIeee ? ', columns: 2' : ''})`,
    `#set text(font: ${font}, size: ${size}, lang: ${quote(note.lang.split('-')[0]!)})`,
    PREAMBLE,
    isIeee ? ROMAN : ARABIC,
    '',
    isIeee ? `#place(top + center, scope: "parent", float: true, clearance: 2em, ${head})` : `#${head}`,
    ...(note.keywords.length > 0 && !hasAbstract ? ['', `*Keywords:* ${note.keywords.map(escapeTypst).join(', ')}`] : []),
    '',
    main,
    ...(bibliography && cited.size > 0 ? ['', `#bibliography(${quote(bibliography)}, title: [References], style: "${note.authorYear ? 'chicago-author-date' : 'ieee'}")`] : []),
  ].join('\n')}\n`;
}
