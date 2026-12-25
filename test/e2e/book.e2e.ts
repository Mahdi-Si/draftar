import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';

type Mode = 'source' | 'preview';

/** What a reader sees in each note, in every surface. The numbers go on from one note to the next. */
const NOTES = [
  {
    path: 'thesis/On strings.md',
    texts: [
      'The waves follow Eq. (1), and Eq. (2) adds the air.1 The main result is Theorem 2 [2].',
      'Figure 1. A string at rest',
    ],
    headings: [],
    equations: ['(1)'],
  },
  {
    path: 'thesis/Strings in air.md',
    texts: ['The air slows a string [3], [2], as Figure 1 shows.', 'Lemma 1', 'The rate in Eq. (2) is positive.'],
    headings: ['1 Strings', '1.1 Damping'],
    equations: ['(2)', '(3)'],
  },
  {
    path: 'thesis/Ways to measure.md',
    texts: [
      'We use Section 1.1, Eq. (3) and the camera of Figure 2.3',
      'Figure 2. The camera sees Table 1',
      'Figure 3. The same string in the camera',
    ],
    headings: ['2 Methods'],
    equations: [],
  },
  {
    path: 'thesis/What we found.md',
    texts: ['The rates of Figure 2 and of [3] agree.4', 'Table 1. Rates of three strings', 'Theorem 2', 'The rate of Eq. (2) falls'],
    headings: ['2.1 A detail of the camera', '3 Results'],
    equations: ['(4)'],
  },
];
const MAIN = NOTES[0]!.path;

async function open(path: string, mode: Mode, tab = false): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, path, mode, tab) => {
      const file = app.vault.getFileByPath(path)!;
      await app.workspace.getLeaf(tab ? 'tab' : false).openFile(file, { active: true, state: { mode, source: false } });
    },
    path,
    mode,
    tab,
  );
}

interface Shown {
  text: string;
  headings: string[];
  equations: string[];
}

/** Reads the active note, or the pages in the pane. */
const read = (surface: Mode | 'pages'): Promise<Shown> =>
  browser.executeObsidian(({ app }, surface) => {
    const root =
      surface === 'pages'
        ? app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!
        : document.querySelector(`.workspace-leaf.mod-active ${surface === 'source' ? '.cm-content' : '.markdown-preview-view'}`)!;
    const clean = (text: string) => text.replaceAll('\u00AD', '').replace(/[\s\u200B]+/g, ' ').trim();
    const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
    const text = [...root.childNodes]
      .map((el) => {
        const copy = el.cloneNode(true) as HTMLElement;
        if (!(copy instanceof HTMLElement)) return '';
        // The editor shows the number of a footnote through CSS, and Reading view puts brackets around it.
        for (const mark of copy.querySelectorAll<HTMLElement>('.lp-footnote')) mark.textContent = mark.style.getPropertyValue('--lp-footnote').replaceAll("'", '');
        for (const mark of copy.querySelectorAll('.footnote-ref')) mark.textContent = mark.textContent.replace(/[[\]]/g, '');
        return copy.textContent;
      })
      .join('\n');
    return {
      text: clean(text),
      headings: all(surface === 'source' ? '.HyperMD-header' : 'h1, h2, h3')
        .map((el) => clean(`${el.dataset['lpNumber'] ?? ''} ${el.textContent}`))
        .filter((heading) => heading !== 'References'),
      equations: all('[data-lp-number], .lp-number')
        .map((el) => el.dataset['lpNumber'] ?? clean(el.textContent))
        .filter((number) => number.startsWith('(')),
    };
  }, surface);

/** Waits until a surface shows exactly this, and otherwise fails with what it shows. */
async function expectShown(surface: Mode | 'pages', notes: (Omit<Shown, 'text'> & { texts: string[] })[]): Promise<void> {
  const expected = {
    missing: [] as string[],
    headings: notes.flatMap(({ headings }) => headings),
    equations: notes.flatMap(({ equations }) => equations),
  };
  let found: unknown;
  await browser
    .waitUntil(async () => {
      const { text, headings, equations } = await read(surface);
      const missing = notes.flatMap(({ texts }) => texts).filter((part) => !text.includes(part));
      found = { missing, headings, equations, ...(missing.length > 0 && { text }) };
      return JSON.stringify(found) === JSON.stringify(expected);
    })
    .catch(() => expect(found).toEqual(expected));
}

const openPages = async () => {
  await browser.executeObsidianCommand('draftar:open-pages');
};
const closePages = () => browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));

