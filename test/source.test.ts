import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Content, Inline, PaperSource } from '../src/export/blocks.ts';
import { escapeLatex, nameBlocks, writeLatex } from '../src/export/latex.ts';
import { bibName, cleanBib, fileName } from '../src/export/safe.ts';
import { translateMath, UnsupportedMath } from '../src/export/typst-math.ts';
import { escapeTypst, writeTypst } from '../src/export/typst.ts';
import { scanPaper } from '../src/index/scan.ts';

const NASTY = 'a\\b {c} $5 & 6% #7 x_y^z ~ `q` -- <<g>> [n] *s* @k // "q" \'\' ...';

const text = (value: string): Inline => ({ kind: 'text', text: value });
const paragraph = (...content: Inline[]): Content => ({ kind: 'paragraph', content });

/** A paper with the given content, whose index comes from `markdown`. */
function paper(markdown: string, create: (blocks: PaperSource['note']['index']['blocks']) => Content[], template = 'article'): PaperSource {
  const index = scanPaper(markdown);
  const isIeee = template === 'twocolumn';
  return {
    note: {
      index,
      template,
      style: isIeee ? { sections: 'roman', captions: 'ieee' } : { sections: 'arabic', captions: 'full' },
      title: 'Rates & more',
      authors: ['A. One', 'B_2'],
      keywords: ['50%'],
      bibliography: 'refs.bib',
      authorYear: false,
      lang: 'en-us',
      chapters: undefined,
      problems: [],
    },
    content: create(index.blocks),
    pictures: [],
    targets: new Set(),
    labels: nameBlocks(index.blocks),
    cited: new Set(['a', 'b']),
    problems: new Set(),
    parts: [],
  };
}

/** The text between the title and the bibliography. */
const latexBody = (source: PaperSource) => /\\maketitle\n\n(?:\\noindent.*\n\n)?([^]*?)\n\n\\biblio/.exec(writeLatex(source, 'refs.bib'))![1];

void test('escapes text for LaTeX', () => {
  assert.equal(
    escapeLatex(NASTY),
    "a\\textbackslash{}b \\{c\\} \\$5 \\& 6\\% \\#7 x\\_y\\textasciicircum{}z \\textasciitilde{} \\textasciigrave{}q\\textasciigrave{} -{}- <{}<g>{}> [n] *s* @k // \"q\" '{}' ...",
  );
});

void test('escapes text for Typst', () => {
  assert.equal(
    escapeTypst(NASTY),
    'a\\\\b {c} \\$5 & 6% \\#7 x\\_y^z \\~ \\`q\\` \\-- \\<\\<g\\>\\> \\[n\\] \\*s\\* \\@k \\/\\/ \\"q\\" \\\'\\\' \\...',
  );
  assert.deepEqual(['= x', '+ x', '- x', '12. x', '3.5'].map(escapeTypst), ['\\= x', '\\+ x', '\\- x', '12\\. x', '3.5']);
});

void test('keeps links, citations, footnotes and references in LaTeX', () => {
  const source = paper('## A ^sec-a\n\n$$\nx\n$$\n\n^eq-x\n\nText.', ([heading, equation]) => [
    { kind: 'heading', block: heading!, content: [text('A'), { kind: 'note', number: 1, content: [paragraph(text('In a title'))] }] },
    paragraph(text('Before')),
    paragraph({ kind: 'math', tex: '\\begin{align}\na &= b\n\n\\tag{9}\n\\end{align}', display: true, block: equation! }),
    paragraph(text('and after, see '), { kind: 'reference', block: equation! }, text(' in '), { kind: 'reference', block: heading! }, text('.')),
    paragraph(
      { kind: 'link', href: 'https://example.org/a%20b?x=1&y={z}#top_1', content: [text('50% & up')] },
      { kind: 'citation', keys: ['a', 'b'] },
      { kind: 'note', number: 2, content: [paragraph(text('Note'))] },
      { kind: 'note', number: 2 },
      { kind: 'break' },
      text('[1] next'),
    ),
  ]);
  assert.equal(
    latexBody(source),
    `\\section{A\\textsuperscript{\\ref{footnote.1}}}\\label{sec-a}
\\stepcounter{footnote}\\footnotetext{\\label{footnote.1}In a title}

Before
\\begin{equation}\\label{eq-x}
\\begin{aligned}
a &= b
\\end{aligned}
\\end{equation}
and after, see Eq.~\\eqref{eq-x} in Section~\\ref{sec-a}.

\\href{https://example.org/a\\%20b?x=1\\&y=\\%7Bz\\%7D\\#top_1}{50\\% \\& up}\\cite{a,b}\\footnote{\\label{footnote.2}Note}\\textsuperscript{\\ref{footnote.2}}\\\\
{}[1] next`,
  );
  assert.deepEqual([...source.problems], ['Equation (1) keeps its number in place of its own \\tag or \\label.']);
});

