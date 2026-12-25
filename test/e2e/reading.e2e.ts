import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { sectionNumber } from '../../src/index/format';
import { scanPaper } from '../../src/index/scan';
import { hover } from './hover.ts';
import { paperNote } from './paper-note.ts';

/** First and last line, counted from 0, that each block ID in labels.md must resolve to. */
const LABELS: Record<string, [number, number]> = {
  'sec-sources': [5, 5],
  'p-text': [7, 7],
  'eq-gap': [9, 11],
  'eq-tight': [15, 17],
  'eq-inline': [20, 20],
  'fig-live': [22, 29],
  'fig-image': [33, 33],
  'fig-same-line': [37, 37],
  'tbl-rates': [47, 50],
  'thm-decay': [54, 60],
  // An ID inside a callout labels the whole callout.
  'lem-inside': [64, 65],
};

/** Creates a note and waits until Obsidian has read its links. */
async function createNote(path: string, text: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, path, text) => {
      await app.vault.create(path, text);
    },
    path,
    text,
  );
  await browser.waitUntil(() =>
    browser.executeObsidian(({ app }, path) => path in app.metadataCache.resolvedLinks, path),
  );
}

describe('native labels', () => {
  it('resolve on every kind of block', async () => {
    const resolved = await browser.executeObsidian(
      ({ app, obsidian }, ids) => {
        const cache = app.metadataCache.getCache('labels.md')!;
        return ids.map((id) => {
          const result = obsidian.resolveSubpath(cache, `#^${id}`);
          return [id, result && [result.start.line, result.end?.line]];
        });
      },
      [...Object.keys(LABELS), 'eq-inside'],
    );
    // The callout's own ID hides the ID of an equation inside it, so a link needs our own navigation.
    expect(Object.fromEntries(resolved)).toEqual({ ...LABELS, 'eq-inside': null });
  });

  it('match the paper index', async () => {
    const { text, sections, ids } = await browser.executeObsidian(async ({ app }) => {
      const cache = app.metadataCache.getCache('labels.md')!;
      return {
        text: await app.vault.read(app.vault.getFileByPath('labels.md')!),
        sections: cache
          .sections!.filter(({ type }) => !['yaml', 'text', 'element'].includes(type))
          .map(({ position }) => [position.start.line, position.end.line]),
        ids: Object.keys(cache.blocks!),
      };
    });
    const { blocks, labels } = scanPaper(text);
    expect(blocks.filter(({ nested }) => !nested).map(({ start, end }) => [start, end])).toEqual(sections);
    expect([...labels.keys()].sort()).toEqual([...ids, 'eq-inside'].sort());
  });

  it('collect backlinks', async () => {
    const ids = Object.keys(LABELS);
    await createNote('links.md', ids.map((id) => `See [[labels#^${id}]].`).join('\n\n'));
    const links = await browser.executeObsidian(({ app }) => ({
      count: app.metadataCache.resolvedLinks['links.md']?.['labels.md'],
      targets: app.metadataCache.getCache('links.md')!.links!.map(({ link }) => link),
    }));
    expect(links).toEqual({ count: ids.length, targets: ids.map((id) => `labels#^${id}`) });
  });

  it('keep every part of an image alias except a width at the end', async () => {
    const embeds = await browser.executeObsidian(({ app }) =>
      app.metadataCache.getCache('labels.md')!.embeds!.map(({ displayText }) => displayText),
    );
    expect(embeds).toEqual([
      'A string at rest|wide',
      'A string in motion|wide',
      '300',
      'Caption with a size|wide|300',
      'A Markdown image|wide|120',
    ]);

    await obsidianPage.openFile('labels.md');
    const images = await browser.executeObsidian(async ({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      await view.setState({ ...view.getState(), mode: 'preview' }, { history: false });
      const images = () => [...view.previewMode.containerEl.querySelectorAll('.image-embed')];
      for (let tries = 0; tries < 50 && images().length < 5; tries++) await sleep(100);
      return images().map((image) => [image.getAttribute('alt'), image.getAttribute('width')]);
    });
    expect(images).toEqual([
      ['A string at rest|wide', null],
      ['A string in motion|wide', null],
      // Without a caption the text is the file name, so it must never serve as one.
      ['string.svg', '300'],
      ['Caption with a size|wide', '300'],
      ['A Markdown image|wide', '120'],
    ]);
  });
});

describe('post-processors in Live Preview', () => {
  it('run on callouts and table cells without a source position, and not on math or images', async () => {
    await createNote(
      'live-preview.md',
      'Start.\n\n> [!theorem] T\n> Text.\n\n| a |\n| - |\n| 1 |\n\n$$\nx\n$$\n\n![[string.svg]]\n\n```probe\nx\n```\n',
    );
    const calls = await browser.executeObsidian(async ({ app, obsidian }) => {
      const calls: string[] = [];
      const record = (el: HTMLElement, ctx: { sourcePath: string; getSectionInfo(el: HTMLElement): unknown }) => {
        // The caption of a live figure in another tab also comes here.
        if (ctx.sourcePath !== 'live-preview.md') return;
        const first = el.firstElementChild;
        const kind = el.hasClass('table-cell-wrapper') ? 'cell' : first?.hasClass('callout') ? 'callout' : el.className;
        calls.push(`${kind}: ${ctx.getSectionInfo(el) === null ? 'no lines' : 'lines'}`);
      };
      // `plugins` is not in the public typings.
      const { plugins } = app as unknown as { plugins: { plugins: Record<string, InstanceType<typeof obsidian.Plugin>> } };
      const plugin = plugins.plugins['draftar']!;
      const post = plugin.registerMarkdownPostProcessor(record);
      const code = plugin.registerMarkdownCodeBlockProcessor('probe', (_source, el, ctx) => record(el, ctx));
      try {
        const leaf = app.workspace.getLeaf('tab');
        const file = app.vault.getFileByPath('live-preview.md')!;
        await leaf.openFile(file, { state: { mode: 'source', source: false } });
        for (let tries = 0; tries < 50 && calls.length < 4; tries++) await sleep(100);
        // Leave time for a call that must not come.
        await sleep(500);
      } finally {
        obsidian.MarkdownPreviewRenderer.unregisterPostProcessor(post);
        obsidian.MarkdownPreviewRenderer.unregisterPostProcessor(code);
      }
      return calls.sort();
    });
    expect(calls).toEqual(['block-language-probe: lines', 'callout: no lines', 'cell: no lines', 'cell: no lines']);
  });
});

type Mode = 'source' | 'preview';

/** Opens a note at its top in the current tab, in Live Preview or in Reading view, and waits until it has settled. */
async function open(path: string, mode: Mode): Promise<void> {
  // A link that appears under the mouse would open a preview of its own.
  await browser.$('.workspace-leaf.mod-active .view-header').moveTo();
  await browser.executeObsidian(
    async ({ app }, path, mode) => {
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(app.vault.getFileByPath(path)!, { active: true, state: { mode, source: false } });
      await sleep(400);
      const line = { line: 3, ch: 0 };
      leaf.view.setEphemeralState({ cursor: { from: line, to: line }, scroll: 0 });
      await sleep(400);
    },
    path,
    mode,
  );
}

/** The part of the active tab that shows the note. */
const SURFACES: Record<Mode, string> = {
  source: '.workspace-leaf.mod-active .cm-content',
  preview: '.workspace-leaf.mod-active .markdown-preview-sizer',
};

const link = (mode: Mode, text: string) => browser.$(SURFACES[mode]).$$(`a.internal-link=${text}`)[0]!;

const REFERENCES = `---
paper: article
---

Same note [[#^eq-one]], [[#^sec-one]], [[#^thm-one]] and [[#^eq-inside]]. Other note [[labels#^fig-live]] and [[labels#^lem-inside]].

An alias [[#^eq-one|the wave]], no number [[#^p-plain]], and [[normal]]. Not a paper: [[normal#^nothing]].

Broken [[#^eq-gone]] and [[labels#^eq-gone]] and [[nowhere#^eq-one]] and [[#^eq-gone|a lost alias]].

${'Filler between the links and their targets. '.repeat(60)}

## One ^sec-one

A plain paragraph. ^p-plain

$$
x_1
$$

^eq-one

> [!theorem]
> $$
> y
> $$
> ^eq-inside
>
> From [[#^eq-one]].

^thm-one

${'Text below the targets, so that they can scroll to the top. '.repeat(60)}
`;

for (const mode of ['source', 'preview'] as const) {
  describe(`references in ${mode === 'source' ? 'Live Preview' : 'Reading view'}`, () => {
    before(async () => {
      await obsidianPage.write('references.md', REFERENCES);
    });

    it('show numbers, aliases and warnings', async () => {
      await open('references.md', mode);
      const shown = await browser.executeObsidian(
        (_, surface) =>
          [...document.querySelectorAll<HTMLElement>(`${surface} a.internal-link, ${surface} .cm-hmd-internal-link`)]
            .filter((el) => el.offsetParent !== null)
            .map((el) => el.textContent),
        SURFACES[mode],
      );
      expect(shown.slice(0, 6)).toEqual(['Eq. (1)', 'Section 1', 'Theorem 1', 'Eq. (2)', 'Figure 1', 'Lemma 2']);
      expect(shown).toEqual(expect.arrayContaining(['the wave', '^p-plain', 'normal', '^eq-gone', 'a lost alias']));
      const warnings = await browser.executeObsidian(
        (_, surface) =>
          [...document.querySelectorAll<HTMLElement>(`${surface} .lp-broken`)].map((el) => el.getAttribute('aria-label')),
        SURFACES[mode],
      );
      expect([...new Set(warnings)]).toEqual([
        'There is no block with the ID ^nothing in “normal”.',
        'There is no block with the ID ^eq-gone in this note.',
        'There is no block with the ID ^eq-gone in “labels”.',
        'There is no note “nowhere”, so ^eq-one cannot be found.',
      ]);
    });

    it('open their target on click', async () => {
      // An equation inside a labelled callout has no address of its own in Obsidian.
      for (const [text, first, last] of [['Eq. (1)', 'x_1', 'x_1'], ['Eq. (2)', '[!theorem]', '^thm-one']] as const) {
        await open('references.md', mode);
        await link(mode, text).click();
        await browser.pause(500);
        const flashing = await browser.executeObsidian(({ app, obsidian }) => {
          const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
          if (view.getMode() === 'source') return view.editor.getCursor().line;
          const el = view.contentEl.querySelector('.is-flashing');
          const { sections } = (view.previewMode as unknown as { renderer: { sections: { el: Element; start: { line: number } }[] } }).renderer;
          return sections.find((section) => section.el.contains(el))?.start.line;
        });
        const lines = REFERENCES.split('\n');
        const line = (part: string) => lines.findLastIndex((text) => text.includes(part));
        expect(flashing).toBeGreaterThanOrEqual(line(first) - 1);
        expect(flashing).toBeLessThanOrEqual(line(last));
      }
      await open('references.md', mode);
      await link(mode, 'Lemma 2').click();
      await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.workspace.getActiveFile()?.path === 'labels.md'));
    });

    it('show a preview on hover', async () => {
      for (const [text, content] of [['Eq. (2)', 'mjx-container'], ['Lemma 2', '.callout']] as const) {
        await open('references.md', mode);
        await hover(await link(mode, text).getElement());
        await browser.$('.hover-popover').$(content).waitForExist();
        await browser.executeObsidian(() => document.querySelectorAll('.hover-popover').forEach((el) => el.remove()));
      }
    });
  });
}

