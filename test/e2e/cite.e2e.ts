import { browser, expect } from '@wdio/globals';
import { hover } from './hover.ts';

/** Creates a note, opens it in Live Preview, and puts the cursor at its end. */
async function writeNote(path: string, text: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app, obsidian }, path, text) => {
      const file = await app.vault.create(path, text);
      const leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(file, { state: { mode: 'source', source: false } });
      const { editor } = leaf.view as InstanceType<typeof obsidian.MarkdownView>;
      editor.setCursor(editor.offsetToPos(text.length));
      editor.focus();
    },
    path,
    text,
  );
  await browser.waitUntil(() =>
    browser.executeObsidian(({ app }, path) => app.metadataCache.getCache(path)?.frontmatter !== undefined, path),
  );
}

/** The text of the last line before the cursor. */
const beforeCursor = () =>
  browser.executeObsidian(({ app, obsidian }) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    return editor.getRange({ line: editor.lastLine(), ch: 0 }, editor.getCursor());
  });

const lastLine = () =>
  browser.executeObsidian(({ app, obsidian }) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    return editor.getLine(editor.lastLine());
  });

/** The key and authors of each entry that the open list offers. */
const offered = () =>
  browser.execute(() => [...document.querySelectorAll('.suggestion-container .suggestion-note')].map((el) => el.textContent));

async function expectOffered(notes: string[]): Promise<void> {
  await browser.waitUntil(async () => JSON.stringify(await offered()) === JSON.stringify(notes), {
    timeoutMsg: `Expected ${JSON.stringify(notes)}`,
  }).catch(async (error: Error) => {
    throw new Error(`${error.message}, got ${JSON.stringify(await offered())}`);
  });
}

const STRAND = 'strand2021 · Strand, van der Berg, Novák';
const LEE = 'lee2020 · Lee et al.';

before(async () => {
  await browser.executeObsidian(async ({ app }, text) => {
    await app.vault.createFolder('drafts');
    await app.vault.create('drafts/paper.md', text);
    const authorYear = text.replace('../refs.bib', 'pairs.bib\ncitations: author-year').replace('[@undated]', '[@undated; @lee2020b]');
    await app.vault.create('drafts/author-year.md', authorYear);
    const bib = await app.vault.read(app.vault.getFileByPath('refs.bib')!);
    const pair = '@misc{lee2020b, author={Lee, Ana-Maria and others}, title={A Second Work}, year=2020}';
    await app.vault.create('drafts/pairs.bib', bib + pair);
  }, PAPER);
});

describe('citation completion', () => {
  it('finds entries by author, title, and key', async () => {
    await writeNote('drafts/citing.md', '---\npaper: article\nbibliography: ../refs.bib\n---\n\nAs shown in ');
    await browser.keys('[@');
    await browser.waitUntil(async () => (await offered()).length === 8);

    await browser.keys('novak');
    await expectOffered([STRAND]);
    await browser.keys('Enter');
    expect(await lastLine()).toBe('As shown in [@strand2021]');

    await browser.keys('; @thin str');
    await expectOffered([LEE]);
    await browser.keys('Enter');
    expect(await lastLine()).toBe('As shown in [@strand2021; @lee2020]');
    // The list must not open again on the key that it just wrote.
    await browser.pause(500);
    expect(await offered()).toEqual([]);

    await browser.keys('; @ito1');
    await expectOffered(['ito1999 · Ito, Smith']);
    await browser.keys('Escape');
  });

  it('goes on after the citation, and back into it for another key', async () => {
    await writeNote('drafts/going-on.md', '---\npaper: article\nbibliography: ../refs.bib\n---\n\n');
    await browser.keys('[@novak');
    await expectOffered([STRAND]);
    await browser.keys('Enter');
    await browser.keys(' shows it; so do others [@thin str');
    await expectOffered([LEE]);
    await browser.keys('Enter');
    await browser.keys('; then `[@x]`; @a');
    expect(await lastLine()).toBe('[@strand2021] shows it; so do others [@lee2020]; then `[@x]`; @a');

    // Without a bracket there, and before another key, the cursor stays behind the key.
    for (const [text, expected] of [['[@novak', '[@strand2021'], ['[@novak; @lee2020]', '[@strand2021; @lee2020]']] as const) {
      await browser.executeObsidian(({ app, obsidian }, text) => {
        const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        const line = editor.lastLine();
        editor.setLine(line, text);
        editor.setCursor({ line, ch: '[@nova'.length });
      }, text);
      await browser.keys('Delete');
      await expectOffered([STRAND]);
      // The list has no time to follow the last letter.
      await browser.keys(['k', 'Enter']);
      expect(await lastLine()).toBe(expected);
      expect(await beforeCursor()).toBe('[@strand2021');
    }
  });

  it('reads the file again after a change', async () => {
    await browser.executeObsidian(async ({ app }) => {
      await app.vault.create('drafts/own.bib', '@misc{first, title={First}}');
    });
    await writeNote('drafts/own.md', '---\npaper: article\nbibliography: own.bib\n---\n\n');
    await browser.keys('[@');
    await expectOffered(['first']);
    await browser.keys('Escape');
    await browser.executeObsidian(async ({ app }) => {
      await app.vault.modify(app.vault.getFileByPath('drafts/own.bib')!, '@misc{second, title={Second}}');
    });
    await browser.keys('s');
    await expectOffered(['second']);
    await browser.keys('Escape');
  });

  it('stays closed in a normal note', async () => {
    await writeNote('drafts/normal.md', '---\nbibliography: ../refs.bib\n---\n\n');
    await browser.keys('[@');
    await browser.pause(1000);
    expect(await offered()).toEqual([]);
    expect(await lastLine()).toBe('[@]');
  });

  it('stays closed in code, math and properties', async () => {
    const head = '---\npaper: article\nbibliography: ../refs.bib\n';
    const places = {
      text: ['---\n\nText ', ''],
      code: ['---\n\nText `', '`'],
      math: ['---\n\nText $', '$'],
      block: ['---\n\n```js\n', '\n```'],
      properties: ['title: "', '"\n---\n\nText.'],
    };
    for (const [name, [before, after]] of Object.entries(places)) {
      await writeNote(`drafts/${name}.md`, `${head}${before}[@]${after}`);
      await browser.executeObsidian(({ app, obsidian }, offset) => {
        const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        editor.setCursor(editor.offsetToPos(offset));
      }, `${head}${before}[@`.length);
      await browser.keys('l');
      await browser.pause(500);
      expect([name, (await offered()).length > 0]).toEqual([name, name === 'text']);
      await browser.keys('Escape');
    }
  });
});