void test('writes tables with their caption and notes', () => {
  const markdown = 'Table: Cap\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n^tbl-x';
  const create = (blocks: PaperSource['note']['index']['blocks']): Content[] => [
    {
      kind: 'table',
      block: blocks[1]!,
      caption: [text('Cap & 5%')],
      align: ['left', 'center'],
      rows: [[[text('a')], [text('b_1')]], [[text('[x]')], [text('2'), { kind: 'note', number: 1, content: [paragraph(text('N'))] }]]],
      header: 1,
    },
  ];
  assert.equal(
    latexBody(paper(markdown, create)),
    `\\begin{table}[tbp]
\\centering
\\caption{Cap \\& 5\\%}\\label{tbl-x}
\\begin{adjustbox}{max width=\\linewidth}
\\begin{tabular}{lc}
\\toprule
a & b\\_1 \\\\
\\midrule
{}[x] & 2\\textsuperscript{\\ref{footnote.1}} \\\\
\\bottomrule
\\end{tabular}
\\end{adjustbox}
\\end{table}
\\stepcounter{footnote}\\footnotetext{\\label{footnote.1}N}`,
  );
  assert.match(writeTypst(paper(markdown, create), 'refs.bib'), /table\.header\(\n {2}\[a\], \[b\\_1\],\n {2}\),[^]*kind: table, caption: \[Cap & 5%\],\n\) <tbl-x>/);
});

void test('reports characters that pdfTeX does not have', () => {
  const source = paper('x', () => [paragraph(text('é α ن'))]);
  const latex = writeLatex(source);
  assert.match(latex, /\\newunicodechar\{α\}\{\\ensuremath\{\\alpha\}\}\n\\newunicodechar\{ن\}\{\\textbf\{\?\}\}/);
  assert.equal(source.problems.size, 1);
});

void test('writes code that cannot end its environment in LaTeX', () => {
  const code = '\\end{Verbatim}\n\\end{verbatim}\n\\input{private} ^^5cinput';
  const latex = writeLatex(paper('x', () => [{ kind: 'code', language: '', text: code }]));
  assert.equal(latex.match(/\\end\{verbatim\}/gi)?.length, 1);
  assert.ok(latex.includes('\n\\textbackslash{}input\\{private\\} \\textasciicircum{}\\textasciicircum{}5cinput\n\\end{Verbatim}'));
});

