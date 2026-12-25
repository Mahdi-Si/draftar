const SENTENCES = [
  'The string loses energy to the air at a rate that grows with its speed.',
  'We measured the amplitude at twelve points and repeated each run five times.',
  'A simple difference scheme reproduces the first office draft of the affine model.',
  'The fitted rate $\\gamma$ stays within two percent of the value from theory.',
  'This effect is **small** for thin strings, but it is *not* negligible for thick ones.',
  'When the tension rises, the wave speed $c = \\sqrt{T/\\mu}$ rises as well.',
  'Earlier work used a stiffer support, so its offset differs from ours.',
  'The residual shows no trend, which suggests that the noise is independent.',
];

/**
 * An invented paper note with at least `words` words of prose. Each section has paragraphs, a
 * labelled equation, a list, and a table. The same arguments always give the same text.
 */
export function paperNote(words: number, template = 'article'): string {
  const parts = [`---\npaper: ${template}\ntitle: Waves on many strings\nauthors: [First Author]\n---`];
  let count = 0;
  let next = 0;
  const paragraph = (sentences: number) => {
    const text = Array.from({ length: sentences }, () => SENTENCES[(next++ * 5) % SENTENCES.length]).join(' ');
    count += text.split(' ').length;
    parts.push(text);
  };
  for (let section = 1; count < words; section++) {
    parts.push(`## Experiment ${section}`);
    paragraph(7);
    paragraph(10);
    parts.push(`$$\nu_{${section}}(x,t) = e^{-\\gamma t}\\sin(kx - \\omega t)\n$$\n\n^eq-wave-${section}`);
    paragraph(8);
    parts.push(`### Setup ${section}`);
    parts.push('- A steel string\n- A fixed support\n- A slow camera');
    paragraph(9);
    parts.push('| Run | Rate | Error |\n| --- | --- | --- |\n| 1 | 0.40 | 0.02 |\n| 2 | 0.43 | 0.01 |');
  }
  return `${parts.join('\n\n')}\n`;
}

export interface NoteOptions {
  sections?: number;
  /** Changes the length of paragraphs and footnotes, and the place of each footnote call. */
  seed?: number;
}

/**
 * An invented paper note for two columns, with about one page per section: many footnotes, from one
 * line to half a column, a wide figure in every third section, lists, equations, tables, and links.
 */
export function longNote({ sections = 28, seed = 0 }: NoteOptions = {}): string {
  const parts = ['---\npaper: twocolumn\ntitle: Waves on many strings\nauthors: [First Author, Second Author]\n---'];
  const notes: string[] = [];
  let state = seed;
  /** A whole number below `limit`, the same in every run (mulberry32, public domain). */
  const random = (limit: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
  };
  const sentences = (count: number) => Array.from({ length: count }, () => SENTENCES[random(SENTENCES.length)]!);
  const paragraph = () => {
    const text = sentences(1 + random(12));
    for (let call = random(4); call > 1; call--) {
      const length = random(8) === 0 ? 20 : 1 + random(4);
      notes.push(`[^${notes.length + 1}]: ${sentences(length).join(' ')}`);
      text[random(text.length)] += `[^${notes.length}]`;
    }
    return text.join(' ');
  };
  for (let section = 1; section <= sections; section++) {
    parts.push(`## Experiment ${section}\n\n^sec-${section}`, paragraph(), paragraph());
    parts.push(`$$\nu_{${section}}(x,t) = e^{-\\gamma t}\\sin(kx - \\omega t)\n$$\n\n^eq-wave-${section}`, paragraph());
    if (section % 3 === 1) parts.push(`![[string.svg|String ${section} in motion|wide]]\n\n^fig-string-${section}`);
    parts.push(paragraph(), `### Setup ${section}`, '- A steel string\n- A fixed support\n- A slow camera', paragraph());
    if (section % 4 === 2) parts.push(`![[string.svg|String ${section} at rest|200]]`);
    parts.push(`The rate comes from [[#^eq-wave-${section}|the equation above]] and [[#^sec-1|the first experiment]].`);
    parts.push('Table: Rates of two runs', '| Run | Rate |\n| --- | --- |\n| 1 | 0.40 |\n| 2 | 0.43 |', paragraph(), paragraph());
  }
  return `${[...parts, ...notes].join('\n\n')}\n`;
}