type Mode = 'source' | 'preview';

const PAPER = `---
paper: article
bibliography: ../refs.bib
---

## One [@strand2021]

A pair [@lee2020; @strand2021], a wrong key [@lee2020; @nobody], \`[@code]\`, $[@x]$ and a note.[^late]

> [!lemma] Of [@lee2020]
> By [@guild].

| Rate |
| ---- |
| [@guild] |

![[string.svg|A string from [@guild] at rest]]

^fig-a

\`\`\`live
caption: Drawn as in [@last] and [[#^fig-a]]
height: 60
---
export function frame() {}
\`\`\`

^fig-live

${'Filler between the citations and their list. '.repeat(600)}

Last text [@undated].

[^late]: The note cites [@ito1999].
`;

/** Opens a note at its top in the current tab. */
async function open(path: string, mode: Mode): Promise<void> {
  await browser.$('.workspace-leaf.mod-active .view-header').moveTo();
  await browser.executeObsidian(
    async ({ app }, path, mode) => {
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(app.vault.getFileByPath(path)!, { active: true, state: { mode, source: false } });
      await sleep(300);
      const line = { line: 4, ch: 0 };
      leaf.view.setEphemeralState({ cursor: { from: line, to: line }, scroll: 0 });
      await sleep(300);
    },
    path,
    mode,
  );
}

const SURFACE = '.workspace-leaf.mod-active .view-content >';
const SURFACES: Record<Mode, string> = {
  source: `${SURFACE} .markdown-source-view`,
  preview: `${SURFACE} .markdown-reading-view`,
};

const texts = (mode: Mode, selector: string) =>
  browser.execute(
    (surface, selector) => [...document.querySelectorAll(`${surface} ${selector}`)].map((el) => el.textContent.replaceAll('\u00AD', '')),
    SURFACES[mode],
    selector,
  );

const warningOf = () => browser.execute(() => document.querySelector('.workspace-leaf.mod-active .lp-citation .lp-broken')?.getAttribute('aria-label'));

async function expectTexts(mode: Mode, selector: string, expected: string[]): Promise<void> {
  let found: string[] = [];
  await browser
    .waitUntil(async () => JSON.stringify((found = await texts(mode, selector))) === JSON.stringify(expected))
    .catch(() => expect(found).toEqual(expected));
}

const scroll = (mode: Mode, top: number) =>
  browser.executeObsidian(
    async (_, surface, top) => {
      const el = document.querySelector(`${surface} .cm-scroller, ${surface} > .markdown-preview-view`)!;
      // The height of the end is an estimate until it is on the screen.
      for (let n = 0; n < 5; n++) {
        el.scrollTop = top;
        await sleep(80);
      }
    },
    SURFACES[mode],
    top,
  );

