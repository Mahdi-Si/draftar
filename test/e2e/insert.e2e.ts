import { browser, expect } from '@wdio/globals';
import { Key } from 'webdriverio';
import { scanPaper } from '../../src/index/scan';

/** Stands for the cursor in the texts of this file. Two of them stand around a selection. */
const CURSOR = '‸';
const PAPER = '---\npaper: article\n---\n\n';

/** Creates a note, opens it in Live Preview, and selects the place of the marks. */
async function openNew(path: string, marked: string): Promise<void> {
  const [before, ...rest] = marked.split(CURSOR);
  await browser.executeObsidian(
    async ({ app, obsidian }, path, text, from, to) => {
      const file = await app.vault.create(path, text);
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { active: true, state: { mode: 'source', source: false } });
      const { editor } = leaf.view as InstanceType<typeof obsidian.MarkdownView>;
      // After a note with the cursor in a table cell, `editor.focus` still goes to that cell.
      (editor as typeof editor & { cm: { focus(): void } }).cm.focus();
      editor.setSelection(editor.offsetToPos(from), editor.offsetToPos(to));
    },
    path,
    marked.replaceAll(CURSOR, ''),
    before!.length,
    before!.length + (rest.length > 1 ? rest[0]!.length : 0),
  );
  await browser.waitUntil(() =>
    browser.executeObsidian(({ app }, path) => app.metadataCache.getCache(path)?.frontmatter !== undefined, path),
  );
}

/** The text of the open note, with a mark at the cursor or around the selection. */
const marked = () =>
  browser.executeObsidian(({ app, obsidian }, mark) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    const text = editor.getValue();
    const from = editor.posToOffset(editor.getCursor('from'));
    const to = editor.posToOffset(editor.getCursor('to'));
    return text.slice(0, from) + mark + (from < to ? text.slice(from, to) + mark : '') + text.slice(to);
  }, CURSOR);

/** The commands in the open `/` list, such as `Draftar: Insert equation`. */
const offered = () =>
  browser.execute(() =>
    [...document.querySelectorAll('.suggestion-container .suggestion-title')].map((el) =>
      [...el.children].map(({ textContent }) => textContent).join(': '),
    ),
  );

/** Runs one of Draftar's commands as an author does, from the list that opens at `/`. */
async function runSlash(word: string, name: string): Promise<void> {
  await browser.keys([...`/${word}`]);
  let first: string | undefined;
  await browser
    .waitUntil(async () => ([first] = await offered())[0] === `Draftar: ${name}`)
    .catch(() => expect(first).toBe(`Draftar: ${name}`));
  await browser.keys('Enter');
  // Another list can open after the command.
  await browser.waitUntil(async () => !(await offered()).includes(`Draftar: ${name}`));
}

const undo = () => browser.keys([Key.Ctrl, 'z']);

before(async () => {
  await browser.executeObsidian(async ({ app }) => {
    const { internalPlugins } = app as unknown as { internalPlugins: { getPluginById(id: string): { enable(): Promise<void> } } };
    await internalPlugins.getPluginById('slash-command').enable();
  });
});

