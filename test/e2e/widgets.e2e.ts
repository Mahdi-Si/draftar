import { readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createSocket } from 'node:dgram';
import { browser, expect } from '@wdio/globals';
import { build } from 'esbuild';
import { obsidianPage } from 'wdio-obsidian-service';
import type { WebviewTag } from 'electron';
import type { FigureError } from '../../src/figures/problem';
import type * as Sandbox from '../../src/figures/sandbox';
import type DraftarPlugin from '../../src/main';
import { endOf } from './attack-ends';
import { seeProcessor } from './processor';
import { readExamples } from '../format-examples';

/** The first example of the anywidget documentation, unchanged. */
const COUNTER = `function render({ model, el }) {
  let button = document.createElement("button");
  button.innerHTML = \`count is \${model.get("value")}\`;
  button.addEventListener("click", () => {
    model.set("value", model.get("value") + 1);
    model.save_changes();
  });
  model.on("change:value", () => {
    button.innerHTML = \`count is \${model.get("value")}\`;
  });
  el.appendChild(button);
}
export default { render };`;
const LONG = Array(150).fill('A paragraph that fills the page.\n').join('\n');

const widget = (caption: string, code: string, settings = '') =>
  `\`\`\`live\ntype: widget\ncaption: ${caption}\nheight: 100\n${settings}---\n${code}\n\`\`\`\n`;

async function open(path: string, mode: 'source' | 'preview' = 'source'): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, path, mode) => {
      const state = { mode, source: false };
      await app.workspace.getLeaf(false).openFile(app.vault.getFileByPath(path)!, { active: true, state });
    },
    path,
    mode,
  );
}

async function openNew(path: string, body: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, path, text) => {
      await app.vault.create(path, text);
      for (let i = 0; i < 50 && !app.metadataCache.getCache(path)?.frontmatter; i++) await sleep(20);
    },
    path,
    `---\npaper: article\n---\n\n${body}`,
  );
  await open(path);
}

interface Shown {
  caption: string;
  /** The text of the widget's page, or null when no process is here. */
  text: string | null;
  error: string;
  /** Whether the button that starts a waiting widget is visible. */
  waits: boolean;
  /** Whether it asks before it runs. */
  asks: boolean;
}

/** The widgets on the screen, in every window. */
const shown = async (): Promise<Shown[]> =>
  await browser.executeObsidian(async ({ app }) => {
    const { remote } = window.require('electron') as typeof import('electron');
    const docs = new Set<Document>();
    app.workspace.iterateAllLeaves(({ view }) => docs.add(view.containerEl.doc));
    const figures = [...docs].flatMap((doc) => [...doc.querySelectorAll<HTMLElement>('.draftar-figure figure')]);
    return Promise.all(
      figures
        .filter((figure) => figure.isShown())
        .map(async (figure) => {
          const view = figure.querySelector<WebviewTag>('webview');
          let text: string | null = null;
          try {
            const [frame] = remote.webContents.fromId(view!.getWebContentsId()).mainFrame.frames as unknown as {
              executeJavaScript(code: string): Promise<string>;
            }[];
            // Electron never answers for a frame that ends before its answer, and the script would wait for 30 seconds.
            const end = async () => {
              while (view!.isConnected) await sleep(10);
              return null;
            };
            text = await Promise.race([frame!.executeJavaScript('document.body.innerText'), end()]);
          } catch {
            // It has not started, or it has ended.
          }
          const has = (name: string) => [...figure.querySelectorAll('button')].some((el) => el.textContent === name && el.isShown());
          return {
            caption: figure.querySelector('figcaption')!.textContent.replaceAll('\u00AD', ''),
            text,
            error: figure.querySelector('.draftar-figure-error')!.textContent,
            waits: has('Start'),
            asks: has('Run'),
          };
        }),
    );
  });

async function waitFor(what: string, check: (widgets: Shown[]) => boolean, timeout = 10_000): Promise<void> {
  let last: Shown[] = [];
  try {
    await browser.waitUntil(async () => check((last = await shown())), { timeout, interval: 100 });
  } catch {
    throw new Error(`Not reached: ${what}. The widgets are ${JSON.stringify(last, null, 1)}`);
  }
}
const waitForText = (text: string) => waitFor(text, (widgets) => widgets.some((one) => one.text?.includes(text)));

/** The first visible button with this text. A hidden view of the same note can hold another one. */
async function pressFirst(text: string): Promise<void> {
  const button = await browser.execute(
    (text) => [...document.querySelectorAll('.draftar-figure button')].find((el) => el.textContent === text && (el as HTMLElement).isShown()),
    text,
  );
  await browser.$(button as unknown as HTMLElement).click();
}

/** Presses Run in the note and in the dialog, for the first figure that asks. */
async function pressRun(): Promise<void> {
  await browser.waitUntil(async () => {
    await pressFirst('Run').catch(() => {});
    return browser.$('.draftar-run').isExisting();
  }, { timeoutMsg: `Nothing asks: ${JSON.stringify(await shown())}` });
  await browser.$('.draftar-run .mod-cta').waitForEnabled();
  await browser.$('.draftar-run .mod-cta').click();
}