void test('writes only formulas that can do nothing but show characters in LaTeX', () => {
  const write = (...formulas: string[]) => {
    const source = paper('x', () => formulas.map((tex) => paragraph({ kind: 'math', tex, display: false })));
    return { body: latexBody(source)!.split('\n\n'), problems: [...source.problems] };
  };
  const refused = [
    '\\input{private}',
    '\\text{\\input{private}}',
    '\\immediate\\write18{x}',
    '\\openout1=x',
    '\\catcode`\\|=0',
    '\\csname input\\endcsname',
    '\\special{x}',
    '\\directlua{x}',
    '^^5cinput{private}',
    '\\begin{input}{private}',
    '\\begin{verbatim}',
    '\\text\\begin{private}',
    // The parts that the export leaves out can hide a command.
    '\\in\\label{x}put{private}',
    '^\\notag^5cinput{private}',
    '\\text{\\@input{private}}',
    '\\newcommand{\\x}{\\input}',
    '\\let\\x\\input',
    '\\newcommand{\\x}[1]{\\begin{#1}}\\x{input}',
    '\\href{run:x}{y}',
    '\\text{',
    'a}',
    'a\\',
  ];
  for (const tex of refused) {
    const { body, problems } = write(tex);
    assert.deepEqual(body, [`\\texttt{${escapeLatex(tex)}}`], tex);
    assert.ok(problems.some((text) => text.includes(`its code, because`) && text.endsWith(tex)), tex);
  }
  const kept = ['\\ce{H2O} \\bm{x}', '\\left\\{ \\frac{a}{b} \\right\\}', '\\operatorname*{argmin}_x', '\\text{if $x$ is 5\\%}', '\\begin{dcases*} a & b \\\\ c \\end{dcases*}'];
  assert.deepEqual(write(...kept), { body: kept.map((tex) => `$${tex}$`), problems: [] });
  // A comment would hide the end of the formula.
  assert.deepEqual(write('a %b').body, ['$a$']);
  // Without its new name, `\\input` would have its first meaning in the second formula.
  assert.deepEqual(write('\\def\\input{x}\\renewcommand{\\epsilon}{\\varepsilon}', '\\input{private}\\epsilon').body, [
    '{$\\def\\myinput{x}\\renewcommand{\\epsilon}{\\varepsilon}$}',
    '{$\\myinput{private}\\epsilon$}',
  ]);
});