/** The numbers that Reading view must show, from the index alone. */
function expectedNumbers(text: string): string[] {
  const name = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);
  return scanPaper(text).blocks.flatMap(({ kind, callout, number, counters, start, end }) => {
    if (counters) return [sectionNumber(counters, { sections: 'arabic', captions: 'full' })];
    if (number === undefined || kind === 'footnote' || (kind === 'figure' && start !== end)) return [];
    if (kind === 'equation') return [`(${number})`];
    if (kind === 'theorem') return [`${name(callout!)} ${number}`];
    return [`${name(kind)} ${number}.`];
  });
}

/** The numbers in every section of the active Reading view, also in those outside the window. */
const readNumbers = () =>
  browser.executeObsidian(({ app, obsidian }) => {
    const { previewMode } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    const { sections } = (previewMode as unknown as { renderer: { sections: { el: HTMLElement }[] } }).renderer;
    return sections
      .flatMap(({ el }) => el.findAll('.lp-number, .lp-label'))
      .map((el) => el.textContent.trim())
      .filter((text) => /\d/.test(text));
  });

/** Obsidian keeps only the sections near the window in the document. */
const scrollToEnd = () =>
  browser.executeObsidian(async ({ app, obsidian }) => {
    const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    contentEl.find('.markdown-reading-view > .markdown-preview-view').scrollTop = 1e6;
    await sleep(200);
  });