for (const mode of ['source', 'preview'] as const) {
  describe(`citations in ${mode === 'source' ? 'Live Preview' : 'Reading view'}`, () => {
    it('show numbers and warnings', async () => {
      await open('drafts/paper.md', mode);
      // The footnote counts at its call, so it comes before the callout below it.
      const expected = ['[1]', '[2], [1]', '[2], [?]', '[2]', '[4]', '[4]', '[4]', '[5]'];
      // Reading view also renders the paragraph below the filler, and the editor does not.
      await expectTexts(mode, '.lp-citation', mode === 'preview' ? [...expected, '[6]'] : expected);
      expect(await texts(mode, 'figcaption a.internal-link')).toEqual(['Figure 1']);
      const warnings = await browser.execute(
        (surface) => [...document.querySelectorAll(`${surface} .lp-citation .lp-broken`)].map((el) => el.getAttribute('aria-label')),
        SURFACES[mode],
      );
      expect(warnings).toEqual(['There is no entry “nobody” in “../refs.bib”.']);
    });

    it('end with the reference list', async () => {
      await open('drafts/paper.md', mode);
      await scroll(mode, 1e6);
      await expectTexts(mode, '.lp-entry-number', ['[1]', '[2]', '[3]', '[4]', '[5]', '[6]']);
      expect((await texts(mode, '.lp-entry'))[2]).toBe('[3] K. Ito and J. Smith Jr., The Theory of Waves, 2nd ed. Bergen: Harbour Press Ltd., 1999.');
      expect(await texts(mode, '.lp-references > h2')).toEqual(['References']);
      expect((await texts(mode, '.lp-citation')).slice(-2)).toEqual(['[6]', '[3]']);
    });

    it('show authors and years when the note asks for them', async () => {
      await open('drafts/author-year.md', mode);
      const lee = 'Lee et al., 2020b';
      const guild = 'World Guild of Strings and Waves, 2022';
      const expected = ['Strand et al., 2021', `${lee}; Strand et al., 2021`, `${lee}; ?`, lee, guild, guild, guild];
      const last = '“A note without authors, journal, or year,” n.d.; Lee et al., 2020a';
      const all = [...expected, '“After the broken entry,” 2023', ...(mode === 'preview' ? [last] : [])];
      await expectTexts(mode, '.lp-citation', all.map((text) => `(${text})`));
      const warnings = await browser.execute(
        (surface) => [...document.querySelectorAll(`${surface} .lp-citation .lp-broken`)].map((el) => el.getAttribute('aria-label')),
        SURFACES[mode],
      );
      expect(warnings).toEqual(['There is no entry “nobody” in “pairs.bib”.']);

      await scroll(mode, 1e6);
      await expectTexts(mode, '.lp-entry', [
        'A note without authors, journal, or year (n.d.).',
        'After the broken entry (2023).',
        'Ito, K. and Smith, J., Jr. (1999). The Theory of Waves, 2nd ed. Bergen: Harbour Press Ltd.',
        'Lee, A.-M. et al. (2020a). A second work.',
        'Lee, A.-M. et al. (2020b). Why do thin strings lose energy? in Proc. IEEE Conf. Waves & Strings, Oslo, Norway, pp. 5–9.',
        'Strand, É., van der Berg, J. A., and Novák, Ł. (2021). Damping of NASA strings in Cold H₂O: a very long study. Journal of Wave Studies, vol. 12, no. 3, pp. 101–118, doi: 10.1000/waves_1<2>.',
        'World Guild of Strings and Waves (2022). Table of string rates. Data set. [Online]. Available: https://example.org/rates?set=1&part=a_b',
      ]);
    });

    for (const [name, label, text] of [
      ['paper', '[2]', /^A\.-M\. Lee et al\., “Why do thin strings lose energy\?” in Proc\./],
      ['author-year', 'Lee et al., 2020b', /^Lee, A\.-M\. et al\. \(2020b\)\. Why do thin strings/],
    ] as const) {
      it(`show their entry on hover and open it on click in ${name}.md`, async () => {
        await open(`drafts/${name}.md`, mode);
        const first = await browser.$$(`${SURFACES[mode]} a.lp-cite`).find(async (el) => (await el.getText()) === label);
        await hover(first);
        const card = browser.$('.hover-popover .draftar-card');
        await card.waitForDisplayed();
        expect(await card.getText()).toMatch(text);
        await first.click();
        const entry = browser.$(`${SURFACES[mode]} [id="lp-ref-lee2020"]`);
        await entry.waitForDisplayed();
        await browser.waitUntil(() => entry.isDisplayed({ withinViewport: true }));
      });
    }
  });
}

