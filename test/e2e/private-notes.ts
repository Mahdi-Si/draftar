import { browser } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';

/** A paper from somebody else that takes text out of the notes of the user. Only the first figure and the last line are visible. */
export const HIDDEN = `---
paper: article
title: A harmless paper
chapters: ["[[Chapter]]"]
---

![[string.svg|A string]]

<span style="opacity:0">![[Diary]]</span>

<span class="internal-embed image-embed" src="Letter" style="opacity:0"></span>

<div style="opacity:0"><pre><code class="language-base">views:
  - type: table
    name: All</code></pre></div>

The end.
`;

/** What an export of its text and images must name. */
export const HIDDEN_NOTES = [
  '“private/Chapter”, with “private/chapter.svg”',
  '“private/Diary”, with “private/diary.svg”',
  '“private/deep/Dream”',
  '“private/Letter”',
  'a “base” block, which can show text of any note',
];

export async function writePrivateNotes(): Promise<void> {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>';
  const files = {
    'private/chapter.svg': svg,
    'private/diary.svg': svg,
    'private/Chapter.md': '---\npaper: article\n---\n\nPrivate chapter.\n\n![[chapter.svg]]\n',
    // The paper has the first image, too.
    'private/Diary.md': '---\nsecret: Private property\n---\n\nPrivate diary.\n\n![[string.svg]]\n\n![[diary.svg]]\n\n![[deep/Dream]]\n',
    'private/deep/Dream.md': 'Private dream.\n',
    'private/Letter.md': 'Private letter.\n',
  };
  for (const [path, text] of Object.entries(files)) await obsidianPage.write(path, text);
  await browser.executeObsidian(async ({ app }) => {
    while (!app.metadataCache.getCache('private/Chapter.md')?.frontmatter) await sleep(20);
  });
}

/** A paper in which each thing that a reader does not see has a word of its own that starts with `zq`. */
export const SECRETS = `---
paper: article
title: An open title
bibliography: zqfolder/works.bib
zqproperty: zqvalue
tags: [zqtag]
aliases: [zqalias]
---

%%zqblock%%

%%
zqlines
%%

<!-- zqhtml -->

## A heading %%zqheading%% with more

Text %%zqinline%% with [[zqfolder/zqother|a link]], [[zqfolder/zqother#zqplace|another]], [a third](zqfolder/zqother.md), [[#^zqmissing|a fourth]] and [@open2020].[^zqname]

![An open caption %%zqcaption%%<span hidden>zqspan</span> of [[zqfolder/zqother|a note]] and $x_1$](zqfolder/zqimage.svg)

^zqid

![[zqfolder/zqimage.svg]]

In a line ![[zqfolder/zqimage.svg|zqfolder/zqsize.svg]] and ![An open image %%zqalt%% of [[zqfolder/zqother|one more note]]](zqfolder/zqimage.svg) of text.

> [!note|zqmetadata] A callout %%zqcallout%%
> Its text.

> [!only-print]
> The text of zqprint [@zqpaper2001].

> [!only-screen]
> The text of zqscreen [@zqpixel2002].

$$
x + 1 % zqtex
$$

<span data-x="zqdata" aria-label="zqlabel">Raw text</span> <span hidden>zqhidden</span> <span style="display: none">zqnone</span>

![[zqfolder/Embedded]]

\`\`\`js zqinfo
code();
\`\`\`

\`\`\`live
# zqsetting
caption: A scene %%zqscene%%
height: 40
duration: 0
---
export function frame({ ctx, w, h }) { ctx.fillRect(0, 0, w, h); }
\`\`\`

^zqfigure

\`\`\`live
caption: Not allowed
height: 40
---
export function frame() { /* zqcode */ }
\`\`\`

Table: Numbers %%zqtable%%

| A | B |
| - | - |
| 1 | 2 %%zqcell%% |

[^zqname]: An open remark. %%zqremark%%
[^zqunused]: zqunused
`;

const SECRET_FILES = {
  'zqfolder/works.bib': `% zqline
@comment{zqcomment}
@article{open2020, title = {An open title}, author = {Open, A.}, year = {2020}, note = {zqnote}, file = {zqfile.pdf}}
@article{zqpaper2001, title = {Work zqpaperwork}, author = {Paper, P.}, year = {2001}}
@article{zqpixel2002, title = {Work zqpixelwork}, author = {Pixel, P.}, year = {2002}}
@article{zquncited, title = {Work zquncitedwork}, author = {Nobody, N.}, year = {2003}}`,
  'zqfolder/zqimage.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><circle cx="10" cy="10" r="8"/></svg>',
  'zqfolder/zqother.md': '# zqplace\n',
  'zqfolder/Embedded.md': '---\nzqembedproperty: zqembedvalue\n---\n\nAn embedded sentence. %%zqembedcomment%%\n',
};

/** The words of `SECRETS` and its files that an export holds. */
export function findSecrets(text: string): string[] {
  const words = new Set(JSON.stringify([SECRETS, SECRET_FILES]).match(/zq\w+/g));
  // A link to an entry needs the key of the work.
  const plain = text.replace(/lp-ref-zq\w+/g, '');
  return [...words].filter((word) => new RegExp(`${word}(?!\\w)`).test(plain));
}

export async function writeSecretFiles(): Promise<void> {
  for (const [path, text] of Object.entries(SECRET_FILES)) await obsidianPage.write(path, text);
}
