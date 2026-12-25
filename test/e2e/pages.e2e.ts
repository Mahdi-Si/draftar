import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import type { MarkdownView } from 'obsidian';
import type DraftarPlugin from '../../src/main';
import { PHOTO, TALL_PICTURE, conferenceNote, editNote, floatNote, hardNote, linesNote, longNote, shortNote, wideNote } from './paper-note.ts';
import { firstDifference, loadPageCode, type PageWindow } from './pages.ts';

interface Found {
  pages: number;
  /** All text of the columns, without white space, and the text it must equal. */
  text: string;
  expectedText: string;
  /** Text of each footnote by its number, and the numbers in the order of the pages. */
  notes: Record<string, string>;
  expectedNotes: Record<string, string>;
  noteOrder: string[];
  /** Names of footnotes that do not start in the column of their call. */
  astray: string[];
  /** Headings at the end of a column, and single lines of a paragraph that stand alone in one. */
  lonely: string[];
  /** Columns where something is cut off or overlaps the footnotes. */
  crowded: string[];
  /** Names of the floats, such as `Fig. 1.`, in the order of the pages and in that of the note. */
  floats: string[];
  expectedFloats: string[];
  wide: { page: number; calledFrom: number; isFull: boolean; isOnTop: boolean }[];
  linesKept: boolean;
  warnings: { line: number; message: string }[];
}

/** The spaces between words. `outside` counts the lines that are wider than their column. */
interface Gaps {
  widest: number;
  loose: number;
  badness: number;
  outside: number;
}

/** Lays out a note, shows the pages, and collects what the tests check. */
async function layOut(text: string): Promise<Found> {
  await obsidianPage.write('long.md', text);
  return await browser.executeObsidian(async () => {
    const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
    const blocks = await render('long.md');
    const layout = await composePages(blocks, { css, columns: 2 });
    document.querySelector('#pages')?.remove();
    const host = document.body.createDiv({ attr: { id: 'pages', style: 'position: fixed; inset: 0; overflow: auto; z-index: 99; background: gray' } });
    const root = host.attachShadow({ mode: 'open' });
    root.createEl('style', { text: layout.css });
    root.append(...layout.pages);

    const flat = (text: string) => text.replace(/\s+/g, '');
    /** Without page numbers in links and long tables, which have tests of their own, and without floats at the bottom. */
    const textOf = (els: Iterable<Element>) =>
      flat([...els].map((el) => {
        const copy = el.cloneNode(true) as Element;
        copy.querySelectorAll('a[data-page-of], .lp-table, .lp-bottom, .lp-hyphen, frag-pseudo').forEach((link) => link.remove());
        return copy.textContent;
      }).join(''));
    /** Only the pages must be free of soft hyphens. */
    const expectedOf = (els: Element[]) => textOf(els).replaceAll('\u00ad', '');
    const columns = [...root.querySelectorAll('.lp-page-column')];
    const main = columns.map((column) => [...column.children].filter((el) => !el.matches('.lp-notes')));
    const notes = columns.map((column) => column.querySelector('.lp-notes'));
    const isShown = (part: Element) => !part.hasAttribute('data-split-from');

    /** All parts of each footnote. The engine adds `~2` to the id of the second part. */
    const noteParts = Map.groupBy(notes.flatMap((el) => [...(el?.children ?? [])]), ({ id }) => /\d+/.exec(id)![0]);
    const noteOrder = [...noteParts.keys()];

    const calls = new Map<string, number>();
    main.forEach((parts, column) => {
      for (const part of parts) {
        for (const call of part.querySelectorAll<HTMLElement>('sup[data-note]')) {
          const name = call.dataset['note']!;
          if (!calls.has(name)) calls.set(name, column);
        }
      }
    });
    const astray = [...calls].filter(([name, column]) => {
      const start = notes[column]?.querySelector(`#lp-note-${name}`);
      return !start || !isShown(start) || start.getBoundingClientRect().height < 1;
    });

    const crowded: string[] = [];
    columns.forEach((column, i) => {
      const box = column.getBoundingClientRect();
      const bottom = Math.max(...main[i]!.map((el) => el.getBoundingClientRect().bottom), box.top);
      const end = notes[i]?.getBoundingClientRect() ?? { top: box.bottom, bottom: box.bottom };
      if (bottom > end.top + 0.5 || end.top < box.top - 0.5) {
        crowded.push(`column ${i}: text to ${bottom - box.top}, notes from ${end.top - box.top}, height ${box.height}`);
      }
    });

    const lonely = main.flatMap((parts) => {
      const last = parts.at(-1);
      const headings = [...(last?.querySelectorAll('h1, h2, h3, h4, h5, h6') ?? []), ...(last ? [last] : [])]
        .filter((el) => /^H\d$/.test(el.tagName) && el.getBoundingClientRect().bottom >= last!.getBoundingClientRect().bottom - 1);
      const lines = parts.flatMap((part) => (part.matches('p') ? [part] : [...part.querySelectorAll('p')]))
        .filter((el) => el.matches('[data-split-from], [data-split-to]') && el.getBoundingClientRect().height < 1.5 * parseFloat(getComputedStyle(el).lineHeight));
      return [...headings, ...lines].map((el) => el.textContent);
    });

    const pageOf = (el: Element) => layout.pages.indexOf(el.closest('.lp-page')!);
    const inText = blocks.filter(({ float, wide, note }) => !float && !wide && note === undefined);
    const wide = blocks.filter((block) => block.wide && block.line > 0).map(({ line }) => {
      const figure = root.querySelector(`[data-line="${line}"]`)!;
      const before = inText.findLast((block) => block.line < line)!;
      const box = figure.getBoundingClientRect();
      const page = figure.closest('.lp-page')!;
      const body = page.querySelector('.lp-page-body')!.getBoundingClientRect();
      return {
        page: pageOf(figure),
        calledFrom: pageOf([...root.querySelectorAll(`[data-line="${before.line}"]`)].at(-1)!),
        isFull: Math.abs(box.width - body.width) < 0.1 && Math.abs(box.left - body.left) < 0.1,
        isOnTop: figure.parentElement!.matches('.lp-page-top') && box.bottom < body.top + 0.1,
      };
    });

    const namesOf = (els: Iterable<Element>) => [...els].flatMap((el) => /^(?:Fig\. \d+\.|TABLE [IVX]+)$/.exec(el.textContent)?.[0] ?? []);
    return {
      pages: layout.pages.length,
      floats: namesOf(root.querySelectorAll('.lp-label')),
      expectedFloats: namesOf(blocks.flatMap(({ el }) => [...el.querySelectorAll('.lp-label')])),
      text: textOf(main.flat()),
      expectedText: expectedOf(inText.map(({ el }) => el)),
      notes: Object.fromEntries(noteOrder.map((number) => [number, textOf(noteParts.get(number)!)])),
      expectedNotes: Object.fromEntries(
        blocks.filter(({ note }) => note !== undefined).map(({ note, el }) => [note!, expectedOf([el])] as const),
      ),
      noteOrder,
      astray: astray.map(([name]) => name),
      lonely,
      crowded,
      wide,
      warnings: layout.warnings,
      linesKept: inText.every(({ line }) => root.querySelector(`[data-line="${line}"]`) !== null),
    };
  });
}

function expectSound({ text, expectedText, notes, expectedNotes, floats, expectedFloats, astray, lonely, crowded }: Found): void {
  expect(floats).toEqual(expectedFloats);
  expect(firstDifference(text, expectedText)).toBe('');
  expect(notes).toEqual(expectedNotes);
  expect({ astray, lonely, crowded }).toEqual({ astray: [], lonely: [], crowded: [] });
}