describe('a paper of several notes', () => {
  for (const mode of ['source', 'preview'] as const) {
    it(`has numbers that go on from note to note in ${mode === 'source' ? 'Live Preview' : 'Reading view'}`, async () => {
      for (const note of NOTES) {
        await open(note.path, mode);
        await expectShown(mode, [note]);
      }
    });
  }

  it('has all parts and the same numbers on its pages', async () => {
    await open(MAIN, 'source');
    await openPages();
    await expectShown('pages', NOTES);
    const { text, dead, targets } = await browser.executeObsidian(({ app }) => {
      const root = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      const links = [...root.querySelectorAll<HTMLAnchorElement>('a.internal-link')];
      const target = (link: HTMLAnchorElement) => root.querySelector(`[id="${(link.getAttribute('href') ?? '#').slice(1)}"]`);
      return {
        text: root.querySelector('.lp-page')!.textContent,
        dead: links.filter((link) => !target(link)).map((link) => link.textContent),
        targets: links.filter((link) => link.textContent === 'Eq. (2)').map((link) => target(link)?.textContent.includes('(2)')),
      };
    });
    expect(dead).toEqual([]);
    expect(targets).toEqual([true, true, true]);
    // Only the main note gives the title.
    expect(text).toContain('A. Harper');
    expect(text).not.toContain('Ways to measure');
    expect((await read('pages')).text).not.toContain('Part of');
  });

  it('numbers the list of footnotes like their calls in Reading view', async () => {
    await open('thesis/Strings in air.md', 'preview');
    const footnotes = () =>
      browser.execute(() => {
        const root = document.querySelector('.workspace-leaf.mod-active .markdown-preview-view')!;
        return [root.querySelector('.footnote-ref')?.textContent, root.querySelector<HTMLOListElement>('.footnotes ol')?.start];
      });
    await browser.waitUntil(async () => JSON.stringify(await footnotes()) === '["2",2]').catch(async () => expect(await footnotes()).toEqual(['2', 2]));
  });

  it('updates the open notes and the pages after an edit in one part', async () => {
    await open(MAIN, 'source');
    await openPages();
    await expectShown('pages', NOTES);
    await open('thesis/What we found.md', 'source', true);
    await expectShown('source', [NOTES[3]!]);
    const editPart = (change: 'add' | 'remove') =>
      browser.executeObsidian(
        async ({ app }, change) => {
          const text = '$$\nq = 1\n$$\n\n^eq-new\n\n';
          await app.vault.process(app.vault.getFileByPath('thesis/Strings in air.md')!, (old) =>
            change === 'add' ? old.replace('## Damping', () => `${text}## Damping`) : old.replace(text, ''),
          );
        },
        change,
      );
    await editPart('add');
    try {
      const later = { ...NOTES[3]!, texts: ['The rate of Eq. (3) falls'], equations: ['(5)'] };
      await expectShown('source', [later]);
      const all = NOTES.map(({ headings }) => headings).flat();
      // The pages of the main note stay while the author works in a part.
      await expectShown('pages', [{ texts: ['and Eq. (3) adds the air', 'The rate of Eq. (3) falls'], headings: all, equations: ['(1)', '(2)', '(3)', '(4)', '(5)'] }]);
    } finally {
      await editPart('remove');
    }
    await expectShown('source', [NOTES[3]!]);
    await browser.executeObsidian(({ app }) => app.workspace.getLeaf(false).detach());
  });

  it('opens the part of a block on a click in the pages', async () => {
    await open(MAIN, 'source');
    await openPages();
    await expectShown('pages', NOTES);
    await browser.executeObsidian(({ app }) => {
      const root = app.workspace.getLeavesOfType('draftar-pages')[0]!.view.containerEl.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      [...root.querySelectorAll('p')].find((el) => el.textContent.includes('The rates of'))!.click();
    });
    const place = () =>
      browser.executeObsidian(({ app, obsidian }) => {
        const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
        return [view?.file?.name, view?.editor.getLine(view.editor.getCursor().line).slice(0, 12)];
      });
    const expected = ['What we found.md', 'The rates of'];
    await browser.waitUntil(async () => JSON.stringify(await place()) === JSON.stringify(expected)).catch(async () => expect(await place()).toEqual(expected));
    await expectShown('pages', NOTES);
    await browser.executeObsidian(({ app }) => app.workspace.getLeaf(false).detach());
    await closePages();
  });

  it('warns about wrong parts and does not hang', async () => {
    const note = (chapters: string[], text: string) => `---\npaper: article${chapters.length > 0 ? `\nchapters:\n${chapters.map((link) => `  - ${link}`).join('\n')}` : ''}\n---\n\n$$\n${text}\n$$\n\n^eq-${text}\n`;
    await obsidianPage.write('loop/Loop main.md', note(['"[[Loop part]]"', '"[[Nowhere]]"', '"[[Loop part]]"', '"[[Loop main]]"', '"[[normal]]"', '[[Loop part]]', '"[[Shared part]]"'], 'a'));
    await obsidianPage.write('loop/Loop part.md', note(['"[[Loop main]]"'], 'b'));
    await obsidianPage.write('loop/Shared part.md', note([], 'c'));
    await obsidianPage.write('loop/Other main.md', note(['"[[Shared part]]"'], 'd'));
    const warnings = async (surface: Mode, path: string, equations: string[]) => {
      await open(path, surface);
      await expectShown(surface, [{ texts: [], headings: [], equations }]);
      return await browser.execute((root) => [...document.querySelectorAll(`.workspace-leaf.mod-active ${root} .lp-problem`)].map((el) => el.textContent), surface === 'source' ? '.cm-content' : '.markdown-preview-view');
    };
    const ofMain = [
      '“Loop part” lists parts of its own. They are not in this paper, because a part cannot have parts.',
      'There is no note “Nowhere”, so this part is missing.',
      '“Loop part” is in the list of parts twice, and only the first one counts.',
      '“Loop main” lists itself as a part.',
      '“normal” is not a part, because it has no property “paper”.',
      'Each item of the property “chapters” must be a link in quotes, such as "[[Methods]]".',
    ];
    for (const mode of ['source', 'preview'] as const) {
      expect(await warnings(mode, 'loop/Loop main.md', ['(1)'])).toEqual(ofMain);
      expect(await warnings(mode, 'loop/Loop part.md', ['(1)'])).toEqual([
        '“Loop main” lists parts of its own. They are not in this paper, because a part cannot have parts.',
      ]);
      // Neither main note may change a part that two of them list.
      expect(await warnings(mode, 'loop/Shared part.md', ['(1)'])).toEqual([
        '“Loop main” and “Other main” both list this note as a part, so it keeps its own numbers and settings.',
      ]);
      expect(await browser.execute(() => document.querySelector('.workspace-leaf.mod-active .lp-part'))).toBeNull();
    }
    await open('loop/Loop main.md', 'source');
    await openPages();
    await expectShown('pages', [{ texts: [], headings: [], equations: ['(1)', '(2)', '(3)'] }]);
    expect((await read('pages')).text).not.toContain('Nowhere');
    await closePages();
  });

  for (const mode of ['source', 'preview'] as const) {
    it(`names the main note in the title block of a part in ${mode === 'source' ? 'Live Preview' : 'Reading view'}`, async () => {
      const root = `.workspace-leaf.mod-active ${mode === 'source' ? '.cm-content' : '.markdown-preview-view'}`;
      await open('thesis/Ways to measure.md', mode);
      const line = browser.$(`${root} .lp-part`);
      await line.waitForDisplayed();
      expect(await line.getText()).toBe('Part of “On strings”');
      await line.$('a').click();
      await browser.waitUntil(() => browser.executeObsidian(({ app }, path) => app.workspace.getActiveFile()?.path === path, MAIN));
      await expectShown(mode, [NOTES[0]!]);
      expect(await browser.$(`${root} .lp-part`).isExisting()).toBe(false);
    });
  }

  it('stays quick and short when the list of parts is very long', async () => {
    const list = (items: string[]) => `---\npaper: article\nchapters:\n${items.map((item) => `  - "[[${item}]]"\n`).join('')}---\n\nText.\n`;
    const problems = (mode: Mode) =>
      browser.execute((root) => [...document.querySelectorAll(`.workspace-leaf.mod-active ${root} .lp-problem`)].map((el) => el.textContent), mode === 'source' ? '.cm-content' : '.markdown-preview-view');
    await obsidianPage.write('loop/Equal.md', list(Array.from({ length: 20_000 }, () => 'Nowhere')));
    await obsidianPage.write('loop/Different.md', list(Array.from({ length: 300 }, (_, n) => `Nowhere ${n}`)));
    await open('loop/Equal.md', 'source');
    await browser.$('.workspace-leaf.mod-active .lp-title-block').waitForExist({ timeout: 20_000 });
    expect(await problems('source')).toEqual([
      'A paper can have at most 200 parts. The list has 20000, and only the first 200 count.',
      'There is no note “Nowhere”, so this part is missing.',
    ]);
    const time = await browser.executeObsidian(({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const end = { line: editor.lastLine(), ch: 0 };
      const start = performance.now();
      for (let key = 0; key < 5; key++) editor.replaceRange('x', end);
      const each = (performance.now() - start) / 5;
      editor.undo();
      return each;
    });
    console.log(`A key in a note with 20000 parts takes ${time.toFixed(1)} ms`);
    expect(time).toBeLessThan(200);
    await open('loop/Different.md', 'source');
    await browser.waitUntil(async () => (await problems('source')).length === 11);
    expect((await problems('source')).slice(-2)).toEqual(['There is no note “Nowhere 8”, so this part is missing.', 'The list of parts has 191 more problems.']);
  });

  it('gives a part its numbers right after Obsidian starts', async () => {
    await open('thesis/What we found.md', 'source');
    await browser.executeObsidian(async ({ app }) => {
      await (app.workspace as unknown as { saveLayout(): Promise<void> }).saveLayout();
      window.location.reload();
    });
    await browser.waitUntil(() => browser.execute(() => document.querySelector('.workspace-leaf.mod-active .cm-content') !== null).catch(() => false));
    await expectShown('source', [NOTES[3]!]);
  });
});
