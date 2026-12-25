import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { writePrivateNotes, HIDDEN } from './private-notes.ts';
import { scanPaper } from '../../src/index/scan.ts';
import type DraftarPlugin from '../../src/main';

/** Every kind of block, with characters that have a meaning in LaTeX and in Typst. */
const rich = (template: string) => `---
paper: ${template}
title: "Rates & signs: 50% of $5 #1_a"
authors: [Ann O'Neil, B. Smith & Sons]
keywords: [waves, 5% rate]
bibliography: ${template}.bib
${template === 'twocolumn' ? '' : 'citations: author-year\n'}---

> [!abstract]
> We measure 50% of $x_1$, as [@strand2021] says.

## Text & signs ^sec-text

Signs: 50% & 3\\_a #1 {b} ~c^d \\$5 \`a_b\\{%}  -- x\` "q" -- \\<g> \\[n\\] \\*s\\* @k // é … α ≤ ½ x₂. **Bold _both_** ~~gone [@guild]~~ H<sub>2</sub>O[^n], again[^n] and inline^[Its text cites [@lee2020; @guild].]. See [[#Results]], [[#^sec-deep|the *deep* part]], [[#^sec-deep]], [[#^eq-in]], [[#^par|that text]] on page [[#^par|page]], [a link](https://example.org/a%20b?x=1&y=2#t_1) and https://example.org/~x_y.
Second line with $\\alpha|b|$.

### Deep ^sec-deep

Text in a paragraph $$a = b$$ goes on, and a number follows:
$$ c = d $$
^eq-in

$$
\\begin{align}
f'(x)^2 &= \\left( \\frac{1}{2} \\right)^{n} \\\\

&\\le \\sum_{i=1}^{n} \\mathbf{x}_i
\\end{align}
$$

^eq-align

where the text goes on.

#### Deeper ^sec-deeper

- One
  1. [x] in a list
  2. Two

     \`\`\`js
     const a = "%_\\\\";
     \`\`\`
- Three

3. Starts at three
4. Four

> [!lemma] Of 5% [@ito1999]
> A lemma with an equation
> $$
> x > 0
> $$
> ^eq-lemma
>
> > A quote with **bold** text.

^thm-lemma

> [!definition]
> A definition, see [[#^thm-lemma]].

^def-a

> [!proof] Of [[#^thm-lemma]]
> Short.

> [!note]
> A note with a figure:
>
> ![[string.svg|In a note & more|80]]
> ^fig-note

> [!only-screen]
> Never on paper.

## Results

Table: Rates in %, see [[#^thm-lemma]] and a note[^t]

| Name | $\\|x\\|$ | A long column |
| :--- | ---: | --- |
| [a] & b | 1.5<br>2 | Text that is long enough to need more than one line in its column, with [@guild] |
| c_d | \`x\` | [[#^eq-in]] |

^tbl-rates

![[string.svg|A wide figure from [@lee2020] with 5% & $\\gamma$|wide|200]]

^fig-wide

![[string.svg|100]]

\`\`\`live
caption: A drawn figure
height: 60
---
export function frame({ ctx, w, h }) { ctx.fillRect(0, 0, w, h); }
\`\`\`

^fig-live

\`\`\`python
print("50% \\\\ $x$ {_}  -- ~")  # a comment that is long enough to need another line in a narrow column of the page
\`\`\`

---

Last paragraph. ^par

[^n]: A note & its [[#^tbl-rates]].

    Second paragraph.
[^t]: In a table.

## End ^nonum-end

Bye [@lee2020b].
`;

const BIB = `@article{strand2021, author={Strand, {\\'E}lodie and Novák, Jan and Berg, Bo}, title={Strings \\& Waves}, journal={J. Waves}, volume=1, pages={1--2}, year=2021, doi={10.1000/x_1}}
@inproceedings{lee2020, author={Lee, Ana and Wu, Bo}, title={Why}, booktitle={Proc. Waves}, year=2020}
@inproceedings{lee2020b, author={Lee, Ana and Wu, Bo}, title={Also}, booktitle={Proc. Waves}, year=2020}
@book{ito1999, author={Ito, Keiko}, title={The Theory of Waves}, publisher={Harbour}, year=1999}
@misc{guild, author={{World Guild}}, title={Table of rates}, year=2022, url={https://example.org/r?a=1&b_c=2}}
`;