describe('Insert equation', () => {
  const equation = (label: string, inside = '') => `$$\n${inside}\n$$\n\n^${label}`;

  it('uses an empty line, and puts the cursor between the marks', async () => {
    const head = `${PAPER}## Über the Methods of our 2 runs\n\nText.\n\n`;
    await openNew('empty-line.md', `${head}${CURSOR}\nMore text.\n`);
    await runSlash('equation', 'Insert equation');
    expect(await marked()).toBe(`${head}${equation('eq-uber-the-methods-of', CURSOR)}\n\nMore text.\n`);
  });

  it('goes below the whole paragraph, and one undo takes it back', async () => {
    const [head, tail] = [`${PAPER}The first line `, 'goes on\nin a second line.'];
    await openNew('paragraph.md', `${head}${CURSOR}${tail}\n## Results\n`);
    await runSlash('equation', 'Insert equation');
    expect(await marked()).toBe(`${head}${tail}\n\n${equation('eq-a', CURSOR)}\n\n## Results\n`);
    // The cursor is in the first equation, so the second one goes below its label.
    await runSlash('equation', 'Insert equation');
    const both = `${head}${tail}\n\n${equation('eq-a')}\n\n${equation('eq-a-2', CURSOR)}\n\n## Results\n`;
    expect(await marked()).toBe(both);
    await undo();
    expect(await marked()).toBe(`${head}${tail}\n\n${equation('eq-a', CURSOR)}\n\n## Results\n`);
  });

  it('does not part a table from its caption', async () => {
    const [caption, table] = [`${PAPER}Table: Speeds`, '\n\n| a | b |\n| - | - |\n| 1 | 2 |'];
    await openNew('caption.md', `${caption}${CURSOR}${table}\n\nText.\n`);
    await browser.executeObsidianCommand('draftar:insert-equation');
    expect(await marked()).toBe(`${caption}${table}\n\n${equation('eq-a', CURSOR)}\n\nText.\n`);
  });

  it('stays inside a callout, which keeps its label and all its text', async () => {
    const inside = (marker: string) => `${marker}$$\n${marker}${CURSOR}\n${marker}$$\n${marker.trimEnd()}\n${marker}^eq-a`;
    const theorem = '> [!theorem] Decay\n> The energy falls\n> to zero.\n>\n> ^thm-decay';
    const proof = '> [!proof]\n> The first step\n> has two lines.\n>\n> The last step.';
    const cases: [name: string, before: string, after: string][] = [
      ['label', theorem.replace('falls', `falls${CURSOR}`), `${theorem}\n>\n${inside('> ')}`],
      [
        'middle',
        proof.replace('first', `first${CURSOR}`),
        proof.replace('lines.\n>', () => `lines.\n>\n${inside('> ')}\n>`),
      ],
      ['last', proof + CURSOR, `${proof}\n>\n${inside('> ')}`],
      ['title', proof.replace(']', `]${CURSOR}`), proof.replace(']', () => `]\n>\n${inside('> ')}\n>`)],
      ['empty', `> [!proof]\n> Text.\n>\n> ${CURSOR}\n>\n> More.`, `> [!proof]\n> Text.\n>\n${inside('> ')}\n>\n> More.`],
      [
        'nested',
        `> [!theorem]\n> > [!proof]\n> > Text\ngoes${CURSOR} on.\n>\n> ^thm-a`,
        `> [!theorem]\n> > [!proof]\n> > Text\ngoes on.\n> >\n${inside('> > ')}\n>\n> ^thm-a`,
      ],
      ['quote', `> Text${CURSOR}\n> goes on.`, `> Text\n> goes on.\n\n${inside('')}`],
    ];
    for (const [name, before, after] of cases) {
      const path = `callout-${name}.md`;
      const note = `${PAPER}${before}\n\nText below.\n`;
      await openNew(path, note);
      await browser.executeObsidianCommand('draftar:insert-equation');
      expect(await marked()).toBe(`${PAPER}${after}\n\nText below.\n`);
      if (name === 'label') {
        const { labels } = scanPaper((await marked()).replace(CURSOR, 'x'));
        expect([...labels].map(([id, { kind, number }]) => [id, kind, number])).toEqual([
          ['eq-a', 'equation', 1],
          ['thm-decay', 'theorem', 1],
        ]);
      }
      await undo();
      expect(await marked()).toBe(note);
    }
  });

  it('keeps selected text, and undo selects it again', async () => {
    const note = `${PAPER}Some ${CURSOR}selected${CURSOR} words.`;
    await openNew('selection.md', note);
    await browser.executeObsidianCommand('draftar:insert-equation');
    expect(await marked()).toBe(`${PAPER}Some selected words.\n\n${equation('eq-a', CURSOR)}\n\n`);
    await undo();
    expect(await marked()).toBe(note);
  });

  it('changes nothing below a formula or code that has no end', async () => {
    for (const [name, start] of Object.entries({ formula: '$$', code: '```js' })) {
      const note = `${PAPER}${start}\nx${CURSOR}\n\nText.\n`;
      await openNew(`open-${name}.md`, note);
      await browser.executeObsidianCommand('draftar:insert-equation');
      const notice = browser.$('.notice*=has no end');
      await notice.waitForExist();
      expect(await marked()).toBe(note);
      await notice.click();
      await notice.waitForExist({ reverse: true });
    }
  });

  it('is not offered in a normal note', async () => {
    await openNew('no-paper.md', `---\ntitle: No paper\n---\n\n${CURSOR}`);
    await browser.keys([...'/insert']);
    // Obsidian's own commands show that the list is open.
    await browser.waitUntil(async () => (await offered()).length > 0);
    expect((await offered()).filter((name) => name.startsWith('Draftar'))).toEqual([]);
    await browser.keys('Escape');
  });
});

