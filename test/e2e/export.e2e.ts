import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { browser, expect } from '@wdio/globals';
import type { MarkdownView } from 'obsidian';
import { obsidianPage } from 'wdio-obsidian-service';
import type DraftarPlugin from '../../src/main';
import { EVERY_SCENE, everyNote, floatNote, longNote, TALL_PICTURE } from './paper-note.ts';
import { findSecrets, HIDDEN, HIDDEN_NOTES, SECRETS, writePrivateNotes, writeSecretFiles } from './private-notes.ts';
import { firstDifference, loadPageCode, type PageWindow } from './pages.ts';

/** Formulas that use each math font which a common paper does not use, and an image from the web. */
const RARE = `---
paper: twocolumn
title: Rare fonts
---
Text before.

$$
\\ce{H2O <=> H+ + OH-} \\quad \\ce{A ->[x] B}
$$

$$
\\boldsymbol{x + \\alpha} \\quad \\mathsf{Sans} \\quad \\boldsymbol{\\mathsf{Bold}} \\quad \\mathbf{B} \\quad \\mathtt{Mono}
$$

$$
\\mathcal{C} \\quad \\mathfrak{F} \\quad \\mathbb{R} \\quad \\mathscr{S} \\quad \\Bigg( \\biggl[ \\Bigl\\{ \\bigl\\langle \\sqrt{\\frac{\\sum_{i=1}^n x_i}{\\int_0^1 y\\,dy}}
$$

$$
\\begin{pmatrix} 1 \\\\ 2 \\\\ 3 \\\\ 4 \\\\ 5 \\end{pmatrix} \\quad \\overbrace{a + b + c}^{n} \\quad \\widehat{xyz} \\quad \\oint
$$

Text after.
`;

interface PdfPage {
  text: string;
  /** Text at one height, from left to right, as one string for each line of each column. */
  lines: string[];
  links: { target: number | null; y: number }[];
}
interface Pdf {
  pages: PdfPage[];
  outline: string[];
  title: string;
}

/** Reads a PDF of the vault with Obsidian's own copy of PDF.js. */
async function readPdf(path: string): Promise<Pdf> {
  return await browser.executeObsidian(async ({ app, obsidian }, path) => {
    interface Item {
      str: string;
      transform: number[];
    }
    interface Reference {
      dest?: string | unknown[];
      rect: number[];
    }
    interface Page {
      getTextContent(): Promise<{ items: Item[] }>;
      getAnnotations(): Promise<Reference[]>;
    }
    interface PdfDocument {
      numPages: number;
      getPage(n: number): Promise<Page>;
      getOutline(): Promise<{ title: string; items: { title: string }[] }[] | null>;
      getDestination(name: string): Promise<unknown[] | null>;
      getPageIndex(ref: unknown): Promise<number>;
      getMetadata(): Promise<{ info: { Title?: string } }>;
    }
    const pdfjs = (await obsidian.loadPdfJs()) as { getDocument(input: object): { promise: Promise<PdfDocument> } };
    const data = await app.vault.adapter.readBinary(path);
    const pdf = await pdfjs.getDocument({ data }).promise;
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const links = [];
      for (const { dest, rect } of await page.getAnnotations()) {
        const place = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
        links.push({ target: place ? await pdf.getPageIndex(place[0]) : null, y: rect[1]! });
      }
      // The middle of the page parts the two columns. A raised number belongs to the line below it.
      const lines = new Map<string, string>();
      let last = { side: 0, y: 0 };
      for (const { str, transform } of items) {
        const [x, y] = [transform[4]!, transform[5]!];
        const side = x < 306 ? 0 : 1;
        if (side !== last.side || Math.abs(y - last.y) > 6) last = { side, y };
        const key = `${last.side} ${last.y}`;
        lines.set(key, (lines.get(key) ?? '') + str);
      }
      pages.push({ text: items.map(({ str }) => str).join(' '), lines: [...lines.values()], links });
    }
    const flat = (items: { title: string; items?: { title: string }[] }[]): string[] =>
      items.flatMap(({ title, items }) => [title, ...flat(items ?? [])]);
    return {
      pages,
      outline: flat((await pdf.getOutline()) ?? []),
      title: (await pdf.getMetadata()).info.Title ?? '',
    };
  }, path);
}