/**
 * A note with the hard places for footnotes: one that is longer than two columns, calls right after
 * it, a footnote that calls another one, an inline footnote, two calls on one line, and a call in
 * the caption of a wide figure. It also has a folded callout.
 */
export function hardNote(): string {
  const text = (count: number) => Array.from({ length: count }, (_, i) => SENTENCES[i % SENTENCES.length]).join(' ');
  const parts = [
    '---\npaper: twocolumn\ntitle: Hard places\n---',
    `${text(20)}[^long] ${text(3)}`,
    `One more[^after] and another[^chain][^item] on a line. ${text(30)}`,
    '> [!proof]- Folded\n> The folded text.',
    '![[string.svg|A wide string with a remark[^wide]|wide]]',
    `${text(12)}^[An inline remark with $x^2$.] ${text(20)}`,
    `- A list item[^item]\n- ${text(4)}[^chain]`,
    `${text(40)}[^last]`,
    `[^long]: ${text(120)}`,
    '[^after]: After the long one.',
    '[^chain]: This remark has its own remark.[^deep]',
    '[^deep]: The remark of a remark.',
    '[^wide]: The string is wide.',
    '[^item]: A remark in a list.\n\n    Its second paragraph.',
    `[^last]: ${text(8)}`,
  ];
  return `${parts.join('\n\n')}\n`;
}

/** A note with text that is hard to break into lines: other scripts, addresses, formulas, code, forced breaks and nested lists. */
export function linesNote(): string {
  const text = (from: number, count: number) => Array.from({ length: count }, (_, i) => SENTENCES[(from + i) % SENTENCES.length]).join(' ');
  const parts = [
    '---\npaper: twocolumn\ntitle: Hard lines\n---',
    '## First',
    `${text(0, 9)} **${text(1, 2).replaceAll('*', '')}** [${text(2, 2)}](https://example.com/a) ${text(3, 3)}`,
    '#### A long name of an investigation that stands in the first line of its paragraph',
    text(4, 6),
    'ریسمان انرژی خود را به هوا می\u200cدهد و دامنه آن با گذشت زمان کمتر می\u200cشود. نوسان ریسمان نازک characteristically زودتر از ریسمان ضخیم پایان می\u200cیابد و این نتیجه با نظریه سازگار است.',
    '弦は空気にエネルギーを失い、その割合は速さとともに大きくなる。私たちは十二の点で振幅を測り、それぞれの実験を五回くり返した。細い弦ではこの効果は小さい。',
    `${text(5, 2)} See https://example.com/a/very/long/address/that/no/line/can/hold/without/a/break/at/one/of/its/parts.html for all of it. ${text(1, 2)}`,
    `${text(6, 1)}<br>${text(7, 4)} A string\u2014like a rod\u2014has well-known, frequency-dependent and temperature-dependent losses of 10\u00a0Hz.`,
    `The sum $a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 = b_1 + b_2 + b_3 + b_4$ is long. ${text(0, 2)} The code \`string.measure(12)\` runs. ${text(2, 2)}`,
    `- ${text(3, 3)}\n  - ${text(4, 3)}\n  - Short.\n- ${text(5, 2)}\n\n  ${text(6, 3)}`,
    `> ${text(1, 4)}`,
    `${text(0, 1)} <span style="letter-spacing: 0.5px">${text(3, 2)}</span> <span style="font-variant: small-caps">${text(2, 2)}</span>`,
  ];
  return `${parts.join('\n\n')}\n`;
}

/** A picture as wide as the text and two thirds as high. */
export const PHOTO = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#abc"/><circle cx="800" cy="500" r="300" fill="#567"/></svg>';