describe('Insert numbered table', () => {
  const table = (caption: string, label: string, rows: number, columns: number) => {
    const row = (cell: string) => `|${` ${cell} |`.repeat(columns)}\n`;
    return `Table: ${caption}\n\n${row('   ')}${row('---')}${row('   ').repeat(rows)}\n^${label}`;
  };
  const isOpen = (isOpen: boolean) => browser.$('.modal form').waitForExist({ reverse: !isOpen });
  /** Types the two numbers into the open dialog, where the first one is selected. */
  const answer = (rows: string, columns: string) => browser.keys([...(rows || [Key.Backspace]), Key.Tab, ...columns]);
  /** The number, the caption, and the size with the head of each table that the sheet draws. */
  const drawn = () =>
    browser.execute(() =>
      [...document.querySelectorAll('.workspace-leaf.mod-active .cm-content .cm-table-widget table')].map((table) => ({
        caption: table.closest('.cm-content')!.querySelector('.lp-table-caption')?.textContent,
        rows: table.querySelectorAll('tr').length,
        columns: table.querySelectorAll('th').length,
      })),
    );

  it('draws an empty table with its number, and typing replaces the caption', async () => {
    const head = `${PAPER}## Results\n\n`;
    await openNew('table.md', `${head}${CURSOR}\nText.\n`);
    await runSlash('numtable', 'Insert numbered table');
    await isOpen(true);
    await answer('3', '2');
    await browser.keys('Enter');
    await isOpen(false);
    expect(await marked()).toBe(`${head}${table(`${CURSOR}Caption${CURSOR}`, 'tbl-results', 3, 2)}\n\nText.\n`);
    await browser.keys([...'Speeds']);
    expect(await marked()).toBe(`${head}${table(`Speeds${CURSOR}`, 'tbl-results', 3, 2)}\n\nText.\n`);
    // The caption shows its number when the cursor is outside it.
    await browser.keys([Key.Ctrl, Key.End]);
    const result = { caption: 'Table 1. Speeds', rows: 4, columns: 2 };
    await browser.waitUntil(async () => (await drawn())[0]?.caption === result.caption).catch(() => undefined);
    expect(await drawn()).toEqual([result]);
  });

  it('refuses a size outside the limits, and Escape and one undo leave the note as it was', async () => {
    const note = `${PAPER}Some ${CURSOR}selected${CURSOR} words.`;
    await openNew('table-size.md', note);
    for (const [rows, columns] of [['0', '1'], ['51', '1'], ['1.5', '1'], ['', '1'], ['1', '0'], ['1', '21']]) {
      await browser.executeObsidianCommand('draftar:insert-numbered-table');
      await isOpen(true);
      await answer(rows!, columns!);
      await browser.keys('Enter');
      await isOpen(true);
      await browser.keys('Escape');
      await isOpen(false);
      expect(await marked()).toBe(note);
    }
    await browser.executeObsidianCommand('draftar:insert-numbered-table');
    await isOpen(true);
    await answer('50', '20');
    await browser.keys('Enter');
    await isOpen(false);
    expect(await marked()).toBe(`${PAPER}Some selected words.\n\n${table(`${CURSOR}Caption${CURSOR}`, 'tbl-a', 50, 20)}\n\n`);
    await undo();
    expect(await marked()).toBe(note);
  });
});

describe('Insert citation', () => {
  const CITING = PAPER.replace('article', 'article\nbibliography: refs.bib');

  async function choose(): Promise<void> {
    await browser.waitUntil(async () => (await offered()).length === 8);
    await browser.keys('thin str');
    await browser.waitUntil(async () => (await offered()).length === 1);
    await browser.keys('Enter');
  }

  async function expectNotice(text: string): Promise<void> {
    const notice = browser.$(`.notice*=${text}`);
    await notice.waitForExist();
    await notice.click();
    await notice.waitForExist({ reverse: true });
  }

  it('opens the list of entries, and a choice completes the citation', async () => {
    await openNew('citation.md', `${CITING}As shown in ${CURSOR}, it stops.\n`);
    await runSlash('citation', 'Insert citation');
    await choose();
    expect(await marked()).toBe(`${CITING}As shown in [@lee2020]${CURSOR}, it stops.\n`);
  });

  it('writes behind selected text', async () => {
    await openNew('citation-selection.md', `${CITING}Some ${CURSOR}strings${CURSOR} stop.\n`);
    await browser.executeObsidianCommand('draftar:insert-citation');
    await choose();
    expect(await marked()).toBe(`${CITING}Some strings[@lee2020]${CURSOR} stop.\n`);
  });

  it('works in the cell of a table', async () => {
    await openNew('citation-cell.md', `${CITING}| a | b |\n| - | - |\n| one | 2 |\n\nText.${CURSOR}\n`);
    // The click opens an editor of its own in the cell.
    await browser.$('.workspace-leaf.mod-active').$('td*=one').click();
    await browser.$('.workspace-leaf.mod-active td .cm-content').waitForExist();
    await browser.keys('End');
    await browser.executeObsidianCommand('draftar:insert-citation');
    await choose();
    // Obsidian changes the width of the columns.
    expect(await marked()).toContain(`\n| one[@lee2020]${CURSOR} |`);
  });

  it('changes nothing and says why where it cannot work', async () => {
    const places = {
      'no-file': [`${PAPER}Text ${CURSOR}`, 'Add the property “bibliography” to “citation-no-file”'],
      code: [`${CITING}Text \`a${CURSOR}b\``, 'cannot add a citation here'],
      inside: [`${CITING}Text [@lee2020${CURSOR}]`, 'cannot add a citation here'],
      label: [`${CITING}$$\nx\n$$\n\n^eq-a${CURSOR}`, 'cannot add a citation here'],
    } as const;
    for (const [name, [note, notice]] of Object.entries(places)) {
      await openNew(`citation-${name}.md`, note);
      await browser.executeObsidianCommand('draftar:insert-citation');
      await expectNotice(notice);
      expect(await marked()).toBe(note);
    }
  });
});

