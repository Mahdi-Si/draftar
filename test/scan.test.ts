import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blockName, captionLabel, referenceText, sectionNumber, type NumberStyle } from '../src/index/format.ts';
import { joinIndexes, rescanLine, scanPaper, type Block } from '../src/index/scan.ts';

const fence = '```';

/** One line per block: kind, number, lines, ID, then the text that a reader sees. */
function describe({ kind, callout, number, counters, start, end, id, title, caption, wide, duplicate }: Block): string {
  const count = counters?.join('.') ?? number;
  return [
    callout ?? kind,
    count !== undefined && `#${count}`,
    start === end ? start : `${start}-${end}`,
    id && `^${id}`,
    title && `"${title}"`,
    caption && `"${caption}"`,
    wide && 'wide',
    duplicate && 'duplicate',
  ]
    .filter((part) => part !== undefined && part !== false && part !== '')
    .join(' ');
}

const blocks = (text: string) => scanPaper(text).blocks.map(describe);
/** Only the blocks that carry a number. */
const numbered = (text: string) =>
  scanPaper(text)
    .blocks.filter(({ number, counters }) => number ?? counters)
    .map(describe);

void test('numbers one block of each kind', () => {
  const index = scanPaper(readFileSync(new URL('vault/labels.md', import.meta.url), 'utf8'));
  assert.equal(index.frontmatterEnd, 3);
  assert.deepEqual(index.blocks.map(describe), [
    'heading #1 5 ^sec-sources "Sources"',
    'paragraph 7 ^p-text',
    'equation #1 9-11 ^eq-gap',
    'equation #2 15-17 ^eq-tight',
    'equation #3 20 ^eq-inline',
    'figure #1 22-29 ^fig-live "A damped wave" wide',
    'figure #2 33 ^fig-image "A string at rest" wide',
    'figure #3 37 ^fig-same-line "A string in motion" wide',
    'figure 39',
    'figure #4 41 "Caption with a size" wide',
    'figure #5 43 "A Markdown image" wide',
    'caption 45',
    'table #1 47-50 ^tbl-rates "Decay rates of three strings"',
    'theorem #1 54-60 ^thm-decay "Decay"',
    'equation #4 57-59 ^eq-inside',
    'lemma #2 64-65 ^lem-inside',
    'proof 67-68 "Folded proof"',
    'paragraph 70',
    'footnote #1 72 "1"',
  ]);
  assert.equal(index.labels.get('eq-inside')?.idLine, 60);
});