/** A paper of about one page, with two figures, a table and references. */
export function shortNote(paper: string): string {
  return `---
paper: ${paper}
title: Cooling of small water drops in slow air
authors: [Ana Keller, José Núñez, Li Wei]
bibliography: refs.bib
---
> [!abstract]
> Small drops of water cool when they fall through slow air. We measure the temperature of single drops and compare it with a simple exponential law. The law agrees with the measurement within 3 percent for drops that are smaller than 2 mm.

## Introduction

A drop of water loses heat when it falls through dry air. Maxwell gave the first theory of this problem. We test how well one simple law describes the temperature of a small drop.

The temperature of the drop follows

$$
T(t) = T_a + (T_0 - T_a) e^{-t/\\tau}
$$

^eq-cooling

where $T_0$ is the first temperature, $T_a$ is the temperature of the air, and $\\tau$ is the time constant. The slope of [[#^eq-cooling]] gives the time constant.

## Experiment

We hold a drop in an air stream and measure its temperature with an infrared camera. The picture below shows three drops.

![[photo.svg|Three drops of water in the air stream. The largest drop has a diameter of 2 mm.]]

^fig-drops

[[#^fig-drops]] shows the drops, and [[#^tbl-times]] gives the results.

Table: Time constants of three drops.

| Diameter (mm) | Time constant (s) | Error (%) |
| --- | --- | --- |
| 0.5 | 1.2 | 1.8 |
| 1.0 | 3.9 | 2.1 |
| 2.0 | 11.4 | 2.9 |

^tbl-times

> [!theorem] Monotone cooling
> If $T_0 > T_a$, then the temperature of the drop falls at all times.

^thm-cooling

Maxwell solved the problem of a drop at rest [@strand2021], and others measured moving drops [@lee2020].

The next figure shows the model of [[#^eq-cooling]], and [[#^thm-cooling]] gives its sign.

\`\`\`live
caption: A damped wave. The decay rate is $\\gamma = 0.4$ per second.
height: 220
---
return { draw() {} };
\`\`\`

^fig-wave
`;
}

/** The code of the live figure in `everyNote`. */
export const EVERY_SCENE = 'export function frame({ ctx, w, h }) {\n  ctx.strokeRect(10, 10, w - 20, h - 20);\n}';

/** A paper of two notes with every kind of block. Paragraphs and a table go on in the next column or on the next page. */
export function everyNote(paper: string): { paper: string; parts: Record<string, string> } {
  const text = (count: number) => Array.from({ length: count }, (_, i) => SENTENCES[(i * 3) % SENTENCES.length]).join(' ');
  const part = (...blocks: string[]) => `---\npaper: ${paper}\n---\n\n${blocks.join('\n\n')}\n`;
  return {
    paper: `---
paper: ${paper}
title: "Every block: a test"
authors: [First Author, Second Author]
keywords: [strings, waves]
bibliography: refs.bib
chapters:
  - "[[Every theorem]]"
  - "[[Every float]]"
---

> [!abstract]
> We show each kind of block once.

This paper has two parts [@strand2021; @lee2020].[^dry]

[^dry]: The air is dry (as in [@strand2021]).
`,
    parts: {
      'Every theorem': part(
        '# Theorems ^sec-theorems',
        'The rate is in [[#^eq-rate]], and [[#^thm-decay]] uses it. The proof is on page [[#^prf-decay|page]].',
        '$$\nu(t) = e^{-\\gamma t}\n$$\n\n^eq-rate',
        '> [!theorem] Decay\n> Every string comes to rest.\n\n^thm-decay',
        '> [!proof] Of the decay\n> The rate is positive.\n\n^prf-decay',
        `> [!theorem]\n> ${text(6)}`,
        '> [!proof]\n> It follows at once.',
        '> [!lemma] Slow air\n> The rate is positive:\n>\n> $$\n> \\gamma > 0\n> $$\n> ^eq-positive',
        '> [!lemma]\n> A lemma without a name.',
        '> [!definition] Rest\n> A string at rest has no speed.',
        '> [!note] A remark\n> A callout that is no theorem.',
        `${text(30)}[^slow]`,
        '[^slow]: The air is slow.',
      ),
      'Every float': part(
        '## Floats',
        'We see [[#^fig-string]], [[#^fig-live]] and [[#^tbl-runs]].',
        '![[string.svg|A string (at rest)]]\n\n^fig-string',
        `\`\`\`live\ncaption: "A scene: one line."\nheight: 60\n---\n${EVERY_SCENE}\n\`\`\`\n\n^fig-live`,
        `Table: Runs of one string\n\n| Run | Rate |\n| --- | --- |\n${Array.from({ length: 70 }, (_, i) => `| ${i + 1} | 0.${40 + i} |`).join('\n')}\n\n^tbl-runs`,
        text(40),
        '> A quote of one line.',
        '```js\nconst rate = (a, b) => a.b;\n```',
      ),
    },
  };
}