describe('Insert reference', () => {
  const rows = () =>
    browser.execute(() =>
      [...document.querySelectorAll('.draftar-chooser .suggestion-item')].map((row) => [...row.children].map(({ textContent }) => textContent)),
    );
  const isOpen = (isOpen: boolean) => browser.$('.draftar-chooser').waitForExist({ reverse: !isOpen });
  /** Opens the list and searches. The result is the rows that are left. */
  async function search(words: string): Promise<(string | null)[][]> {
    await browser.executeObsidianCommand('draftar:insert-reference');
    await isOpen(true);
    await browser.keys([...words]);
    return rows();
  }
  async function choose(): Promise<void> {
    await browser.keys('Enter');
    await isOpen(false);
  }

  const NOTE = `${PAPER}## Méthodes

$$
a = 1
$$

Where
$$b = 2$$

> [!lemma] Decay
> It falls.

> [!proof]
> $$
> c = 3
> $$
> So it is.

- Item

  $$
  d = 4
  $$

![[string.svg|A string]]

![[string.svg]]

Table: Speeds

| v |
| - |
| 1 |
Text.

## Thanks ^nonum-thanks

[^n]: Note.

See `;

  it('labels a block of each kind at a place that Obsidian knows, and shows the text of its row', async () => {
    await openNew('reference.md', `${NOTE}${CURSOR}`);
    expect(await search('')).toEqual([
      ['Section 1', 'Méthodes'],
      ['Equation, no number yet', 'a = 1'],
      ['Equation, no number yet', 'b = 2'],
      ['Lemma 1', 'Decay It falls.'],
      ['Equation, no number yet', 'c = 3'],
      ['Equation, no number yet', 'd = 4'],
      ['Figure 1', 'A string'],
      ['Figure, no number yet', '![[string.svg]]'],
      ['Table 1', 'Speeds'],
    ]);
    await browser.keys('Escape');
    await isOpen(false);
    expect(await marked()).toBe(`${NOTE}${CURSOR}`);

    // `first` is the first line of the block that Obsidian finds, which can be the paragraph, callout or list around it.
    const choices: [words: string, label: string, first: string, shown: string][] = [
      ['methodes', 'sec-methodes', '## Méthodes ^sec-methodes', 'Section 1'],
      ['= 1', 'eq-methodes', '$$', 'Eq. (1)'],
      ['= 2', 'eq-methodes-2', 'Where', 'Eq. (2)'],
      ['lemma 1', 'thm-decay', '> [!lemma] Decay', 'Lemma 1'],
      ['= 3', 'eq-methodes-3', '> [!proof]', 'Eq. (3)'],
      ['= 4', 'eq-methodes-4', '- Item', 'Eq. (4)'],
      ['a string', 'fig-a-string', '![[string.svg|A string]]', 'Figure 1'],
      ['figure no', 'fig-methodes', '![[string.svg]]', 'Figure 2'],
      ['speeds', 'tbl-speeds', '| v |', 'Table 1'],
    ];
    for (const [words, label] of choices) {
      const before = await marked();
      expect(await search(words)).toHaveLength(1);
      await choose();
      const after = await marked();
      expect(after.endsWith(`[[#^${label}]]${CURSOR}`)).toBe(true);
      await undo();
      expect(await marked()).toBe(before);
      await search(words);
      await choose();
      expect(await marked()).toBe(after);
    }
    const text = (await marked()).replace(CURSOR, '');
    const links = choices.map(([, label]) => `[[#^${label}]]`).join('');
    // Without the labels and the empty lines around them, the note is as it was.
    const plain = (note: string) => note.replace(/ ?\^(?:sec|eq|thm|fig|tbl)-[\w-]+/g, '').replace(/\n[\s>]*(?=\n)/g, '');
    expect(plain(text.replace(links, ''))).toBe(plain(NOTE));

    const known = () =>
      browser.executeObsidian(({ app, obsidian }) => {
        const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        const { blocks = {}, headings } = app.metadataCache.getFileCache(view.file!)!;
        const found = Object.values(blocks).map(({ id, position }) => [id, view.editor.getLine(position.start.line)] as const);
        return { heading: headings?.[0]?.heading, blocks: Object.fromEntries(found) };
      });
    await browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.save());
    await browser.waitUntil(async () => 'tbl-speeds' in (await known()).blocks);
    expect(await known()).toEqual({
      heading: 'Méthodes ^sec-methodes',
      blocks: { ...Object.fromEntries(choices.map(([, label, first]) => [label, first])), 'nonum-thanks': '## Thanks ^nonum-thanks' },
    });

    // The links show their numbers when the cursor is elsewhere.
    await browser.keys([Key.Ctrl, Key.Home]);
    await browser.keys([Key.Ctrl, Key.End]);
    await browser.keys(['Enter', 'Enter']);
    const shown = () =>
      browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .cm-content .lp-reference')].map((el) => el.textContent));
    await browser.waitUntil(async () => (await shown()).length === choices.length).catch(() => undefined);
    expect(await shown()).toEqual(choices.map(([, , , text]) => text));
  });

  it('writes behind a selection, in front of its own new label, and into a table cell', async () => {
    await openNew('reference-selection.md', `${PAPER}$$x$$ ^EQ-a\n\nSome ${CURSOR}selected${CURSOR} words.`);
    await search('x');
    await choose();
    expect(await marked()).toBe(`${PAPER}$$x$$ ^EQ-a\n\nSome selected[[#^EQ-a]]${CURSOR} words.`);

    await openNew('reference-own.md', `${PAPER}## A${CURSOR}\n\nText.`);
    await search('section');
    await choose();
    expect(await marked()).toBe(`${PAPER}## A[[#^sec-a]]${CURSOR} ^sec-a\n\nText.`);

    const cell = (text: string, label = '') => `${PAPER}$$x$$${label}\n\n| one | two |\n| - | - |\n| ${text} | ef |\n\nLast.\n`;
    await openNew('reference-cell.md', cell(`ab${CURSOR}cd`));
    await browser.$('.workspace-leaf.mod-active .cm-table-widget').waitForExist();
    // The first cursor came before the table, so its cell is not open yet.
    await browser.executeObsidian(({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      editor.focus();
      editor.setCursor({ line: 8, ch: 4 });
    });
    const isInCell = () => browser.execute(() => document.activeElement?.closest('.cm-table-widget td') !== null);
    await browser.waitUntil(isInCell);
    await search('x');
    await choose();
    expect(await marked()).toBe(cell(`ab[[#^eq-a]]${CURSOR}cd`, ' ^eq-a'));
    expect(await isInCell()).toBe(true);
    await undo();
    expect(await marked()).toBe(cell(`ab${CURSOR}cd`));
  });

  it('changes nothing and says why when it cannot add a reference', async () => {
    const cases: [name: string, note: string, words: string, notice: string][] = [
      ['label', `$$\nx\n$$\n\n^a1b2c3\n\nSee ${CURSOR}`, 'x', 'gives this equation no number'],
      ['twice', `$$x$$ ^eq-a\n\n$$y$$ ^EQ-a\n\nSee ${CURSOR}`, 'x', 'A later block has the label ^eq-a too'],
      ['place', `Where\n$$x$$\nholds, see ${CURSOR}`, 'x', 'no safe place'],
      ['code', `$$x$$\n\nSome \`co${CURSOR}de\`.`, 'x', 'cannot add a reference here'],
      ['link', `$$x$$\n\nA [li${CURSOR}nk](https://example.org).`, 'x', 'cannot add a reference here'],
      ['formula', `$$\nx\n$$${CURSOR}\n\nText.`, 'x', 'cannot add a reference here'],
      ['other', `$$x$$\n\n$$y$$ ^eq-y${CURSOR}`, 'x', 'cannot add a reference here'],
      ['changed', `$$x$$\n\nSee ${CURSOR}`, 'x', 'The note changed while the list was open'],
      ['moved', `$$x$$\n\nSee ${CURSOR}`, 'x', 'The note changed while the list was open'],
    ];
    for (const [name, body, words, message] of cases) {
      const path = `reference-${name}.md`;
      await openNew(path, `${PAPER}${body}`);
      expect((await search(words)).length).toBeGreaterThan(0);
      await browser.executeObsidian(
        async ({ app, obsidian }, name) => {
          const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
          if (name === 'changed') view.editor.replaceRange('New. ', { line: 4, ch: 0 });
          if (name === 'moved') await view.leaf.openFile(app.vault.getFileByPath('reference-label.md')!);
        },
        name,
      );
      const before = await marked();
      await choose();
      const notice = browser.$(`.notice*=${message}`);
      await notice.waitForExist();
      expect(await marked()).toBe(before);
      await notice.click();
      await notice.waitForExist({ reverse: true });
    }
  });
});

