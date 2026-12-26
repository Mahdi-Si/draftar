import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { Key } from 'webdriverio';

/** Paths of the open notes whose view has the paper class. */
function paperNotes(): Promise<string[]> {
  return browser.executeObsidian(({ app, obsidian }) => {
    const paths: string[] = [];
    app.workspace.iterateAllLeaves(({ view }) => {
      if (view instanceof obsidian.MarkdownView && view.contentEl.hasClass('draftar')) {
        paths.push(view.file!.path);
      }
    });
    return paths.sort();
  });
}

/** The LP font families that a window has loaded, and one math font that no test note uses, so only Draftar loads it. */
async function loadedFonts(popout = false): Promise<string[]> {
  return await browser.executeObsidian(async ({ app, obsidian }, popout) => {
    const leaf = app.workspace.getLeaf(popout ? 'window' : 'tab');
    await leaf.openFile(app.vault.getFileByPath('paper.md')!);
    const { doc } = (leaf.view as InstanceType<typeof obsidian.MarkdownView>).containerEl;
    await sleep(100);
    await doc.fonts.ready;
    const loaded = [...doc.fonts].filter(({ family, status }) => /LP |MJX-TEX-FB/.test(family) && status === 'loaded');
    leaf.detach();
    return [...new Set(loaded.map(({ family }) => family.replaceAll('"', '')))].sort();
  }, popout);
}

interface EditorState {
  text: string;
  anchor: number;
  head: number;
}

const FILLER = 'The string moves up and down while the air slows it, and the affine model fits the data. '.repeat(6);
const EDITING_NOTE = `---
paper: article
---

## First part

One short line

Another short line

A long paragraph wraps over several lines on the sheet, so it shows whether a click lands on the right office letter. ${FILLER}

## Second part

Last line
`;

const NUMBERS_NOTE = `---
paper: article
---

First

## Part ^sec-part

### Deeper

$$
x
$$

^eq-one

Second

Table: Rates

| a |
| - |
| 1 |

![[string.svg|A string]]

^fig-string

Last
`;

async function openAsSheet(path: string): Promise<void> {
  await browser.executeObsidian(async ({ app }, path) => {
    const leaf = app.workspace.getLeaf(false);
    await leaf.openFile(app.vault.getFileByPath(path)!, { active: true, state: { mode: 'source', source: false } });
    await sleep(500);
  }, path);
}

async function placeCursor(offset: number): Promise<void> {
  await browser.executeObsidian(async ({ app, obsidian }, offset) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    editor.focus();
    editor.setCursor(editor.offsetToPos(offset));
    await sleep(50);
  }, offset);
}

const activeText = () =>
  browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.getValue());

/** Every number on the sheet, in document order. */
const shownNumbers = () =>
  browser.executeObsidian(({ app, obsidian }) =>
    app.workspace
      .getActiveViewOfType(obsidian.MarkdownView)!
      .contentEl.findAll('.cm-content [data-lp-number], .cm-content .lp-label')
      .map((el) => el.dataset['lpNumber'] ?? el.textContent),
  );

/** Replays one editing session with real keys and clicks, and returns the state after each step. */
async function editingSession(): Promise<Record<string, unknown>> {
  await obsidianPage.write('editing.md', EDITING_NOTE);
  await browser.executeObsidian(async ({ app }) => {
    const leaf = app.workspace.getLeaf(false);
    await leaf.openFile(app.vault.getFileByPath('editing.md')!, { active: true, state: { mode: 'source', source: false } });
    await sleep(300);
  });
  const state = (): Promise<EditorState> =>
    browser.executeObsidian(({ app, obsidian }, filler) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const offset = (side: 'anchor' | 'head') => editor.posToOffset(editor.getCursor(side));
      return { text: editor.getValue().replace(filler, '...'), anchor: offset('anchor'), head: offset('head') };
    }, FILLER);
  const setCursor = (offset: number) =>
    browser.executeObsidian(({ app, obsidian }, offset) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      editor.focus();
      editor.setCursor(editor.offsetToPos(offset));
      editor.scrollIntoView({ from: editor.getCursor(), to: editor.getCursor() }, true);
    }, offset);
  const command = (id: string) => browser.executeObsidianCommand(id);

  const steps: Record<string, unknown> = {};
  const press = async (name: string, ...keys: string[]) => {
    await browser.keys(keys);
    await browser.pause(50);
    steps[name] = await state();
  };

  // Cursor and selection on short lines, where both fonts have the same line breaks.
  await setCursor(EDITING_NOTE.indexOf('One short'));
  await press('right', Key.ArrowRight);
  await press('word right', Key.Ctrl, Key.ArrowRight);
  await press('end', Key.End);
  await press('down', Key.ArrowDown);
  await press('down again', Key.ArrowDown);
  await press('home', Key.Home);
  await press('up', Key.ArrowUp);
  await press('select down', Key.Shift, Key.ArrowDown);
  await press('select word', Key.Ctrl, Key.Shift, Key.ArrowRight);
  await press('select all', Key.Ctrl, 'a');

  // Clicks in wrapped text, also inside the ligatures of "office" and "affine".
  const wrapped = EDITING_NOTE.indexOf('A long paragraph');
  for (const word of ['office', 'affine', 'slows it', 'data']) {
    for (const inside of [0, 2, 3]) {
      const offset = EDITING_NOTE.indexOf(word, wrapped) + inside;
      await clickAt(offset);
      steps[`click ${word} ${inside}`] = (await state()).head - offset;
    }
  }
  await clickAt(EDITING_NOTE.indexOf('office') + 1, 2);
  steps['double click'] = await state();

  // Down and up through wrapped text returns to the same place, one visual line at a time.
  await setCursor(wrapped + 20);
  const path: number[] = [];
  for (const key of [...Array<string>(4).fill(Key.ArrowDown), ...Array<string>(4).fill(Key.ArrowUp)]) {
    path.push((await state()).head);
    await browser.keys(key);
  }
  path.push((await state()).head);
  steps['down and up'] = path.every((offset, i) => offset === path[path.length - 1 - i]) && new Set(path).size === 5;

  // Typing, undo and redo.
  await setCursor(EDITING_NOTE.indexOf(' short line'));
  await browser.keys([...' very']);
  steps['type'] = await state();
  await press('undo', Key.Ctrl, 'z');
  await press('redo', Key.Ctrl, 'y');
  await press('enter', Key.Enter);
  await press('backspace', Key.Backspace);

  // Folding.
  await setCursor(EDITING_NOTE.indexOf('## First'));
  const folds = () =>
    browser.executeObsidian(({ app, obsidian }) => {
      const mode = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.currentMode;
      return (mode as unknown as { getFoldInfo(): unknown }).getFoldInfo();
    });
  await command('editor:toggle-fold');
  await browser.pause(100);
  steps['folds'] = await folds();
  await press('down over the fold', Key.ArrowDown);
  await setCursor(EDITING_NOTE.indexOf('## First'));
  await command('editor:toggle-fold');
  await browser.pause(100);
  steps['unfolded'] = await folds();

  // Search.
  await command('editor:open-search');
  await browser.pause(100);
  await browser.keys([...'affine']);
  const matches = () => browser.$('.workspace-leaf.mod-active .document-search-count').getText();
  await browser.waitUntil(async () => (await matches()).endsWith('/ 6'));
  await browser.pause(300); // Obsidian moves to the first match after a delay.
  await browser.keys(Key.Enter);
  await browser.pause(300);
  steps['matches'] = await matches();
  await press('close search', Key.Escape);

  // An input method: a composition that changes twice before it ends, as Persian or Japanese input does.
  await setCursor(EDITING_NOTE.indexOf('Another'));
  for (const text of ['ن', 'نو', 'نوس']) {
    await browser.sendCommand('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await browser.pause(50);
    steps[`compose ${text}`] = await state();
  }
  await browser.sendCommand('Input.insertText', { text: 'نوسان ' });
  await browser.pause(50);
  steps['compose end'] = await state();
  await press('undo composition', Key.Ctrl, 'z');
  return steps;
}