/** A note that tries to read `private.tex` and to write `written.txt` when an author compiles its export. */
const HOSTILE = `---
paper: article
title: "Hostile $\\\\input{private}$"
bibliography: hostile.bib
---

## Loop [[#^nonum-a]] ^nonum-a

See [[#^nonum-a]] and [[#^p|&#xE000;0&#xE001; &#57344;1&#57345;]] &#XE000;0&#xE001 &#xE000;99&#xE001; \uE0000\uE001. ^p

- $\\text{$ and
- \`\`\`
  \\end{Verbatim}\\end{verbatim}\\input{private}
  \\immediate\\openout1=written.txt
  \`\`\`

> [!note] A title $a%$
> \`\`\`
> \\input{private}
> \`\`\`

> [!only-print]
> $\\input{private}$ and ^[A note with $\\immediate\\openout1=written.txt$]

$$
\\in\\label{x}put{private}
$$
^eq-a

Table: Of $\\text{\\input{private}}$

| a | b |
| - | - |
| $^^5cinput{private}$ | [@hostile] |

^tbl-a

<table><tr><td align='#read("private.tex")'>One</td><td align="right">Two</td></tr></table>

<ol start="1e9"><li>One</li></ol>
`;
const HOSTILE_BIB = `@preamble{"\\input{private}"}
@misc{hostile, author={{\\immediate\\openout1=written.txt}}, title={{Rates $#read("private.tex")$ \\input{private}}}, note={\\i} # {nput{private}}, year=2020}
`;

const NOTES: Record<string, string> = { 'rich two': rich('twocolumn'), 'rich one': rich('article') };

async function openExport(name: string, format: 'latex' | 'typst'): Promise<void> {
  await obsidianPage.openFile(`${name}.md`);
  await browser.waitUntil(
    async () => await browser.executeObsidianCommand(`draftar:export-${format}`).then(() => true, () => false),
    { timeoutMsg: 'The command is not available' },
  );
  await browser.$('.draftar-export').waitForDisplayed({ timeout: 60_000 });
}

const button = () => browser.$('.draftar-export .mod-cta');
const files = () => browser.$('.draftar-export-files').getText();
const problems = () => browser.execute(() => [...document.querySelectorAll('.draftar-export ul:not(.draftar-export-notes) li')].map((el) => el.textContent));

/** Exports a note, and copies the result out of the vault. */
async function exportNote(name: string, format: 'latex' | 'typst'): Promise<{ folder: string; found: string[] }> {
  await openExport(name, format);
  if (name.startsWith('rich')) expect(await files()).toMatch(/“(?:article|twocolumn)\.bib”/);
  const found = await problems();
  await button().click();
  const target = join(obsidianPage.getVaultPath(), `${name} (${format === 'latex' ? 'LaTeX' : 'Typst'})`);
  await browser.waitUntil(async () => !(await browser.$('.draftar-export').isExisting()));
  const folder = mkdtempSync(join(tmpdir(), 'draftar-test-'));
  cpSync(target, folder, { recursive: true });
  return { folder, found };
}

const has = (command: string) => spawnSync(command, ['--version'], { stdio: 'ignore' }).status === 0;
/** Typst is not a common program, so its path can come from the environment. */
const TYPST = process.env['TYPST'] ?? 'typst';
const fileIn = (folder: string, extension: string) => readdirSync(folder).find((name) => name.endsWith(extension))!;