describe('Insert theorem', () => {
  const rows = () =>
    browser.execute(() => [...document.querySelectorAll('.draftar-chooser .suggestion-title')].map(({ textContent }) => textContent));

  /** Chooses the type in the open list. */
  async function choose(type: string): Promise<void> {
    await browser.waitUntil(async () => (await rows()).length === 8);
    expect(await rows()).toEqual(['Theorem', 'Lemma', 'Proposition', 'Corollary', 'Definition', 'Example', 'Remark', 'Proof']);
    await browser.keys([...type]);
    await browser.waitUntil(async () => (await rows()).length === 1);
    await browser.keys('Enter');
    await browser.$('.draftar-chooser').waitForExist({ reverse: true });
  }

  it('adds a lemma and its proof below a theorem, and typed text goes into the body', async () => {
    const theorem = `${PAPER}## Results\n\n> [!theorem] Decay\n> It falls.`;
    const lemma = (body: string) => `${theorem}\n\n> [!lemma] ^thm-results\n> ${body}`;
    const proof = (body: string) => `${lemma('Typed.')}\n\n> [!proof] \n> ${body}\n\nText below.\n`;
    await openNew('theorem.md', `${theorem}${CURSOR}\n\nText below.\n`);
    await browser.executeObsidianCommand('draftar:insert-theorem');
    await choose('lemma');
    expect(await marked()).toBe(`${lemma(CURSOR)}\n\nText below.\n`);
    await browser.keys([...'Typed.']);
    expect(await marked()).toBe(`${lemma(`Typed.${CURSOR}`)}\n\nText below.\n`);

    await browser.executeObsidianCommand('draftar:insert-theorem');
    await choose('proof');
    expect(await marked()).toBe(proof(CURSOR));
    await undo();
    expect(await marked()).toBe(`${lemma(`Typed.${CURSOR}`)}\n\nText below.\n`);
    await browser.executeObsidianCommand('draftar:insert-theorem');
    await choose('proof');
    await browser.keys([...'So.']);
    expect(await marked()).toBe(proof(`So.${CURSOR}`));

    const { blocks } = scanPaper(proof('So.'));
    expect(blocks.filter(({ callout }) => callout).map(({ callout, number, id }) => [callout, number, id])).toEqual([
      ['theorem', 1, undefined],
      ['lemma', 2, 'thm-results'],
      ['proof', undefined, undefined],
    ]);
    // Live Preview draws the two others, and shows the source of the proof at the cursor.
    const drawn = () => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active .cm-content .cm-callout').length);
    await browser.waitUntil(async () => (await drawn()) === 2).catch(() => undefined);
    expect(await drawn()).toBe(2);
  });

  it('keeps its label when the author leaves it and writes on', async () => {
    await openNew('theorem-leave.md', `${PAPER}${CURSOR}`);
    await browser.executeObsidianCommand('draftar:insert-theorem');
    await choose('lemma');
    await browser.keys([...'Body.', 'Enter', 'Enter', ...'Next.']);
    const text = (await marked()).replace(CURSOR, '');
    expect(text).toContain('> [!lemma] ^thm-a\n> Body.\n\nNext.');
    expect(scanPaper(text).labels.get('thm-a')?.kind).toBe('theorem');
  });

  it('keeps selected text, and leaves a callout at the end of the note', async () => {
    const note = `${PAPER}> [!remark] A\n> Some ${CURSOR}selected${CURSOR} words.`;
    await openNew('theorem-selection.md', note);
    await browser.executeObsidianCommand('draftar:insert-theorem');
    await choose('proof');
    expect(await marked()).toBe(`${note.replaceAll(CURSOR, '')}\n\n> [!proof] \n> ${CURSOR}\n\n`);
    await undo();
    expect(await marked()).toBe(note);
  });
});