/** The left half of the character at `offset` in the active editor. */
/** Whether the properties of the active note show. */
const propertiesShow = async () =>
  Number((await browser.$('.workspace-leaf.mod-active .cm-sizer > .metadata-container').getCSSProperty('opacity')).value) === 1;

/** Puts the text at an offset in the middle of the view. */
const scrollTo = (offset: number) =>
  browser.executeObsidian(async ({ app, obsidian }, offset) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    const at = editor.offsetToPos(offset);
    editor.scrollIntoView({ from: at, to: at }, true);
    await sleep(300);
  }, offset);

const pointAt = (offset: number) =>
  browser.executeObsidian(({ app, obsidian }, offset) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    // `cm` is CodeMirror's view, which is not in the public typings.
    const { cm } = editor as unknown as {
      cm: { coordsAtPos(at: number, side: number): { left: number; top: number; bottom: number } };
    };
    const from = cm.coordsAtPos(offset, 1);
    const to = cm.coordsAtPos(offset + 1, -1);
    return { x: Math.round(from.left + (to.left - from.left) / 4), y: Math.round((from.top + from.bottom) / 2) };
  }, offset);

/** Clicks the character at `offset` in the active editor. */
async function clickAt(offset: number, count = 1): Promise<void> {
  const point = await pointAt(offset);
  const pointer = browser.action('pointer').move(point);
  for (let i = 0; i < count; i++) pointer.down().up();
  await pointer.perform();
  await browser.pause(600); // Keeps the next click from counting as a double click.
}

const MOUSE_HEAD = '---\npaper: article\ntitle: Waves\nauthors: [First Author, Second Author]\nabstract: Strings move.\n---\n\n';
const MOUSE_TAIL = '\n\nThe target sentence is here.\n\n$$\ny\n$$\n\nLast line.\n';
const selected = () => browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.getSelection());
let notes = 0;
/** Each text gets a new note, because Obsidian would merge an edit that it did not save yet. */
const openText = async (text: string) => {
  const path = `mouse-${notes++}.md`;
  await obsidianPage.write(path, text);
  await openAsSheet(path);
  expect(await activeText()).toBe(text);
};

/** What is open before the click, and the text that has the cursor. Without a text, the properties are open. */
const OPEN_BLOCKS: Record<string, [block: string, cursor?: string]> = {
  'the properties': ['First.'],
  'an abstract': ['> [!abstract]\n> One line.\n> Two lines.\n> Three lines.', 'Two'],
  'a theorem': ['> [!theorem] Name\n> It holds.\n> Always.\n\n^thm-a', 'holds'],
  'an equation': ['$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$\n\n^eq-a', 'a &='],
  'a picture': ['![A string](string.svg)\n\n^fig-a', '![A'],
  'a picture with a link in its caption': ['![A [string](x)](string.svg)\n\n^fig-a', '![A'],
  'a live figure': ['```live\ncaption: Wave\nheight: 60\n---\nreturn () => {}\n```\n\n^fig-b', 'height'],
  'code': ['```js\nconst a = 1;\nconst b = 2;\n```', 'const b'],
  'a table caption': ['Table: Rates\n\n| a |\n| - |\n| 1 |\n\n^tbl-a', 'Rates'],
  'a label line': ['$$\nx\n$$\n\n^eq-a', '^eq-a'],
  'a chapter': ['# Chapter ^sec-a', 'Chapter'],
};