describe('Reading view', () => {
  it('keeps the first paper of a session on', async () => {
    await browser.reloadObsidian({ vault: 'test/vault' });
    await obsidianPage.write('first.md', '---\npaper: article\n---\n\n## Part 1\n\nText.\n\n## Part 2\n\nText.\n');
    await open('first.md', 'preview');
    expect(await readNumbers()).toEqual(['1', '2']);
    expect(await browser.$('.workspace-leaf.mod-active .draftar').isExisting()).toBe(true);
    expect(await browser.$$('.notice*=Paper mode is off').length).toBe(0);
  });

  it('stays on when it cannot decorate one block', async () => {
    await obsidianPage.write('trap.md', '---\npaper: article\n---\n\n## Part 1\n\n## Trap\n\n## Part 3\n');
    await browser.executeObsidian(() => {
      const after = Reflect.get<typeof Element.prototype, 'after'>(Element.prototype, 'after');
      Element.prototype.after = function (...nodes) {
        if (this.parentElement?.matches('h2') && this.parentElement.textContent.includes('Trap')) throw new Error('A test makes one heading fail');
        after.apply(this, nodes);
      };
      Object.assign(window, { restoreAfter: () => (Element.prototype.after = after) });
    });
    try {
      await open('trap.md', 'preview');
      expect(await readNumbers()).toEqual(['1', '3']);
    } finally {
      await browser.executeObsidian(() => (window as unknown as { restoreAfter(): void }).restoreAfter());
    }
  });

  it('works in a window of its own', async () => {
    const text = (await obsidianPage.read('article.md')).replace('paper: article', 'paper: twocolumn');
    await obsidianPage.write('window.md', text);
    const shown = await browser.executeObsidian(async ({ app, obsidian }) => {
      const leaf = app.workspace.getLeaf('window');
      const file = app.vault.getFileByPath('window.md')!;
      await leaf.openFile(file, { state: { mode: 'preview' } });
      await sleep(1000);
      const read = () => {
        const { containerEl } = (leaf.view as InstanceType<typeof obsidian.MarkdownView>).previewMode;
        const sheet = containerEl.find('.markdown-preview-sizer');
        return {
          isApart: containerEl.doc !== document,
          font: containerEl.win.getComputedStyle(sheet).fontFamily.split(',')[0],
          heading: sheet.find('h2').textContent.replaceAll('\u00AD', ''),
          equation: sheet.find('.lp-equation > .lp-number').textContent,
          link: sheet.find('.callout a.internal-link').textContent,
          caption: sheet.find('.lp-figure .lp-label').textContent,
        };
      };
      const before = read();
      await app.fileManager.processFrontMatter(file, (properties: Record<string, unknown>) => (properties['paper'] = 'article'));
      await sleep(1000);
      const after = read();
      leaf.detach();
      return [before, after];
    });
    expect(shown).toEqual([
      { isApart: true, font: '"LP Termes"', heading: 'I. Introduction', equation: '(1)', link: 'Table I', caption: 'Fig. 1.' },
      { isApart: true, font: '"LP Roman"', heading: '1 Introduction', equation: '(1)', link: 'Table 1', caption: 'Figure 1.' },
    ]);
  });

  it('ends a proof line before an equation, and spaces a formula evenly', async () => {
    const proof =
      'The load is constant, so the rate gives $\\dot x^2 = 2 y^2 (\\cos a - \\cos b)$. A part of the time runs from $x = 0$ to $x = x_0$. ' +
      'We put $k = \\sin(x_0 / 2)$ and replace $x$ by $z$ with $\\sin(x / 2) = k\\sin z$. Then';
    const row = `The step grows $30 \\to 60 \\to 120$ over the ${'long '.repeat(9)}incomprehensibilities of the string.`;
    await obsidianPage.write('lines.md', `---\npaper: article\n---\n\n> [!proof]\n> ${proof}\n>\n> $$\n> T = 4\n> $$\n>\n> This sum gives the time, and the string is quiet after a few of these steps.\n\n${row}\n`);
    await open('lines.md', 'preview');
    const { stretched, uneven } = await browser.executeObsidian(({ app, obsidian }) => {
      const { containerEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.previewMode;
      const callout = containerEl.find('.callout');
      const paragraph = callout.find('p');
      const formula = containerEl.findAll('.markdown-preview-sizer > div > p mjx-container')[0]!;
      const parts = Array.from(formula.querySelectorAll<HTMLElement>('mjx-mn, mjx-mo'));
      /** Right end of the last line of the paragraph. */
      const lineEnd = () => {
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        const boxes = [...range.getClientRects()].filter(({ width }) => width > 0);
        const bottom = Math.max(...boxes.map((box) => box.bottom));
        return Math.max(...boxes.filter((box) => box.bottom > bottom - 12).map(({ right }) => right));
      };
      let stretched = 0;
      let uneven = 0;
      for (let width = 400; width < 720; width += 4) {
        callout.style.width = formula.closest('p')!.style.width = `${width}px`;
        const end = lineEnd();
        callout.style.textAlign = 'left';
        if (end - lineEnd() > 40) stretched++;
        callout.style.textAlign = '';
        const boxes = parts.map((el) => el.getBoundingClientRect());
        const [left, right] = [boxes[1]!.left - boxes[0]!.right, boxes[2]!.left - boxes[1]!.right];
        if (boxes[0]!.top - boxes[2]!.top < 5 && right > 0 && Math.abs(left - right) > 0.5) uneven++;
      }
      return { stretched, uneven };
    });
    expect({ stretched, uneven }).toEqual({ stretched: 0, uneven: 0 });
  });

  it('shows the numbers of the index', async () => {
    for (const path of ['article.md', 'labels.md', 'paper.md']) {
      await open(path, 'preview');
      expect(await readNumbers()).toEqual(expectedNumbers(await obsidianPage.read(path)));
    }
  });

  it('shows the right numbers while a long note scrolls', async () => {
    const text = paperNote(10_000);
    await obsidianPage.write('long.md', text);
    await open('long.md', 'preview');
    const seen = await browser.executeObsidian(async ({ app, obsidian }) => {
      const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const scroller = contentEl.find('.markdown-reading-view > .markdown-preview-view');
      const seen = new Set<string>();
      for (let top = 0; top < scroller.scrollHeight; top += scroller.clientHeight) {
        scroller.scrollTop = top;
        await sleep(60);
        let section = '';
        for (const el of scroller.findAll('h2, h3, .lp-equation')) {
          const number = el.find('.lp-number').textContent.trim();
          if (!el.hasClass('lp-equation')) section = el.textContent!;
          if (section) seen.add(el.hasClass('lp-equation') ? `${section}: ${number}` : section);
        }
      }
      return [...seen];
    });
    const sections = text.match(/^## /gm)!.length;
    const expected = Array.from({ length: sections }, (_, n) => n + 1).flatMap((n) => [
      `${n} Experiment ${n}`,
      `${n} Experiment ${n}: (${n})`,
      `${n}.1 Setup ${n}`,
    ]);
    expect(new Set(seen)).toEqual(new Set(expected));
  });

  it('renumbers the sections that Obsidian does not render again', async () => {
    const change = async (from: string, to: string) => {
      await browser.executeObsidian(
        async ({ app, obsidian }, from, to) => {
          const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
          await view.setState({ ...view.getState(), mode: 'source' }, { history: false });
          view.editor.setValue(view.editor.getValue().replace(from, to));
          await view.setState({ ...view.getState(), mode: 'preview' }, { history: false });
          await sleep(300);
        },
        from,
        to,
      );
      const text = await browser.executeObsidian(({ app, obsidian }) =>
        app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.getValue(),
      );
      expect(await readNumbers()).toEqual(expectedNumbers(text));
    };
    await obsidianPage.write('changes.md', await obsidianPage.read('article.md'));
    await open('changes.md', 'preview');
    await change('## Introduction', '## New\n\n$$\nz\n$$\n\n^eq-new\n\n## Introduction');
    expect(await link('preview', 'Section 3').isExisting()).toBe(true);
    await change('## New\n\n$$\nz\n$$\n\n^eq-new\n\n', '');
    await change('## Model', '![[string.svg|A new figure]]\n\n## Model');
    // Obsidian sees no difference between the sections with and without this ID.
    await change('^eq-list', '');
  });

  it('hyphenates, and copies and finds whole words', async () => {
    const word = 'characteristically';
    await obsidianPage.write('words.md', `---\npaper: article\n---\n\nA string is ${word} quiet.\n\n\`${word}\`\n`);
    await open('words.md', 'preview');
    const result = await browser.executeObsidian(({ app, obsidian }) => {
      const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const paragraphs = contentEl.findAll('.markdown-preview-sizer p');
      getSelection()!.selectAllChildren(paragraphs[0]!);
      const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
      paragraphs[0]!.dispatchEvent(event);
      getSelection()!.removeAllRanges();
      return {
        shown: paragraphs.map((el) => el.textContent.includes('\u00AD')),
        text: event.clipboardData!.getData('text/plain'),
        html: event.clipboardData!.getData('text/html'),
      };
    });
    expect(result).toEqual({
      shown: [true, false],
      text: `A string is ${word} quiet.`,
      html: `A string is ${word} quiet.`,
    });

    await browser.executeObsidianCommand('editor:open-search');
    await browser.pause(200);
    await browser.keys([...word]);
    await browser.waitUntil(async () => (await browser.$('.workspace-leaf.mod-active .document-search-count').getText()) === '1 / 2');
  });

  it('shows a word of 200,000 letters at once, and hyphenates the words around it', async () => {
    const long = 'characteristically'.repeat(11_112);
    await obsidianPage.write('long-word.md', `---\npaper: article\n---\n\nIt is characteristically ${long} characteristically quiet.\n`);
    const start = Date.now();
    await open('long-word.md', 'preview');
    const shown = await browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.contentEl.find('.markdown-preview-sizer p').textContent);
    expect(Date.now() - start).toBeLessThan(5000);
    const [before = '', after = '', ...others] = shown.split(` ${long} `);
    expect(others).toEqual([]);
    for (const text of [before, after]) expect(text).toContain('\u00AD');
  });

  it('keeps the direction of right-to-left text', async () => {
    await open('article.md', 'preview');
    await scrollToEnd();
    const lines = await browser.executeObsidian(({ app, obsidian }) => {
      const { previewMode } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      return ['We thank', 'نص عربي'].map((start) => {
        const el = previewMode.containerEl.findAll('p').find(({ textContent }) => textContent.startsWith(start))!;
        const range = document.createRange();
        range.selectNodeContents(el);
        const [text, box] = [range.getBoundingClientRect(), el.getBoundingClientRect()];
        return [getComputedStyle(el).direction, text.left - box.left < 1, box.right - text.right < 1];
      });
    });
    expect(lines).toEqual([
      ['ltr', true, false],
      ['rtl', false, true],
    ]);
  });

  it('shows the text for a screen and hides the text for paper', async () => {
    await open('article.md', 'preview');
    await scrollToEnd();
    const heights = await browser.executeObsidian(({ app, obsidian }) => {
      const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      return ['only-print', 'only-screen'].map((type) => contentEl.find(`.markdown-reading-view [data-callout='${type}']`).offsetHeight > 0);
    });
    expect(heights).toEqual([false, true]);
  });

  it('leaves other notes and embeds alone', async () => {
    await createNote('embeds.md', 'Text\n\n![[article]]\n\n[[article#^eq-wave]]\n');
    await open('embeds.md', 'preview');
    const added = await browser.executeObsidian(({ app, obsidian }) => {
      const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      return [contentEl.findAll('.markdown-embed .math-block').length > 0, contentEl.innerHTML.includes('lp-')];
    });
    expect(added).toEqual([true, false]);
  });
});