describe('Insert reference to a chapter', () => {
  const PATH = 'thesis/Ways to measure.md';
  const files = () =>
    browser.executeObsidian(async ({ app }) => {
      const { files } = await app.vault.adapter.list('thesis');
      return Object.fromEntries(await Promise.all(files.map(async (path) => [path, await app.vault.adapter.read(path)] as const)));
    });
  const save = () => browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.save());
  const rows = () =>
    browser.execute(() =>
      [...document.querySelectorAll('.draftar-chooser .suggestion-item')].map((row) => [...row.children].map(({ textContent }) => textContent)),
    );
  const isOpen = (isOpen: boolean) => browser.$('.draftar-chooser').waitForExist({ reverse: !isOpen });
  /** Waits until the links of the note show this text. */
  const expectLink = async (text: string) => {
    const shown = () =>
      browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .cm-content .lp-reference')].map((el) => el.textContent));
    await browser.waitUntil(async () => (await shown()).includes(text)).catch(async () => expect(await shown()).toContain(text));
  };

  it('lists the labelled blocks of all chapters in order, and writes a link that shows the number', async () => {
    const before = await files();
    const text = before[PATH]!;
    const at = text.indexOf('We use ') + 'We use '.length;
    await browser.executeObsidian(
      async ({ app, obsidian }, path, at) => {
        const leaf = app.workspace.getLeaf(false);
        await leaf.openFile(app.vault.getFileByPath(path)!, { active: true, state: { mode: 'source', source: false } });
        const { editor } = leaf.view as InstanceType<typeof obsidian.MarkdownView>;
        editor.focus();
        editor.setCursor(editor.offsetToPos(at));
      },
      PATH,
      at,
    );
    // The other chapters are there when a link to one of them shows its number.
    await expectLink('Eq. (3)');

    await browser.executeObsidianCommand('draftar:insert-reference');
    await isOpen(true);
    expect(await rows()).toEqual([
      ['Eq. (1)', 'On strings · u_{tt} = c^2 u_{xx}'],
      ['Figure 1', 'On strings · A string at rest'],
      ['Section 1.1', 'Strings in air · Damping'],
      ['Eq. (2)', 'Strings in air · u_{tt} + 2 \\gamma u_t = c^2 u_{xx}'],
      ['Lemma 1', 'Strings in air · Slow air The rate in [[#^eq-wave]] is positive. $$ \\gamma > 0 $$ ^eq-positive'],
      ['Eq. (3)', 'Strings in air · \\gamma > 0'],
      ['Section 2', 'Methods'],
      ['Figure 2', 'The camera sees [[What we found#^tbl-rates]]'],
      ['Figure 3', 'The same string in the camera'],
      ['Table 1', 'What we found · Rates of three strings'],
      ['Theorem 2', 'What we found · Rate The rate of [[Strings in air#^eq-wave]] falls with the thickness.'],
      ['Eq. (4)', 'What we found · \\gamma = a / r'],
    ]);
    await browser.keys([...'found gamma']);
    expect(await rows()).toEqual([['Eq. (4)', 'What we found · \\gamma = a / r']]);
    await browser.keys('Enter');
    await isOpen(false);
    const link = '[[What we found#^eq-rate]]';
    expect(await marked()).toBe(text.slice(0, at) + link + CURSOR + text.slice(at));
    await save();
    expect(await files()).toEqual({ ...before, [PATH]: text.slice(0, at) + link + text.slice(at) });

    await undo();
    expect(await marked()).toBe(text.slice(0, at) + CURSOR + text.slice(at));
    await browser.keys([Key.Ctrl, 'y']);
    // The link shows its number when the cursor is elsewhere.
    await browser.keys([Key.Ctrl, Key.End]);
    await expectLink('Eq. (4)');
    await undo();
    await save();
    expect(await files()).toEqual(before);
  });
});