/** A note with the places where the IEEE class has rules of its own. */
export function conferenceNote(): string {
  const text = (count: number) => Array.from({ length: count }, (_, i) => SENTENCES[(i * 3) % SENTENCES.length]).join(' ');
  const parts = [
    '---\npaper: twocolumn\ntitle: Strings at a conference\nauthors: [First Author]\nkeywords: [strings, waves]\n---',
    '> [!abstract]\n> We time a string.',
    '## Method',
    '### Runs',
    '#### Slow runs',
    `The first run has a steel string. ${text(8)}`,
    '$$\na = b + c\n$$\n\n^eq-sum',
    `where $a$ is the sum. ${text(3)}`,
    '$$\na = b\n$$',
    'The next paragraph is a new one.',
    '> [!note] Remark\n> It holds.\n>\n> $$\n> c = d\n> $$\n> ^eq-boxed',
    ...Array.from({ length: 40 }, (_, i) => `It takes some ${'long '.repeat(i % 13)}time ($a = b$) to say.`),
    Array.from({ length: 12 }, (_, i) => `${i + 1}. Item ${i + 1}. ${text(6)}`).join('\n'),
    'Table: Runs with long names',
    '| Name of the run | Length of the string | Rate | Remark |\n| --- | --- | --- | --- |\n| A slow run | 120 centimetres | 0.4 | Thin steel string, wound |\n| A fast run | 80 centimetres | 0.6 | Thick nylon string |',
    '^tbl-runs',
    text(6),
  ];
  return `${parts.join('\n\n')}\n`;
}

/** A picture that is higher than a column together with its caption. */
export const TALL_PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="1600"><path d="M10 10 190 800 10 1590" fill="none" stroke="#333" stroke-width="6"/></svg>\n';

/**
 * A note with many floats: ten figures in a row, wide figures and tables between them, a table that is
 * longer than a page with text after it and another one without, a picture that is too high, and links to the pages of floats. `tall.svg` must exist.
 */
export function floatNote(): string {
  const text = (count: number) => Array.from({ length: count }, (_, i) => SENTENCES[(i * 3) % SENTENCES.length]).join(' ');
  const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  const table = (id: string, rows: number) =>
    [
      `Table: Rates of ${rows} runs`,
      '',
      row(['Run', 'Rate', 'Remark']),
      row(['---', '---', '---']),
      ...Array.from({ length: rows }, (_, i) => row([`${id}-${i + 1}`, (0.4 + i / 100).toFixed(2), i % 7 === 3 ? 'A run with a thin string and a slow camera' : 'None'])),
      '',
      `^tbl-${id}`,
    ].join('\n');
  const figure = (id: string, layout = '') => `![[string.svg|Picture ${id} of the string${layout}]]\n\n^fig-${id}`;
  const parts = [
    '---\npaper: twocolumn\ntitle: Many floats\nauthors: [First Author]\n---',
    '## First part\n\n^sec-first',
    `${text(8)} The last picture is on page [[#^fig-last|page]], and the long table starts on page [[#^tbl-long|page]].`,
    ...Array.from({ length: 10 }, (_, i) => figure(`row-${i + 1}`, i === 6 ? '|wide' : i % 4 === 2 ? '|320' : '')),
    text(30),
    '## Second part',
    text(20),
    table('short', 6),
    figure('wide-1', '|wide'),
    figure('after'),
    `${text(12)} The first part is on page [[#^sec-first|page]].`,
    `![[tall.svg|A very high picture. ${text(24)}|400]]\n\n^fig-tall`,
    text(25),
    '## Third part',
    text(10),
    table('long', 150),
    ...Array.from({ length: 6 }, () => text(40)),
    figure('last'),
    table('end', 4),
    table('appendix', 80),
    text(3),
  ];
  return `${parts.join('\n\n')}\n`;
}