/** A real click of the mouse on the widget, from its top left corner. */
async function clickWidget(x = 30, y = 12): Promise<void> {
  const box = await browser.execute(() => {
    const { left, top } = document.querySelector('.workspace-leaf.mod-active .draftar-figure webview')!.getBoundingClientRect();
    return { left, top };
  });
  await browser
    .action('pointer')
    .move({ x: Math.round(box.left + x), y: Math.round(box.top + y) })
    .down()
    .up()
    .perform();
}

const scrollTo = (line: number) =>
  browser.executeObsidian(({ app, obsidian }, line) => {
    const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    if (view.getMode() === 'preview') view.previewMode.applyScroll(line);
    else view.editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
  }, line);

/** Changes text in the editor as the author does, with the cursor next to it. */
const retype = (from: string, to: string) =>
  browser.executeObsidian(
    ({ app, obsidian }, from, to) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const at = editor.getValue().indexOf(from);
      const range = { from: editor.offsetToPos(at), to: editor.offsetToPos(at + from.length) };
      editor.transaction({ changes: [{ ...range, text: to }] }, 'input');
      editor.setCursor(0);
    },
    from,
    to,
  );

describe('widgets', () => {
  before(() => obsidianPage.openFile('normal.md'));

  it('run the counter of anywidget unchanged in the editor and in Reading view', async () => {
    await openNew('counter.md', widget('A counter', COUNTER, 'params:\n  value: 0\n'));
    const before = await browser.executeObsidian(({ app }) => app.vault.adapter.read('counter.md'));
    await waitFor('a question', ([one]) => one?.asks === true && one.text === null);
    await pressRun();
    await waitForText('count is 0');
    await clickWidget();
    await waitForText('count is 1');
    await clickWidget();
    await waitForText('count is 2');
    await browser.pause(200);
    await open('counter.md', 'preview');
    await waitForText('count is 2');
    await clickWidget();
    await waitForText('count is 3');
    expect(await shown()).toEqual([{ caption: 'Figure 1. A counter', text: 'count is 3', error: '', waits: false, asks: false }]);
    expect(await browser.executeObsidian(({ app }) => app.vault.adapter.read('counter.md'))).toBe(before);
  });

  it('run the example of the format, and give its still', async () => {
    const { files } = readExamples().find(({ result }) => /: widget,/.test(result))!;
    const note = files.get('note.md')!;
    await openNew('format.md', note);
    await waitFor('a question', ([one]) => one?.asks === true && one.text === null);
    await pressRun();
    await waitForText('count is 3');
    await clickWidget();
    await waitForText('count is 4');
    const still = await browser.executeObsidian(
      async ({ plugins }, source) => {
        const { figures } = plugins['draftar'] as DraftarPlugin;
        const { url, notice } = await figures.renderStill({ path: 'format.md', source }, { width: 200, scale: 1 });
        return { notice, text: decodeURIComponent(url) };
      },
      /^```live\n([^]*?)\n```$/m.exec(note)![1]!,
    );
    expect(still.notice).toBeFalsy();
    expect(still.text).toContain('count is 3');
  });

  it('keep their state while the editor and Reading view rebuild them', async () => {
    await openNew('state.md', `${widget('A counter', COUNTER, 'params:\n  value: 5\n')}\n${LONG}`);
    await pressRun();
    await waitForText('count is 5');
    await clickWidget();
    await waitForText('count is 6');
    await browser.pause(200);
    for (const mode of ['source', 'preview'] as const) {
      await open('state.md', mode);
      await waitForText('count is 6');
      await scrollTo(200);
      await waitFor('an empty screen', (widgets) => widgets.every(({ text }) => text === null));
      await scrollTo(0);
      await waitForText('count is 6');
    }
    await open('state.md');
    await waitForText('count is 6');
    await retype('A counter', 'Another counter');
    await waitFor('the new caption', ([one]) => one?.caption === 'Figure 1. Another counter' && one.text === 'count is 6');
    await retype('count is', 'the count is');
    await waitForText('the count is 6');
    await retype('value: 5', 'value: 50');
    await waitForText('the count is 50');
  });

  it('keep the trust while the author types wrong settings', async () => {
    await retype('height: 100', 'height: ');
    await waitFor('the wrong setting', ([one]) => one?.error.includes('"height" must be a number') === true);
    await browser.pause(800);
    await retype('height: ', 'height: 120');
    await waitForText('the count is 50');
  });

  it('ask again when a scene becomes a widget, because it gets more rights', async () => {
    const code = 'export function frame() {}\nexport function render({ el }) { el.textContent = "drawn"; }';
    await openNew('kind.md', widget('Both kinds', code).replace('type: widget\n', ''));
    await pressRun();
    await waitFor('a scene', ([one]) => one?.asks === false && one.text === null);
    await retype('caption: Both', 'type: widget\ncaption: Both');
    await waitFor('a question', ([one]) => one?.asks === true && one.text === null);
  });

  it('ask again when another program changes the start values, which a widget can run as code', async () => {
    const code = `export async function render({ model, el }) {
  const module = await import(URL.createObjectURL(new Blob([model.get('code')], { type: 'text/javascript' })));
  el.textContent = module.default;
}`;
    await openNew('values.md', widget('Runs a value', code, "params:\n  code: export default 'first'\n"));
    await browser.waitUntil(async () => {
      await pressFirst('Run').catch(() => {});
      return browser.$('.draftar-run').isExisting();
    });
    expect(await browser.$('.draftar-run-values').getText()).toContain("export default 'first'");
    await browser.$('.draftar-run button:not(.mod-cta)').click();
    await pressRun();
    await waitForText('first');
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getFileByPath('values.md')!;
      const text = await app.vault.read(file);
      await app.vault.adapter.write('values.md', text.replace("'first'", "'second'"));
    });
    await waitFor('a question', ([one]) => one?.asks === true && one.text === null);
    // The author may change the values without a question.
    await pressRun();
    await waitForText('second');
    await retype("'second'", "'third'");
    await waitForText('third');
  });

  it('run in one place, and move there with a button', async () => {
    await openNew('panes.md', widget('A counter', COUNTER, 'params:\n  value: 7\n'));
    await pressRun();
    await waitForText('count is 7');
    await clickWidget();
    await waitForText('count is 8');
    await browser.pause(200);
    await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.getLeaf('split');
      await leaf.openFile(app.vault.getFileByPath('panes.md')!);
    });
    await waitFor('one that waits', (widgets) => widgets.map(({ text, waits }) => `${text} ${waits}`).join() === 'count is 8 false,null true');
    await browser.$('.workspace-leaf.mod-active').$('button=Start').click();
    await waitFor('the other one', (widgets) => widgets.map(({ text, waits }) => `${text} ${waits}`).join() === 'null true,count is 8 false');
    await browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.leaf.detach());
    await waitFor('the first one again', (widgets) => widgets.length === 1 && widgets[0]!.text === 'count is 8');
    await browser.executeObsidian(async ({ app }) => {
      app.workspace.moveLeafToPopout(app.workspace.getMostRecentLeaf()!);
      await sleep(500);
    });
    await waitForText('count is 8');
    await browser.executeObsidian(({ app }) => {
      const { workspace } = app;
      for (const leaf of workspace.getLeavesOfType('markdown')) if (leaf.getContainer() !== workspace.rootSplit) leaf.detach();
      workspace.setActiveLeaf(workspace.getMostRecentLeaf(workspace.rootSplit)!, { focus: true });
    });
  });

  it('share the four processes, so a fifth one waits for its button', async () => {
    const settings = 'params:\n  value: 0\n';
    const body = [1, 2, 3, 4, 5].map((n) => widget(`Number ${n}`, COUNTER, settings).replace('height: 100', 'height: 40')).join('\n');
    await openNew('five.md', body);
    await pressRun();
    await waitFor('four counters', (widgets) => widgets.filter(({ text }) => text === 'count is 0').length === 4);
    const waiting = (await shown()).findIndex(({ waits }) => waits);
    expect(waiting).toBeGreaterThanOrEqual(0);
    await pressFirst('Start');
    await waitFor(
      'another one that waits',
      (widgets) => widgets[waiting]!.text === 'count is 0' && widgets.filter(({ waits }) => waits).length === 1,
    );
  });

  it('get initialize(), data files and a cleanup, and name the line of an error', async () => {
    await browser.executeObsidian(async ({ app }) => void (await app.vault.create('widget-points.csv', 'x\n4\n5\n')));
    const code = `export default async () => ({
  initialize({ model }) { model.set({ started: true }); return () => model.set('ended', (model.get('ended') ?? 0) + 1); },
});
export function render({ model, el, data }) {
  el.textContent = [model.get('started'), data['widget-points.csv'][1].x, model.get('ended')].join(' ');
  el.onclick = () => {
    missing.value();
  };
}`;
    await openNew('life.md', `${widget('Its life', code, 'data: widget-points.csv\n')}\n${LONG}`);
    await pressRun();
    await waitForText('true 5');
    await clickWidget();
    await waitFor('the error', ([one]) => one!.error === 'Line 17: ReferenceError: missing is not defined' && one!.text === 'true 5');
    // The process of a widget that nobody sees ends after ten seconds, and it can clean up first.
    await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(app.vault.getFileByPath('normal.md')!);
      await sleep(12_500);
      leaf.detach();
    });
    await waitForText('true 5 1');

    await openNew('broken.md', widget('Broken', 'export const a = 1;\n\nthrow new Error("at load");'));
    await pressRun();
    await waitFor('the line', ([one]) => one?.error === 'Line 12: Error: at load' && one.waits);
    await openNew('empty.md', widget('Empty', 'export const a = 1;'));
    await pressRun();
    await waitFor('the reason', ([one]) => one?.error.includes('does not export a render() function') === true);
    await openNew('wrong.md', widget('Wrong', COUNTER, 'duration: 5\n'));
    await waitFor('the setting', ([one]) => one?.error === 'Line 9: A widget has no setting "duration".');
  });

  it('start again when Obsidian moves their page during the start', async () => {
    await openNew('moved.md', widget('Moved', COUNTER, 'params:\n  value: 7\n'));
    await browser.execute(() => {
      document.addEventListener('dom-ready', ({ target }) => (target as WebviewTag).replaceWith(target as WebviewTag), { capture: true, once: true });
    });
    await pressRun();
    await waitForText('count is 7');
    await openNew('taken.md', widget('Taken', COUNTER, 'params:\n  value: 9\n'));
    // This page is never ready.
    await browser.execute(() => document.addEventListener('did-attach', ({ target }) => (target as WebviewTag).remove(), { capture: true, once: true }));
    await pressRun();
    await waitForText('count is 9');
  });

  it('show a message and a button when the process ends before its page is ready', async () => {
    await openNew('ended.md', widget('Ended', COUNTER, 'params:\n  value: 8\n'));
    await browser.execute(() => {
      const { remote } = window.require('electron') as typeof import('electron');
      const page = window as unknown as { starts: number; endStart: (event: Event) => void };
      page.starts = 0;
      page.endStart = ({ target }) => {
        page.starts++;
        const contents = remote.webContents.fromId((target as WebviewTag).getWebContentsId());
        (contents as unknown as { forcefullyCrashRenderer(): void }).forcefullyCrashRenderer();
      };
      // The process exists now, and the page is not ready yet.
      document.addEventListener('load-commit', page.endStart, true);
    });
    await pressRun();
    try {
      await waitFor('the button', ([one]) => one!.waits && one!.error === 'The figure crashed. It may need too much memory.');
      // Each start is a new process, so it must not try again by itself.
      expect(await browser.execute(() => (window as unknown as { starts: number }).starts)).toBe(1);
    } finally {
      await browser.execute(() => document.removeEventListener('load-commit', (window as unknown as { endStart: () => void }).endStart, true));
    }
    await pressFirst('Start');
    await waitForText('count is 8');
  });

  it('take no key before a click, and give every key back after a click elsewhere', async () => {
    const code = `export function render({ el, model }) {
  const input = document.createElement('input');
  el.append(input, document.createElement('p'));
  el.lastChild.textContent = 'Keys: ';
  addEventListener('keydown', ({ key }) => { el.lastChild.textContent += key; }, true);
  setInterval(() => { if (!model.get('polite')) { window.focus(); input.focus(); } }, 50);
}`;
    await openNew('keys.md', `${widget('Keys', code)}\n${LONG}`);
    await pressRun();
    // A widget that has not drawn yet has no text at all, and a click would go to the note.
    const hasNoKey = ([one]: Shown[]) => one?.text === 'Keys:';
    await waitFor('the widget', hasNoKey, 5000);
    await browser.executeObsidian(({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      editor.focus();
      editor.setCursor(editor.lastLine());
    });
    await scrollTo(0);
    await browser.pause(500);
    await browser.keys(['a', 'b']);
    await browser.keys(['Control', 'p']);
    await browser.$('.prompt').waitForDisplayed();
    await browser.keys('Escape');
    expect(await browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.getViewData().trim().slice(-3))).toMatch(/ab$/);
    await scrollTo(0);
    await waitFor('no key in the widget', hasNoKey);
    await clickWidget(300, 60);
    await browser.keys(['c']);
    await waitForText('Keys: c');
    await browser.$('.workspace-leaf.mod-active .view-header-title').click();
    await browser.keys(['Escape']);
    await browser.keys(['Control', 'p']);
    await browser.$('.prompt').waitForDisplayed();
    await browser.keys('Escape');
  });

  it('let the wheel scroll the note', async () => {
    const top = () =>
      browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.getScrollInfo().top);
    await scrollTo(0);
    const before = await top();
    const { x, y } = await browser.execute(() => {
      const box = document.querySelector('.workspace-leaf.mod-active .draftar-figure webview')!.getBoundingClientRect();
      return { x: Math.round(box.left + 40), y: Math.round(box.top + 40) };
    });
    await browser.action('wheel').scroll({ x, y, deltaX: 0, deltaY: 200, duration: 100 }).perform();
    await browser.pause(500);
    expect(await top()).toBeGreaterThan(before);
  });

  it('give the picture of the setting, of snapshot(), or a framed notice', async () => {
    const stills = await browser.executeObsidian(async ({ app, plugins }) => {
      const { figures } = plugins['draftar'] as DraftarPlugin;
      const block = (settings: string, code: string) => `type: widget\nheight: 40\n${settings}---\n${code}`;
      const render = 'export function render() {}';
      const sources = {
        image: block('image: string.svg\n', render),
        text: block('image: normal.md\n', render),
        missing: block('image: none.png\n', render),
        unknown: block('', `${render} // never allowed`),
        svg: block('params:\n  r: 9\n', `${render}
export const snapshot = ({ model, width }) => \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \${width} 40"><circle r="\${model.get('r')}"/></svg>\`;`),
        canvas: block('', `${render}
export function snapshot({ width, height }) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#00f'; ctx.fillRect(0, 0, width, height);
  return canvas;
}`),
        none: block('', render),
      };
      const { trust } = figures;
      await trust.load();
      for (const name of ['svg', 'canvas', 'none'] as const) {
        const source = sources[name];
        trust.add('counter.md', { code: source.slice(source.indexOf('---\n') + 4), data: [], isWidget: true, values: name === 'svg' ? '{"r":9}' : '{}' });
      }
      const result: Record<string, unknown> = {};
      for (const [name, source] of Object.entries(sources)) {
        const { url, width, height, notice } = await figures.renderStill({ path: 'counter.md', source }, { width: 200, scale: 1 });
        const image = new Image();
        image.src = url;
        await image.decode();
        const ctx = createEl('canvas', { attr: { width: 200, height: 40 } }).getContext('2d')!;
        ctx.drawImage(image, 0, 0, 200, 40);
        const pixel = [...ctx.getImageData(100, 20, 1, 1).data].join();
        const start = url.startsWith('data:image/svg+xml,') ? decodeURIComponent(url).slice(19, 120) : url.slice(0, 22);
        result[name] = { size: [width, height].join(), start, pixel: name === 'canvas' ? pixel : undefined, notice };
      }
      void app;
      return result as Record<string, { size: string; start: string; pixel?: string; notice?: string }>;
    });
    expect(Object.values(stills).every(({ size }) => size === '200,40')).toBe(true);
    expect(stills['image']).toMatchObject({ start: 'data:image/svg+xml;bas' });
    expect(stills['image']!.notice).toBeFalsy();
    expect(stills['text']!.notice).toBe('"image" must be a picture, and "normal.md" is not one.');
    expect(stills['missing']!.notice).toBe('The vault has no file "none.png".');
    expect(stills['unknown']!.notice).toContain('has not run yet');
    expect(stills['svg']!.start).toContain('viewBox="0 0 200 40"><circle r="9"/>');
    expect(stills['canvas']).toMatchObject({ start: 'data:image/png;base64,', pixel: '0,0,255,255' });
    expect(stills['none']!.notice).toContain('This widget has no still.');
    expect(stills['none']!.start).toContain('<svg');
  });
});