describe('Insert figure', () => {
  const isOpen = (isOpen: boolean) => browser.$('.draftar-chooser').waitForExist({ reverse: !isOpen });
  const addPicture = (path: string) =>
    browser.executeObsidian(async ({ app }, path) => {
      await app.vault.create(path, await app.vault.read(app.vault.getFileByPath('string.svg')!));
    }, path);
  const useMarkdownLinks = (value: boolean) =>
    browser.executeObsidian(({ app }, value) => {
      (app.vault as unknown as { setConfig(key: string, value: boolean): void }).setConfig('useMarkdownLinks', value);
    }, value);
  after(() => useMarkdownLinks(false));

  it('shows the picture with its number in both link styles, and typing replaces the caption', async () => {
    const name = 'Caption 5% (1).svg';
    await addPicture(name);
    const styles = [
      (caption: string) => `![[${name}|${caption}]]`,
      (caption: string) => `![${caption}](Caption%205%25%20%281%29.svg)`,
    ];
    for (const [n, image] of styles.entries()) {
      await useMarkdownLinks(n === 1);
      await openNew(`figure-${n}.md`, `${PAPER}${CURSOR}\nText.\n`);
      await runSlash('figure', 'Insert figure');
      await isOpen(true);
      // The newest picture is the first one.
      expect(await browser.$('.draftar-chooser .is-selected .suggestion-title').getText()).toBe(name);
      await browser.keys('Enter');
      await isOpen(false);
      const note = (caption: string) => `${PAPER}${image(caption)}\n\n^fig-caption-5-1\n\nText.\n`;
      expect(await marked()).toBe(note(`${CURSOR}Caption${CURSOR}`));
      await browser.keys([...'A string']);
      expect(await marked()).toBe(note(`A string${CURSOR}`));
      await browser.keys([Key.Ctrl, Key.End]);
      const shown = () =>
        browser.execute(() => {
          const content = document.querySelector('.workspace-leaf.mod-active .cm-content')!;
          const isDrawn = [...content.querySelectorAll('img')].some(({ naturalWidth }) => naturalWidth > 0);
          return [isDrawn, content.querySelector('.lp-caption')?.textContent];
        });
      await browser.waitUntil(async () => (await shown()).every(Boolean)).catch(() => undefined);
      expect(await shown()).toEqual([true, 'Figure 1. A string']);
    }
  });

  it('is undone in one step, and says why it cannot add a picture', async () => {
    await addPicture('figure#1.svg');
    const note = `${PAPER}Some ${CURSOR}selected${CURSOR} words.`;
    await openNew('figure-none.md', note);
    await browser.executeObsidianCommand('draftar:insert-figure');
    await isOpen(true);
    await browser.keys([...'string', 'Enter']);
    await isOpen(false);
    expect(await marked()).toContain('^fig-string');
    await undo();
    expect(await marked()).toBe(note);
    await browser.executeObsidianCommand('draftar:insert-figure');
    await isOpen(true);
    await browser.keys(['#', 'Enter']);
    const notice = browser.$('.notice*=cannot link to “figure#1.svg”');
    await notice.waitForExist();
    await notice.click();
    await browser.executeObsidian(({ app }) => {
      app.vault.getFiles = () => [];
    });
    await browser.executeObsidianCommand('draftar:insert-figure');
    await isOpen(true);
    await expect(browser.$('.draftar-chooser')).toHaveText(expect.stringContaining('This vault has no pictures yet.'));
    await browser.executeObsidian(({ app }) => {
      delete (app.vault as Partial<typeof app.vault>).getFiles;
    });
    await browser.keys('Escape');
    await isOpen(false);
    expect(await marked()).toBe(note);
  });
});