const CASES: Record<string, [text: string, expected: string[]]> = {
  'counts sections from the shallowest numbered level': [
    '# Paper title ^nonum-title\n\n## One\n### A ###\n#### Deep\n### B\n\nTwo\n---\n\n### C\n\n## Thanks\n\n^nonum\n\n## Three',
    [
      'heading #1 2 "One"',
      'heading #1.1 3 "A"',
      'heading #1.1.1 4 "Deep"',
      'heading #1.2 5 "B"',
      'heading #2 7-8 "Two"',
      'heading #2.1 10 "C"',
      'heading #3 16 "Three"',
    ],
  ],
  'counts a skipped level as zero': ['# One\n### Deep', ['heading #1 0 "One"', 'heading #1.0.1 1 "Deep"']],
  'numbers equations inside callouts, lists, and paragraphs': [
    [
      '> [!theorem]+ Outer $x$ ^thm-a',
      '> Text',
      '> > [!Proof]',
      '> > $$',
      '> > x',
      '> > $$',
      '> > ^eq-deep',
      '',
      '1. item',
      '',
      '   $$ y $$',
      '   ^eq-item',
      '   - > [!remark]',
      '     > text',
      '',
      '     ^rem-a',
      '',
      'Where',
      '$$ z $$',
      '^eq-text',
      '',
      '$$ no label $$',
    ].join('\n'),
    [
      'theorem #1 0-6 ^thm-a "Outer $x$"',
      'equation #1 3-5 ^eq-deep',
      'equation #2 10 ^eq-item',
      'remark #2 12-13 ^rem-a',
      'equation #3 18 ^eq-text',
    ],
  ],
  'gives the ID of a callout as Obsidian does': [
    '> [!lemma]\n> one ^p-a\n>\n> two ^p-b\n\n> [!lemma] L\n> $$\n> x\n> $$\n^lem-a\n\n> [!lemma]No space\n\n>[!lemma]\n> text',
    ['lemma #1 0-3 ^p-b', 'lemma #2 5-8 ^lem-a "L"', 'lemma #3 13-14'],
  ],
  'ignores labels in code, comments, and HTML': [
    [
      '~~~~md',
      '~~~',
      '$$ x $$ ^eq-a',
      '## No',
      '~~~~',
      '',
      '    $$ x $$ ^eq-b',
      '',
      '%%',
      '$$ x $$ ^eq-c',
      '',
      '## No',
      '%%',
      '',
      '<!-- ',
      '$$ x $$ ^eq-d',
      '',
      '## No -->',
      '',
      '<div>',
      '$$ x $$ ^eq-e',
      '</div>',
      '',
      '$$',
      '## No',
      '',
      fence,
      '$$',
      '',
      '$$ x $$ ^eq-f',
    ].join('\n'),
    ['equation #1 29 ^eq-f'],
  ],
  'stops at an unclosed fence': [`$$ x $$ ^eq-a\n\n${fence}live\ncaption: Open\n\n$$ x $$ ^eq-b`, [
    'equation #1 0 ^eq-a',
    'figure #1 2-5 "Open"',
  ]],
  'marks the second use of an ID': [
    '$$ x $$ ^eq-a\n\n$$ y $$ ^EQ-A',
    ['equation #1 0 ^eq-a', 'equation #2 2 ^EQ-A duplicate'],
  ],
  'reads Windows line endings and a missing final newline': [
    '---\r\npaper: article\r\n---\r\n## One\r\n\r\n$$\r\nx\r\n$$\r\n\r\n^eq-a',
    ['heading #1 3 "One"', 'equation #1 5-7 ^eq-a'],
  ],
  'reads the caption of a live block as YAML text': [
    [
      `${fence}live`,
      'height: 220',
      "caption: 'It''s a wave'",
      '---',
      'caption: not this',
      fence,
      '',
      `${fence}live`,
      'caption: >',
      '  A long',
      '  caption',
      'span: 2',
      '---',
      fence,
      '',
      `${fence}live`,
      '---',
      fence,
    ].join('\n'),
    ['figure #1 0-5 "It\'s a wave"', 'figure #2 7-13 "A long caption" wide'],
  ],
  'reads an image only when it is alone': [
    [
      '![[a.png|Norm $|x|$ of it|wide|300]]',
      '![[a.png|300x200]]\n^fig-a',
      '![[a.png|One]] ![[b.png|Two]]',
      'Text ![[a.png|Caption]]',
      '![[note|Caption]]',
      '![Alt [@k]](<my file.png> "title")',
      '![Alt](note.md)',
    ].join('\n\n'),
    ['figure #1 0 "Norm $|x|$ of it" wide', 'figure #2 2 ^fig-a', 'figure #3 11 "Alt [@k]"'],
  ],
  'reads a caption only above its table': [
    'Table: One\nof two\n\na | b\n--|--\n1 | 2\n\n| c |\n| - |\n\nTable: tight\n| d |\n| - |\n\nText\n\n| e |\n| - |\n^tbl-e',
    ['table #1 3-5 "One of two"', 'table #2 16-17 ^tbl-e'],
  ],
};

for (const [name, [text, expected]] of Object.entries(CASES)) {
  void test(name, () => assert.deepEqual(numbered(text), expected));
}

void test('keeps prose that only looks like a label', () => {
  assert.deepEqual(blocks('It grows as x^2\n\nescaped \\^p-a\n\nmid ^p-b\nline\n\n`code ^p-c`'), [
    'paragraph 0',
    'paragraph 2',
    'paragraph 4-5',
    'paragraph 7',
  ]);
});

void test('reads the rest of a note after a line with thousands of nested marks', () => {
  for (const marks of ['>', '> ', '- ', '1. ', '> - ', '[^a]: ']) {
    assert.deepEqual(numbered(`${marks.repeat(20_000)}x\n\n# Title`), ['heading #1 2 "Title"'], marks);
  }
  const nested = (depth: number) => numbered(`${'> '.repeat(depth)}$$x$$ ^eq-deep`).length;
  assert.deepEqual([nested(100), nested(101)], [1, 0]);
});