describe('page composer', function () {
  this.timeout(120_000);

  before(async () => {
    await obsidianPage.openFile('normal.md');
    await loadPageCode();
  });

  it('keeps all text in order, and each footnote in the column of its call', async () => {
    const found = await layOut(longNote());
    expectSound(found);
    expect(found.pages).toBeGreaterThanOrEqual(20);
    expect(found.linesKept).toBe(true);
    expect(found.noteOrder).toEqual([...found.noteOrder].sort((a, b) => Number(a) - Number(b)));
    // Every wide figure stands across both columns at the top of the next page.
    expect(found.wide.length).toBeGreaterThan(5);
    for (const { page, calledFrom, isFull, isOnTop } of found.wide) {
      expect({ isFull, isOnTop, pagesLater: page - calledFrom }).toEqual({ isFull: true, isOnTop: true, pagesLater: 1 });
    }
  });

  // Each seed puts the calls on other lines. The larger seeds once broke the layout.
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 15, 48, 54, 60, 127]) {
    it(`keeps them for calls at other places, seed ${seed}`, async () => {
      expectSound(await layOut(longNote({ sections: 6, seed })));
    });
  }

  // A line with a fraction is higher than the others, and an exponent in the fraction is not a line.
  for (const seed of [2, 24, 62]) {
    it(`keeps them with fractions in the lines, seed ${seed}`, async () => {
      expectSound(await layOut(longNote({ sections: 6, seed }).replaceAll('\\gamma$', '\\gamma$ and $\\frac{a^2}{b_i}$')));
    });
  }

  it('places long footnotes, footnotes of footnotes, and footnotes of a wide caption', async () => {
    const found = await layOut(hardNote());
    expectSound(found);
    expect(found.text).toContain('another3,4onaline.');
    expect(found.text).toContain('Thefoldedtext.');
    // The remark of remark 3 follows it.
    expect(found.noteOrder).toEqual(['1', '2', '3', '8', '4', '5', '6', '7']);
    expect(found.wide[0]).toMatchObject({ isFull: true, isOnTop: true });
  });

  it('keeps floats in order and whole, near their place', async () => {
    await obsidianPage.write('tall.svg', TALL_PICTURE);
    const text = floatNote();
    expectSound(await layOut(text));
    const found = await browser.executeObsidian(() => {
      const root = document.querySelector('#pages')!.shadowRoot!;
      const pages = [...root.querySelectorAll('.lp-page')];
      /** Counts all columns of the note from 0. A wide float has the number of the first column below it. */
      const columnOf = (el: Element) => {
        const page = el.closest('.lp-page')!;
        const cell = [...page.querySelectorAll('.lp-page-cell')].findIndex((cell) => cell.contains(el));
        return 2 * pages.indexOf(page) + Math.max(cell, 0);
      };
      const isStart = (el: Element) => !el.hasAttribute('data-split-from');
      const line = (el: Element) => Number(el.getAttribute('data-line'));
      const headings = [...root.querySelectorAll('h2')];
      const floats = [...root.querySelectorAll('figure, .lp-table')].filter(isStart).map((el) => ({
        name: el.querySelector('.lp-label')!.textContent,
        column: columnOf(el),
        section: columnOf(headings.findLast((heading) => line(heading) < line(el))!),
        isInText: el.closest('.lp-page-column') !== null,
      }));
      /** Floats that do not start at the top. */
      const low = [...root.querySelectorAll('.lp-page-top, .lp-column-top')].filter(
        (top) => top.firstElementChild?.matches('figure, .lp-table') &&
          Math.abs(top.firstElementChild.getBoundingClientRect().top - top.getBoundingClientRect().top) > 0.5,
      ).length;
      /** What sticks out of its page or its column, or lies on the text below. */
      const cut = [...root.querySelectorAll('.lp-page')].flatMap((page) => {
        const body = page.querySelector('.lp-page-body')!.getBoundingClientRect();
        const bottomOf = (el: Element) => Math.max(...[el, ...el.querySelectorAll('*')].map((part) => part.getBoundingClientRect().bottom));
        return [
          ...[...page.querySelectorAll('.lp-page-top > *')].filter((el) => bottomOf(el) > body.top + 0.5),
          ...[...page.querySelectorAll('.lp-column-top > *')].filter((el) => {
            const column = el.parentElement!.nextElementSibling!;
            const end = column.hasChildNodes() ? column.getBoundingClientRect().top : body.bottom;
            return bottomOf(el) > end + 0.5;
          }),
          ...[...page.querySelectorAll('.lp-page-column :is(tr, .lp-bottom)')].filter((row) => row.getBoundingClientRect().bottom > body.bottom + 0.5),
        ].map((el) => el.textContent.slice(0, 40));
      });
      const parts = [...root.querySelectorAll('.lp-page-column .lp-table table')];
      return {
        floats,
        cut,
        low,
        rows: parts.flatMap((table) => [...table.querySelectorAll('tbody tr')].map((row) => row.firstElementChild!.textContent.replaceAll('\u00ad', ''))),
        headers: parts.map((table) => table.querySelector('thead')?.textContent.replaceAll('\u00ad', '')),
        links: [...root.querySelectorAll<HTMLElement>('a[data-page-of]')].map((link) => ({
          shown: link.textContent,
          real: String(pages.findIndex((page) => page.querySelector(link.getAttribute('href')!)) + 1),
        })),
        numbers: pages.map((page) =>
          [...page.querySelectorAll<HTMLElement>('.lp-page-number')].filter((el) => el.offsetHeight > 0).map((el) => el.textContent),
        ),
      };
    });
    expect(found.floats.length).toBe(18);
    expect(found.floats.filter(({ isInText }) => isInText).map(({ name }) => name)).toEqual(['Fig. 1.', 'Fig. 2.', 'Fig. 3.', 'Fig. 4.', 'Fig. 5.', 'TABLE II', 'TABLE IV']);
    expect(found.floats.filter(({ column, section }) => column < section)).toEqual([]);
    expect(found.cut).toEqual([]);
    expect(found.low).toBe(0);
    const rows = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);
    expect(found.rows).toEqual([...rows('long', 150), ...rows('appendix', 80)]);
    expect(found.headers.length).toBeGreaterThan(2);
    expect(new Set(found.headers)).toEqual(new Set(['RunRateRemark']));
    expect(found.links.length).toBe(3);
    for (const { shown, real } of found.links) expect(shown).toBe(real);
    // A conference paper has no page numbers.
    expect(found.numbers.flat()).toEqual([]);
  });

  for (const paper of ['article', 'lecture', 'twocolumn'] as const) {
    it(`sets the floats of a short paper before its references, with text to the end of each page, in "${paper}"`, async () => {
      await obsidianPage.write('photo.svg', PHOTO);
      await obsidianPage.write('long.md', shortNote(paper));
      const found = await browser.executeObsidian(async (_, paper) => {
        const { composePages, templates, render } = (window as unknown as PageWindow).pageCode;
        const template = templates[paper];
        const layout = await composePages(await render('long.md'), template);
        const host = document.body.createDiv({ attr: { style: 'position: fixed; inset: 0; overflow: auto' } });
        const root = host.attachShadow({ mode: 'open' });
        root.createEl('style', { text: layout.css });
        root.append(...layout.pages);
        const order = [...root.querySelectorAll('.lp-label, .lp-entry')].map((el) => (el.matches('.lp-entry') ? 'entry' : el.textContent.replace(/\.$/, '')));
        const range = document.createRange();
        const outside: string[] = [];
        /** The empty part at the end of each column. */
        const empty = [...root.querySelectorAll('.lp-page-cell')].map((cell) => {
          const box = cell.getBoundingClientRect();
          const bottom = Math.max(box.top, ...[...cell.querySelectorAll('.lp-text > *')].map((el) => el.getBoundingClientRect().bottom));
          const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          while (texts.nextNode()) {
            range.selectNodeContents(texts.currentNode);
            for (const part of range.getClientRects()) if (part.right > box.right + 0.1) outside.push(texts.currentNode.textContent!);
          }
          return (box.bottom - bottom) / box.height;
        });
        host.remove();
        return { order, outside, empty, pages: layout.pages.length };
      }, paper);
      const floats = paper === 'twocolumn' ? ['Fig. 1', 'TABLE I', 'Fig. 2'] : ['Figure 1', 'Table 1', 'Figure 2'];
      expect(found.order.filter((name) => floats.includes(name) || name === 'entry')).toEqual([...floats, 'entry', 'entry']);
      expect(found.outside).toEqual([]);
      if (paper === 'twocolumn') expect(found.pages).toBe(1);
      else expect(Math.max(...found.empty.slice(0, -1))).toBeLessThan(0.1);
    });
  }

  it('sets a conference paper as the IEEE class does', async () => {
    expectSound(await layOut(conferenceNote()));
    const found = await browser.executeObsidian(() => {
      const root = document.querySelector('#pages')!.shadowRoot!;
      const textOf = (el: Element | null) => el!.textContent.replaceAll('\u00ad', '');
      const start = (el: Element) => {
        const range = document.createRange();
        range.setStart(document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!, 0);
        return range.getClientRects()[0]!;
      };
      const middle = ({ top, bottom }: DOMRect) => (top + bottom) / 2;
      const indentOf = (el: Element) => Math.round(start(el).left - el.closest('.lp-page-column')!.getBoundingClientRect().left);
      const paragraphs = [...root.querySelectorAll('p:not([data-split-from])')];
      const find = (text: string) => paragraphs.find((el) => textOf(el).startsWith(text))!;
      const run = root.querySelector('.lp-run-in')!;
      const table = root.querySelector('table')!;
      return {
        abstract: textOf(root.querySelector('.callout')).trim(),
        heading: textOf(run).slice(0, 30),
        isOnOneLine: Math.abs(middle(start(run.querySelector('h4')!)) - middle(start(run.querySelector('p')!))) < 3,
        indents: ['where', 'The next'].map((text) => indentOf(find(text))),
        items: [...root.querySelectorAll('li')].map((el) => ({ value: el.value, style: getComputedStyle(el).listStyleType })),
        /** Formulas on another line than the bracket before them. */
        apart: [...root.querySelectorAll('.lp-nobreak')].filter((el) => Math.abs(middle(start(el)) - middle(el.querySelector('mjx-mi')!.getBoundingClientRect())) > 9).length,
        brackets: root.querySelectorAll('.lp-nobreak').length,
        boxed: textOf(root.querySelectorAll('.callout')[1]!.querySelector('.lp-number')),
        tableSize: parseFloat(getComputedStyle(table).fontSize) * 0.75,
        rows: [...table.querySelectorAll('tbody tr')].map((row) => row.getBoundingClientRect().height),
      };
    });
    // The page hides the name that the other views show.
    expect(found.abstract).toMatch(/^Abstract\u2014We time a string\..*Index Terms\u2014Keywords: strings, waves$/s);
    expect(found.heading).toMatch(/^1\)\u2002Slow runs: The first run/);
    expect(found.isOnOneLine).toBe(true);
    expect(found.indents).toEqual([0, 13]);
    // The list goes on in the next column, where the count must not repeat the number of the broken item.
    const items = found.items.filter(({ style }) => style !== 'none');
    expect(found.items.length).toBeGreaterThan(items.length);
    expect(items).toEqual(Array.from({ length: 12 }, (_, i) => ({ value: i + 1, style: 'lp-parenthesis' })));
    expect(found.brackets).toBe(40);
    expect(found.apart).toBe(0);
    expect(found.boxed).toBe('(2)');
    // The table shrinks a little, so that no cell needs a second line.
    expect(found.tableSize).toBeGreaterThan(8 * 0.85);
    expect(found.tableSize).toBeLessThan(8);
    expect(Math.max(...found.rows)).toBeLessThan(20);
  });

  // Each length ends at another place of the last page.
  for (const words of [30, 60, 110, 170, 230, 300, 380, 450]) {
    it(`fits wide equations, and balances the last page, with ${words} more words`, async () => {
      const found = await layOut(wideNote(words));
      expectSound(found);
      const { equations, sizes, ends } = await browser.executeObsidian(() => {
        const root = document.querySelector('#pages')!.shadowRoot!;
        const boxOf = (el: Element) => el.getBoundingClientRect();
        return {
          /** Whether anything of an equation or a table lies outside its column or on its number. */
          equations: [...root.querySelectorAll('.math-block, .lp-page table')].map((el) => {
            const cell = boxOf(el.closest('.lp-page-cell')!);
            const glyphs = [...el.querySelectorAll('mjx-c, th, td')].map(boxOf);
            const number = el.closest('.lp-equation')?.querySelector('.lp-number');
            const label = number && boxOf(number.firstChild instanceof Text ? number : el);
            const start = label ? label.left + parseFloat(getComputedStyle(number).paddingLeft) : 0;
            return {
              isInside: glyphs.every(({ left, right }) => left >= cell.left - 0.5 && right <= cell.right + 0.5),
              isClear: !label || glyphs.every(({ right, bottom }) => right <= start || bottom <= label.top + 0.5),
            };
          }),
          sizes: [...root.querySelectorAll('.math-block')].map((el) => parseFloat(getComputedStyle(el).fontSize) * 0.75),
          /** Where the content of each column ends, for each page. */
          ends: [...root.querySelectorAll('.lp-page')].map((page) =>
            [...page.querySelectorAll('.lp-page-column')].map((column) => {
              const bottoms = [...column.children].map((el) => boxOf(el).bottom);
              return Math.max(...bottoms, boxOf(column).top);
            }),
          ),
        };
      });
      expect(equations.length).toBe(12);
      expect(equations.filter(({ isInside, isClear }) => !isInside || !isClear)).toEqual([]);
      // Equations that need no more than 85 percent have no warning.
      const lines = wideNote(words).split('\n');
      const small = sizes.filter((size) => size < 8.5);
      expect(small.length).toBeGreaterThan(0);
      expect(found.warnings.filter(({ message }) => message.includes('equation')).length).toBeGreaterThanOrEqual(small.length);
      expect(found.warnings.map(({ line }) => lines[line]!.slice(0, 6))).toEqual(['$$', '$$', '$$', 'Table:']);
      // The columns of the last page end within two lines of each other.
      const [left, right] = ends.at(-1)!;
      expect(Math.abs(left! - right!)).toBeLessThan(33);
      for (const page of ends.slice(0, -1)) expect(Math.abs(page[0]! - page[1]!)).toBeLessThan(60);
    });
  }

  it('shows the right page in a link, also when the number gets a second digit', async () => {
    const link = 'It is on page [[#^eq-wave-12|page]].';
    expectSound(await layOut(longNote({ sections: 12 }).replace('## Experiment 1\n\n^sec-1', `$&\n\n${link}`)));
    const [shown, real] = await browser.executeObsidian(() => {
      const root = document.querySelector('#pages')!.shadowRoot!;
      const link = root.querySelector('a[data-page-of]')!;
      return [link.textContent, root.querySelector(link.getAttribute('href')!)!.closest('.lp-page')!.querySelector('.lp-page-number')!.textContent];
    });
    expect(shown).toBe(real);
    expect(Number(shown)).toBeGreaterThan(9);
  });

  it('gives a picture with a known size its place before the picture has loaded', async () => {
    const found = await browser.executeObsidian(async () => {
      const { composePages, css } = (window as unknown as PageWindow).pageCode;
      const text = createEl('p', { text: 'The text before the picture. '.repeat(400) });
      const el = createEl('figure');
      const image = el.createEl('img', { attr: { width: 300, height: 180 } });
      image.src = `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="30" height="18"><path d="M0 ${Math.random()}h9"/></svg>`;
      const compose = async () => {
        const { pages } = await composePages([{ line: 0, el: text }, { line: 1, el, float: true }, { line: 2, el: text }], { css, columns: 2 });
        return pages.flatMap((page) => [...page.querySelectorAll('.lp-page-column')].map((column) => column.textContent.length));
      };
      const early = [image.complete, await compose()];
      await image.decode();
      return { early, late: [image.complete, await compose()] };
    });
    expect(found.early[0]).toBe(false);
    expect(found.late).toEqual([true, found.early[1]]);
  });

  it('chooses better lines than the browser, and fills them', async () => {
    const found: Record<string, { pages: Gaps; browser: Gaps; softHyphens: number }> = {};
    for (const [name, text] of Object.entries({ long: longNote({ sections: 12 }), hard: hardNote(), float: floatNote(), lines: linesNote() })) {
      await obsidianPage.write('long.md', text);
      found[name] = await browser.executeObsidian(async () => {
        const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
        const blocks = await render('long.md');
        const layout = await composePages(blocks, { css, columns: 2 });
        const host = document.body.createDiv({ attr: { style: 'position: fixed; left: 0; top: 0' } });
        const root = host.attachShadow({ mode: 'open' });
        root.createEl('style', { text: layout.css });

        /** The spaces in all justified lines, in em, without the last line of a paragraph. */
        const gapsIn = (paragraphs: Iterable<HTMLElement>) => {
          const all: number[] = [];
          let outside = 0;
          const range = document.createRange();
          for (const paragraph of paragraphs) {
            if (paragraph.parentElement!.closest('.callout, .lp-run-in') || getComputedStyle(paragraph).direction === 'rtl') continue;
            const end = paragraph.getBoundingClientRect().right;
            const em = parseFloat(getComputedStyle(paragraph).fontSize);
            const lines: { bottom: number; right: number; gaps: number[] }[] = [];
            const texts = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
            while (texts.nextNode()) {
              const node = texts.currentNode as Text;
              if (node.parentElement!.closest('mjx-container, sup, code')) continue;
              for (const { 0: part, index } of node.data.matchAll(/ +|[^ ]+/g)) {
                range.setStart(node, index);
                range.setEnd(node, index + part.length);
                for (const { width, right, bottom } of range.getClientRects()) {
                  let line = lines.find((other) => Math.abs(other.bottom - bottom) < 5);
                  if (!line) lines.push((line = { bottom, right: 0, gaps: [] }));
                  if (part[0] !== ' ') line.right = Math.max(line.right, right);
                  else if (width > 0) line.gaps.push(width / em);
                }
              }
            }
            for (const { right, gaps } of lines) {
              if (right > end + 0.5) outside++;
              if (right > end - 1) all.push(...gaps);
            }
          }
          // The IEEE class calls a space of 0.5 em the widest good one. 100 is the badness of a line at that limit.
          return { widest: Math.max(...all), loose: all.filter((gap) => gap > 0.5).length, badness: all.reduce((sum, gap) => sum + 100 * Math.max((gap - 0.35) / 0.15, (0.35 - gap) / 0.12) ** 3, 0), outside };
        };
        const column = root.createDiv({ cls: 'lp-text', attr: { style: 'width: 251.04pt' } });
        column.append(...blocks.map(({ el }) => el.cloneNode(true)));
        const own = gapsIn(column.findAll('p'));
        column.remove();
        root.append(...layout.pages);
        const pages = gapsIn(root.querySelectorAll<HTMLElement>('p'));
        const softHyphens = layout.pages.flatMap((page) => [...page.textContent.matchAll(/\u00ad/g)]).length;
        host.remove();
        return { pages, browser: own, softHyphens };
      });
    }
    for (const [name, { pages, browser: own, softHyphens }] of Object.entries(found)) {
      const show = ({ widest, loose, badness }: Gaps) => `${widest.toFixed(2)} em, ${loose}, ${badness.toFixed(0)}`;
      console.log(`Widest space, loose spaces, badness in "${name}": ${show(pages)}; by the browser ${show(own)}`);
      expect({ softHyphens, outside: pages.outside }).toEqual({ softHyphens: 0, outside: 0 });
      expect(pages.badness).toBeLessThan(own.badness);
      expect(pages.widest).toBeLessThan(own.widest);
    }
    const loose = (side: 'pages' | 'browser') => Object.values(found).reduce((sum, { [side]: { loose } }) => sum + loose, 0);
    expect(loose('pages')).toBeLessThan(loose('browser'));
  });

  it('breaks the lines of a note as before, whatever notes had their lines first', async () => {
    const columns = async (seed: number, paper: 'article' | 'twocolumn') => {
      await obsidianPage.write('long.md', longNote({ sections: 6, seed }));
      return await browser.executeObsidian(async (_, paper) => {
        const { composePages, templates, render } = (window as unknown as PageWindow).pageCode;
        const { pages } = await composePages(await render('long.md'), templates[paper]);
        return pages.flatMap((page) => [...page.querySelectorAll('.lp-page-cell')].map((cell) => cell.textContent));
      }, paper);
    };
    await columns(280, 'twocolumn');
    const second = await columns(295, 'twocolumn');
    // Another template makes the code forget the widths of all words.
    await columns(280, 'article');
    expect(await columns(295, 'twocolumn')).toEqual(second);
  });

  it('keeps the text of paragraphs that are hard to break', async () => {
    const found = await layOut(linesNote());
    expectSound(found);
    const lines = await browser.executeObsidian(() => {
      const paragraphs = [...document.querySelector('#pages')!.shadowRoot!.querySelectorAll<HTMLElement>('p')];
      const isFixed = (start: string) => paragraphs.find(({ textContent }) => textContent.startsWith(start))!.matches('.lp-lines');
      const nested = document.querySelector('#pages')!.shadowRoot!.querySelector('li li')!;
      return { rightToLeft: isFixed('ریسمان'), japanese: isFixed('弦は'), address: isFixed('When the'), nested: nested.matches('.lp-lines') };
    });
    expect(lines).toEqual({ rightToLeft: false, japanese: false, address: true, nested: true });
  });

  it('keeps a word that is too long for hyphens inside its column', async () => {
    const word = 'acgt'.repeat(5000);
    await obsidianPage.write('long.md', `---\npaper: twocolumn\n---\n\nThe sequence ${word} is long.\n`);
    const found = await browser.executeObsidian(async () => {
      const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
      const layout = await composePages(await render('long.md'), { css, columns: 2 });
      const host = document.body.createDiv({ attr: { style: 'position: fixed; left: 0; top: 0' } });
      const root = host.attachShadow({ mode: 'open' });
      root.createEl('style', { text: layout.css });
      root.append(...layout.pages);
      const columns = [...root.querySelectorAll<HTMLElement>('.lp-page-column')];
      const result = { text: columns.map((column) => column.textContent).join(''), outside: columns.filter((column) => column.scrollWidth > column.clientWidth).length };
      host.remove();
      return result;
    });
    expect(found.outside).toBe(0);
    expect(found.text).toContain(word);
  });

  it('breaks lines and columns at the same places on every screen', async () => {
    await obsidianPage.write('long.md', longNote({ sections: 6 }));
    const breaks = async (deviceScaleFactor: number) => {
      await browser.sendCommand('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor, mobile: false });
      await loadPageCode(); // The code that is there knows the lines of the last layout.
      return await browser.executeObsidian(async () => {
        const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
        const { pages } = await composePages(await render('long.md'), { css, columns: 2 });
        return pages.flatMap((page) => [...page.querySelectorAll('.lp-page-column')].map((column) => column.textContent));
      });
    };
    const normal = await breaks(1);
    expect(normal.length).toBeGreaterThan(10);
    for (const factor of [1.25, 1.5, 2]) {
      expect((await breaks(factor)).findIndex((text, i) => text !== normal[i])).toBe(-1);
    }
    await browser.sendCommand('Emulation.clearDeviceMetricsOverride', {});
  });

  const NOTES = { long: () => longNote({ sections: 6 }), 'one column': () => longNote({ sections: 6 }).replace('twocolumn', 'article'), short: () => shortNote('article'), hard: hardNote, float: floatNote, wide: wideNote, lines: linesNote, conference: conferenceNote };

  for (const [name, note] of Object.entries(NOTES)) {
    it(`gives the same pages after an edit as a new layout, in "${name}"`, async () => {
      let state = Number(process.env['SEED'] ?? 7);
      const random = (count: number) => (state = (state * 48271) % 2147483647) % count;
      const start = `${note()}\n[^new-0]: A new remark.\n\n[^new-1]: Another one.\n\n[^new-2]: A third one.\n`;
      let text = start;
      const kept: number[] = [];
      const paper = /paper: (\w+)/.exec(text)![1] as 'article' | 'twocolumn';
      await obsidianPage.write('photo.svg', PHOTO);
      await obsidianPage.write('long.md', text);
      for (let i = 0; i < 12; i++) {
        const result = await browser.executeObsidian(async ({ app }, i, text, paper) => {
          await app.vault.modify(app.vault.getFileByPath('long.md')!, text);
          const { composePages, templates, render } = (window as unknown as PageWindow).pageCode;
          type Layout = Awaited<ReturnType<typeof composePages>>;
          const state = window as unknown as { last?: Layout };
          const old: HTMLElement[] = i === 0 ? [] : state.last!.pages;
          const template = templates[paper];
          const blocks = await render('long.md');
          // A new key can stop a layout at any time.
          const cancel = new AbortController();
          window.setTimeout(() => cancel.abort(), (i % 4) * 8);
          const stopped = await composePages(blocks, template, cancel.signal, i === 0 ? undefined : state.last).catch(() => undefined);
          const last = (state.last = await composePages(blocks, template, undefined, stopped ?? (i === 0 ? undefined : state.last)));

          // Each layout gives its own names to the parts of a block that continues.
          const show = ({ pages, css, warnings }: Layout) => [
            ...pages.map((page) => page.outerHTML.replaceAll(/ (aria-owns="[^"]*"|id="(frag|[^"]*~)[^"]*"|class="")/g, '')),
            css,
            JSON.stringify(warnings),
          ];
          const [parts, whole] = [show(last), show(await composePages(blocks, template))];
          const at = parts.findIndex((part, i) => part !== whole[i]);
          let from = 0;
          while (at >= 0 && parts[at]![from] === whole[at]?.[from]) from++;
          const near = (all: string[]) => `${all.length} parts, in part ${at}: ${all[at]?.slice(Math.max(from - 60, 0), from + 80)}`;
          return {
            isSame: at < 0 && parts.length === whole.length,
            difference: `${near(parts)} | ${near(whole)}`,
            kept: last.pages.filter((page) => old.includes(page)).length,
          };
        }, i, text, paper);
        expect(result.isSame ? '' : `After edit ${i}: ${result.difference}`).toBe('');
        kept.push(result.kept);
        text = editNote(i % 6 === 5 ? start : text, random);
      }
      if (name === 'long') expect(Math.max(...kept)).toBeGreaterThan(0);
    });
  }

  it('stops when it is cancelled, and leaves nothing behind', async () => {
    await obsidianPage.write('long.md', longNote());
    const found = await browser.executeObsidian(async () => {
      const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
      const blocks = await render('long.md');
      const before = [document.body.childElementCount, document.adoptedStyleSheets.length];
      let start = performance.now();
      await composePages(blocks, { css, columns: 2 });
      const whole = performance.now() - start;
      const cancel = new AbortController();
      start = performance.now();
      window.setTimeout(() => cancel.abort(), 30);
      const outcome = await composePages(blocks, { css, columns: 2 }, cancel.signal).catch((reason: Error) => reason.name);
      return {
        outcome,
        isEarly: performance.now() - start < whole,
        before,
        after: [document.body.childElementCount, document.adoptedStyleSheets.length],
      };
    });
    expect(found.outcome).toBe('AbortError');
    expect(found.isEarly).toBe(true);
    expect(found.after).toEqual(found.before);
  });

  it('does not let the theme change the pages', async () => {
    await obsidianPage.write('long.md', longNote({ sections: 2 }));
    const withTheme = await browser.executeObsidian(async () => {
      const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
      const theme = document.head.createEl('style', { text: 'p, div, li { font-size: 40px !important; }' });
      const { pages } = await composePages(await render('long.md'), { css, columns: 2 });
      theme.remove();
      return pages.length;
    });
    expect(withTheme).toBe((await layOut(longNote({ sections: 2 }))).pages);
  });
});

/** What the pane shows, without the engine's changes at the end of a column. */
interface Pane {
  message: string;
  pages: number;
  text: string;
  numbers: string[];
  scrollTop: number;
}

/** Waits until `isReady` accepts the pane. */
async function pane(isReady: (pane: Pane) => boolean, what: string): Promise<Pane> {
  let found!: Pane;
  await browser.waitUntil(
    async () => {
      found = await browser.executeObsidian(({ app }) => {
        const { containerEl } = app.workspace.getLeavesOfType('draftar-pages')[0]!.view;
        const scroller = containerEl.querySelector('.draftar-pages-scroll')!;
        const root = scroller.firstElementChild!.shadowRoot!;
        const pages = [...root.querySelectorAll('.lp-page')];
        return {
          message: containerEl.querySelector('[role=status]')!.textContent,
          pages: pages.length,
          text: pages.map((page) => page.textContent.replace(/[\u00ad\u2010]/g, '')).join(' '),
          numbers: [...root.querySelectorAll('.lp-number')].map((el) => el.textContent),
          scrollTop: scroller.scrollTop,
        };
      });
      return isReady(found);
    },
    { timeout: 20_000, timeoutMsg: `The pane does not show ${what}` },
  );
  return found;
}

async function openPane(path: string): Promise<void> {
  await obsidianPage.openFile(path);
  await browser.waitUntil(async () => await browser.executeObsidianCommand('draftar:open-pages').then(() => true, () => false));
}

/** Puts text in front of the first place of `before` in `pane.md`. */
async function insert(before: string, text: string): Promise<void> {
  await browser.executeObsidian(
    ({ app }, before, text) => {
      const views = app.workspace.getLeavesOfType('markdown').map(({ view }) => view as MarkdownView);
      const { editor } = views.find(({ file }) => file?.path === 'pane.md')!;
      editor.replaceRange(text, editor.offsetToPos(editor.getValue().indexOf(before)));
    },
    before,
    text,
  );
}

describe('pages pane', function () {
  this.timeout(120_000);

  before(async () => {
    // The pages of the tests above cover the window.
    await browser.execute(() => document.querySelector('#pages')?.remove());
  });

  after(async () => {
    await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));
  });

  it('shows the active paper, with the text for paper only', async () => {
    await openPane('article.md');
    const { text } = await pane(({ text }) => text.includes('We thank the reviewers.'), 'the end of the note');
    expect(text).toContain('Damped waves on a plucked string');
    expect(text).toContain('This remark is only on paper.');
    expect(text).not.toContain('only on a screen');
    const [numbers, count] = await browser.executeObsidian(({ app }) => {
      const { containerEl } = app.workspace.getLeavesOfType('draftar-pages')[0]!.view;
      const root = containerEl.querySelector('.draftar-pages-scroll')!.firstElementChild!.shadowRoot!;
      const shown = [...root.querySelectorAll<HTMLElement>('.lp-page-number')].filter((el) => el.offsetHeight > 0);
      return [shown.map((el) => el.textContent), root.querySelectorAll('.lp-page').length] as const;
    });
    expect(numbers).toEqual(Array.from({ length: count }, (_, i) => String(i + 1)));
    // The cursor stays in the note.
    expect(await browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)?.file?.path)).toBe('article.md');
    // It follows another paper, and it keeps that when the author looks at a note of another kind.
    await obsidianPage.openFile('labels.md');
    await pane(({ text }) => text.includes('Last paragraph with a footnote.'), 'the next paper');
    await obsidianPage.openFile('normal.md');
    await browser.pause(500);
    await pane(({ text }) => text.includes('Last paragraph with a footnote.'), 'the last paper');
  });

  it('numbers all later blocks again after an edit, and keeps its place', async () => {
    await obsidianPage.write('pane.md', longNote({ sections: 6 }));
    await openPane('pane.md');
    const before = await pane(({ text }) => text.includes('Experiment 6'), 'the new note');
    expect(before.numbers).toEqual(['(1)', '(2)', '(3)', '(4)', '(5)', '(6)']);
    const place = await browser.executeObsidian(async ({ app }) => {
      const scroller = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll')!;
      scroller.scrollTop = 700;
      await sleep(200);
      return scroller.scrollTop;
    });
    expect(place).toBeGreaterThan(100);
    await insert('$$\nu_{2}', '$$\nq = 1\n$$\n\n^eq-new\n\nIt uses [[#^eq-new]], and [[#^eq-wave-6]] comes later.\n\n');
    const after = await pane(({ numbers }) => numbers.length === 7, 'the new equation');
    expect(after.numbers).toEqual(['(1)', '(2)', '(3)', '(4)', '(5)', '(6)', '(7)']);
    expect(after.text).toContain('It uses Eq. (2), and Eq. (7) comes later.');
    expect(after.scrollTop).toBe(place);
  });

  it('looks the same in every theme', async () => {
    const look = async () =>
      await browser.executeObsidian(({ app }) => {
        const root = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
        const page = root.querySelector('.lp-page')!;
        return [...page.querySelectorAll('p, h2, .lp-title, .lp-page-column')].map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          const { color, fontFamily, fontSize } = getComputedStyle(el);
          return [Math.round(x), Math.round(y), Math.round(width), Math.round(height), color, fontFamily, fontSize].join(' ');
        });
      });
    await pane(({ pages }) => pages > 3, 'the pages');
    const before = await look();
    expect(before.length).toBeGreaterThan(10);
    await browser.executeObsidian(() => {
      document.body.classList.toggle('theme-dark');
      document.body.classList.toggle('theme-light');
      // Only the text styles of a theme, because other sizes of the window would also resize the pane.
      document.head.createEl('style', { attr: { id: 'theme-test' }, text: 'p, h2, div.lp-title { font: 30px monospace !important; color: red !important; }' });
    });
    const after = await look();
    await browser.executeObsidian(() => {
      document.querySelector('#theme-test')!.remove();
      document.body.classList.toggle('theme-dark');
      document.body.classList.toggle('theme-light');
    });
    expect(after).toEqual(before);
  });

  it('shows the still of a live figure, also after the author allows it to run', async () => {
    const still = async () =>
      await browser.executeObsidian(async ({ app }) => {
        const image = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl
          .querySelector('.draftar-pages-scroll > div')!.shadowRoot!.querySelector<HTMLImageElement>('img[data-still="^fig-canvas"]')!;
        await image.decode();
        const canvas = createEl('canvas', { attr: { width: 10, height: 10 } });
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0, 10, 10);
        return { left: [...context.getImageData(2, 5, 1, 1).data], right: [...context.getImageData(7, 5, 1, 1).data], width: image.width, height: image.height };
      });
    await openPane('figures.md');
    const { text } = await pane(({ text }) => text.includes('Figure 1.'), 'the figures');
    expect(text).toMatch(/Figure 1\. A canvas with the value .+\./);
    expect(text).toMatch(/Figure 4\. Inside a callout\./);
    expect((await still()).left).not.toEqual([200, 0, 0, 255]);
    await browser.executeObsidian(async ({ app }) => {
      const { figures } = (app as unknown as { plugins: { plugins: Record<string, DraftarPlugin> } }).plugins.plugins['draftar']!;
      const note = await app.vault.read(app.vault.getFileByPath('figures.md')!);
      await figures.trust.load();
      const code = /---\n(export function frame\(\{ ctx, w, h, p \}\)[^]*?)\n```/.exec(note)![1]!;
      figures.trust.add('figures.md', { code, data: [], isWidget: false });
    });
    await browser.waitUntil(async () => (await still()).left[0] === 200, { timeout: 20_000, timeoutMsg: 'The still does not appear' });
    // The figure fills half of its width.
    expect(await still()).toEqual({ left: [200, 0, 0, 255], right: [0, 0, 0, 0], width: 576, height: 100 });
  });

  /** The parts of the page that show the block of a source line, and where the pane shows them. */
  const partsOf = async (line: number) =>
    await browser.executeObsidian(({ app }, line) => {
      const { containerEl } = app.workspace.getLeavesOfType('draftar-pages')[0]!.view;
      const scroller = containerEl.querySelector('.draftar-pages-scroll')!;
      const pane = scroller.getBoundingClientRect();
      return [...scroller.firstElementChild!.shadowRoot!.querySelectorAll<HTMLElement>(`[data-line="${line}"]`)].map((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return { isShown: bottom > pane.top && top < pane.bottom, text: el.textContent.replace(/[\u00ad\u2010]/g, '') };
      });
    }, line);
  /** Clicks the middle of a part with a real mouse event. */
  const click = async (line: number, part = 0, selector = '') => {
    const at = await browser.executeObsidian(async ({ app }, line, part, selector) => {
      const root = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      const block = root.querySelectorAll(`[data-line="${line}"]`)[part]!;
      const el = selector ? block.querySelector(selector)! : block;
      el.scrollIntoView({ block: 'center' });
      await sleep(100);
      const { x, y, width, height } = el.getClientRects()[0]!; // A link can break.
      return { x: x + width / 2, y: y + height / 2 };
    }, line, part, selector);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await browser.sendCommand('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    }
    await browser.pause(100);
  };
  const cursor = async (path = 'links.md') =>
    await browser.executeObsidian(({ app }, path) => {
      const { editor } = app.workspace.getLeavesOfType('markdown').map(({ view }) => view as MarkdownView).find(({ file }) => file?.path === path)!;
      const { line } = editor.getCursor();
      return { line, text: editor.getLine(line) };
    }, path);
  const show = async (line: number, ch: number) => {
    await browser.executeObsidian(({ app, obsidian }, line, ch) => {
      const leaf = app.workspace.getLeavesOfType('markdown').find(({ view }) => (view as MarkdownView).file?.path === 'links.md')!;
      app.workspace.setActiveLeaf(leaf, { focus: true });
      app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line, ch });
    }, line, ch);
    await browser.executeObsidianCommand('draftar:show-line-in-pages');
    await browser.pause(300);
  };

  it('goes from the page to the source line and back', async () => {
    const text = longNote({ sections: 6 });
    await obsidianPage.write('links.md', text);
    await openPane('links.md');
    await pane(({ text, pages }) => pages > 4 && text.includes('Experiment 6'), 'the note');
    const lines = text.split('\n');
    const lineOf = (start: string) => lines.findIndex((line) => line.startsWith(start));
    // A paragraph that goes on in the next column.
    const split = await browser.executeObsidian(({ app }) => {
      const root = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      return [...root.querySelectorAll<HTMLElement>('p[data-split-from][data-line]')].filter((el) => !el.closest('.lp-notes')).map((el) => Number(el.dataset['line'])).at(1)!;
    });
    expect((await partsOf(split)).length).toBe(2);
    const figure = lineOf('![[string.svg|String 4');
    const note = lineOf('[^9]: ');
    for (const [line, part, selector] of [[split, 0], [split, 1], [figure, 0, 'img'], [figure, 0, 'figcaption'], [note, 0]] as const) {
      await click(line, part, selector);
      expect(await cursor()).toEqual({ line, text: lines[line] });
    }

    const isShown = async (line: number) => (await partsOf(line)).map(({ isShown }) => isShown);
    for (const line of [figure, note, 0]) {
      await show(line, 0);
      expect(await isShown(line)).toEqual([true]);
    }
    // The two parts are never in the middle of the pane together.
    const middle = async () =>
      await browser.executeObsidian(({ app }, line) => {
        const scroller = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll')!;
        const { top, height } = scroller.getBoundingClientRect();
        const off = [...scroller.firstElementChild!.shadowRoot!.querySelectorAll(`[data-line="${line}"]`)].map((el) => {
          const box = el.getBoundingClientRect();
          return Math.abs((box.top + box.bottom) / 2 - top - height / 2);
        });
        return off.indexOf(Math.min(...off));
      }, split);
    await show(split, 5);
    expect(await middle()).toBe(0);
    await show(split, lines[split]!.length - 5);
    expect(await middle()).toBe(1);

    // The pages are older than the note for a moment, and the click still finds the line.
    await browser.executeObsidian(({ app }, split) => {
      const view = app.workspace.getLeavesOfType('markdown').find(({ view }) => (view as MarkdownView).file?.path === 'links.md')!.view as MarkdownView;
      view.editor.replaceRange('New.\n\nMore.\n\n', { line: 8, ch: 0 });
      const root = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      root.querySelector<HTMLElement>(`[data-line="${split}"]`)!.click();
    }, split);
    expect(await cursor()).toEqual({ line: split + 4, text: lines[split] });
    await pane(({ text }) => text.includes('More.'), 'the edit');
    await click(note + 4);
    expect(await cursor()).toEqual({ line: note + 4, text: lines[note] });
  });

  it('opens the pages at the line of the cursor', async () => {
    await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));
    const { line } = await cursor();
    expect(line).toBeGreaterThan(100);
    await show(line, 0);
    await pane(({ pages }) => pages > 4, 'the note');
    expect((await partsOf(line)).some(({ isShown }) => isShown)).toBe(true);
    const { scrollTop } = await pane(() => true, '');
    expect(scrollTop).toBeGreaterThan(100);
  });

  it('leaves the spaces of a table as they are when a click goes there', async () => {
    const text = '---\npaper: article\n---\n\nFirst\n\n| A | B |\n| - | - |\n| wide cell | 2 |\n\nMiddle\n\n|  | C |\n| - | - |\n| another cell | 4 |\n\nLast\n';
    await obsidianPage.write('uneven.md', text);
    await openPane('uneven.md');
    await pane(({ text }) => text.includes('Middle') && text.includes('Last'), 'the tables');
    // Obsidian draws a table late, and only a table that it drew can change.
    await browser.$('.workspace-leaf.mod-active .cm-table-widget td', { strict: false }).waitForExist();
    for (const line of [6, 12]) {
      await click(line);
      await browser.pause(300);
      expect((await cursor('uneven.md')).line).toBe(line);
      expect(await browser.executeObsidian(({ app }) => (app.workspace.getLeavesOfType('markdown').map(({ view }) => view as MarkdownView).find(({ file }) => file?.path === 'uneven.md')!.editor.getValue()))).toBe(text);
    }
    await obsidianPage.openFile('links.md');
    await pane(({ text }) => text.includes('Experiment 6'), 'the note before');
  });

  it('follows links inside the pages, and leaves the cursor', async () => {
    const before = await cursor();
    const line = await browser.executeObsidian(({ app }) => {
      const scroller = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll')!;
      scroller.scrollTop = scroller.scrollHeight;
      const links = [...scroller.firstElementChild!.shadowRoot!.querySelectorAll('p[data-line] a.internal-link')];
      return Number(links.findLast((link) => link.textContent === 'the first experiment')!.closest<HTMLElement>('[data-line]')!.dataset['line']);
    });
    await click(line, 0, 'a:last-of-type');
    expect(await cursor()).toEqual(before);
    const { scrollTop } = await pane(() => true, '');
    expect(scrollTop).toBeLessThan(400);
  });

  it('shows citations as numbers, with a card and a list that goes on in the next column', async () => {
    const keys = Array.from({ length: 60 }, (_, i) => `wave${i + 1}`);
    const entry = (key: string, i: number) =>
      `@article{${key}, author = {Strand, Ada and Lee, Bo}, title = {Waves on string number ${i + 1} and the loss of energy to the air}, journal = {Journal of Wave Studies}, year = {2020}, url = {https://example.org/a-very-long-address-without-any-place-to-break/${key}}}`;
    await browser.executeObsidian(async ({ app }, bib) => void (await app.vault.create('pane.bib', bib)), keys.map(entry).join('\n'));
    const cited = [...keys.map((key) => `A string moves [@${key}].`), 'A caption can cite too.[^n]', '[^n]: As in [@wave2; @wave3].'];
    await obsidianPage.write('cited.md', `---\npaper: twocolumn\nbibliography: pane.bib\n---\n\n${cited.join('\n\n')}\n`);
    await openPane('cited.md');
    const { text } = await pane(({ text }) => text.includes('[60] '), 'the reference list');
    expect(text).toContain('A string moves [60].');
    expect(text).toContain('As in [2], [3].');
    expect(text).not.toContain('@');
    const found = await browser.executeObsidian(async ({ app }) => {
      const root = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      const entries = [...root.querySelectorAll('.lp-entry')];
      const columns = new Set(entries.map((el) => el.closest('.lp-page-column')));
      const isInside = entries.every((el) => {
        const box = el.closest('.lp-page-column')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()].every(({ right, bottom }) => right <= box.right + 0.5 && bottom <= box.bottom + 0.5);
      });
      const link = root.querySelector<HTMLElement>('a.lp-cite[data-key="wave50"]')!;
      link.scrollIntoView({ block: 'center' });
      await sleep(100);
      const { x, y, width, height } = link.getBoundingClientRect();
      return { columns: columns.size, isInside, at: { x: x + width / 2, y: y + height / 2 } };
    });
    expect(found.isInside).toBe(true);
    expect(found.columns).toBeGreaterThan(1);
    await browser.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...found.at });
    const card = browser.$('.hover-popover .draftar-card');
    await card.waitForDisplayed();
    expect(await card.getText()).toContain('string number 50');
    // Obsidian looks twice a second whether the mouse is still there.
    await browser.pause(1200);
    expect(await card.isDisplayed()).toBe(true);
    await browser.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: found.at.x, y: found.at.y + 150 });
    await card.waitForDisplayed({ reverse: true });
    for (const type of ['mousePressed', 'mouseReleased']) {
      await browser.sendCommand('Input.dispatchMouseEvent', { type, ...found.at, button: 'left', clickCount: 1 });
    }
    await browser.waitUntil(
      async () =>
        await browser.executeObsidian(({ app }) => {
          const scroller = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll')!;
          const pane = scroller.getBoundingClientRect();
          const { top, bottom } = scroller.firstElementChild!.shadowRoot!.querySelector('.lp-entry[data-key="wave50"]')!.getBoundingClientRect();
          return top >= pane.top && bottom <= pane.bottom;
        }),
      { timeoutMsg: 'The entry does not appear' },
    );
  });

  it('plays a live figure in place of its still, and asks before it runs new code', async () => {
    await openPane('figures.md');
    await pane(({ text }) => text.includes('Figure 1.'), 'the figures');
    const line = await browser.executeObsidian(({ app }) => {
      const view = app.workspace.getLeavesOfType('markdown').map(({ view }) => view as MarkdownView).find(({ file }) => file?.path === 'figures.md')!;
      const lines = view.getViewData().split('\n');
      view.editor.setCursor({ line: 5, ch: 0 });
      return lines.indexOf('caption: An SVG string.') - 1;
    });
    const live = async () =>
      await browser.executeObsidian(({ app }) => {
        const host = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!;
        const el = host.querySelector('.draftar-figure');
        if (!el) return null;
        const still = host.shadowRoot!.querySelector('slot')!.previousElementSibling!.getBoundingClientRect();
        const canvas = el.querySelector('canvas')!;
        const box = el.querySelector('.draftar-figure-picture')!.getBoundingClientRect();
        return {
          asks: el.querySelector<HTMLElement>('.draftar-figure-prompt')!.isShown(),
          time: canvas.isShown() ? parseFloat(el.querySelector('output')?.textContent ?? '0') : 0,
          isInPlace: Math.abs(box.left - still.left) + Math.abs(box.top - still.top) + Math.abs(box.width - still.width) + Math.abs(box.height - still.height) < 2,
        };
      });
    await click(line, 0, 'img');
    await browser.waitUntil(async () => (await live())?.asks, { timeoutMsg: 'The figure does not ask' });
    expect(await live()).toEqual({ asks: true, time: 0, isInPlace: true });
    await browser.executeObsidian(({ app }) => {
      const { figures } = (app as unknown as { plugins: { plugins: Record<string, DraftarPlugin> } }).plugins.plugins['draftar']!;
      const code = /An SVG string[^]*?---\n([^]*?)\n```/.exec(app.workspace.getLeavesOfType('markdown').map(({ view }) => view as MarkdownView).find(({ file }) => file?.path === 'figures.md')!.getViewData())![1]!;
      figures.trust.add('figures.md', { code, data: [], isWidget: false });
    });
    await browser.waitUntil(async () => ((await live())?.time ?? 0) > 0.3, { timeout: 20_000, timeoutMsg: 'The figure does not move' });
    expect(await live()).toMatchObject({ asks: false, isInPlace: true });
    // Its controls and its picture do not move the cursor.
    await browser.executeObsidian(({ app }) => {
      app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector<HTMLElement>('.draftar-pages-figure button[aria-label=Pause]')!.click();
    });
    expect(await live()).not.toBeNull();
    await click(line, 0, 'slot');
    expect(await live()).toBeNull();
    expect((await cursor('figures.md')).line).toBe(5);
  });

  it('shows a picture or a notice for every kind of live figure', async () => {
    const live = (settings: string, code = 'export default () => {};') => ['```live', ...settings.split('\n'), '---', code, '```'];
    const parts = [
      live('caption: Scene'),
      live('caption: Widget\ntype: widget'),
      live('caption: Picture\ntype: widget\nimage: string.svg'),
      live('caption: Data\ndata: missing.csv'),
      live('caption: Wrong\nheight: no'),
      ['```live', 'caption: No rule', '```'],
      live('caption: Quoted').map((line) => `> ${line}`),
      ['- An item', '', ...live('caption: Listed').map((line) => `  ${line}`)],
    ];
    const text = `---\npaper: twocolumn\n---\n\n${parts.map((lines) => lines.join('\n')).join('\n\n')}\n`;
    await obsidianPage.write('kinds.md', text);
    await openPane('kinds.md');
    await pane(({ pages }) => pages > 0, 'the note');
    const read = () =>
      browser.executeObsidian(({ app }) => {
        const { containerEl } = app.workspace.getLeavesOfType('draftar-pages')[0]!.view;
        const root = containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
        return {
          // An empty picture keeps the place of a figure until it is drawn.
          kinds: [...root.querySelectorAll('img')].map((image) => {
            const kind = image.src.length < 200 ? 'nothing' : image.src.includes('This%20figure%20is%20missing') ? 'notice' : 'picture';
            return `${image.closest('figure')?.querySelector('figcaption')?.textContent ?? 'No caption'}: ${kind}`;
          }),
          live: root.querySelectorAll('.draftar-figure, pre').length,
        };
      });
    await browser.waitUntil(async () => !(await read()).kinds.join().includes('nothing'), { timeoutMsg: 'A figure shows nothing' });
    const names = ['Fig. 1. Scene', 'Fig. 2. Widget', 'No caption', 'Fig. 3. Picture', 'Fig. 4. Data', 'Fig. 5. Wrong', 'Fig. 6. No rule', 'No caption'];
    expect(await read()).toEqual({ kinds: names.map((name) => `${name}: ${name.includes('Picture') ? 'picture' : 'notice'}`), live: 0 });
  });

  it('gives whole words to a copy', async () => {
    await openPane('pane.md');
    await pane(({ pages }) => pages > 0, 'the note');
    await pane(({ text }) => text.includes('Experiment 6'), 'the note');
    const copied = await browser.executeObsidian(({ app }) => {
      const { containerEl } = app.workspace.getLeavesOfType('draftar-pages')[0]!.view;
      const root = containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      const selection = (root as ShadowRoot & { getSelection(): Selection }).getSelection();
      return [...root.querySelectorAll<HTMLElement>('p:has(.lp-hyphen)')].map((paragraph) => {
        selection.selectAllChildren(paragraph);
        const text = selection.toString();
        selection.removeAllRanges();
        const whole = paragraph.cloneNode(true) as HTMLElement;
        whole.findAll('.lp-hyphen').forEach((hyphen) => hyphen.remove());
        return [text, whole.textContent].map((words) => words.replace(/\s+/g, ''));
      });
    });
    expect(copied.length).toBeGreaterThan(0);
    for (const [text, expected] of copied) expect(text).toBe(expected);
  });

  it('works in a window of its own', async () => {
    await openPane('pane.md');
    await pane(({ text }) => text.includes('Experiment 6'), 'the note');
    await browser.executeObsidian(({ app }) => {
      app.workspace.moveLeafToPopout(app.workspace.getLeavesOfType('draftar-pages')[0]!);
    });
    await browser.pause(500);
    await insert('We measured', 'Fresh words. ');
    await pane(({ text }) => text.includes('Fresh words.'), 'the edit in its window');
    const found = await browser.executeObsidian(({ app }) => {
      const { containerEl } = app.workspace.getLeavesOfType('draftar-pages')[0]!.view;
      const page = containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!.querySelector('.lp-page')!;
      const fonts = [...containerEl.doc.fonts].filter(({ status }) => status === 'loaded').map(({ family }) => family.replaceAll('"', ''));
      return {
        isOther: containerEl.doc !== document,
        font: getComputedStyle(page.querySelector('p')!).fontFamily,
        hasFonts: ['LP Termes', 'MJX-TEX-N'].map((family) => fonts.includes(family)),
        fonts: [...new Set(fonts)],
        width: page.getBoundingClientRect().width,
        room: containerEl.querySelector('.draftar-pages-scroll')!.clientWidth,
      };
    });
    expect(found).toMatchObject({ isOther: true, hasFonts: [true, true] });
    expect(found.font).toContain('LP Termes');
    expect(found.width).toBeGreaterThan(300);
    expect(found.width).toBeLessThan(found.room);
    await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));
  });

  it('says what to do when no paper is open', async () => {
    await openPane('pane.md');
    await pane(({ pages }) => pages > 0, 'the note');
    await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('markdown'));
    const { pages, message } = await pane(({ message }) => message !== '', 'the message');
    expect({ pages, message }).toEqual({ pages: 0, message: 'Open a paper note to see its pages.' });
  });
});