describe('Change label', () => {
  const dialog = () => browser.$('.modal form');
  const open = async () => {
    await browser.executeObsidianCommand('draftar:change-label');
    await dialog().waitForExist();
  };
  /** Types over the selected label, and returns the texts below the field. */
  const type = async (label: string) => {
    await browser.keys(label === '' ? Key.Backspace : [...label]);
    return dialog().$$('p').map((line) => line.getText());
  };
  const close = async (key: string) => {
    await browser.keys(key);
    await dialog().waitForExist({ reverse: true });
  };
  const change = async (label: string) => {
    await open();
    await type(label);
    await close('Enter');
  };

  it('changes the label and the links to it, and one undo takes all of it back', async () => {
    const note = (label: string) =>
      [
        PAPER + '## Methods [[#^' + label + ']]',
        '$$\nE = m' + CURSOR + ' c^2\n$$',
        '^' + label,
        '$$\na\n$$',
        '^eq-methods-2',
        'See [[#^' + label + ']], [[#^' + label + '|the law]], [[relabel#^' + label + ']], [[#^eq-methods-2]] and `[[#^eq-methods]]`.',
        '| a | b |\n| - | - |\n| [[#^' + label + ']] | [[#^' + label + '\\|law]] |',
        'End.\n',
      ].join('\n\n');
    await openNew('relabel.md', note('eq-methods'));
    // The first undo of a session does nothing before a key was typed.
    await browser.keys(['x', Key.Backspace]);
    await change('energy');
    expect(await marked()).toBe(note('eq-energy'));
    const links = () =>
      browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .cm-content a.internal-link')].map(({ textContent }) => textContent));
    // Obsidian itself shows the alias in a paragraph.
    const shown = ['Eq. (1)', 'Eq. (1)', 'Eq. (1)', 'Eq. (2)', 'Eq. (1)', 'law'];
    await browser.waitUntil(async () => String(await links()) === String(shown)).catch(() => undefined);
    expect(await links()).toEqual(shown);
    expect(await browser.$$('.workspace-leaf.mod-active .lp-broken').length).toBe(0);
    // The editor has the focus again.
    await undo();
    expect(await marked()).toBe(note('eq-methods'));
  });

  it('gives a number to a block with another label, and a first label to a block without one', async () => {
    const formula = (label: string, mark = '') => '$$\n' + mark + 'x\n$$\n\n^' + label;
    const cases = [
      // An ID from Obsidian's own list.
      [formula('a1b2c3', CURSOR) + '\n\n[[#^A1B2C3]]', 'a1b2c3', 'eq-a1b2c3', formula('eq-a1b2c3', CURSOR) + '\n\n[[#^eq-a1b2c3]]'],
      ['> [!lemma] Speed\n> Te' + CURSOR + 'xt.', 'fast', 'fast', '> [!lemma] Speed\n> Te' + CURSOR + 'xt.\n\n^fast'],
      ['Table: Speeds' + CURSOR + '\n\n| a |\n| - |\n| 1 |', 'v', 'tbl-v', 'Table: Speeds' + CURSOR + '\n\n| a |\n| - |\n| 1 |\n\n^tbl-v'],
      ['## Res' + CURSOR + 'ults ^old ##\n\n[[#^old]]', 'sec-new', 'sec-new', '## Res' + CURSOR + 'ults ^sec-new ##\n\n[[#^sec-new]]'],
      // A link leads to the last block with its label.
      [formula('eq-a', CURSOR) + '\n\n' + formula('eq-a') + '\n\n[[#^eq-a]]', 'b', 'eq-b', formula('eq-b', CURSOR) + '\n\n' + formula('eq-a') + '\n\n[[#^eq-a]]'],
    ];
    for (const [n, [before, typed, label, after]] of cases.entries()) {
      await openNew('first-label-' + n + '.md', PAPER + before + '\n\nEnd.\n');
      await open();
      expect((await type(typed!))[0]).toBe('The label will be ^' + label);
      await close('Enter');
      expect(await marked()).toBe(PAPER + after + '\n\nEnd.\n');
    }
  });

  it('refuses a label that cannot work, and names the other notes with links', async () => {
    const note = PAPER + '## Methods ^sec-m\n\n$$\nx\n$$\n\n' + CURSOR + '^eq-m\n\n$$\ny\n$$\n\n^eq-used\n';
    const other = PAPER + 'See [[linked#^EQ-m|it]].\n';
    await openNew('linking.md', other);
    await openNew('linked.md', note);
    await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.metadataCache.resolvedLinks['linking.md']?.['linked.md'] === 1));
    for (const [typed, problem] of [['USED', 'Another block'], ['a b', 'only letters'], ['é', 'only letters'], ['', 'Type a label']]) {
      await open();
      const [, text, notes] = await type(typed!);
      expect(text).toContain(problem);
      expect(notes).toBe('Other notes link to ^eq-m: “linking”. Draftar does not change those links.');
      await browser.keys('Enter');
      expect(await dialog().isExisting()).toBe(true);
      await close('Escape');
      expect(await marked()).toBe(note);
    }
    await change('Eq-new');
    expect(await marked()).toBe(note.replace('^eq-m', '^Eq-new'));
    expect(await browser.executeObsidian(({ app }) => app.vault.read(app.vault.getFileByPath('linking.md')!))).toBe(other);
  });
});