void test('finds references, citations, and footnotes with their positions', () => {
  const text = [
    'See [[#^fig-a]] and [[other note#^thm-b|the theorem]], `[[#^no]]`, $[@no]$, \\[[#^no]], %% [@no] %% ![[#^no]].',
    '> [!note] By [@a; @b:2024/x]',
    '> - item [@c][^two] costs $5 and [[#^eq-a]] is $6 [@no](url)',
    '',
    '| [[#^tbl-a\\|T]] | [[Plain]] |',
    '| - | - |',
    '',
    'Split `code',
    '[@no]` and[^one] then^[inline [@d]] and[^missing] and[^two]',
    '',
    `${fence}live`,
    'caption: From [@e]',
    '---',
    'const x = "[@no]";',
    fence,
    '',
    '![[a.png|Adapted from [@f] |wide]]',
    '',
    '[^one]: First [@g]',
    '    continued',
    '',
    '    $$ x $$ ^eq-note',
    '[^two]: Second',
    '[^unused]: Third',
  ].join('\n');
  const { references, citations, footnoteCalls, blocks: found } = scanPaper(text);
  const lines = text.split('\n');
  const at = ({ line, start, end }: { line: number; start: number; end: number }) => `${line}: ${lines[line]!.slice(start, end)}`;

  assert.deepEqual(references.map(at), [
    '0: [[#^fig-a]]',
    '0: [[other note#^thm-b|the theorem]]',
    '2: [[#^eq-a]]',
    '4: [[#^tbl-a\\|T]]',
  ]);
  assert.deepEqual(
    references.map(({ path, id, alias }) => [path, id, alias]),
    [
      ['', 'fig-a', undefined],
      ['other note', 'thm-b', 'the theorem'],
      ['', 'eq-a', undefined],
      ['', 'tbl-a', 'T'],
    ],
  );
  assert.deepEqual(
    citations.map((citation) => [at(citation), ...citation.keys]),
    [
      ['1: [@a; @b:2024/x]', 'a', 'b:2024/x'],
      ['2: [@c]', 'c'],
      ['8: [@d]', 'd'],
      ['11: [@e]', 'e'],
      ['16: [@f]', 'f'],
      ['18: [@g]', 'g'],
    ],
  );
  assert.deepEqual(
    footnoteCalls.map((call) => [at(call), call.number]),
    [
      ['2: [^two]', 1],
      ['8: [^one]', 2],
      ['8: ^[inline [@d]]', 3],
      ['8: [^two]', 1],
    ],
  );
  assert.deepEqual(found.filter(({ kind }) => kind === 'footnote').map(describe), [
    'footnote #2 18-21 "one"',
    'footnote #1 22 "two"',
    'footnote 23 "unused"',
  ]);
});

/** About 10,000 words, with the mix of blocks that a paper has. */
function longNote(): string {
  const sentence = 'The wave in [[#^fig-1]] loses energy $E_0 e^{-t}$ to the air at a steady rate [@smith2024; @lee2020], and so on. ';
  const parts = ['---\npaper: article\n---'];
  for (let n = 1; n <= 60; n++) {
    parts.push(
      `## Section ${n}`,
      sentence.repeat(4).trim(),
      `$$\nx_{${n}} = y\n$$`,
      `^eq-${n}`,
      sentence.repeat(3).trim(),
      `> [!lemma] Bound ${n}\n> ${sentence.trim()}`,
      `![[plot-${n}.png|Plot ${n}]]`,
      `^fig-${n}`,
      `Table: Values ${n}\n\n| a | b |\n| - | - |\n| 1 | 2 |`,
    );
  }
  return parts.join('\n\n');
}