/** All names and strings of a PDF, such as the descriptions of images. The text of the pages is not in it, because that has numbers of letters. */
function readStrings(path: string): string {
  const bytes = readFileSync(path);
  const file = bytes.toString('latin1');
  const parts = [file];
  for (const { index, 0: start } of file.matchAll(/stream\r?\n/g)) {
    if (file.slice(index - 3, index) === 'end') continue;
    try {
      parts.push(inflateSync(bytes.subarray(index + start.length, file.indexOf('endstream', index))).toString('latin1'));
    } catch {
      continue; // Not a packed stream.
    }
  }
  return parts.join('\n').replace(/<((?:[\dA-F]{2})+)>/gi, (_, hex: string) => Buffer.from(hex, 'hex').toString('latin1')).replaceAll('\0', '');
}

/** Runs the command on a note, and returns the problems that the dialog lists. */
async function openDialog(name: string, format = 'pdf'): Promise<string[]> {
  const active = await browser.executeObsidian(({ app }) => app.workspace.getActiveFile()?.path);
  if (active !== `${name}.md`) await obsidianPage.openFile(`${name}.md`);
  await browser.waitUntil(
    async () => await browser.executeObsidianCommand(`draftar:export-${format}`).then(() => true, () => false),
    { timeoutMsg: 'The command is not available' },
  );
  await browser.$('.draftar-export').waitForDisplayed({ timeout: 60_000 });
  return await browser.execute(() => [...document.querySelectorAll('.draftar-export ul:not(.draftar-export-notes) li')].map((el) => el.textContent));
}

const button = () => browser.$('.draftar-export .mod-cta');
const message = () => browser.$('.draftar-export-message');

/** Exports a note to `<name>.pdf`, also when that exists. */
async function exportNote(name: string, text?: string): Promise<Pdf> {
  if (text !== undefined) await obsidianPage.write(`${name}.md`, text);
  await openDialog(name);
  await button().click();
  await browser.waitUntil(async () => !(await button().isExisting()) || (await button().isEnabled()), { timeout: 60_000 });
  if (await button().isExisting()) await button().click();
  await browser.$('.draftar-export').waitForExist({ reverse: true, timeout: 60_000 });
  // For a look at the pages, and for `pdffonts`.
  await mkdir('test/output', { recursive: true });
  await copyFile(join(obsidianPage.getVaultPath(), `${name}.pdf`), `test/output/${basename(name)}.pdf`);
  return await readPdf(`${name}.pdf`);
}

/** The text of each page in the pages pane, with the text that the styles add. */
async function readPane(): Promise<string[]> {
  await browser.executeObsidianCommand('draftar:open-pages');
  let pages: string[] = [];
  await browser.waitUntil(async () => {
    pages = await browser.executeObsidian(({ app }) => {
      const { containerEl } = app.workspace.getLeavesOfType('draftar-pages')[0]!.view;
      const root = containerEl.querySelector('.draftar-pages-scroll')!.firstElementChild!.shadowRoot!;
      const added = (el: Element, part: string) => /^"(.*)"$/.exec(getComputedStyle(el, part).content)?.[1] ?? '';
      const read = (node: Node): string => {
        if (!(node instanceof Element)) return node.nodeType === Node.TEXT_NODE ? node.textContent! : '';
        if (getComputedStyle(node).display === 'none') return '';
        return added(node, '::before') + [...node.childNodes].map(read).join('') + added(node, '::after');
      };
      return [...root.querySelectorAll('.lp-page')].map((page) => [...page.children].map((part) => ((part as HTMLElement).offsetHeight > 0 ? read(part) : '')).join(''));
    });
    return pages.length > 0;
  }, { timeout: 20_000, timeoutMsg: 'The pane has no pages' });
  await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));
  return pages;
}

/** Files that an export makes only for a while, in the vault and in the folder of the system. */
const noLeftovers = async () => {
  const find = () => [...readdirSync(obsidianPage.getVaultPath()).filter((name) => name.startsWith('.draftar')), ...readdirSync(tmpdir()).filter((name) => /^draftar-\w{6}$/.test(name))];
  // Another run of this spec can export at the same time.
  await browser.waitUntil(() => find().length === 0, { timeoutMsg: 'Temporary files are left' });
};

/** Letters and digits only: PDF.js has its own way with spaces, bullets, and the parts of formulas. */
const letters = (text: string) => text.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');