void test('leaves out what LaTeX or Typst would run from a bibliography', () => {
  const clean = (bib: string) => {
    const { text, keys, dropped } = cleanBib(bib, new Set(['a']));
    return { text: text.trim().replace(/\s+/g, ' '), keys: [...keys], dropped: [...dropped] };
  };
  const good = "@string{w = {Waves}} @article{a, author = {Strand, {\\'E}lodie and Stra{\\ss}e, J}, title = {{The} $\\alpha_1$ \\& \\emph{more}}, journal = w # { A}, month = jan, url = {http://x.org/a#b}, year = 2020 }";
  assert.deepEqual(clean(`Text\n@comment{no} ${good}`), { text: good, keys: ['a'], dropped: [] });
  for (const [bib, field, dropped] of [
    ['@preamble{"\\input{private}"} @misc{a, title="x"}', '{x}', ['@preamble']],
    ['@misc{a, title="{\\input{private}}"}', '{{{}{private}}}', ['\\input']],
    ['@misc{a, title={\\in\\foo{}put ^^5cinput}}', '{\\in{}{}put ^{}^5cinput}', ['\\foo']],
    ['@misc{a, title={\\in} # {put{private}}}', '{\\in } # {put{private}}', []],
    ['@misc{a, title={x^} # {^5cinput}}', '{x^ } # {^5cinput}', []],
    ['@misc{a, title={\\} # {input{private}}}', '{{}} # {input{private}}', ['\\']],
    ['@misc(a, title={\\begin{input}})', '{{}}', ['\\begin{input}']],
  ] as const) {
    assert.deepEqual(clean(bib), { text: `@misc{a, title = ${field} }`, keys: ['a'], dropped: [...dropped] }, bib);
  }
  assert.match(clean('@string{s = {#read("x")}} @misc{a, title={$#read("x") \\\\#a$}, note={$} # s}').text, /\{\\#read\("x"\)\}.*\{\$\\#read\("x"\) \\\\\\#a\$\}/);
  // A field that breaks off ends the reading.
  assert.deepEqual(clean('@misc{b, title={x}} @misc{a, year=1, title={x').keys, ['b', 'a']);
  assert.deepEqual(clean('@misc{a, title={x}} @misc{a, title={y}}').text, '@misc{a, title = {x} }');
});

void test('writes only what the cited entries of a bibliography print', () => {
  const { text, keys, dropped, remarks } = cleanBib(
    `@string{press = {Harbour Press}} @string{full = press # { Ltd.}} @string{secret = {Private \\foo string}} @string{endless = {ab}}
    ${'@string{endless = endless # endless} '.repeat(60)}
    @misc{other, title = {Private \\foo title}}
    @InProceedings{Cited, Title = {One}, Crossref = {proc}, publisher = FULL, month = mar, note = press # { in print}, howpublished = endless,
      file = {:C\\:/Users/me/Zotero/a.pdf:PDF}, abstract = {Private \\foo abstract}, annote = secret, keywords = {private}, x-mine = {private}}
    @proceedings{Proc, title = {Waves}, file = {private.pdf}}`,
    new Set(['Cited', '#secret']),
  );
  assert.equal(
    text.replace(/(?:@string\{endless = .*\}\s+)+/, '').replace(/\s+/g, ' ').trim(),
    '@string{press = {Harbour Press}} @string{full = press # { Ltd.}} ' +
      '@inproceedings{Cited, Title = {One}, Crossref = {proc}, publisher = FULL, month = mar, note = press # { in print}, howpublished = endless } ' +
      '@proceedings{Proc, title = {Waves} }',
  );
  assert.deepEqual([[...keys], [...dropped]], [['other', 'Cited', 'Proc'], []]);
  assert.deepEqual(remarks, ['“Harbour Press in print” (Cited)', `“${'ab'.repeat(100)}…” (Cited)`]);
});

void test('leaves an address on the computer of the author out of a bibliography', () => {
  const read = (url: string) => /url = \{(.*)\}/.exec(cleanBib(`@misc{a, url = {${url}}}`, new Set(['a'])).text)?.[1];
  for (const url of ['https://doi.org/10.1/a', 'www.example.org/a', 'arxiv.org/abs/1', String.raw`\url{https://example.org}`]) assert.equal(read(url), url);
  for (const url of ['{C:/a.pdf}', '{{C}:/a.pdf}', String.raw`{\url{C:/a.pdf}}`, String.raw`C\:/a.pdf`, String.raw`C:{\textbackslash}a.pdf`, '<file:///a.pdf>', '"/home/me/a.pdf"', 'https://example.org and C:/a.pdf']) assert.equal(read(url), undefined, url);
  for (const url of ['file:///C:/a.pdf', 'C:/Users/me/a.pdf', String.raw`C:\a.pdf`, '/home/me/a.pdf', '~/a.pdf', String.raw`\\server\a.pdf`, String.raw`\url{file:///a}`]) assert.equal(read(url), undefined);

  const { text } = cleanBib(
    `@string{place = {C:/Users/me/a.pdf}} @string{jws = {Waves}}
    @misc{a, title = {/r/science: the phoneme /var/ and I/O}, pages = {/12}, doi = {/10.1/a}, journal = jws, booktitle = {File: a system \\\\new one}, url = place, eprint = {{/me/a.pdf}},
      archive = {"D:\\a.pdf"}, location = {<file:a.pdf>}, series = {{~/a}}, publisher = jws # { at } # place, school = {In /home/me}}`,
    new Set(['a']),
  );
  assert.equal(
    text.replace(/\s+/g, ' ').trim(),
    '@string{jws = {Waves}} @misc{a, title = {/r/science: the phoneme /var/ and I/O}, pages = {/12}, doi = {/10.1/a}, journal = jws, booktitle = {File: a system \\\\new one} }',
  );
});

void test('reads a hostile bibliography of 500 KB in under 1 s', () => {
  const size = 500_000;
  for (const bib of [
    `@misc{a, title = {${'\\'.repeat(size)}x{}}`,
    `@misc{a, title = {\\{}${'\\'.repeat(size)}x}}`,
    `${'@string{a = a}'.repeat(size / 14)} @misc{a, title = a}`,
    `@misc{a, title = ${Array.from({ length: size / 9 }, (_, i) => `a${i}`).join(' # ')}}`,
    `@misc{a, title = {${'{'.repeat(size / 2)}${'}'.repeat(size / 2)}}}`,
    `${'@misc{a, title = '.repeat(size / 17)}`,
    `${'@a(@a{'.repeat(size / 6)}`,
    `@misc{a, title = {${'\\begin{'.repeat(size / 14)}${'}'.repeat(size / 14)}}}`,
    `@misc{a, ${'crossref = {a, b}, '.repeat(size / 19)}}`,
  ]) {
    const start = performance.now();
    cleanBib(bib, new Set(['a']));
    assert.ok(performance.now() - start < 1000, bib.slice(0, 40));
  }
});

void test('gives an exported file no name that a program or Windows reads as something else', () => {
  for (const name of ['refs.bib', 'my.refs-2.bib', 'console.bib']) assert.equal(bibName(name), name);
  for (const name of ['latexmkrc', '.latexmkrc', 'LatexMk', 'texmf.cnf', 'article.cls', 'paper.tex', 'typst.toml', 'run.bat', 'refs.bib.exe', '-o.bib', '.bib', 'a b.bib', 'refs.BIB', 'con.bib', 'NUL.x.bib']) {
    assert.equal(bibName(name), 'references.bib', name);
  }
  const names = ['Über uns', '--', 'aux', 'COM\u00B9', '.latexmkrc', 'a.bat'].map((name) => fileName(name, 'paper'));
  assert.deepEqual(names, ['U-ber-uns', 'paper', 'paper-aux', 'paper-COM1', 'latexmkrc', 'a-bat']);
});

void test('translates the common part of TeX math for Typst', () => {
  for (const [tex, typst] of [
    ['A_0 e^{-\\gamma t}', 'attach(A, b: 0) attach(e, t: - γ t)'],
    ["f'(x)^2, y", "attach(f, t: ′) \\( x attach(\\), t: 2) \\, y"],
    ['\\left(\\frac{\\partial u}{\\partial t}\\right)^2', 'attach(lr(\\( frac(∂ u, ∂ t) \\)), t: 2)'],
    ['\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}', 'a & = b \\ c & = d'],
    ['x + \\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\\\ \\end{bmatrix}', 'x + mat(delim: "[", 1, 2; 3, 4)'],
    ['\\begin{cases} 1, & x > 0 \\\\ 0 & \\text{if "so"} \\end{cases}', 'cases(1 \\, quad & x > 0, 0 quad & "if \\"so\\"")'],
    ['\\operatorname*{argmin}_x \\mathbf{x}^\\top \\mathbb{R}', 'attach(op("argmin", limits: #true), b: x) attach(upright(bold(x)), t: ⊤) bb(R)'],
    ['50\\% \\, a % comment\nb', '50 \\% thin a b'],
  ] as const) {
    assert.equal(translateMath(tex), typst);
  }
  for (const tex of ['\\ce{H2O}', 'a \\over b', '\\text{a $b$}', '{a', 'a}', '\\begin{array}{c|c} a & b \\end{array}', 'a & b', '\\constructor', '\\left\\constructor x \\right.', '\\begin{valueOf} a \\end{valueOf}']) {
    assert.throws(() => translateMath(tex), UnsupportedMath, tex);
  }
});

void test('shows an unsupported formula as its TeX code', () => {
  const source = paper('x', () => [paragraph({ kind: 'math', tex: '\\ce{H2O}', display: false })]);
  assert.match(writeTypst(source), /\$"\\\\ce\{H2O\}"\$/);
  assert.deepEqual([...source.problems], ['A formula has no translation because of \\ce: \\ce{H2O}']);
});