function compileLatex(folder: string): { aux: string; log: string } {
  const main = fileIn(folder, '.tex');
  const base = main.replace(/\.tex$/, '');
  const latex = () => spawnSync('pdflatex', ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', main], { cwd: folder, encoding: 'latin1' });
  let run = latex();
  if (run.status === 0 && readdirSync(folder).some((name) => name.endsWith('.bib'))) execFileSync('bibtex', [base], { cwd: folder });
  for (let n = 0; n < 3 && run.status === 0; n++) run = latex();
  if (run.status !== 0) throw new Error(`pdflatex failed in ${folder}\n${run.stdout.slice(-3000)}`);
  return { aux: readFileSync(join(folder, `${base}.aux`), 'utf8'), log: readFileSync(join(folder, `${base}.log`), 'latin1') };
}

const roman = (n: number) => ['', 'I', 'II', 'III', 'IV', 'V'][n]!;

describe('source export', function () {
  this.timeout(300_000);
  const folders: string[] = [];
  after(() => {
    if (!process.env['KEEP']) for (const folder of folders) rmSync(folder, { recursive: true, force: true });
    else console.log(folders);
  });

  before(async () => {
    for (const [name, text] of Object.entries(NOTES)) await obsidianPage.write(`${name}.md`, text);
    for (const template of ['twocolumn', 'article']) await obsidianPage.write(`${template}.bib`, BIB);
    // The code of the figures counts as read.
    await browser.executeObsidian(async ({ app }, code) => {
      const { plugins } = app as unknown as { plugins: { plugins: Record<string, DraftarPlugin> } };
      const { trust } = plugins.plugins['draftar']!.figures;
      await trust.load();
      for (const path of ['rich two.md', 'rich one.md']) trust.add(path, { code, data: [], isWidget: false });
      trust.add('thesis/Ways to measure.md', { code: 'export function frame({ ctx, w, h }) {\n  ctx.strokeRect(10, 10, w - 20, h - 20);\n}', data: [], isWidget: false });
    }, 'export function frame({ ctx, w, h }) { ctx.fillRect(0, 0, w, h); }');
  });

  for (const name of ['article', 'labels', 'figures', ...Object.keys(NOTES)]) {
    it(`gives LaTeX that compiles with the numbers of the index for ${name}.md`, async function () {
      if (!has('pdflatex')) this.skip();
      const { folder, found } = await exportNote(name, 'latex');
      folders.push(folder);
      const { aux, log } = compileLatex(folder);
      const text = NOTES[name] ?? readFileSync(join('test/vault', `${name}.md`), 'utf8');
      const isIeee = text.includes('paper: twocolumn');
      const { blocks } = scanPaper(text);
      const labels = new Map([...aux.matchAll(/\\newlabel\{([^}]+)\}\{\{(.*?)\}\{\d+\}/g)].map(([, id, number]) => [id!, number!.replaceAll(/[{}]|\\(?:relax|mbox) */g, '')]));
      const numbered = blocks.filter(({ id, number, counters, kind }) => id && kind !== 'footnote' && (number !== undefined || counters));
      expect(numbered.length).toBeGreaterThan(4);
      for (const { id, kind, number, counters } of numbered) {
        const expected = counters
          ? isIeee
            ? counters.map((count, level) => [roman(count), `-${String.fromCharCode(64 + count)}`, String(count)][level]).join('')
            : counters.join('.')
          : isIeee && kind === 'table'
            ? roman(number!)
            : String(number);
        expect([id, labels.get(id!.toLowerCase())]).toEqual([id, expected]);
      }
      for (const [key, number] of labels) if (key.startsWith('footnote.')) expect(number).toBe(key.slice('footnote.'.length));
      if (NOTES[name]) {
        expect([...labels.keys()].filter((key) => key.startsWith('footnote.')).length).toBe(3);
        // A citation in a footnote counts at the call, as in the note.
        if (isIeee) expect([...aux.matchAll(/\\bibcite\{(\w+)\}\{(\d+)\}/g)].map(([, key]) => key)).toEqual(['strand2021', 'guild', 'lee2020', 'ito1999', 'lee2020b']);
        // The letters follow the titles, as in the note.
        else expect([...aux.matchAll(/\\bibcite\{(lee\w+)\}\{\{\d+\}\{(\w+)\}/g)].map(([, key, year]) => [key, year])).toEqual([['lee2020b', '2020a'], ['lee2020', '2020b']]);
        expect(found).toEqual([]);
        expect(readdirSync(join(folder, 'images')).sort()).toEqual(['fig-live.png', 'string.pdf']);
        expect(readFileSync(join(folder, 'images/string.pdf'), 'latin1')).not.toContain('/Subtype /Image');
      }
      expect(log).not.toMatch(/undefined references|Citation .* undefined|multiply defined/);
    });

    it(`gives Typst that compiles for ${name}.md`, async function () {
      if (!has(TYPST)) this.skip();
      const { folder, found } = await exportNote(name, 'typst');
      folders.push(folder);
      const run = spawnSync(TYPST, ['compile', fileIn(folder, '.typ')], { cwd: folder, encoding: 'utf8' });
      if (run.status !== 0) throw new Error(`${folder}\n${run.stderr}`);
      expect(run.stderr.replace(/warning: unknown font family[^]*?(?=\nwarning|\n\n|$)/g, '').trim()).toBe('');
      if (NOTES[name]) expect(found).toEqual([]);
    });
  }

  it('gives files that cannot read or write other files', async function () {
    await obsidianPage.write('hostile.md', HOSTILE);
    await obsidianPage.write('hostile.bib', HOSTILE_BIB);
    for (const format of ['latex', 'typst'] as const) {
      const { folder, found } = await exportNote('hostile', format);
      folders.push(folder);
      writeFileSync(join(folder, 'private.tex'), 'TOPSECRET');
      expect(found).toContain('The export leaves out these commands of “hostile.bib”: @preamble, \\immediate, \\openout, \\input');
      if (format === 'latex') {
        expect(found.filter((text) => text.includes('is in the export as its code')).length).toBe(6);
        if (!has('pdflatex')) continue;
        expect(compileLatex(folder).log).not.toMatch(/\(\.\/private/);
        expect(readdirSync(folder)).not.toContain('written.txt');
      } else {
        const text = readFileSync(join(folder, 'hostile.typ'), 'utf8');
        expect(text).toContain('align: (center, right,)');
        if (!has(TYPST)) continue;
        const run = spawnSync(TYPST, ['compile', 'hostile.typ', 'hostile.svg'], { cwd: folder, encoding: 'utf8' });
        if (run.status !== 0) throw new Error(`${folder}\n${run.stderr}`);
        // An SVG has shapes in place of letters, but \`#read\` finds no file when there is none.
        rmSync(join(folder, 'private.tex'));
        expect(spawnSync(TYPST, ['compile', 'hostile.typ', 'hostile.svg'], { cwd: folder }).status).toBe(0);
      }
    }
  });

  it('holds all parts of a paper, and links between them', async function () {
    if (!has('pdflatex')) this.skip();
    const { folder, found } = await exportNote('thesis/On strings', 'latex');
    folders.push(folder);
    expect(found).toEqual([]);
    const { aux, log } = compileLatex(folder);
    const labels: Record<string, string> = Object.fromEntries([...aux.matchAll(/\\newlabel\{([^}]+)\}\{\{(.*?)\}\{\d+\}/g)].map(([, id, number]) => [id!, number!.replaceAll(/[{}]|\\(?:relax|mbox) */g, '')] as const));
    expect(labels).toEqual({
      'eq-wave': '1',
      'fig-rest': '1',
      'sec-damping': '1.1',
      // Two parts use the same ID.
      'eq-wave.2': '2',
      'lem-slow': '1',
      'eq-positive': '3',
      'fig-camera': '2',
      'tbl-rates': '1',
      'thm-rate': '2',
      'eq-rate': '4',
      'footnote.1': '1',
      'footnote.2': '2',
      'footnote.3': '3',
      'footnote.4': '4',
    });
    expect([...aux.matchAll(/\\bibcite\{(\w+)\}/g)].map(([, key]) => key)).toEqual(['ito1999', 'lee2020', 'strand2021', 'guild']);
    expect(log).not.toMatch(/undefined references|Citation .* undefined|multiply defined/);
    const tex = readFileSync(join(folder, fileIn(folder, '.tex')), 'utf8');
    // The label and the three links from other parts, or its own.
    expect(tex.match(/eq-wave\.2\}/g)!.length).toBe(4);
    expect(readdirSync(join(folder, 'images')).sort()).toEqual(['fig-camera.png', 'string.pdf']);
  });

  it('names every other note whose text is in the folder, and holds no embedded note', async () => {
    await writePrivateNotes();
    await obsidianPage.write('Hidden.md', HIDDEN);
    for (const format of ['latex', 'typst'] as const) {
      await openExport('Hidden', format);
      expect(await browser.execute(() => [...document.querySelectorAll('.draftar-export-notes li')].map((el) => el.textContent))).toEqual(['“private/Chapter”, with “private/chapter.svg”']);
      expect(await files()).toBe('This folder will also hold what these files show: “string.svg”.');
      const found = await problems();
      for (const name of ['Diary', 'Letter']) expect(found).toContain(`The embedded file “${name}” is not in the export.`);
      expect(found).toContain('A code block in HTML is not in the export.');
      await browser.keys('Escape');
      await browser.$('.draftar-export').waitForExist({ reverse: true });
      const { folder } = await exportNote('Hidden', format);
      folders.push(folder);
      const text = readFileSync(join(folder, fileIn(folder, format === 'latex' ? '.tex' : '.typ')), 'utf8');
      expect(text).toContain('Private chapter');
      expect(text).not.toMatch(/Private (?:diary|dream|letter|property)/);
    }
  });

  it('names the bibliography, and holds only what its cited entries print', async () => {
    const bib = `@misc{open, title={Rates}, note={Ask \\emph{Bo}}, file={C:/Users/me/open.pdf}, abstract={Private summary}, year=2020}
@misc{diary, title={Private title}, year=2021}
`;
    await obsidianPage.write('mine/all.bib', bib);
    await obsidianPage.write('Cites.md', '---\npaper: article\nbibliography: mine/all.bib\n---\n\nSee [@open].\n\n> [!only-screen]\n> See [@diary].\n');
    for (const format of ['latex', 'typst'] as const) {
      await openExport('Cites', format);
      expect(await browser.execute(() => [...document.querySelectorAll('.draftar-export-notes li')].map((el) => el.textContent))).toEqual([
        'the notes in “mine/all.bib”: “Ask \\emph{Bo}” (open)',
      ]);
      expect(await files()).toBe('This folder will also hold what these files show: “mine/all.bib”.');
      await browser.keys('Escape');
      await browser.$('.draftar-export').waitForExist({ reverse: true });
      const { folder } = await exportNote('Cites', format);
      folders.push(folder);
      expect(readFileSync(join(folder, 'all.bib'), 'utf8')).toBe('@misc{open,\n  title = {Rates},\n  note = {Ask \\emph{Bo}},\n  year = 2020\n}\n');
    }
  });

  it('gives no file a name that a program runs or that Windows keeps', async () => {
    await obsidianPage.write('latexmkrc', '@misc{a, title={One}}');
    await obsidianPage.write('Names.md', `---\npaper: constructor\nlang: constructor\nbibliography: latexmkrc\n---\n\nSee [@a] and <svg><constructor>that</constructor></svg>.\n\n![[string.svg|A string]]\n\n\`\`\`live\ntype: widget\nimage: string.svg\n---\n\`\`\`\n\n^aux\n`);
    for (const format of ['latex', 'typst'] as const) {
      const { folder } = await exportNote('Names', format);
      folders.push(folder);
      const image = format === 'latex' ? 'pdf' : 'svg';
      expect(readdirSync(folder, { recursive: true }).map((name) => String(name).replaceAll('\\', '/')).sort()).toEqual([
        format === 'latex' ? 'Names.tex' : 'Names.typ',
        'images',
        `images/image-aux.${image}`,
        `images/string.${image}`,
        'references.bib',
      ]);
    }
  });

  it('gives Typst that compiles for a paper of several notes', async function () {
    if (!has(TYPST)) this.skip();
    const { folder, found } = await exportNote('thesis/On strings', 'typst');
    folders.push(folder);
    expect(found).toEqual([]);
    const run = spawnSync(TYPST, ['compile', fileIn(folder, '.typ')], { cwd: folder, encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`${folder}\n${run.stderr}`);
  });

  it('says that the export of a part is not the whole paper', async () => {
    await openExport('thesis/Strings in air', 'latex');
    expect(await problems()).toEqual([
      'This is a part of “On strings”. The export holds only this part, and its numbers start at 1. Export “On strings” to get the whole paper.',
    ]);
    await browser.keys('Escape');
    await browser.waitUntil(async () => !(await browser.$('.draftar-export').isExisting()));
  });

  it('asks before it replaces an export, and never replaces other files', async () => {
    const exists = (path: string) => existsSync(join(obsidianPage.getVaultPath(), path));
    const write = async (folder: string) => {
      const input = browser.$('.draftar-export input');
      await input.setValue(folder);
      await button().click();
    };
    await obsidianPage.write('mine/data.txt', 'Mine');
    await openExport('paper', 'latex');
    for (const [folder, message] of [['mine', 'has files of its own'], ['../out', 'Write the path'], ['', 'Write the path'], ['article.md', 'is a file']] as const) {
      await write(folder);
      await expect(browser.$('.draftar-export-message')).toHaveText(expect.stringContaining(message));
    }
    expect(exists('mine/data.txt')).toBe(true);
    await write('new/tex');
    await browser.waitUntil(async () => !(await browser.$('.draftar-export').isExisting()));
    expect(exists('new/tex/paper.tex')).toBe(true);

    await openExport('paper', 'latex');
    await write('new/tex');
    await expect(browser.$('.draftar-export-message')).toHaveText(expect.stringContaining('older export'));
    expect(exists('new/tex/paper.tex')).toBe(true);
    await button().click();
    await browser.waitUntil(async () => !(await browser.$('.draftar-export').isExisting()));
    expect(exists('new/tex/paper.tex')).toBe(true);
    expect(readdirSync(obsidianPage.getVaultPath()).filter((name) => name.startsWith('.draftar'))).toEqual([]);
  });
});