describe('sheet', () => {
  it('loads its fonts only when a paper opens, in each window', async () => {
    const before = await browser.executeObsidian(({ app }) => {
      const leaf = app.workspace.getLeaf(false);
      return leaf
        .openFile(app.vault.getFileByPath('normal.md')!)
        .then(() => [...activeDocument.fonts].filter(({ family, status }) => /LP |MJX-TEX-FB/.test(family) && status === 'loaded').length);
    });
    expect(before).toBe(0);
    const families = ['LP Roman', 'LP Roman Caps', 'LP Termes', 'LP Termes Caps', 'MJX-TEX-FB'];
    expect(await loadedFonts()).toEqual(families);
    expect(await loadedFonts(true)).toEqual(families);
  });

  it('draws the sheet in the bundled font', async () => {
    await obsidianPage.openFile('paper.md');
    const send = (command: string, params = {}) => browser.sendCommandAndGetResult(command, params);
    await browser.sendCommand('DOM.enable', {});
    await browser.sendCommand('CSS.enable', {});
    const { root } = (await send('DOM.getDocument')) as { root: { nodeId: number } };
    const { nodeId } = (await send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '.mod-active .draftar .HyperMD-header',
    })) as { nodeId: number };
    const { fonts } = (await send('CSS.getPlatformFontsForNode', { nodeId })) as {
      fonts: { familyName: string; isCustomFont: boolean }[];
    };
    expect(fonts.map(({ familyName, isCustomFont }) => [familyName, isCustomFont])).toEqual([['LP Roman', true]]);
  });

  it('turns on without console errors', async () => {
    await obsidianPage.disablePlugin('draftar');
    const errors = await browser.executeObsidian(async ({ app }) => {
      const messages: string[] = [];
      const original = console.error;
      const onError = (event: ErrorEvent) => messages.push(event.message);
      console.error = (...args: unknown[]) => messages.push(args.map(String).join(' '));
      window.addEventListener('error', onError);
      try {
        // `plugins` is not in the public typings.
        const { plugins } = app as unknown as { plugins: { enablePlugin(id: string): Promise<boolean> } };
        await plugins.enablePlugin('draftar');
        await app.workspace.openLinkText('paper.md', '', 'tab');
      } finally {
        console.error = original;
        window.removeEventListener('error', onError);
      }
      return messages;
    });
    expect(errors).toEqual([]);
  });

  it('marks only paper notes', async () => {
    await obsidianPage.openFile('paper.md');
    await obsidianPage.openFile('normal.md');
    await browser.waitUntil(async () => (await paperNotes()).length > 0);
    expect(new Set(await paperNotes())).toEqual(new Set(['paper.md']));
  });

  it('edits like stock Obsidian', async () => {
    await obsidianPage.enablePlugin('draftar');
    const on = await editingSession();
    expect(await paperNotes()).toContain('editing.md');
    await obsidianPage.disablePlugin('draftar');
    const off = await editingSession();
    await obsidianPage.enablePlugin('draftar');
    expect(on).toEqual(off);
  });

  it('keeps the words before the cursor still while typing', async () => {
    await obsidianPage.write('steady.md', EDITING_NOTE);
    await obsidianPage.openFile('steady.md');
    const shifts = await browser.executeObsidian(async ({ app, obsidian }, offset) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const { cm } = editor as unknown as { cm: { coordsAtPos(at: number, side: number): { left: number } } };
      await sleep(300);
      editor.setCursor(editor.offsetToPos(offset));
      const results: number[] = [];
      for (const key of 'every') {
        const before = cm.coordsAtPos(offset - 5, 1).left;
        editor.replaceSelection(key);
        await sleep(50);
        results.push(Math.abs(cm.coordsAtPos(offset - 5, 1).left - before));
      }
      return results;
    }, EDITING_NOTE.indexOf('while the air') + 6);
    expect(Math.max(...shifts)).toBeLessThan(0.1);
  });

  it('shows no line number for a hidden line', async () => {
    const setNumbers = (shown: boolean) =>
      browser.executeObsidian(({ app }, shown) => (app.vault as unknown as { setConfig(key: string, value: boolean): void }).setConfig('showLineNumber', shown), shown);
    await setNumbers(true);
    try {
      await obsidianPage.write('numbers.md', NUMBERS_NOTE);
      await openAsSheet('numbers.md');
      const read = () =>
        browser.executeObsidian(({ app, obsidian }) => {
          const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
          const flat = contentEl.findAll('.cm-lineNumbers .cm-gutterElement').filter((el) => el.offsetHeight === 0 && getComputedStyle(el).visibility !== 'hidden');
          return { hidden: flat.length, drawn: flat.filter((el) => getComputedStyle(el).overflowY === 'visible').map((el) => el.textContent) };
        });
      await browser.waitUntil(async () => (await read()).hidden > 0);
      expect((await read()).drawn).toEqual([]);
    } finally {
      await setNumbers(false);
    }
  });

  it('shows the raw line of a block ID only under the cursor', async () => {
    await obsidianPage.write('numbers.md', NUMBERS_NOTE);
    await openAsSheet('numbers.md');
    expect(await shownNumbers()).toEqual(['1', '1.1', '(1)', 'Table 1.', 'Figure 1.']);
    const raw = () =>
      browser.executeObsidian(({ app, obsidian }) => {
        const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        return contentEl.findAll('.cm-line').flatMap((line) => (line.offsetHeight > 0 ? (/\^[a-z]+-\w+/.exec(line.textContent) ?? []) : []));
      });
    expect(await raw()).toEqual([]);
    await placeCursor(NUMBERS_NOTE.indexOf('^eq-one'));
    expect(await raw()).toEqual(['^eq-one']);
    // The line has no height while it is hidden, so the way to it with the keys goes through its block.
    await placeCursor(NUMBERS_NOTE.indexOf('Second'));
    expect(await raw()).toEqual([]);
    for (let presses = 0; presses < 4 && !(await raw()).length; presses++) await browser.keys(Key.ArrowUp);
    expect(await raw()).toEqual(['^eq-one']);
    await placeCursor(NUMBERS_NOTE.indexOf('## Part') + 4);
    expect(await raw()).toEqual(['^sec-part']);
    await placeCursor(NUMBERS_NOTE.indexOf('Table: Rates') + 8);
    expect(await shownNumbers()).toEqual(['1', '1.1', '(1)', 'Figure 1.']);
    await placeCursor(NUMBERS_NOTE.length);
    expect(await raw()).toEqual([]);
    expect(await shownNumbers()).toEqual(['1', '1.1', '(1)', 'Table 1.', 'Figure 1.']);
  });

  for (const [name, [block, cursor]] of Object.entries(OPEN_BLOCKS)) {
    it(`puts the cursor where a click below ${name} was`, async () => {
      const text = MOUSE_HEAD + block + MOUSE_TAIL;
      await openText(text);
      await placeCursor(cursor === undefined ? text.length : text.indexOf(cursor));
      if (cursor === undefined) await browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block').click();
      await browser.pause(600);
      const target = text.indexOf('target');
      const point = await pointAt(target);
      await browser.action('pointer').move(point).down().pause(100).perform(true);
      // Nothing moves under the pointer, and a small move of the hand is not a drag.
      expect(await pointAt(target)).toEqual(point);
      await browser.action('pointer').move({ x: point.x + 1, y: point.y }).pause(50).up().pause(200).perform();
      expect(await selected()).toBe('');
      await browser.keys('Z');
      expect(await activeText()).toBe(text.replace('target', 'Ztarget'));
      expect(await propertiesShow()).toBe(false);
    });
  }

  for (const template of ['Article', 'Two columns']) {
    it(`loses no text of a new paper (${template}) when a click comes twice`, async () => {
      // Obsidian leaves a callout closed after a fast double click. A slow one selects the word under the pointer.
      // After two single clicks, the cursor is in that word: the source has a mark before its text, which moves it by a letter or two.
      const beside = ['Zwhat', 'wZhat', 'whZat', 'whaZt', 'whatZ'];
      for (const [wait, move, edited] of [[100, 0, ['what']], [350, 0, ['Z']], [900, 0, beside], [900, 12, beside]] as const) {
        await browser.executeObsidianCommand('draftar:new-paper');
        await browser.$('.prompt-input').waitForExist();
        await browser.keys([...template, Key.Enter]);
        await browser.$('.prompt-input').waitForExist({ reverse: true });
        await browser.pause(700);
        const text = await activeText();
        await browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block').click();
        await browser.pause(700);
        const point = await browser.execute(() => {
          const paragraph = document.querySelector('.workspace-leaf.mod-active .cm-content .cm-callout .callout-content p')!;
          const range = document.createRange();
          range.setStart(paragraph.firstChild!, paragraph.textContent.indexOf('what the'));
          const { x, y, height } = range.getBoundingClientRect();
          return { x: Math.round(x) + 1, y: Math.round(y + height / 2) };
        });
        const pointer = browser.action('pointer').move(point);
        pointer.down().pause(50).up().pause(wait);
        // An author who aims again moves the pointer, and still sees the text that was there.
        if (move) pointer.move({ x: point.x + move, y: point.y + move, duration: 50 }).move(point).pause(50);
        await pointer.down().pause(50).up().pause(300).perform();
        await browser.keys('Z');
        expect(edited.map((word) => text.replace('what', word))).toContain(await activeText());
      }
    });
  }

  it('selects a word with a double click below the open properties', async () => {
    const text = `${MOUSE_HEAD}First.${MOUSE_TAIL}`;
    await openText(text);
    await browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block').click();
    await browser.pause(700);
    const point = await pointAt(text.indexOf('target') + 2);
    await browser.action('pointer').move(point).down().pause(40).up().pause(150).down().pause(40).up().pause(300).perform();
    expect(await selected()).toBe('target');
    // The properties close with the next key, and neither with a move nor with another click.
    await browser.action('pointer').move({ x: point.x + 60, y: point.y + 40, duration: 100 }).move(point).down().pause(50).up().pause(600).perform();
    expect(await propertiesShow()).toBe(true);
    expect(await pointAt(text.indexOf('target') + 2)).toEqual(point);
    await browser.keys(Key.Shift);
    expect(await propertiesShow()).toBe(true);
    await browser.keys('Z');
    expect(await propertiesShow()).toBe(false);
    expect(await activeText()).toBe(text.replace('target', 'taZrget'));
  });

  it('closes the open properties with a second click on the title, and when they are out of view', async () => {
    const text = `${MOUSE_HEAD}First.${MOUSE_TAIL}${'\nA line.\n'.repeat(80)}`;
    await openText(text);
    const title = browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block');
    for (const clicksText of [false, true]) {
      await title.click();
      await browser.pause(600);
      expect(await propertiesShow()).toBe(true);
      if (clicksText) await browser.action('pointer').move(await pointAt(text.indexOf('target'))).down().pause(50).up().pause(300).perform();
      expect(await propertiesShow()).toBe(true);
      await title.click();
      expect(await propertiesShow()).toBe(false);
      await browser.pause(600);
    }

    await title.click();
    await browser.pause(600);
    await browser.action('pointer').move(await pointAt(text.indexOf('target'))).down().pause(50).up().pause(300).perform();
    const at = text.indexOf('A line.') + 180;
    await browser.executeObsidian(({ app, obsidian }) => {
      const { cm } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor as unknown as { cm: { scrollDOM: HTMLElement } };
      cm.scrollDOM.scrollTop = 150;
    });
    await browser.pause(100);
    expect(await propertiesShow()).toBe(true);
    const distance = await browser.executeObsidian(async ({ app, obsidian }, at) => {
      const { cm } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor as unknown as {
        cm: { scrollDOM: HTMLElement; documentTop: number; lineBlockAt(at: number): { top: number } };
      };
      const top = () => cm.documentTop + cm.lineBlockAt(at).top;
      const before = top();
      cm.scrollDOM.scrollTop += 350;
      await sleep(100);
      return before - top();
    }, at);
    expect(await propertiesShow()).toBe(false);
    // Only the scroll moves the text.
    expect(Math.abs(distance - 350)).toBeLessThanOrEqual(1);
  });

  it('keeps the text at its place when the properties close, if the note can scroll', async () => {
    const text = `${MOUSE_HEAD}${'A line.\n\n'.repeat(30)}The target sentence is here.\n\n${'A line.\n\n'.repeat(60)}`;
    await openText(text);
    await browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block').click();
    await browser.pause(300);
    const target = text.indexOf('target');
    await scrollTo(target);
    const point = await pointAt(target);
    await browser.action('pointer').move(point).down().pause(50).up().pause(300).perform();
    await browser.keys('Z');
    await browser.pause(100);
    expect(await activeText()).toBe(text.replace('target', 'Ztarget'));
    expect(Math.abs((await pointAt(target)).y - point.y)).toBeLessThanOrEqual(1);
  });

  it('puts the cursor at the same place when a click comes twice', async () => {
    for (const [name, [block, cursor]] of Object.entries(OPEN_BLOCKS)) {
      // Obsidian itself closes an equation or a callout after the first click. The scroll position can take up the change here.
      const isClosed = ['an equation', 'an abstract', 'a theorem'].includes(name);
      const text = MOUSE_HEAD + (isClosed ? 'A line.\n\n'.repeat(40) : '') + block + MOUSE_TAIL + (isClosed ? 'A line.\n\n'.repeat(40) : '');
      await openText(text);
      await placeCursor(cursor === undefined ? text.length : text.indexOf(cursor));
      if (cursor === undefined) await browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block').click();
      if (isClosed) await scrollTo(text.indexOf('target'));
      await browser.pause(600);
      const pointer = browser.action('pointer').move(await pointAt(text.indexOf('target')));
      await pointer.down().pause(50).up().pause(700).down().pause(50).up().pause(200).perform();
      await browser.keys('Z');
      expect({ name, text: await activeText() }).toEqual({ name, text: text.replace('target', 'Ztarget') });
    }
  });

  it('selects text with a drag', async () => {
    const text = `${MOUSE_HEAD}First.${MOUSE_TAIL}`;
    await openText(text);
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await browser.action('pointer').move(from).down().pause(50).move({ ...to, duration: 100 }).pause(50).up().pause(200).perform();
    };
    await browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block').click();
    await browser.pause(600);
    await drag(await pointAt(text.indexOf('target')), await pointAt(text.indexOf('is here')));
    expect(await selected()).toBe('target sentence ');

    const figure = `${MOUSE_HEAD}![A string](string.svg)${MOUSE_TAIL}`;
    await openText(figure);
    const { x, y } = await browser.$('.workspace-leaf.mod-active .cm-content > .lp-caption').getLocation();
    await drag({ x: Math.round(x) + 5, y: Math.round(y) + 8 }, await pointAt(figure.indexOf('target')));
    expect(await selected()).toBe('\n\nThe ');
  });

  /** Figures, and what they are after a click on their caption and the keys `ZY`. A `|` in the name is the clicked letter. */
  const live = (caption: string) => `\`\`\`live\n${caption}height: 60\n---\nreturn () => {}\n\`\`\`\n\n^fig-a`;
  const CAPTIONS: Record<string, [figure: string, letter: string, edited: string]> = {
    'a picture': ['![A long string](string.svg)', 'string', '![A long ZYstring](string.svg)'],
    'a picture with a width': ['![A long string|300](string.svg)\n\n^fig-a', 'long', '![A ZYlong string|300](string.svg)\n\n^fig-a'],
    'an embedded picture': ['![[string.svg|string A]]', 'A', '![[string.svg|string ZYA]]'],
    'a picture with marks in its caption': ['![A **long** string](string.svg)', '', '![A **long** stringZY](string.svg)'],
    'a picture with a link in its caption': ['![A [[paper|string]] here](string.svg)', '', '![A [[paper|string]] hereZY](string.svg)'],
    'a picture without a caption': ['![](string.svg)\n\n^fig-a', '', '![ZY](string.svg)\n\n^fig-a'],
    'a picture with only a width': ['![300](string.svg)\n\n^fig-a', '', '![ZY|300](string.svg)\n\n^fig-a'],
    'an embedded picture without a caption': ['![[string.svg]]\n\n^fig-a', '', '![[string.svg|ZY]]\n\n^fig-a'],
    'an embedded picture with only a width': ['![[string.svg|300]]\n\n^fig-a', '', '![[string.svg|ZY|300]]\n\n^fig-a'],
    'a live figure': [live('caption: A long wave\n'), 'wave', live('caption: A long ZYwave\n')],
    'a live figure with quotes': [live('caption: "A \\"long\\" wave"\n'), '', live('caption: "A \\"long\\" waveZY"\n')],
    'a live figure with a long caption': [live('caption: >\n  A long\n  wave\n'), '', live('caption: >\n  A long\n  waveZY\n')],
    'a live figure with an empty caption': [live('caption:\n'), '', live('caption: ZY\n')],
    'a live figure without a caption': [live(''), '', live('caption: ZY\n')],
    'a table without a caption': ['| a |\n| - |\n| 1 |\n\n^tbl-a', '', 'Table: ZY\n\n| a |\n| - |\n| 1 |\n\n^tbl-a'],
  };
  for (const [name, [figure, letter, edited]] of Object.entries(CAPTIONS)) {
    it(`writes into the caption after a click on that of ${name}`, async () => {
      for (const tail of [MOUSE_TAIL, '']) {
        if (tail === '' && letter === '') continue;
        await openText(`${MOUSE_HEAD}${figure}${tail}`);
        const caption = '.workspace-leaf.mod-active .cm-content :is(.lp-caption, figcaption)';
        await browser.$(caption).waitForDisplayed();
        await browser.pause(300);
        const point = await browser.execute(
          (caption, letter) => {
            const all = [...document.querySelector(caption)!.children].filter((el) => el.textContent);
            const text = all.at(-1)!.firstChild!;
            const range = document.createRange();
            range.setStart(text, text.nodeValue!.indexOf(letter));
            range.setEnd(text, text.nodeValue!.indexOf(letter) + 1);
            const { left, top, height } = range.getBoundingClientRect();
            return { x: Math.round(left) + 1, y: Math.round(top + height / 2) };
          },
          caption,
          letter,
        );
        const pointer = browser.action('pointer').move(point).down().pause(50).up();
        // A second click at the same place changes nothing.
        await (tail ? pointer : pointer.pause(700).down().pause(50).up()).pause(200).perform();
        await browser.keys(['Z']);
        await browser.keys(['Y']);
        expect(await activeText()).toBe(`${MOUSE_HEAD}${edited}${tail}`);
      }
    });
  }

  /** Scrolls until the caption is at this height in the window. */
  const showCaption = (y: number) =>
    browser.executeObsidian(async ({ app, obsidian }, y) => {
      const { cm } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor as unknown as { cm: { scrollDOM: HTMLElement } };
      cm.scrollDOM.scrollTop += cm.scrollDOM.querySelector('.cm-content > .lp-caption')!.getBoundingClientRect().top - y;
      await sleep(200);
    }, y);
  /** A picture in the middle of a note that can scroll. */
  const TALL = '![A tall string](tall.svg)';
  const openTall = async (picture = TALL): Promise<string> => {
    await obsidianPage.write('tall.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="teal"/></svg>');
    const text = `${MOUSE_HEAD}${'A line.\n\n'.repeat(20)}${picture}\n\n^fig-a${MOUSE_TAIL}${'\nA line.\n'.repeat(40)}`;
    await openText(text);
    await scrollTo(text.indexOf('target'));
    await showCaption(500);
    return text;
  };
  const boxOf = (selector: string) =>
    browser.execute((selector) => {
      const { left, top, right, bottom } = document.querySelector(`.workspace-leaf.mod-active .cm-content ${selector}`)!.getBoundingClientRect();
      return { left: Math.round(left), top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom) };
    }, selector);
  const clickTimes = async (point: { x: number; y: number }, count: number) => {
    const pointer = browser.action('pointer').move(point);
    for (let n = 0; n < count; n++) pointer.pause(120).down().pause(40).up();
    await pointer.pause(300).perform();
  };

  it('deletes no picture after a double click beside it', async () => {
    const text = await openTall();
    const { left, right, top, bottom } = await boxOf('.image-embed');
    const line = await boxOf('.lp-figure-line');
    // A picture has no strips of its own above and below, so a click there goes to the lines beside it.
    expect(line.bottom - line.top - (bottom - top)).toBeLessThanOrEqual(1);
    for (const [x, y] of [[left - 20, bottom - 60], [right + 20, bottom - 60], [left + 20, bottom + 3], [left + 20, top - 3]] as const) {
      for (const count of [2, 3]) {
        await clickTimes({ x, y }, count);
        await browser.keys('Z');
        expect({ x, y, count, text: (await activeText()).replace('Z', '') }).toEqual({ x, y, count, text });
        await browser.keys([Key.Ctrl, 'z']);
        expect(await activeText()).toBe(text);
        await placeCursor(text.length);
        await scrollTo(text.indexOf('target'));
        await showCaption(500);
      }
    }
  });

  it('keeps a clicked caption at its place when the top of its picture is out of view', async () => {
    const text = await openTall();
    await showCaption(250);
    const before = await boxOf('> .lp-caption');
    const point = { x: Math.round((before.left + before.right) / 2) + 30, y: before.top + 16 };
    await clickTimes(point, 1);
    expect(await boxOf('> .lp-caption')).toEqual(before);
    await clickTimes({ x: point.x - 18, y: point.y + 8 }, 1);
    await browser.keys('Z');
    expect(/!\[(.*)\]\(tall/.exec(await activeText())![1]!.replace('Z', '')).toBe('A tall string');
    expect(await activeText()).not.toBe(text);
    expect((await activeText()).replace('Z', '')).toBe(text);
  });

  it('writes into the caption after a click just below a picture without a caption', async () => {
    const text = await openTall('![](tall.svg)');
    const { left, bottom } = await boxOf('.image-embed');
    await clickTimes({ x: left + 20, y: bottom + 5 }, 1);
    // The brackets around the place stay.
    await browser.keys(Key.Backspace);
    expect(await activeText()).toBe(text);
    await browser.keys('Z');
    expect(await activeText()).toBe(text.replace('![]', '![Z]'));
  });

  it('keeps the line break below an open picture', async () => {
    for (const count of [1, 2, 3]) {
      const text = await openTall();
      const { left, bottom } = await boxOf('> .lp-caption');
      await clickTimes({ x: left + 20, y: bottom - 10 }, 1);
      // Obsidian leaves the place of the picture blank below its source.
      const gap = await boxOf('.cm-image-reveal-gap');
      await clickTimes({ x: gap.left + 20, y: gap.bottom - 40 }, count);
      await browser.keys('Z');
      expect({ count, text: await activeText() }).toEqual({ count, text: text.replace(TALL, `${TALL}Z`) });
    }
  });

  it('keeps an ID on the line of its heading when a new line comes after the heading', async () => {
    const text = `${MOUSE_HEAD}## Part ^sec-a${MOUSE_TAIL}`;
    await openText(text);
    const { left, top } = await boxOf('.HyperMD-header');
    await clickTimes({ x: left + 300, y: top + 15 }, 1);
    await browser.keys(Key.Enter);
    await browser.keys('Z');
    expect(await activeText()).toBe(text.replace('^sec-a', '^sec-a\nZ'));
  });

  it('replaces no selected text after a click on the reference list', async () => {
    const text = `${MOUSE_HEAD.replace('---\n\n', 'bibliography: refs.bib\n---\n\n')}The target sentence cites [@strand2021].`;
    for (const count of [1, 2]) {
      await openText(text);
      await clickTimes(await pointAt(text.indexOf('target')), 2);
      expect(await selected()).toBe('target');
      const { left, right, top } = await boxOf('.lp-references');
      await browser.pause(500);
      await clickTimes({ x: Math.round((left + right) / 2), y: top + 45 }, count);
      await browser.keys('Z');
      expect({ count, text: await activeText() }).toEqual({ count, text: `${text}Z` });
    }
  });

  it('ignores the second click of a double click on the title', async () => {
    const text = `${MOUSE_HEAD}First.${MOUSE_TAIL}`;
    await openText(text);
    for (const isOpen of [true, false]) {
      const { left, right, top } = await boxOf('.lp-title-block .lp-title');
      await clickTimes({ x: Math.round((left + right) / 2), y: top + 10 }, 2);
      expect(await propertiesShow()).toBe(isOpen);
      expect(await selected()).toBe('');
      expect(await activeText()).toBe(text);
    }
  });

  it('changes only the text at the cursor when a key is pressed beside a picture', async () => {
    for (const picture of ['![A string](string.svg)', '![[string.svg|A string]]']) {
      for (const below of ['\n\n^fig-a\n\nLast.\n', '\nTight text.\n', `\n${picture}\n`, '']) {
        const text = `${MOUSE_HEAD}First.\n\n${picture}${below}`;
        await openText(text);
        const start = text.indexOf(picture);
        for (const at of [start, start + picture.length]) {
          // Obsidian itself deletes the whole picture with one key.
          const cut = (from: number, to: number) => text.slice(0, from) + text.slice(to);
          const expected = {
            Z: `${text.slice(0, at)}Z${text.slice(at)}`,
            [Key.Enter]: `${text.slice(0, at)}\n${text.slice(at)}`,
            [Key.Backspace]: at === start ? cut(at - 1, at) : cut(start, at),
            [Key.Delete]: at === start ? cut(at, at + picture.length) : cut(at, at + 1),
          };
          for (const [key, result] of Object.entries(expected)) {
            await placeCursor(at);
            await browser.keys(key);
            await browser.pause(50);
            expect({ key, at, text: await activeText() }).toEqual({ key, at, text: result });
            if (result !== text) await browser.keys([Key.Ctrl, 'z']);
            expect(await activeText()).toBe(text);
          }
        }
      }
    }
  });

  it('numbers the equations that Obsidian draws late, after a start', async () => {
    // Obsidian loads its math with the first equation, and then draws the equations without an edit.
    await browser.reloadObsidian({ vault: 'test/vault' });
    await obsidianPage.write('numbers.md', NUMBERS_NOTE);
    // An event from the metadata cache would number the equations too, so the note opens after the last one.
    await browser.pause(1500);
    await openAsSheet('numbers.md');
    expect(await shownNumbers()).toContain('(1)');
  });

  it('renumbers before the next frame', async () => {
    await obsidianPage.write('numbers.md', NUMBERS_NOTE);
    await openAsSheet('numbers.md');
    const numbers = await browser.executeObsidian(async ({ app, obsidian }, line) => {
      const { editor, contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const read = () => contentEl.findAll('.math-block').map((el) => el.dataset['lpNumber']);
      const frame = () => new Promise(requestAnimationFrame);
      const before = read();
      editor.replaceRange('$$\nz\n$$\n\n^eq-new\n\n', { line, ch: 0 });
      await frame();
      const inserted = read();
      editor.undo();
      await frame();
      return [before, inserted, read()];
    }, NUMBERS_NOTE.slice(0, NUMBERS_NOTE.indexOf('First')).split('\n').length - 1);
    expect(numbers).toEqual([['(1)'], ['(1)', '(2)'], ['(1)']]);
  });

  it('shows the same after a change in a paragraph as after a full scan', async () => {
    const text = 'See [[#^eq-one]] in [[#^sec-part]], again [[#^eq-one]].[^late]\n\n[^late]: Text.\n\nLast\n';
    await obsidianPage.write('typing.md', NUMBERS_NOTE.replace('Last\n', text));
    await openAsSheet('typing.md');
    const [before, typed, full] = await browser.executeObsidian(async ({ app, obsidian }) => {
      const { editor, contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const line = editor.getValue().split('\n').findIndex((text) => text.startsWith('See'));
      const type = async (text: string, ch: number) => {
        for (const [n, key] of [...text].entries()) editor.replaceRange(key, { line, ch: ch + n });
        await sleep(100);
      };
      const read = () => contentEl.findAll('.cm-line:not(:last-child)').map((el) => el.outerHTML);
      const last = editor.lastLine() - 1;
      editor.setCursor({ line, ch: 0 });
      await sleep(100);
      const before = contentEl.findAll('.lp-reference').map((el) => el.textContent);
      await type('Please, ', 0);
      await type(' more', 'Please, See [[#^eq-one]]'.length);
      const typed = [read(), contentEl.findAll('.lp-reference').map((el) => el.textContent)];
      editor.replaceRange('\nMore', { line: last, ch: 4 });
      await sleep(100);
      const full = [read().filter((html) => !html.includes('More')), contentEl.findAll('.lp-reference').map((el) => el.textContent)];
      return [before, typed, full];
    });
    expect(before).toEqual(['Eq. (1)', 'Section 1', 'Eq. (1)']);
    expect(typed).toEqual(full);
    expect(typed[1]).toEqual(before);
  });

  it('stays a sheet while Obsidian reads a saved note again', async () => {
    await obsidianPage.write('saved.md', NUMBERS_NOTE);
    await openAsSheet('saved.md');
    const seen = await browser.executeObsidian(async ({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      // A slow machine or a long note needs this time in the worker that reads the properties.
      const cache = app.metadataCache as typeof app.metadataCache & { work(data: ArrayBuffer): Promise<unknown> };
      const work = cache.work.bind(cache);
      cache.work = async (data) => {
        await sleep(500);
        return await work(data);
      };
      const type = (key: string) => view.editor.replaceSelection(key);
      const read = () => [view.contentEl.hasClass('draftar'), view.contentEl.findAll('.cm-content [data-lp-number]').length];
      view.editor.setCursor(view.editor.lastLine());
      type('a');
      await view.save();
      await sleep(200);
      const isKnown = cache.getFileCache(view.file!) !== null;
      type('b');
      app.workspace.trigger('layout-change');
      await sleep(50);
      const during = read();
      await sleep(1000);
      cache.work = work;
      return { isKnown, during, after: read() };
    });
    expect(seen).toEqual({ isKnown: false, during: [true, 3], after: [true, 3] });
  });

  it('shows a title block that opens the properties', async () => {
    await openAsSheet('article.md');
    const title = () => browser.$('.workspace-leaf.mod-active .cm-content .lp-title-block');
    expect(await title().getText()).toBe('Damped waves on a plucked string\nFirst Author\nSecond Author');
    const properties = () => browser.$('.workspace-leaf.mod-active .cm-sizer > .metadata-container').getCSSProperty('opacity');
    expect((await properties()).value).toBe(0);
    await title().click();
    expect((await properties()).value).toBe(1);
    await placeCursor((await activeText()).length);
    expect((await properties()).value).toBe(0);
  });

  it('changes the template in every open view when the property changes', async () => {
    await obsidianPage.write('switch.md', NUMBERS_NOTE.replace('Last', 'See [[#^sec-part]] and [[#^fig-string]].'));
    await openAsSheet('switch.md');
    await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.getLeaf('split');
      await leaf.openFile(app.vault.getFileByPath('switch.md')!, { state: { mode: 'preview' } });
      await sleep(500);
    });
    /** What the editor and Reading view show after the property has this value. */
    const change = (value: string) =>
      browser.executeObsidian(async ({ app, obsidian }, value) => {
        const file = app.vault.getFileByPath('switch.md')!;
        await app.fileManager.processFrontMatter(file, (properties: Record<string, unknown>) => (properties['paper'] = value));
        await sleep(1000);
        return app.workspace
          .getLeavesOfType('markdown')
          .map(({ view }) => view)
          .filter((view) => view instanceof obsidian.MarkdownView && view.file === file)
          .map((view) => {
            const { contentEl, previewMode } = view as InstanceType<typeof obsidian.MarkdownView>;
            const isReading = previewMode.containerEl.isShown();
            const sheet = contentEl.find(isReading ? '.markdown-preview-sizer' : '.cm-sizer');
            const heading = sheet.find(isReading ? 'h2' : '.HyperMD-header-2');
            return {
              font: getComputedStyle(sheet).fontFamily.split(',')[0],
              align: getComputedStyle(heading).textAlign,
              rule: getComputedStyle(heading).borderBottomStyle,
              numbers: sheet
                .findAll('[data-lp-number], .lp-number, .lp-label')
                .map((el) => el.dataset['lpNumber'] ?? el.textContent.trim()),
              links: sheet.findAll('a.internal-link').map((el) => el.textContent),
              properties: contentEl.style.length,
            };
          });
      }, value);
    const plain = { numbers: ['1', '1.1', '(1)', 'Table 1.', 'Figure 1.'], links: ['Section 1', 'Figure 1'], properties: expect.any(Number) };
    const article = { ...plain, font: '"LP Roman"', align: 'start', rule: 'none' };
    const ieee = {
      font: '"LP Termes"',
      align: 'center',
      rule: 'none',
      numbers: ['I.', 'A.', '(1)', 'TABLE I', 'Fig. 1.'],
      links: ['Section I', 'Fig. 1'],
      properties: expect.any(Number),
    };
    expect(await change('twocolumn')).toEqual([ieee, ieee]);
    const lecture = { ...article, rule: 'solid' };
    expect(await change('lecture')).toEqual([lecture, lecture]);
    expect(await change('thesis')).toEqual([article, article]);
    expect(await browser.$$('.notice*=There is no template “thesis”').length).toBe(1);
    // Nothing of a template stays when the note is no longer a paper.
    const left = await browser.executeObsidian(async ({ app, obsidian }) => {
      await app.fileManager.processFrontMatter(app.vault.getFileByPath('switch.md')!, (properties: Record<string, unknown>) => delete properties['paper']);
      await sleep(1000);
      const { contentEl, leaf } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const left = [contentEl.hasClass('draftar'), contentEl.style.length];
      leaf.detach();
      return left;
    });
    expect(left).toEqual([false, 0]);
  });

  it('names a note in a newer format once, and shows it as a paper without a change', async () => {
    const note = '---\npaper: article\npaper-format: 2\nfuture: 1\n---\n\n## Part\n';
    await obsidianPage.write('newer.md', note);
    await openAsSheet('newer.md');
    await openAsSheet('newer.md');
    expect(await browser.$$('.notice*=“newer” has a newer paper format').length).toBe(1);
    expect(await shownNumbers()).toEqual(['1']);
    expect(await browser.executeObsidian(({ app }) => app.vault.adapter.read('newer.md'))).toBe(note);
    await obsidianPage.write('today.md', note.replace('format: 2', 'format: 1'));
    await openAsSheet('today.md');
    expect(await browser.$$('.notice*=“today” has a newer paper format').length).toBe(0);
  });

  it('creates a paper beside the active note, and never changes another file', async () => {
    /** Runs the command like a user, and returns the path of the note that opens. */
    const create = async (template: string): Promise<string> => {
      await browser.executeObsidianCommand('draftar:new-paper');
      await browser.$('.prompt-input').waitForExist();
      await browser.keys([...template, Key.Enter]);
      await browser.$('.prompt-input').waitForExist({ reverse: true });
      await browser.pause(700);
      return await browser.executeObsidian(({ app }) => app.workspace.getActiveFile()!.path);
    };
    // On Windows and macOS this is the file `New paper.md`.
    await obsidianPage.write('papers/new paper.md', 'Mine');
    await obsidianPage.write('papers/start.md', 'Start');
    const isSameName = await browser.executeObsidian(({ app }) => app.vault.adapter.exists('papers/New paper.md'));
    await openAsSheet('papers/start.md');
    const first = isSameName ? 2 : 1;
    const pathOf = (n: number) => `papers/New paper${n > 1 ? ` ${n}` : ''}.md`;
    expect(await create('Two columns')).toBe(pathOf(first));
    expect(await activeText()).toContain('paper: twocolumn');
    expect(await shownNumbers()).toEqual(['I.', '(1)']);
    const edited = `${await activeText()}\nAn edit of the author.\n`;
    await obsidianPage.write(pathOf(first), edited);

    expect(await create('Lecture')).toBe(pathOf(first + 1));
    expect(await activeText()).toContain('paper: lecture');
    expect(await shownNumbers()).toEqual(['1', '(1)']);
    const reading = await browser.executeObsidian(async ({ app, obsidian }) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      await view.setState({ ...view.getState(), mode: 'preview' }, { history: false });
      await sleep(700);
      const { containerEl } = view.previewMode;
      return containerEl.findAll('h2 .lp-number, .lp-equation > .lp-number, a.internal-link').map((el) => el.textContent.trim());
    });
    expect(reading).toEqual(['1', 'Eq. (1)', '(1)']);
    expect(await obsidianPage.read('papers/new paper.md')).toBe('Mine');
    expect(await obsidianPage.read(pathOf(first))).toBe(edited);

    // Without an open note, and with a note in the root, the paper goes to the root.
    await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('markdown'));
    expect(await create('Article')).toBe('New paper.md');
    expect(await create('Article')).toBe('New paper 2.md');
  });

  it('looks like Reading view where the cursor is not', async () => {
    const note = `---
paper: twocolumn
bibliography: refs.bib
---

Text.[^second] More.[^first] Cited [@lee2020].

![A string, see [[#^tbl-a]].](string.svg)

![Another one [@lee2020].](string.svg)

> [!remark]
> In a callout.[^first]

Table: Rates

| A |
| - |
| 1[^second] |

^tbl-a

[^first]: One.

[^second]: Two.

Last
`;
    await obsidianPage.write('looks.md', note);
    await openAsSheet('looks.md');
    const read = () =>
      browser.executeObsidian(async ({ app, obsidian }) => {
        await sleep(400);
        const { contentEl } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        const shown = contentEl.findAll('.lp-footnote').map((el) => getComputedStyle(el, '::after').content.replaceAll('"', ''));
        return {
          footnotes: shown,
          rendered: contentEl.findAll('.cm-content a.footnote-link').map((el) => el.textContent),
          images: contentEl.findAll('.cm-content img:not(.cm-widgetBuffer)').filter((el) => el.offsetHeight > 20).length,
          raw: contentEl.findAll('.cm-line').some((el) => el.textContent.includes('](')),
          label: getComputedStyle(contentEl.find('.lp-table-caption .lp-label')).display,
          references: getComputedStyle(contentEl.find('.lp-references > h2')).textAlign,
        };
      });
    const all = { footnotes: ['1', '2', '2', '1'], rendered: ['2', '1'], images: 2, raw: false, label: 'block', references: 'center' };
    await placeCursor(note.length);
    expect(await read()).toEqual(all);
    await placeCursor(note.indexOf('[^second]') + 3);
    expect(await read()).toEqual({ ...all, footnotes: ['2', '2', '1'] });
    await placeCursor(note.indexOf('A string'));
    expect(await read()).toEqual({ ...all, images: 1, raw: true });
    await browser.$('.workspace-leaf.mod-active .cm-line.lp-table-caption .lp-label').click();
    await browser.pause(200);
    expect(await shownNumbers()).toEqual(['Fig. 1.', 'Fig. 2.', 'Remark 1']);
    expect(await activeText()).toBe(note);
  });

  it('works in a window of its own', async () => {
    await obsidianPage.write('window.md', NUMBERS_NOTE.replace('paper: article', 'paper: twocolumn').replace('Last', 'See [[#^fig-string]].'));
    const shown = await browser.executeObsidian(async ({ app, obsidian }) => {
      const leaf = app.workspace.getLeaf('window');
      const file = app.vault.getFileByPath('window.md')!;
      await leaf.openFile(file, { state: { mode: 'source', source: false } });
      await sleep(1000);
      const { contentEl, editor } = leaf.view as InstanceType<typeof obsidian.MarkdownView>;
      const read = () => ({
        isApart: contentEl.doc !== document,
        font: contentEl.win.getComputedStyle(contentEl.find('.cm-sizer')).fontFamily.split(',')[0],
        numbers: contentEl.findAll('.cm-content [data-lp-number], .cm-content .lp-label').map((el) => el.dataset['lpNumber'] ?? el.textContent),
        links: contentEl.findAll('.cm-content a.internal-link').map((el) => el.textContent),
      });
      const before = read();
      editor.replaceRange('$$\nz\n$$\n\n^eq-new\n\n', { line: editor.getValue().split('\n').indexOf('First'), ch: 0 });
      await app.fileManager.processFrontMatter(file, (properties: Record<string, unknown>) => (properties['paper'] = 'article'));
      await sleep(1000);
      const after = read();
      leaf.detach();
      return [before, after];
    });
    expect(shown).toEqual([
      { isApart: true, font: '"LP Termes"', numbers: ['I.', 'A.', '(1)', 'TABLE I', 'Fig. 1.'], links: ['Fig. 1'] },
      { isApart: true, font: '"LP Roman"', numbers: ['(1)', '1', '1.1', '(2)', 'Table 1.', 'Figure 1.'], links: ['Figure 1'] },
    ]);
  });

  it('turns itself off for a note that it cannot read, and typing still works', async () => {
    await obsidianPage.write('broken.md', NUMBERS_NOTE.replace('First', 'Trap'));
    await browser.executeObsidian(() => {
      const matchAll = Reflect.get<typeof String.prototype, 'matchAll'>(String.prototype, 'matchAll');
      String.prototype.matchAll = function (pattern: RegExp) {
        if (this.includes('Trap')) throw new Error('A test makes the index fail');
        return matchAll.call(this, pattern);
      };
      Object.assign(window, { restoreMatchAll: () => (String.prototype.matchAll = matchAll) });
    });
    try {
      await openAsSheet('broken.md');
      await browser.$('.notice*=Paper mode is off for “broken”').waitForExist();
      expect(await paperNotes()).not.toContain('broken.md');
      await placeCursor(NUMBERS_NOTE.indexOf('First'));
      await browser.keys([...'typed']);
      expect(await activeText()).toContain('typedTrap');
      expect(await shownNumbers()).toEqual([]);
    } finally {
      await browser.executeObsidian(() => (window as unknown as { restoreMatchAll(): void }).restoreMatchAll());
    }
    // The next time that the note opens, it is a paper again.
    await openAsSheet('normal.md');
    await openAsSheet('broken.md');
    expect(await paperNotes()).toContain('broken.md');
    expect(await shownNumbers()).toContain('(1)');
  });

  it('leaves no class behind when it is turned off', async () => {
    await obsidianPage.disablePlugin('draftar');
    expect(await paperNotes()).toEqual([]);
  });
});