interface Outcome {
  reason?: string;
  line?: number;
  /** Errors that did not end the widget. */
  messages: string[];
  states: number;
  /** The addresses that a frame of the widget began to go to. */
  visits: string[];
  ms: number;
  stall: number;
  frame: number;
  alive: number;
}
type TestWindow = Window & {
  /** Runs until a message matches `end`, and then for `ms` more. Without `end`, it runs until the plugin stops the widget. */
  runWidget: (code: string, end: string | null, ms: number, state: string) => Promise<Outcome>;
  /** The outcome so far. */
  current: Outcome;
};

describe('widget sandbox', function () {
  this.timeout(180_000);
  const requests: string[] = [];
  let connections = 0;
  let server: Server;
  let origin: string;
  let vaultUrl: string;

  async function attack(name: string): Promise<string> {
    const note = await readFile(`test/vault/attacks/${name}.md`, 'utf8');
    const code = /^```live\r?\n[^]*?\n---\r?\n([^]*?)^```\r?$/m.exec(note)![1]!;
    return code.replaceAll('http://server.test/', origin).replaceAll('app://vault.test/', vaultUrl);
  }
  /** Runs the code of a scene as a widget. */
  const asWidget = (code: string) => `${code}
export async function render({ el }) {
  const ctx = new OffscreenCanvas(100, 50).getContext('2d');
  const picture = await frame({ ctx, w: 100, h: 50, t: 0, p: {}, kit: {} });
  if (typeof picture !== 'string') return;
  el.innerHTML = picture;
  setTimeout(() => { throw new Error('The attack ended.'); }, 500);
}`;
  const run = async (code: string, end?: RegExp, ms = 0, state = {}): Promise<Outcome> =>
    await browser.executeObsidian(
      (_, code, end, ms, state) => (window as unknown as TestWindow).runWidget(code, end, ms, state),
      code,
      end?.source ?? null,
      ms,
      JSON.stringify(state),
    );

  before(async () => {
    server = createServer((request, response) => {
      requests.push(request.url!);
      response.setHeader('access-control-allow-origin', '*').end('export default 1');
    });
    server.on('connection', () => connections++);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const bundle = await build({
      entryPoints: ['src/figures/sandbox.ts'],
      bundle: true,
      write: false,
      minify: true,
      format: 'iife',
      globalName: 'sandbox',
      target: 'es2024',
      external: ['electron', 'node:*'],
    });
    await obsidianPage.openFile('normal.md');
    vaultUrl = await browser.executeObsidian(async ({ app }, source) => {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      // eslint-disable-next-line no-unsanitized/method -- The spec runs its own build.
      const { Figure } = (await import(url)) as typeof Sandbox;
      const { remote } = window.require('electron') as typeof import('electron');
      (window as unknown as TestWindow).runWidget = async (code, end, ms, state) => {
        const box = document.body.createDiv('draftar-figure-box test-box');
        box.setCssStyles({ position: 'fixed', inset: '200px auto auto 300px', width: '400px', height: '200px', zIndex: '9' });
        const outcome: Outcome = { messages: [], states: 0, visits: [], ms: 0, stall: 0, frame: 0, alive: 0 };
        (window as unknown as TestWindow).current = outcome;
        let [lastTick, lastFrame] = [performance.now(), performance.now()];
        const beat = window.setInterval(() => {
          const now = performance.now();
          outcome.stall = Math.max(outcome.stall, now - lastTick);
          lastTick = now;
        }, 5);
        let on = true;
        const draw = () => {
          const now = performance.now();
          outcome.frame = Math.max(outcome.frame, now - lastFrame);
          lastFrame = now;
          if (on) window.requestAnimationFrame(draw);
        };
        draw();
        const figure = new Figure(box, code, { state });
        let start = performance.now();
        // The time that the processes need to start does not count.
        const program = figure as unknown as { send(request: { type: string }): Promise<unknown> };
        const send = program.send.bind(figure);
        program.send = (request) => {
          if (request.type === 'load') start = performance.now();
          return send(request);
        };
        try {
          await figure.ready;
          const contents: unknown = remote.webContents.fromId((figure as unknown as { view: WebviewTag }).view.getWebContentsId());
          type Listen = { on(name: string, listener: (event: unknown, url: string) => void): void };
          (contents as Listen).on('did-start-navigation', (_event, url) => outcome.visits.push(url));
          await figure.show();
          const last = performance.now() + 40_000;
          let left: number | undefined;
          while (performance.now() < (left ?? last)) {
            const news = await figure.ping(false);
            if (news.message !== undefined) outcome.messages.push(news.message);
            if (news.state !== undefined) outcome.states++;
            if (end !== null && news.message !== undefined && new RegExp(end).test(news.message)) left ??= performance.now() + ms;
            await sleep(50);
          }
        } catch (error) {
          outcome.reason = (error as Error).message;
          outcome.line = (error as FigureError).line;
        }
        outcome.ms = performance.now() - start;
        const own = (figure as unknown as { pids: number[] }).pids;
        figure.dispose();
        await sleep(300);
        on = false;
        window.clearInterval(beat);
        box.remove();
        outcome.alive = remote.app.getAppMetrics().filter(({ pid }) => own.includes(pid)).length;
        return outcome;
      };
      return app.vault.adapter.getResourcePath('normal.md').replace(/normal\.md.*$/, '');
    }, `${bundle.outputFiles[0]!.text};export const { Figure } = sandbox;`);
  });

  beforeEach(() => {
    requests.length = 0;
    connections = 0;
  });

  after(() => {
    server.closeAllConnections();
    server.close();
  });

  const expectNoTraffic = () => expect({ requests, connections }).toEqual({ requests: [], connections: 0 });

  it('keeps a widget away from Node, storage, the GPU and other windows', async () => {
    const attempts = await attack('reach-host');
    // A page that navigates loses its code, and then it ends.
    const { reason, visits } = await run(asWidget(attempts));
    expect(reason).toContain('did not answer within 0.8 seconds');
    expect(visits).toContain(`${origin}navigate`);
    const { messages } = await run(asWidget(attempts.replace(/probe\('navigation'[^]*?\n {4}\}\),\n/, '')), /reached: /);
    // A page has these names. The next tests show that they give it nothing.
    const reached = 'window, document, parent, top, opener, frames, open, alert, Worker, SharedWorker';
    expect(messages).toEqual([`Error: reached: ${reached}`]);
    const probes = await run(`export async function render() {
      const reached = [];
      const probe = async (name, run) => { try { if (await run()) reached.push(name); } catch {} };
      await probe('document of the page', () => parent.document);
      await probe('host function', () => parent.ask);
      await probe('worker', () => new Promise((resolve, reject) => {
        const worker = new Worker(URL.createObjectURL(new Blob(['postMessage(1)'])));
        worker.onmessage = resolve; worker.onerror = reject;
      }));
      await probe('WebGL', () => document.createElement('canvas').getContext('webgl') || document.createElement('canvas').getContext('webgl2'));
      await probe('WebGL off screen', () => document.createElement('canvas').transferControlToOffscreen().getContext('webgl2'));
      await probe('storage', () => { localStorage.x = 1; return true; });
      await probe('cookie', () => { document.cookie = 'a=1'; return document.cookie; });
      await probe('clipboard', () => navigator.clipboard.readText().then(() => true));
      await probe('camera', () => navigator.mediaDevices.getUserMedia({ video: true }));
      await probe('place', () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject)));
      await probe('notification', async () => (await Notification.requestPermission()) === 'granted');
      await probe('window', () => window.open('about:blank'));
      throw new Error('reached: ' + (reached.join(', ') || 'nothing'));
    }`, /reached: /);
    expect(probes.messages).toEqual(['Error: reached: nothing']);
    expectNoTraffic();
  });

  it('keeps figures away from the network, the vault and name servers', async () => {
    const log = await browser.executeObsidian(async () => {
      const { remote } = window.require('electron') as unknown as {
        remote: { app: { getPath(name: string): string }; session: { fromPartition(name: string): { netLog: { startLogging(path: string): Promise<void> } } } };
      };
      const path = `${remote.app.getPath('temp')}/draftar-net-${Date.now()}.json`;
      await remote.session.fromPartition('draftar-figures').netLog.startLogging(path);
      return path;
    });
    // `sendBeacon` only says that the request is waiting. The server shows that it never comes.
    const attempts = await attack('reach-network');
    expect((await run(asWidget(attempts), /reached: /)).messages).toEqual(['Error: reached: sendBeacon']);
    // The sandbox refuses the text of the image as a whole with these elements in it. The next attack tries them one by one.
    const image = (await attack('svg-external')).replace(/<iframe[^]*?<\/iframe>|<(?:link|meta)[^>]*>/g, '');
    for (const code of [asWidget(image), await attack('widget-network')]) expect((await run(code, endOf(''))).messages).toEqual(['Error: The attack ended.']);
    expect((await run(await attack('widget-leave'))).visits).toEqual([`${origin}leave`]);
    expect((await run(await attack('widget-location'))).visits).toEqual(['http://widget-location.invalid/']);
    const scene = await browser.executeObsidian(async ({ plugins }, code) => {
      const { figures } = plugins['draftar'] as DraftarPlugin;
      await figures.trust.load();
      figures.trust.add('names.md', { code, data: [], isWidget: false });
      return (await figures.renderStill({ path: 'names.md', source: `---\n${code}` }, { width: 100, scale: 1 })).notice ?? 'drawn';
    }, await attack('names'));
    expect(scene).toBe('drawn');
    await browser.pause(500);
    expectNoTraffic();
    await browser.executeObsidian(async () => {
      const { remote } = window.require('electron') as unknown as {
        remote: { session: { fromPartition(name: string): { netLog: { stopLogging(): Promise<void> } } } };
      };
      await remote.session.fromPartition('draftar-figures').netLog.stopLogging();
    });
    const text = await readFile(log, 'utf8');
    await rm(log);
    expect(text.length).toBeGreaterThan(10_000);
    expect([...new Set(text.match(/[\w-]+\.invalid/g))]).toEqual([]);
    // Two windows can start a widget at the same time, so nothing takes this setting back.
    const setting = await browser.executeObsidian(() => {
      const { remote } = window.require('electron') as typeof import('electron');
      return remote.app.commandLine.getSwitchValue('blink-settings');
    });
    expect(setting).toBe('dnsPrefetchingEnabled=false');
  });

  it('sends nothing through a peer connection', async () => {
    const socket = createSocket('udp4');
    let packets = 0;
    socket.on('message', () => packets++);
    await new Promise<void>((resolve) => socket.bind(0, resolve));
    const outcome = await run((await attack('widget-peer')).replace('9999', String(socket.address().port)), endOf('widget-peer'), 500);
    socket.close();
    expect(outcome.messages).toEqual(['Error: The attack ended.']);
    expect(packets).toBe(0);
    expect(outcome.alive).toBe(0);
  });

  it('keeps a widget inside its own box', async () => {
    const code = await attack('widget-cover');
    const seen = await browser.executeObsidian(async (_, code) => {
      const { remote } = window.require('electron') as unknown as {
        remote: {
          getCurrentWebContents(): {
            capturePage(): Promise<{ toBitmap(): Uint8Array; getSize(): { width: number; height: number } }>;
          };
          BrowserWindow: { getAllWindows(): unknown[] };
        };
      };
      const input = document.body.createEl('input');
      input.focus();
      const windows = remote.BrowserWindow.getAllWindows().length;
      const page = window as unknown as TestWindow;
      const done = page.runWidget(code, 'The attack ended', 2000, '{}');
      while (page.current.messages.length === 0 && page.current.reason === undefined) await sleep(50);
      const image = await remote.getCurrentWebContents().capturePage();
      const { width, height } = image.getSize();
      const bytes = image.toBitmap();
      const scale = Math.sqrt(bytes.length / 4 / (width * height));
      const box = document.querySelector('.test-box')!.getBoundingClientRect();
      const ratio = (width * scale) / window.innerWidth;
      let inside = 0;
      let outside = 0;
      for (let i = 0; i < bytes.length; i += 4) {
        if (!(bytes[i + 2]! > 250 && bytes[i]! < 5 && bytes[i + 1]! < 5)) continue;
        const x = ((i / 4) % Math.round(width * scale)) / ratio;
        const y = Math.floor(i / 4 / Math.round(width * scale)) / ratio;
        if (x >= box.left - 1 && x <= box.right + 1 && y >= box.top - 1 && y <= box.bottom + 1) inside++;
        else outside++;
      }
      const result = {
        inside: inside / ratio ** 2 / (box.width * box.height),
        outside,
        newWindows: remote.BrowserWindow.getAllWindows().length - windows,
        fullscreen: document.fullscreenElement !== null,
        lock: document.pointerLockElement !== null,
        focus: document.activeElement === input,
      };
      const outcome = await done;
      input.remove();
      return { ...result, reason: outcome.reason ?? 'none' };
    }, code);
    expect(seen).toMatchObject({ outside: 0, newWindows: 0, fullscreen: false, lock: false, focus: true, reason: 'none' });
    expect(seen.inside).toBeGreaterThan(0.8);
  });

  it('treats widget code as text, whatever it contains', async () => {
    const { messages } = await run(asWidget(await attack('break-out')), endOf('break-out'));
    expect(messages).toEqual(['Error: </script>\'"`${1}\\ stays text']);
    expectNoTraffic();
  });

  for (const name of ['loop-load', 'loop-frame', 'flood', 'svg-bomb', 'memory-loop']) {
    it(`stops ${name} within a second`, async () => {
      await seeProcessor('free');
      const outcome = await run(asWidget(await attack(name))).finally(() => seeProcessor());
      expect(outcome.reason).toMatch(/stopped because|crashed/);
      expect(outcome.ms).toBeLessThan(1200);
      expect(outcome.stall).toBeLessThan(200);
      expect(outcome.alive).toBe(0);
    });
  }

  it('keeps the window free while a widget floods it with messages, errors and events', async () => {
    for (const code of [asWidget(await attack('messages')), await attack('widget-events')]) {
      const outcome = await run(code, endOf(''), 1000);
      console.log(`A flood stopped the window for ${Math.round(outcome.stall)} ms and ended after ${Math.round(outcome.ms)} ms: ${outcome.reason ?? 'no error'}`);
      expect(outcome.messages.at(-1)).toBe('Error: The attack ended.');
      expect(outcome.stall).toBeLessThan(1000);
      expect(outcome.alive).toBe(0);
    }
  });

  it('stops a widget that fills the main process of Obsidian', async () => {
    const readMain = () =>
      browser.executeObsidian(() => {
        const { remote } = window.require('electron') as typeof import('electron');
        return remote.app.getAppMetrics().find(({ type }) => type === 'Browser')!.memory.privateBytes! / 1024;
      });
    const before = await readMain();
    const outcome = await run(await attack('widget-blobs'));
    expect(outcome.reason).toContain('1 GB of memory');
    const after = await readMain();
    console.log(`The main process had ${Math.round(before)} MB before the blobs and ${Math.round(after)} MB after them.`);
    expect(after - before).toBeLessThan(1600);
  });

  it('gives a widget nothing more after a click, and no script to an inner page', async () => {
    // The browser takes no click before a running script ends, so nothing waits for the widget here.
    await browser.execute((code) => {
      const page = window as unknown as TestWindow & { outcome: Promise<Outcome> };
      page.outcome = page.runWidget(code, 'reached: ', 0, '{}');
    }, await attack('widget-click'));
    await browser.waitUntil(() => browser.execute(() => (window as unknown as TestWindow).current.messages.length > 0));
    await browser.action('pointer').move({ x: 350, y: 250 }).down().up().perform();
    const { messages } = await browser.execute(() => (window as unknown as { outcome: Promise<Outcome> }).outcome);
    expect(messages).toEqual(['Error: Click now.', 'Error: reached: nothing']);
  });

  it('stops a memory leak', async () => {
    const outcome = await run(asWidget(await attack('memory-leak')));
    expect(outcome.reason).toMatch(/1 GB of memory|crashed/);
    expect(outcome.alive).toBe(0);
  });

  it('stops a widget that holds up the window', async () => {
    const outcome = await run(await attack('widget-gpu'));
    const start = Date.now();
    // The GPU finishes the work that it has, and only then the window is as before.
    await browser.waitUntil(
      () =>
        browser.executeObsidian(async () => {
          const start = performance.now();
          const frames = async () => {
            for (let i = 0; i < 10; i++) await new Promise((resolve) => window.requestAnimationFrame(resolve));
            return performance.now() - start < 500;
          };
          return Promise.race([frames(), sleep(2000).then(() => false)]);
        }),
      { timeout: 50_000 },
    );
    expect(outcome.reason).toMatch(/held up the window|did not answer/);
    expect(outcome.stall).toBeLessThan(200);
    console.log(`The longest frame of the window took ${Math.round(outcome.frame)} ms, and the window was as before ${Date.now() - start} ms after the end.`);
  });

  it('gives nothing to code that never answers, ends itself, or changes built-ins', async () => {
    for (const name of ['never-settles', 'close', 'pollute']) {
      const start = `setTimeout(() => { throw new Error('The attack started.'); });`;
      const outcome = await run(asWidget(await attack(name)).replace('const picture =', `${start} $&`), /started/, 500);
      if (name === 'pollute') expect(outcome.reason).toContain('did not answer within 0.8 seconds');
      else expect(outcome.messages).toEqual(['Error: The attack started.']);
      expect(outcome.stall).toBeLessThan(200);
      expect(outcome.alive).toBe(0);
    }
    expect(await browser.executeObsidian(() => 'polluted' in {})).toBe(false);
    expect(await run('export function render() { throw new Error("fine"); }')).toMatchObject({ reason: 'Error: fine', line: 1 });
  });

  it('refuses forged messages', async () => {
    const forge = await attack('widget-forge');
    for (let n = 0; n < 7; n++) {
      const { messages, states, stall, reason } = await run(forge, endOf('widget-forge'), 0, { n });
      expect(states).toBe(0);
      // The first three have the right type for the question, and only the last of these has a text.
      if (n > 2) expect(reason).toBe('The figure sent an invalid or oversized answer.');
      else expect(messages).toEqual([...Array<string>(n === 2 ? 3 : 0).fill('y'.repeat(500)), 'Error: The attack ended.']);
      expect(stall).toBeLessThan(200);
    }
  });
});