void test('formats the numbers for each template', () => {
  const article: NumberStyle = { sections: 'arabic', captions: 'full' };
  const twocolumn: NumberStyle = { sections: 'roman', captions: 'ieee' };
  const counters = [[4], [2, 2], [9, 1, 3], [14, 1, 1, 2]];
  assert.deepEqual(counters.map((each) => sectionNumber(each, article)), ['4', '2.2', '9.1.3', '14.1.1.2']);
  assert.deepEqual(counters.map((each) => sectionNumber(each, twocolumn)), ['IV.', 'B.', '3)', 'b)']);

  const text = '## A ^sec-a\n### B ^sec-b\n#### C ^sec-c\n$$\nx\n$$\n^eq-x\n\n> [!lemma]\n> y\n\n^lem-y\n\nText ^p-text';
  const { labels } = scanPaper(text);
  const texts = (style: NumberStyle) => ['sec-a', 'sec-b', 'sec-c', 'eq-x', 'lem-y', 'p-text'].map((id) => referenceText(labels.get(id)!, style));
  assert.deepEqual(texts(article), ['Section 1', 'Section 1.1', 'Section 1.1.1', 'Eq. (1)', 'Lemma 1', null]);
  assert.deepEqual(texts(twocolumn), ['Section I', 'Section I-A', 'Section I-A1', 'Eq. (1)', 'Lemma 1', null]);
  assert.equal(blockName(labels.get('lem-y')!, twocolumn), 'Lemma 1');

  const captions = scanPaper('![[a.png|A]]\n\n| a |\n| - |\n| 1 |\n\n^tbl-a\n').blocks.filter(({ number }) => number);
  assert.deepEqual(captions.map((block) => [blockName(block, article), captionLabel(block, article)]), [['Figure 1', 'Figure 1.'], ['Table 1', 'Table 1.']]);
  assert.deepEqual(captions.map((block) => [blockName(block, twocolumn), captionLabel(block, twocolumn)]), [['Fig. 1', 'Fig. 1.'], ['Table I', 'TABLE I']]);
});

void test('changes only the hash of the edited paragraph', () => {
  const before = longNote();
  const after = before.replace('## Section 7\n\nThe wave', '## Section 7\n\nThe long wave');
  const old = scanPaper(before).blocks;
  const changed = scanPaper(after).blocks.filter(({ hash }, n) => hash !== old[n]!.hash);
  assert.deepEqual(changed.map(({ kind }) => kind), ['paragraph']);

  // A new line above moves every block and renumbers the equations, and still changes no hash.
  const moved = scanPaper(before.replace('## Section 1\n', '## Section 1\n\n$$ x $$ ^eq-new\n')).blocks;
  assert.deepEqual(moved.filter(({ id }) => id !== 'eq-new').map(({ hash }) => hash), old.map(({ hash }) => hash));
});

void test('runs the numbers of several notes on, with one scale of headings', () => {
  const notes = [
    '$$\nx\n$$\n^eq-a\n\nText^[Inline.] and[^n].\n\n[^n]: Note.',
    '## Two\n\n### Low\n\n$$\nx\n$$\n^eq-a\n\n> [!lemma]\n> Text.\n\nSee[^n].\n\n[^n]: Note.',
    '### Under two\n\n# One\n\n## Two\n\n> [!theorem]\n> Text. ^thm-b\n\n![[a.png|Caption]]',
    'Only text.',
  ].map(scanPaper);
  const before = JSON.stringify(notes);
  const joined = joinIndexes(notes);
  assert.deepEqual(joined.map(({ blocks }) => blocks.filter(({ number, counters }) => number ?? counters).map(({ kind, number, counters }) => `${kind} ${counters?.join('.') ?? number}`)), [
    ['equation 1', 'footnote 2'],
    ['heading 0.1', 'heading 0.1.1', 'equation 2', 'theorem 1', 'footnote 3'],
    ['heading 0.1.2', 'heading 1', 'heading 1.1', 'theorem 2', 'figure 1'],
    [],
  ]);
  assert.deepEqual(joined.map(({ footnoteCalls }) => footnoteCalls.map(({ number }) => number)), [[1, 2], [3], [], []]);
  assert.deepEqual(joined.map(({ top }) => top), [1, 1, 1, 1]);
  // The same notes are in other books and other views, so their own numbers must stay.
  assert.equal(JSON.stringify(notes), before);
  assert.ok(joined.every(({ blocks, labels }) => [...labels.values()].every((block) => blocks.includes(block))));
});