/**
 * A note with equations that fit in a column, that need to shrink, and that are too wide, with and
 * without a number, and a table with too many columns. The last page is short and has footnotes.
 */
export function wideNote(words = 60): string {
  const text = (count: number) => Array.from({ length: count }, (_, i) => SENTENCES[(i * 3) % SENTENCES.length]).join(' ');
  const sum = (terms: number) => `y = ${Array.from({ length: terms }, (_, i) => `a_{${i + 1}} x^{${i + 1}}`).join(' + ')}`;
  const equation = (math: string, id?: string) => `$$\n${math}\n$$${id ? `\n\n^eq-${id}` : ''}`;
  const row = (cell: (i: number) => string) => `| ${Array.from({ length: 14 }, (_, i) => cell(i)).join(' | ')} |`;
  const parts = [
    '---\npaper: twocolumn\ntitle: Wide equations\nauthors: [First Author]\n---',
    '## Equations',
    ...[2, 5, 6, 7, 8, 9, 12].flatMap((terms) => [text(3), equation(sum(terms), `sum-${terms}`)]),
    text(4),
    equation(`\\begin{aligned} ${sum(3).replace('=', '&=')} \\\\ &= ${sum(4).slice(4)} \\\\ &\\leq 1 \\end{aligned}`, 'lines'),
    ...[3, 7, 12].flatMap((terms) => [text(2), equation(sum(terms))]),
    `Table: Too many columns\n\n${row((i) => `Rate${i}`)}\n${row(() => '---')}\n${row((i) => `0.${i}`)}`,
    '## Text',
    ...Array.from({ length: Math.ceil(words / 10) }, (_, i) => `${text(8)}${i === 3 ? '[^first]' : ''}`),
    `The end.[^last]`,
    `[^first]: ${text(2)}`,
    `[^last]: ${text(5)}`,
  ];
  return `${parts.join('\n\n')}\n`;
}

/** Changes a random part of a note. The parts are blocks, with an empty line between them. */
export function editNote(text: string, random: (count: number) => number): string {
  const parts = text.trimEnd().split('\n\n');
  const isText = (part: string) => /^[A-Z]/.test(part) && !part.startsWith('Table:');
  const at = 1 + random(parts.length - 1);
  const place = Math.max(parts.findIndex((part, i) => i >= at && isText(part)), 1);
  const words = 'New words change the lines of this characteristically short addition.';
  const edits = [
    () => (parts[place] += ' More.'),
    () => (parts[place] = `${words} ${parts[place]}`),
    () => (parts[place] = parts[place]!.slice(0, parts[place]!.indexOf('.') + 1)),
    () => parts.splice(place, 1),
    () => parts.splice(place, 0, words),
    () => parts.splice(place, 0, '## A new section', words),
    () => parts.splice(place, 0, `$$\nx = ${random(100)}\n$$`),
    () => (parts[place] += `[^new-${random(3)}] End.`),
    () => (parts[at] = parts[at]!.replace(/(\. )/, `. ${words} `)),
    () => (parts[place] = parts[place]!.replace(/\. /, '.\n')),
    () => parts.splice(place, 0, '![[string.svg|Another string]]\n\n^fig-another'),
  ];
  edits[random(edits.length)]!();
  return `${parts.join('\n\n')}\n`;
}