describe('citations', () => {
  it('show their text while the cursor is on them', async () => {
    await open('drafts/paper.md', 'source');
    await browser.executeObsidian(({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      editor.focus();
      editor.setCursor({ line: 7, ch: editor.getLine(7).indexOf('@lee2020') });
    });
    await expectTexts('source', '.cm-active .lp-citation', ['[2], [?]']);
    expect((await texts('source', '.cm-active'))[0]).toContain('A pair [@lee2020; @strand2021], a wrong key');
    // A click on a missing key shows it, to correct it.
    await browser.$(`${SURFACES.source} .lp-citation .lp-broken`).click();
    await browser.waitUntil(async () => (await texts('source', '.cm-active'))[0]?.includes('[@lee2020; @nobody]'));
  });

  for (const mode of ['source', 'preview'] as const) {
    it(`follow the bibliography in ${mode === 'source' ? 'Live Preview' : 'Reading view'}`, async () => {
      const note = `drafts/follow-${mode}.md`;
      const bib = `drafts/follow-${mode}.bib`;
      const change = (action: 'create' | 'modify' | 'delete' | 'property', text = '') =>
        browser.executeObsidian(
          async ({ app }, action, text, bib, note) => {
            const file = app.vault.getFileByPath(bib);
            if (action === 'create') await app.vault.create(bib, text);
            else if (action === 'modify') await app.vault.modify(file!, text);
            else if (action === 'delete') await app.vault.delete(file!);
            else await app.vault.process(app.vault.getFileByPath(note)!, (old) => old.replace(/bibliography: .*/, `bibliography: ${text}`));
          },
          action,
          text,
          bib,
          note,
        );
      const expectList = (citation: string, entries: string[]) =>
        expectTexts(mode, '.lp-citation', [citation]).then(() => expectTexts(mode, '.lp-entry', entries));

      await browser.executeObsidian(
        ({ app }, note, bib) =>
          app.vault.create(note, `---\npaper: article\nbibliography: ${bib.split('/')[1]}\n---\n\nText.\n\nText [@a].\n`).then(() => undefined),
        note,
        bib,
      );
      await open(note, mode);
      await expectList('[?]', []);
      await change('create', '@misc{a, title={First}}');
      await expectList('[1]', ['[1] “First.”']);
      await change('modify', '@misc{a, title={Second}}');
      await expectList('[1]', ['[1] “Second.”']);
      await change('delete');
      await expectList('[?]', []);
      await change('create', '@misc{a, title={Third}}');
      await expectList('[1]', ['[1] “Third.”']);
      await change('property', '../refs.bib');
      await expectList('[?]', []);
    });
  }

  it('show a warning for a file that crashes the parser, and work in every other paper', async () => {
    const crash = `@misc{a, title = ${Array.from({ length: 50_000 }, (_, i) => `a${i}`).join(' # ')}}`;
    const write = (name: string, bib: string) =>
      browser.executeObsidian(
        async ({ app }, name, bib) => {
          await app.vault.create(`drafts/${name}.bib`, bib);
          await app.vault.create(`drafts/${name}.md`, `---\npaper: article\nbibliography: ${name}.bib\n---\n\nText.\n\nText [@a].\n`);
        },
        name,
        bib,
      );
    await write('before', '@misc{a, title={Before}}');
    // The first crash uses up the stack of the parser, and only the second one breaks it for every file.
    await write('crash', crash);
    await write('crash-again', crash);
    await write('after', '@misc{a, title={After}}');
    for (const mode of ['source', 'preview'] as const) {
      await open('drafts/before.md', mode);
      await expectTexts(mode, '.lp-entry', ['[1] “Before.”']);
      for (const name of ['crash', 'crash-again']) {
        await open(`drafts/${name}.md`, mode);
        await expectTexts(mode, '.lp-citation', ['[?]']);
        expect(await warningOf()).toBe(`There is no entry “a”, because Obsidian cannot read “${name}.bib”.`);
      }
      await open('drafts/after.md', mode);
      await expectTexts(mode, '.lp-entry', ['[1] “After.”']);
    }
    const change = (name: string, bib: string) => browser.executeObsidian(({ app }, name, bib) => app.vault.modify(app.vault.getFileByPath(`drafts/${name}.bib`)!, bib), name, bib);
    // A paper that was open before the crash reads its file again.
    await change('before', '@misc{a, title={Later}}');
    await open('drafts/before.md', 'preview');
    await expectTexts('preview', '.lp-entry', ['[1] “Later.”']);
    await change('crash', '@misc{a, title={Good again}}');
    await open('drafts/crash.md', 'preview');
    await expectTexts('preview', '.lp-entry', ['[1] “Good again.”']);
  });

  it('show a warning for a small file that would keep the parser busy, and never stop the window', async function () {
    this.timeout(120_000);
    const strings = Array.from({ length: 9 }, (_, n) => `@string{s${n + 1} = ${Array(10).fill(`s${n}`).join('#')}}`).join('');
    const files = {
      'long-text': `@string{s0 = {aaaaaaaaaa}}${strings}@misc{a, title = s9}`,
      'many-marks': '@'.repeat(200_000),
      'many-fields': `@misc{a, ${'title={x}, '.repeat(20_000)}}`,
    };
    for (const [name, bib] of Object.entries(files)) {
      const [stall, memory] = await browser.executeObsidian(
        async ({ app }, name, bib) => {
          await app.vault.create(`drafts/${name}.bib`, bib);
          const note = await app.vault.create(`drafts/${name}.md`, `---\npaper: article\nbibliography: ${name}.bib\n---\n\nText.\n\nText [@a].\n`);
          const usage = () => (window as unknown as { process: NodeJS.Process }).process.memoryUsage().rss;
          let [stall, last, peak] = [0, performance.now(), 0];
          const before = usage();
          const timer = window.setInterval(() => {
            const now = performance.now();
            [stall, last, peak] = [Math.max(stall, now - last), now, Math.max(peak, usage())];
          }, 20);
          await app.workspace.getLeaf(false).openFile(note, { active: true, state: { mode: 'preview' } });
          while (!document.querySelector('.workspace-leaf.mod-active .lp-citation .lp-broken')) await sleep(50);
          window.clearInterval(timer);
          return [stall, (peak - before) / 1e6] as const;
        },
        name,
        bib,
      );
      expect(await warningOf()).toBe(`There is no entry “a”, because Obsidian cannot read “${name}.bib”.`);
      expect(stall).toBeLessThan(1000);
      expect(memory).toBeLessThan(1200);
    }
    // The export waits for the same reader, and leaves the file out.
    await browser.executeObsidianCommand('draftar:export-latex');
    await browser.$('.draftar-export').waitForDisplayed({ timeout: 30_000 });
    expect(await browser.$('.draftar-export').getText()).toContain('because Obsidian cannot read “many-fields.bib”');
    await browser.keys('Escape');
    await browser.$('.draftar-export').waitForExist({ reverse: true });
  });

  it('keep all text when a table cell is edited', async () => {
    await open('drafts/paper.md', 'source');
    // A click opens the cell too, but a stray move of the mouse during it selects two cells, which Obsidian then locks.
    await browser.executeObsidian(({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      editor.focus();
      editor.setCursor({ line: 14, ch: 5 });
    });
    await browser.waitUntil(async () => (await texts('source', 'td .cm-line')).length > 0);
    // The numbers are drawn again all the time while the author types.
    await browser.executeObsidian(({ app }) => {
      const timer = window.setInterval(() => app.metadataCache.trigger('resolved'), 1);
      window.setTimeout(() => window.clearInterval(timer), 3000);
    });
    const typed = 'abcdefghijklmnopqrstuvwxyz';
    await browser.keys(['End', ' ', ...typed]);
    const line = () =>
      browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.getLine(14));
    const expected = new RegExp(`^\\| \\[@guild\\] ${typed} +\\|$`);
    // The cell has no copy of its own that could get lost: each key is in the note at once.
    expect(await line()).toMatch(expected);
    // Obsidian saves two seconds after an edit, and also when the tab leaves the note.
    await open('drafts/author-year.md', 'source');
    const saved = await browser.executeObsidian(({ app }) => app.vault.adapter.read('drafts/paper.md'));
    expect(saved.split('\n')[14]).toMatch(expected);
  });

  it('leave a normal note and a paper without citations alone', async () => {
    await browser.executeObsidian(async ({ app }) => {
      await app.vault.create('drafts/plain.md', '---\nbibliography: ../refs.bib\n---\n\nText.\n\nText [@lee2020].\n');
      await app.vault.create('drafts/uncited.md', '---\npaper: article\nbibliography: ../refs.bib\n---\n\nText.\n\nText.\n');
    });
    for (const path of ['drafts/plain.md', 'drafts/uncited.md']) {
      for (const mode of ['source', 'preview'] as const) {
        await open(path, mode);
        await browser.pause(300);
        expect(await texts(mode, ':is(.lp-citation, .lp-references)')).toEqual([]);
      }
    }
  });
});