void test('follows a change inside a paragraph like a full scan', () => {
  const note = `${readFileSync('test/vault/paper.md', 'utf8')}
A plain paragraph with $x$, \`code\` and *marks*.

- An item

Cited [@lee2020; @strand2021] in [[#^eq-late|the text]], see [[#^eq-late]].[^a]^[Inline [@guild].]

^p-links

| a | b |
| - | - |
| 1 | 2 |
Below a table, with [[#^p-links]].

  Indented a little below a list, [@lee2020].

## Below a heading
Text without a blank line above.

Table text

| a |
| - |
| 1 |

$$
x
$$
^eq-late

An ID in the line ^p-line

[^a]: The remark [@guild].
`;
  let state = 1;
  const random = (limit: number) => (state = (state * 48271) % 2147483647) % limit;
  const pieces = [...'aT:[]@$^#|`-%*\\!<>=;~1. \t', '[[#^p-links]]', '[@guild]', '[^a]', '$$', '%%', '^eq-x', '> ', '# ', ''];
  let followed = 0;
  for (let round = 0; round < 400; round++) {
    const lines = note.split('\n');
    let index = scanPaper(note);
    // The changes add up, because a wrong place in an index would also be the start of the next one.
    for (let edit = 0; edit < 10; edit++) {
      const paragraphs = index.blocks.filter(({ kind }) => kind === 'paragraph');
      const anywhere = index.frontmatterEnd + 1 + random(lines.length - index.frontmatterEnd - 1);
      const n = random(4) === 0 ? anywhere : (paragraphs[random(paragraphs.length)]?.start ?? anywhere);
      const text = lines[n]!;
      const at = random(4) === 0 ? 0 : random(text.length + 1);
      lines[n] = text.slice(0, at) + pieces[random(pieces.length)]! + text.slice(at + random(2) * random(12));
      const full = scanPaper(lines.join('\n'));
      const next = rescanLine(index, n, lines[n], lines[n - 1] ?? '', lines[n + 1] ?? '');
      if (next) {
        followed++;
        assert.deepEqual(next, full, `Line ${n} became ${JSON.stringify(lines[n])}`);
        for (const block of next.labels.values()) assert.ok(next.blocks.includes(block));
      }
      index = next ?? full;
    }
  }
  assert.ok(followed > 500, `Only ${followed} changes`);

  const typed = '\n\nThe wave [@a] is late.\n\n';
  const next = rescanLine(scanPaper(typed), 2, 'The long wave [@a] is late.', '', '');
  assert.deepEqual(next?.citations, [{ line: 2, start: 14, end: 18, keys: ['a'] }]);
});

void test('follows a change in one part of a paper with several notes', () => {
  const first = '## One\n\n$$\nx\n$$\n^eq-a\n\nText^[Inline.] [@lee].';
  const part = (text: string) => `## Two\n\n$$\ny\n$$\n^eq-b\n\n${text}\n\n[^n]: Note.`;
  const join = (text: string) => joinIndexes([scanPaper(first), scanPaper(part(text))])[1]!;
  const typed = 'A longer remark[^n] on [[#^eq-b]] [@guild].';
  assert.deepEqual(rescanLine(join('A remark[^n] on [[#^eq-b]] [@guild].'), 7, typed, '', ''), join(typed));
});

void test('reads a hostile line of 80 KB in under 2 s', () => {
  for (const line of ['[['.repeat(40_000), '[^'.repeat(40_000), `![[a.png${'|wide'.repeat(40_000)}]]`]) {
    const start = performance.now();
    const { blocks } = scanPaper(line);
    assert.ok(performance.now() - start < 2000, line.slice(0, 20));
    assert.equal(blocks[0]!.wide ?? false, line.startsWith('!'));
  }
});

void test('scans a 10,000-word note in under 3 ms', (t) => {
  const note = longNote();
  const words = note.split(/\s+/).length;
  assert.ok(words >= 10_000, `The note has only ${words} words`);
  const time = () => {
    const start = performance.now();
    scanPaper(note);
    return performance.now() - start;
  };
  const first = time();
  // The editor scans after every change, so the compiled speed is the one that counts.
  for (let n = 0; n < 300; n++) time();
  const times = Array.from({ length: 101 }, time).sort((a, b) => a - b);
  const median = times[50]!;
  t.diagnostic(`${words} words: first ${first.toFixed(2)} ms, median ${median.toFixed(2)} ms, p95 ${times[95]!.toFixed(2)} ms`);
  assert.ok(median < 3, `The median was ${median.toFixed(2)} ms`);
});

void test('reads a table below a label that has no block', () => {
  const { blocks } = scanPaper('^tbl-old\n\n| a |\n| - |');
  assert.deepEqual(blocks.map(({ kind, id }) => [kind, id]), [['paragraph', 'tbl-old'], ['table', undefined]]);
});