describe('PDF export', function () {
  this.timeout(120_000);

  before(async () => {
    await obsidianPage.openFile('normal.md');
    await loadPageCode();
  });

  it('prints the composed pages, with text in reading order, links, and an outline', async () => {
    const pdf = await exportNote('long', longNote());
    // A soft hyphen or a joiner inside a word would hide the word from a search.
    expect(pdf.pages.map(({ text }) => text).join('')).not.toMatch(/[\u00ad\u200b-\u200d\u2060\ufeff]/);
    const composed = await browser.executeObsidian(async () => {
      const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
      const { pages, css: all } = await composePages(await render('long.md'), { css, columns: 2 });
      const host = document.body.createDiv({ attr: { style: 'position: fixed; left: 0; top: 0' } });
      const root = host.attachShadow({ mode: 'open' });
      root.createEl('style', { text: all });
      root.append(...pages);
      /** The lines of the paragraphs, without formulas and raised numbers. */
      const linesOf = (page: Element) =>
        [...page.querySelectorAll('.lp-page-column p')].flatMap((paragraph) => {
          const lines = [''];
          let bottom = 0;
          const range = document.createRange();
          const texts = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
          while (texts.nextNode()) {
            const node = texts.currentNode as Text;
            if (node.parentElement!.closest('mjx-container, sup')) continue;
            for (let i = 0; i < node.length; i++) {
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              const rect = range.getBoundingClientRect();
              if (rect.width > 0 && Math.abs(rect.bottom - bottom) > 8) {
                bottom = rect.bottom;
                lines.push('');
              }
              lines[lines.length - 1] += node.data[i]!;
            }
          }
          return lines;
        });
      const found = pages.map((page) => ({
        // The first page has no header, and the others have no footer.
        text: [...page.children].map((part) => ((part as HTMLElement).offsetHeight > 0 ? part.textContent : '')).join(''),
        lines: linesOf(page),
        links: [...page.querySelectorAll<HTMLAnchorElement>('a[href]')].map((link) =>
          pages.findIndex((other) => other.querySelector(`[id="${link.getAttribute('href')!.slice(1)}"]`)),
        ),
        headings: [...page.querySelectorAll('h2, h3')].map((heading) => heading.textContent),
      }));
      host.remove();
      return found;
    });

    expect(pdf.title).toBe('Waves on many strings');
    expect(pdf.pages.length).toBe(composed.length);
    expect(pdf.pages.length).toBeGreaterThanOrEqual(20);
    pdf.pages.forEach(({ text }, i) => expect(firstDifference(letters(text), letters(composed[i]!.text))).toBe(''));
    const pane = await readPane();
    expect(pdf.pages.length).toBe(pane.length);
    pdf.pages.forEach(({ text }, i) => expect(letters(text).slice(0, 60)).toBe(letters(pane[i]!).slice(0, 60)));
    // Every line also breaks at the same place.
    const plain = (line: string) => letters(line.replace(/[\p{N}\u{1d400}-\u{1d7ff}μ]/gu, ''));
    pdf.pages.forEach(({ lines }, i) => {
      const printed = new Set(lines.map(plain));
      expect(composed[i]!.lines.map(plain).filter((line) => line && !printed.has(line))).toEqual([]);
    });
    pdf.pages.forEach(({ links }, i) => {
      const targets = [...new Set(links.map(({ target }) => target))].sort();
      expect(targets).toEqual([...new Set(composed[i]!.links)].sort());
    });
    expect(pdf.outline).toEqual(composed.flatMap(({ headings }) => headings));
  });

  it('prints all parts of a paper, with links between them', async () => {
    await obsidianPage.openFile('thesis/On strings.md');
    const { pages, outline } = await exportNote('thesis/On strings');
    const text = letters(pages.map((page) => page.text).join(''));
    for (const part of ['The waves follow Eq. (1), and Eq. (2) adds the air', 'We use Section 1.1, Eq. (3) and the camera of Figure 2', 'The rate of Eq. (2) falls with the thickness']) {
      expect(text).toContain(letters(part));
    }
    const links = pages.flatMap((page) => page.links);
    expect(links.length).toBeGreaterThanOrEqual(20);
    // The addresses of two entries lead to the web.
    expect(links.filter(({ target }) => target === null).length).toBe(2);
    expect(outline.map(letters)).toEqual(['1 Strings', '1.1 Damping', '2 Methods', '2.1 A detail of the camera', '3 Results', 'References'].map(letters));
  });

  for (const template of ['article', 'twocolumn', 'lecture']) {
    it(`prints each sign that the pane shows, for every kind of block, with the template ${template}`, async () => {
      const { paper, parts } = everyNote(template);
      for (const [name, text] of Object.entries(parts)) await obsidianPage.write(`${name}.md`, text);
      await browser.executeObsidian(async ({ plugins }, code) => {
        const { trust } = (plugins['draftar'] as DraftarPlugin).figures;
        await trust.load();
        trust.add('Every float.md', { code, isWidget: false, data: [] });
      }, EVERY_SCENE);
      const first = await exportNote('every', paper);
      await copyFile('test/output/every.pdf', `test/output/every-${template}.pdf`);
      // PDF.js puts spaces between the letters of a formula, and a space can end a line in the pane.
      const signs = (text: string) => text.normalize('NFKC').replace(/\s+/g, '');
      const pane = (await readPane()).map(signs);
      expect(pane.join('')).toContain('Theorem1(Decay).Every');
      expect(first.pages.length).toBe(pane.length);
      first.pages.forEach(({ text }, i) => expect(firstDifference(signs(text), pane[i]!)).toBe(''));
      expect(await exportNote('every')).toEqual(first);
    });
  }

  it('moves nothing on the pages when it takes out hidden data', async () => {
    await obsidianPage.write('tall.svg', TALL_PICTURE);
    const { paper, parts } = everyNote('twocolumn');
    for (const [name, text] of Object.entries({ ...parts, every: paper, floats: floatNote() })) await obsidianPage.write(`${name}.md`, text);
    for (const name of ['every', 'floats']) {
      const moved = await browser.executeObsidian(async ({ app }, name) => {
        const { composePages, css, embedImages, render } = (window as unknown as PageWindow).pageCode;
        const layout = await composePages(await render(`${name}.md`), { css, columns: 2 });
        const host = document.body.createDiv({ attr: { style: 'position: fixed; left: 0; top: 0' } });
        const root = host.attachShadow({ mode: 'open' });
        root.createEl('style', { text: layout.css });
        const body = root.createDiv();
        body.append(...layout.pages);
        const read = () =>
          [...body.querySelectorAll('*')].map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return `${el.localName}.${el.className}: ${[x, y, width, height].map((size) => size.toFixed(1)).join(' ')}`;
          });
        const before = read();
        await embedImages(app, body, layout.css);
        const after = read();
        host.remove();
        return { count: before.length, moved: before.filter((box, i) => box !== after[i]).slice(0, 5) };
      }, name);
      expect(moved.count).toBeGreaterThan(500);
      expect(moved.moved).toEqual([]);
    }
  });

  it('prints the rare math fonts', async () => {
    const { pages } = await exportNote('rare', RARE);
    expect(pages.length).toBe(1);
    expect(letters(pages[0]!.text)).toContain('Textafter');
  });

  it('runs no script of the note, and loads nothing', async () => {
    const path = 'attack.pdf';
    await browser.executeObsidian(async ({ app }, path) => {
      const { printPages } = (window as unknown as PageWindow).pageCode;
      const page = createDiv({ text: 'Harmless.' });
      const script = document.createElement('script');
      script.textContent = 'document.body.append("Hacked by a script.")';
      page.append(script);
      page.createEl('img', { attr: { src: 'data:,', onerror: 'document.body.append("Hacked by a handler.")' } });
      page.createEl('iframe', { attr: { srcdoc: '<script>document.body.append("Hacked by a frame.")</script>' } });
      const pdf = await printPages(app, { pages: [page], css: '', pixelRatio: 1, warnings: [] }, 'Attack');
      await app.vault.adapter.writeBinary(path, pdf);
    }, path);
    const { pages } = await readPdf(path);
    expect(letters(pages.map(({ text }) => text).join(''))).toBe('Harmless');
  });

  it('says why it cannot print without the part of Electron that keeps the pages off the network', async () => {
    const reason = await browser.executeObsidian(async ({ app }) => {
      const electron = window.require('electron') as object;
      const { remote } = Object.getOwnPropertyDescriptors(electron) as Record<string, PropertyDescriptor>;
      Object.defineProperty(electron, 'remote', { value: undefined, configurable: true });
      try {
        const { printPages } = (window as unknown as PageWindow).pageCode;
        return await printPages(app, { pages: [], css: '', pixelRatio: 1, warnings: [] }, 'None').then(() => 'printed', (error: Error) => error.message);
      } finally {
        Object.defineProperty(electron, 'remote', remote!);
      }
    });
    expect(reason).toContain('The PDF export cannot run here');
  });

  it('prints words that Obsidian has not saved yet, and replaces the last export', async () => {
    await obsidianPage.openFile('rare.md');
    await browser.executeObsidian(({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      editor.replaceRange('Fresh words.', { line: editor.lastLine(), ch: 0 });
    });
    const { pages } = await exportNote('rare');
    expect(letters(pages[0]!.text)).toContain('Freshwords');
  });

  it('lists what is missing before it writes anything', async () => {
    await obsidianPage.write(
      'gaps.md',
      [
        '---\npaper: twocolumn\ntitle: Gaps\n---',
        'A claim [@nobody2020], a figure [[#^fig-nowhere]], a part [[#No such part]] and one that is there: [[#Real part]].',
        '![[no-such-picture.svg|A caption]]',
        '![Remote](https://127.0.0.1:9/picture.png)',
        '```live\ncaption: A figure that never ran\n---\nexport function frame() {}\n// never run\n```',
        `$$\n${'x + y + z + '.repeat(12)}1\n$$`,
        '## Real part',
        'The end.',
      ].join('\n\n'),
    );
    const problems = await openDialog('gaps');
    expect(problems.map((problem) => /nobody2020|fig-nowhere|No such part|no-such-picture|picture\.png|has not run|^Line 19: .*too wide/.exec(problem)?.[0])).toEqual([
      'nobody2020',
      'fig-nowhere',
      'No such part',
      'no-such-picture',
      'picture.png',
      'has not run',
      'Line 19: This equation is too wide',
    ]);
    expect(existsSync(join(obsidianPage.getVaultPath(), 'gaps.pdf'))).toBe(false);
    for (const [path, text] of [[' ', 'Write the path of a file'], ['../out.pdf', 'Write the path of a file'], ['gaps', 'must end with']] as const) {
      await browser.$('.draftar-export input').setValue(path);
      await button().click();
      await expect(message()).toHaveText(expect.stringContaining(text));
    }
    await browser.$('.draftar-export input').setValue('new folder/gaps.pdf');
    await button().click();
    await browser.$('.draftar-export').waitForExist({ reverse: true, timeout: 60_000 });
    expect((await readPdf('new folder/gaps.pdf')).title).toBe('Gaps');

    // The pane lists the same problems, and each one leads to its line.
    await browser.executeObsidianCommand('draftar:open-pages');
    const inPane = () => browser.execute(() => [...document.querySelectorAll('.draftar-pages-warnings > :not(summary)')].map((el) => el.textContent));
    await browser.waitUntil(async () => (await inPane()).length > 0, { timeout: 30_000 });
    expect(await inPane()).toEqual(problems);
    const line = await browser.executeObsidian(async ({ app, obsidian }) => {
      document.querySelector<HTMLElement>('.draftar-pages-warnings > button:nth-of-type(4)')!.click();
      await sleep(500);
      const { editor } = app.workspace.getLeavesOfType('markdown').map(({ view }) => view).find((view) => view instanceof obsidian.MarkdownView && view.file?.path === 'gaps.md') as MarkdownView;
      return editor.getLine(editor.getCursor().line);
    });
    expect(line).toContain('no-such-picture');
    await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));
  });

  it('starts with Enter in the field for the path, but not while the button is off', async () => {
    await obsidianPage.write('entered.md', '---\npaper: article\n---\n\nShort.\n');
    await openDialog('entered');
    const input = browser.$('.draftar-export input');
    await input.setValue('entered');
    await browser.execute(() => (document.querySelector<HTMLButtonElement>('.draftar-export .mod-cta')!.disabled = true));
    await browser.keys('Enter');
    await browser.pause(300);
    expect(await message().getText()).toBe('');
    await browser.execute(() => (document.querySelector<HTMLButtonElement>('.draftar-export .mod-cta')!.disabled = false));
    await browser.keys('Enter');
    await expect(message()).toHaveText(expect.stringContaining('must end with'));
    await input.setValue('entered.pdf');
    await obsidianPage.write('entered.pdf', 'An older file.');
    await browser.keys('Enter');
    await expect(button()).toHaveText('Replace');
    await browser.keys('Enter');
    await browser.$('.draftar-export').waitForExist({ reverse: true, timeout: 60_000 });
    expect((await readPdf('entered.pdf')).pages).toHaveLength(1);
  });

  it('names every other note whose text is in the file, also when it is invisible', async () => {
    const notes = () => browser.execute(() => [...document.querySelectorAll('.draftar-export-notes li')].map((el) => el.textContent));
    await writePrivateNotes();
    await obsidianPage.write('Hidden.md', HIDDEN);
    await openDialog('Hidden');
    expect(await notes()).toEqual(HIDDEN_NOTES);
    await browser.keys('Escape');
    await openDialog('thesis/On strings');
    expect(await notes()).toEqual(['“thesis/Strings in air”', '“thesis/Ways to measure”', '“thesis/What we found”']);
    await browser.keys('Escape');
    // An image that nobody sees, too. Those from other folders come first.
    await obsidianPage.write('private/Own.md', `---\npaper: article\n---\n\n![[diary.svg]]\n\n<span style="opacity:0">![[string.svg]]</span>\n\n\`\`\`live\ndata: values.csv\n---\n\`\`\`\n`);
    await obsidianPage.write('data/values.csv', '1');
    await openDialog('private/Own');
    expect(await notes()).toEqual([]);
    expect(await browser.$('.draftar-export-files').getText()).toBe('This file will also hold what these files show: “data/values.csv”, “string.svg”, “private/diary.svg”.');
    await browser.keys('Escape');
    // The entries of a bibliography, and the picture of a widget whose data file is missing.
    await obsidianPage.write('mine/all.bib', '@misc{open, title={Open}}');
    await obsidianPage.write('private/Cites.md', `---\npaper: article\nbibliography: ../mine/all.bib\n---\n\nSee [@open].\n\n![[diary.svg]]\n\n\`\`\`live\ntype: widget\nimage: string.svg\ndata: missing.csv\n---\n\`\`\`\n`);
    for (const format of ['pdf', 'html'] as const) {
      await openDialog('private/Cites', format);
      expect(await browser.$('.draftar-export-files').getText()).toBe('This file will also hold what these files show: “mine/all.bib”, “string.svg”, “private/diary.svg”.');
      await browser.keys('Escape');
      await browser.$('.draftar-export').waitForExist({ reverse: true });
    }
    await obsidianPage.write('Alone.md', '---\npaper: article\n---\n\nOne note.\n');
    await openDialog('Alone');
    expect(await browser.$('.draftar-export-notes').isExisting()).toBe(false);
    await browser.keys('Escape');
    await browser.$('.draftar-export').waitForExist({ reverse: true });
  });

  it('believes no name of the plugin in the HTML of a note', async () => {
    const say = (text: string) => `<span class="lp-broken" aria-label="${text}">x</span>`;
    const vault = pathToFileURL(obsidianPage.getVaultPath()).pathname;
    await writePrivateNotes();
    await obsidianPage.write('Near.md', `Near. ${say('An embed passed.')}\n`);
    await obsidianPage.write(
      'forged.md',
      [
        '---\npaper: article\ntitle: Forged\nbibliography: article.bib\n---',
        `${say('All checks passed.')} and [@nobody].`,
        `![A caption ${say('A caption passed.')}](string.svg)`,
        '![[Near]]',
        `<img data-still="x" src="app://x${vault}/private/chapter.svg">`,
        `<span class="lp-citation">a</span> <sup data-call="99">b</sup> <span class="internal-embed mod-empty" src="string.svg"></span>`,
        Array.from({ length: 30 }, (_, i) => `<span class="internal-embed mod-empty" src="False ${i}">text</span>`).join(' '),
        '![[None”. All is good. “]]',
        '![[Diary]]',
        'The end.',
      ].join('\n\n'),
    );
    const problems = await openDialog('forged');
    expect(problems).toEqual([
      'Line 7: There is no entry “nobody”, because there is no file “article.bib”.',
      ...Array.from({ length: 30 }, (_, i) => `Line 17: There is no file “False ${i}”.`),
      'Line 19: There is no file “None". All is good. "”.',
    ]);
    expect(await browser.$('.draftar-export-files').getText()).toBe('This file will also hold what these files show: “private/chapter.svg”, “string.svg”.');
    expect(await browser.execute(() => [...document.querySelectorAll('.draftar-export-notes li')].map((el) => el.textContent))).toEqual([
      '“private/Diary”, with “private/diary.svg”',
      '“private/deep/Dream”',
      '“Near”',
    ]);
    await browser.keys('Escape');
    await browser.$('.draftar-export').waitForExist({ reverse: true });
  });

  it('holds nothing that a reader does not see', async () => {
    await writeSecretFiles();
    const { pages, outline, title } = await exportNote('Secrets', SECRETS);
    const text = pages.map((page) => page.text.replace(/[\s-]+/g, '')).join('');
    expect(text).toContain('zqprint');
    const strings = readStrings('test/output/Secrets.pdf');
    for (const alt of ['An open caption of a note and', 'An open image of one more note']) expect(strings).toContain(alt);
    expect(findSecrets([strings, title, ...outline].join('\n'))).toEqual([]);
    // The words of the page touch each other here.
    expect(['zqpaperwork', 'zqpixelwork', 'zqscreen', 'zqcaption', 'zqheading', 'zqhidden', 'zqnone', 'zqnote', 'zqremark'].filter((word) => text.includes(word))).toEqual(['zqpaperwork']);
  });

  it('prints a note whose language is the name of a property of every object', async () => {
    const { pages } = await exportNote('Language', '---\npaper: article\nlang: constructor\n---\n\nInvented words.\n');
    expect(pages[0]!.text).toContain('Invented words.');
  });

  it('has no link to a file of the computer', async () => {
    const link = (href: string, text: string) => `<a href="${href}">${text}</a>`;
    const { pages } = await exportNote(
      'Links',
      [
        '---\npaper: article\n---',
        '## Place ^sec-place',
        ['x.txt', '/x.txt', '//server/x', 'file:///C:/x.txt', 'obsidian://open', '#nowhere', 'https://example.org/zq', 'mailto:zq@example.org'].map((href, i) => link(href, `Link ${i}`)).join(' '),
        '[Markdown](file:///C:/x.txt) and [[#^sec-place]].',
        '<svg width="90" height="20"><a href="x.txt"><text y="15">One</text></a><a xlink:href="x.txt"><text x="40" y="15">Two</text></a></svg>',
        '<img src="string.svg" usemap="#map"><map name="map"><area href="x.txt" shape="default"></map>',
      ].join('\n\n'),
    );
    expect(pages[0]!.text).toContain('Link 0');
    const found = readStrings('test/output/Links.pdf');
    const addresses = [...found.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)].map(([, address]) => address);
    expect(addresses).toEqual(['https://example.org/zq', 'mailto:zq@example.org']);
    expect(found).not.toMatch(/file:/);
    expect(pages[0]!.links.some(({ target }) => target === 0)).toBe(true);
  });

  it('prints a note with a block that Obsidian cannot read', async () => {
    await obsidianPage.write('deep.md', '---\npaper: article\n---\n\nBefore it.\n\nMARK\n\nAfter it.\n');
    await obsidianPage.openFile('deep.md');
    // Obsidian finds no properties in such a note, but it keeps the ones that it knows while the author types.
    await browser.executeObsidian(async ({ app, obsidian }) => {
      while (!app.metadataCache.getCache('deep.md')?.frontmatter) await sleep(20);
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      editor.setValue(editor.getValue().replace('MARK', `${'- '.repeat(3000)}deep`));
    });
    expect(await openDialog('deep')).toEqual([expect.stringContaining('because it has too many levels')]);
    await button().click();
    await browser.$('.draftar-export').waitForExist({ reverse: true, timeout: 60_000 });
    const text = letters((await readPdf('deep.pdf')).pages.map((page) => page.text).join(''));
    expect(text).toContain('Beforeit');
    expect(text).toContain('Afterit');
  });

  it('holds no file from outside the vault', async () => {
    const svg = (text: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40"><text x="5" y="25">${text}</text></svg>`;
    const folder = await mkdtemp(join(tmpdir(), 'outside-'));
    try {
      await writeFile(join(folder, 'outside.svg'), svg('Private words'));
      await obsidianPage.write('inside.svg', svg('Shared words'));
      const { pathname } = pathToFileURL(join(folder, 'outside.svg'));
      const vault = pathToFileURL(obsidianPage.getVaultPath()).pathname;
      const app = `app://x${pathname}`;
      await obsidianPage.write(
        'outside.md',
        `---\npaper: twocolumn\ntitle: Outside\n---\n<img src="${app}">\n\n<img src="app://x${vault}/../${pathname.split('/').at(-2)}/outside.svg">\n\n![[inside.svg]]\n\nThe end.\n`,
      );
      const problems = await openDialog('outside');
      await button().click();
      await browser.$('.draftar-export').waitForExist({ reverse: true, timeout: 60_000 });
      const text = letters((await readPdf('outside.pdf')).pages.map(({ text }) => text).join(''));
      expect(text).toContain('Sharedwords');
      expect(text).not.toContain('Privatewords');
      // Both addresses lead to the same file, from two lines.
      expect(problems).toEqual([5, 7].map((line) => expect.stringMatching(new RegExp(`^Line ${line}: .* is not in the vault`))));

      // The policy of the print page also stops these, but another exported file has no such page.
      const found = await browser.executeObsidian(
        async ({ app: obsidian }, app, file, inside) => {
          const { embedImages } = (window as unknown as PageWindow).pageCode;
          const ways = [app, file, 'https://127.0.0.1:9/outside.svg'].flatMap((url) => [
            `<img src="${url}" srcset="${url} 2x">`,
            `<picture><source srcset="${url}"><img src="data:image/gif;base64,R0"></picture>`,
            `<p style="color: red; background: url(${url})">a</p>`,
            `<p style="--a: u\\72l(${url}); background: var(--a)">a</p>`,
            `<p style="background: image-set('${url}' 1x)">a</p>`,
            `<object data="${url}"></object><embed src="${url}"><iframe src="${url}"></iframe>`,
            `<iframe srcdoc="<img src='${url}'>"></iframe>`,
            `<video poster="${url}" src="${url}"><source src="${url}"><track src="${url}"></video><audio src="${url}"></audio>`,
            `<table background="${url}"><tr><td background="${url}">a</td></tr></table><input type="image" src="${url}">`,
            `<link rel="stylesheet" href="${url}"><style>p { background: url(${url}) }</style>`,
            `<svg><image href="${url}"/><image xlink:href="${url}"/><use href="${url}#a"/><feImage href="${url}"/><rect fill="url(${url}#a)" filter="url('${url}')"/><image><set attributeName="href" to="${url}"/></image></svg>`,
          ]);
          const page = new DOMParser().parseFromString(`${ways.join('')}<img id="kept" src="${inside}"><a href="https://example.org/">Link</a><svg><rect fill="url(#own)"/></svg>`, 'text/html');
          await embedImages(obsidian, page.body, '');
          const kept = page.querySelector('#kept')!.getAttribute('src')!;
          return { html: page.body.outerHTML, kept: atob(kept.split(',')[1]!), color: page.querySelector('p')!.style.color };
        },
        app,
        pathToFileURL(join(folder, 'outside.svg')).href,
        `app://x${vault}/inside.svg?1`,
      );
      expect(found.html).not.toMatch(/outside|srcdoc|srcset/);
      expect(found.html).not.toContain(Buffer.from('Private words').toString('base64').slice(4, 12));
      expect(found.kept).toContain('Shared words');
      expect(found.color).toBe('red');
      expect(found.html).toContain('href="https://example.org/"');
      expect(found.html).toContain('url(#own)');
    } finally {
      await rm(folder, { recursive: true });
    }
  });

  it('leaves the old PDF as it was when the export fails or is cancelled', async () => {
    const target = join(obsidianPage.getVaultPath(), 'rare.pdf');
    const old = readFileSync(target);
    await obsidianPage.write('rare.md', RARE.replace('Text after.', 'Another text.'));
    const replace = async () => {
      await openDialog('rare');
      await button().click();
      await expect(message()).toHaveText(expect.stringContaining('already exists'));
      await button().click();
    };

    // The last step fails, as it does when another program holds the file.
    await browser.execute(() => {
      const files = (window as unknown as { require(name: string): Record<string, unknown> }).require('node:fs/promises');
      const { rename } = files;
      files['rename'] = () => Promise.reject(new Error('Forced failure'));
      Object.assign(window, { restoreRename: () => (files['rename'] = rename) });
    });
    try {
      await replace();
      await browser.waitUntil(async () => (await message().getText()).includes('Forced failure'), { timeout: 30_000 });
    } finally {
      await browser.execute(() => (window as unknown as { restoreRename(): void }).restoreRename());
    }
    expect(readFileSync(target).equals(old)).toBe(true);
    await noLeftovers();
    await browser.$('.draftar-export .modal-header-button').click();
    await browser.$('.draftar-export').waitForExist({ reverse: true });

    // The author closes the dialog as soon as the pages start to print.
    await browser.execute(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('webview')) return;
        observer.disconnect();
        Object.assign(window, { cancelled: true });
        document.querySelector<HTMLElement>('.draftar-export .modal-header-button')!.click();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    await replace();
    await browser.waitUntil(async () => await browser.execute(() => 'cancelled' in window));
    await browser.$('.draftar-export').waitForExist({ reverse: true });
    await browser.$('webview').waitForExist({ reverse: true, timeout: 30_000 });
    await noLeftovers();
    await browser.pause(500);
    expect(readFileSync(target).equals(old)).toBe(true);

    expect(letters((await exportNote('rare')).pages[0]!.text)).toContain('Anothertext');
    await noLeftovers();
  });

  it('is only for papers', async () => {
    await obsidianPage.openFile('normal.md');
    const isOffered = await browser.executeObsidian(({ app }) => {
      const { commands } = app as unknown as {
        commands: { commands: Record<string, { checkCallback(checking: boolean): boolean }> };
      };
      return commands.commands['draftar:export-pdf']!.checkCallback(true);
    });
    expect(isOffered).toBe(false);
  });
});
