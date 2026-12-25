import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { browser, expect } from '@wdio/globals';
import { build } from 'esbuild';
import { obsidianPage } from 'wdio-obsidian-service';
import type { EditorView } from '@codemirror/view';
import type { WebviewTag } from 'electron';
import type DraftarPlugin from '../../src/main';
import type { FigureError } from '../../src/figures/problem';
import type * as Sandbox from '../../src/figures/sandbox';
import { endOf } from './attack-ends';
import { seeProcessor } from './processor';
import { readExamples } from '../format-examples';

interface Outcome {
  /** The error message. WebDriver reserves the name `error` for its own failures. */
  reason?: string;
  line?: number;
  column?: number;
  /** Whether the code had loaded before it failed or was stopped. */
  loaded: boolean;
  stopped: boolean;
  /** Time from the request that failed to its answer. */
  ms: number;
  /** The longest time that Obsidian's own window did not react. */
  stall: number;
  processAlive: boolean;
}

/** Helpers inside Obsidian. The plugin itself has no test hook: the spec brings its own build. */
interface Helpers extends Pick<typeof Sandbox, 'Figure'> {
  size: { t: number; width: number; height: number; pixelRatio: number };
  pid: (figure: Sandbox.Figure) => number;
  alive: (pid: number) => boolean;
  /** Draws once, or with `isRepeated` until the figure fails or is stopped. */
  run: (code: string, params: Record<string, unknown>, isRepeated?: boolean) => Promise<Outcome>;
}
type TestWindow = Window & { figures: Helpers };

const requests: string[] = [];
let connections = 0;
let server: Server;
let origin: string;
let vaultUrl: string;

/** The figure code of an attack note, aimed at the real test server and the real vault. */
async function attack(name: string): Promise<string> {
  const note = await readFile(`test/vault/attacks/${name}.md`, 'utf8');
  const code = /^```live\n[^]*?\n---\n([^]*?)^```$/m.exec(note)![1]!;
  return code.replaceAll('http://server.test/', origin).replaceAll('app://vault.test/', vaultUrl);
}

async function run(code: string, params: Record<string, unknown> = {}, isRepeated = false): Promise<Outcome> {
  return await browser.executeObsidian(
    async (_, source, values, isRepeated) => (window as unknown as TestWindow).figures.run(source, values, isRepeated),
    code,
    params,
    isRepeated,
  );
}

function expectNoTraffic(): void {
  expect({ requests, connections }).toEqual({ requests: [], connections: 0 });
}

describe('figure sandbox', function () {
  this.timeout(180_000);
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
      const size = { t: 0, width: 100, height: 50, pixelRatio: 1 };
      const helpers: Helpers = {
        Figure,
        size,
        pid: (figure) => (figure as unknown as { pids: number[] }).pids[0]!,
        alive: (pid) => remote.app.getAppMetrics().some((process) => process.pid === pid),
        run: async (code, params, isRepeated = false) => {
          let stall = 0;
          let last = performance.now();
          const beat = window.setInterval(() => {
            stall = Math.max(stall, performance.now() - last);
            last = performance.now();
          }, 5);
          const figure = new Figure(app.workspace.containerEl, code);
          let start = performance.now();
          // The time that the process needs to start does not count.
          const program = figure as unknown as { send(request: { type: string }): Promise<unknown> };
          const send = program.send.bind(figure);
          program.send = (request) => {
            if (request.type === 'load') start = performance.now();
            return send(request);
          };
          let error: Partial<FigureError> | undefined;
          let loaded = false;
          try {
            await figure.ready;
            loaded = true;
            do {
              start = performance.now();
              (await figure.draw({ ...size, params })).bitmap.close();
            } while (isRepeated);
          } catch (e) {
            error = e as FigureError;
          }
          const ms = performance.now() - start;
          const stopped = figure.stopped !== undefined;
          figure.dispose();
          await new Promise((resolve) => window.setTimeout(resolve, 100));
          window.clearInterval(beat);
          const processAlive = helpers.alive(helpers.pid(figure));
          return { reason: error?.message, line: error?.line, column: error?.column, loaded, stopped, ms, stall, processAlive };
        },
      };
      (window as unknown as TestWindow).figures = helpers;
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

  it('draws a canvas figure and an SVG figure from time, parameters and size', async () => {
    const seen = await browser.executeObsidian(async ({ app }) => {
      const { Figure } = (window as unknown as TestWindow).figures;
      const code = `export function frame({ ctx, w, h, t, p }) {
        if (p.svg) return \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \${w} \${h}"><rect x="\${t}" width="10" height="10" fill="blue"/></svg>\`;
        ctx.fillStyle = p.color; ctx.fillRect(t, 0, w / 2, h);
      }`;
      const figure = new Figure(app.workspace.containerEl, code);
      await figure.ready;
      const canvas = createEl('canvas');
      const ctx = canvas.getContext('2d')!;
      const pictures = [];
      for (const params of [{ color: 'red' }, { color: 'red' }, { svg: true }]) {
        const { bitmap, svg } = await figure.draw({ t: 20, params, width: 60, height: 30, pixelRatio: 1.5 });
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        ctx.drawImage(bitmap, 0, 0);
        const at = (x: number) => [...ctx.getImageData(x, 5, 1, 1).data].join();
        pictures.push([bitmap.width, bitmap.height, at(27), at(33), at(50), svg?.slice(0, 4)]);
        bitmap.close();
      }
      figure.dispose();
      return pictures;
    });
    const red = [90, 45, '0,0,0,0', '255,0,0,255', '255,0,0,255', undefined];
    expect(seen.map((picture) => picture.map((value) => value ?? undefined))).toEqual([
      red,
      red,
      [90, 45, '0,0,0,0', '0,0,255,255', '0,0,0,0', '<svg'],
    ]);
  });

  it('gives the same picture for the same time and parameters, in any order', async () => {
    const seen = await browser.executeObsidian(async ({ app }) => {
      const { Figure } = (window as unknown as TestWindow).figures;
      const canvas = createEl('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const picture = async (figure: Sandbox.Figure, t: number, params = {}) => {
        const { bitmap } = await figure.draw({ t, params, width: 40, height: 20, pixelRatio: 1 });
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return ctx.getImageData(0, 0, 40, 20).data.join();
      };
      const load = async (code: string) => {
        const figure = new Figure(app.workspace.containerEl, code);
        await figure.ready;
        return figure;
      };
      const walk = `export const dt = 0.01;
        export const init = ({ p }) => ({ x: p.start ?? 20, y: 10, trail: [] });
        export function step({ state, kit }) {
          state.x += kit.random() - 0.5; state.y += Math.random() - 0.5; state.trail.push([state.x, state.y]);
        }
        export function frame({ ctx, state, kit }) {
          for (const [x, y] of state.trail) ctx.lineTo(x, y);
          ctx.stroke(); ctx.fillRect(40 * kit.random(), 20 * Math.random(), 3, 3);
        }`;
      const [first, second] = [await load(walk), await load(walk)];
      const direct = await picture(first, 2);
      const early = await picture(second, 0.5);
      const other = await picture(second, 2, { start: 5 });
      const same = [await picture(second, 1), await picture(second, 2), await picture(second, 0.5), await picture(second, 2)];
      // Each step takes 5 ms, so the replay needs about 2.5 s, far more than one answer may take.
      const slow = await load(`export const dt = 0.01;
        export function step({ state = 0 }) { const end = performance.now() + 5; while (performance.now() < end); return state + 1; }
        export function frame({ ctx, w, h, state }) { if (state === 500) ctx.fillRect(0, 0, w, h); }`);
      const start = performance.now();
      const long = await picture(slow, 5);
      const ms = performance.now() - start;
      const looping = await load('export function step() { while (true); } export function frame() {}');
      const reason = await picture(looping, 1).catch((error: Error) => error.message);
      for (const figure of [first, second, slow, looping]) figure.dispose();
      return {
        repeats: [same[1] === direct, same[2] === early, same[3] === direct],
        differs: [early !== direct, other !== direct, same[0] !== direct],
        long: /^(26,26,26,255,?)+$/.test(long),
        ms,
        reason,
      };
    });
    expect(seen).toMatchObject({ repeats: [true, true, true], differs: [true, true, true], long: true });
    expect(seen.ms).toBeGreaterThan(2000);
    expect(seen.reason).toContain('did not answer');
  });

  it('gives error positions within the figure code', async () => {
    const thrown = await run('// one\nexport function frame() {\n  const a = 1;\n  a.b.c();\n}');
    expect(thrown).toMatchObject({ line: 4, column: 7, stopped: false });
    expect(thrown.reason).toContain('TypeError');
    expect(await run('\n  throw new Error("at load");')).toMatchObject({ reason: 'Error: at load', line: 2, column: 9 });
    expect((await run('export function frame( {')).reason).toContain('SyntaxError');
    expect((await run('export const a = 1;')).reason).toContain('does not export a frame() function');
  });

  it('ends a figure that is disposed of at any moment', async () => {
    const result = await browser.executeObsidian(async ({ app }) => {
      const { Figure, size, pid, alive } = (window as unknown as TestWindow).figures;
      const message = (error: Error) => error.message;
      const early = new Figure(app.workspace.containerEl, 'export function frame() {}');
      early.dispose();
      const errors = [await early.ready.then(() => 'loaded', message)];
      const busy = new Figure(app.workspace.containerEl, 'export const frame = () => new Promise(() => {});');
      await busy.ready;
      const drawing = busy.draw({ ...size, params: {} }).then(() => 'drawn', message);
      busy.dispose();
      errors.push(await drawing, await busy.draw({ ...size, params: {} }).then(() => 'drawn', message));
      await new Promise((resolve) => window.setTimeout(resolve, 200));
      return { errors, alive: alive(pid(busy)), views: document.querySelectorAll('webview').length };
    });
    expect(result).toEqual({ errors: Array(3).fill('The figure was closed.'), alive: false, views: 0 });
  });

  it('does not start without the part of Electron that isolates a figure', async () => {
    const result = await browser.executeObsidian(async ({ app }) => {
      const { Figure } = (window as unknown as TestWindow).figures;
      const electron = window.require('electron') as object;
      const { remote } = Object.getOwnPropertyDescriptors(electron) as Record<string, PropertyDescriptor>;
      Object.defineProperty(electron, 'remote', { value: undefined, configurable: true });
      try {
        const figure = new Figure(app.workspace.containerEl, 'export function frame() {}');
        const reason = await figure.ready.then(() => 'loaded', (error: Error) => error.message);
        return { reason, views: document.querySelectorAll('webview').length };
      } finally {
        Object.defineProperty(electron, 'remote', remote!);
      }
    });
    expect(result).toEqual({ reason: expect.stringContaining('Figures cannot run here'), views: 0 });
  });

  it('keeps figure code away from Node, windows, storage and the GPU', async () => {
    expect((await run(await attack('reach-host'))).reason).toBe('Error: reached: nothing');
    expectNoTraffic();
  });

  it('keeps figure code away from the network and the vault', async () => {
    const code = await attack('reach-network');
    expect((await run(code)).reason).toBe('Error: reached: nothing');
    expect((await run(await attack('svg-external'), {}, true)).reason).toMatch(endOf('svg-external'));
    await browser.pause(500);
    expectNoTraffic();

    // Without the sandbox the same code does reach the server, so the probes and the server work.
    const free = await browser.executeObsidian(async (_, source) => {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      // eslint-disable-next-line no-unsanitized/method -- The control run of our own fixture.
      const { frame } = (await import(url)) as { frame: () => Promise<void> };
      return frame().catch(String);
    }, code);
    expect(free).toContain('XMLHttpRequest');
    expect(free).toContain('fetch vault');
    expect(requests).toEqual(expect.arrayContaining(['/fetch', '/xhr', '/socket', '/events', '/import.js', '/font']));
  });

  it('gives a scene no way to run text as code', async () => {
    const { reason } = await run(`const text = 'export default 1';
      const reached = [];
      const probe = async (name, run) => { try { if (await run()) reached.push(name); } catch {} };
      export async function frame({ p }) {
        const [name] = Object.keys(p);
        await probe('blob', () => import(URL.createObjectURL(new Blob([name], { type: 'text/javascript' }))));
        await probe('blob of another object', () => import(webkitURL.createObjectURL(new Blob([name], { type: 'text/javascript' }))));
        await probe('data', () => import('data:text/javascript,' + encodeURIComponent(name)));
        await probe('importScripts', () => { importScripts('data:text/javascript,1'); return true; });
        await probe('eval', () => (0, eval)('1'));
        await probe('function', () => new Function('return 1')());
        await probe('timer', () => new Promise((resolve, reject) => { self.ran = resolve; setTimeout('ran(1)'); setTimeout(reject, 100); }));
        await probe('worker', () => new Worker('data:text/javascript,1'));
        await probe('shared worker', () => new SharedWorker('data:text/javascript,1'));
        throw new Error('reached: ' + (reached.join(', ') || 'nothing'));
      }`, { 'export default 1': 1 });
    expect(reason).toBe('Error: reached: nothing');
  });

  it('keeps the window free while a figure floods it with messages', async () => {
    const outcome = await run(await attack('messages'), {}, true);
    expect(outcome.reason).toMatch(endOf('messages'));
    expect(outcome.stall).toBeLessThan(1000);
    expect(outcome.processAlive).toBe(false);
  });

  it('stays offline and powerless even for code that escapes from the worker', async () => {
    const seen = await browser.executeObsidian(async ({ app }, url) => {
      const { Figure } = (window as unknown as TestWindow).figures;
      const figure = new Figure(app.workspace.containerEl, 'export function frame() {}');
      await figure.ready;
      const view = document.querySelector('webview') as WebviewTag;
      const result = await view.executeJavaScript(`[
        typeof process, typeof require, top === window, String(window.open('${url}popup')),
        (() => { try { return localStorage.length } catch (e) { return e.name } })(),
      ]`);
      void view.executeJavaScript(`location = '${url}navigate'`).catch(() => {});
      // The plugin ends a figure when its page has gone.
      while (!figure.stopped) await new Promise((resolve) => window.setTimeout(resolve, 50));
      return result;
    }, origin);
    expect(seen).toEqual(['undefined', 'undefined', true, 'null', 'SecurityError']);
    expectNoTraffic();
  });

  it('treats figure code as text, whatever it contains', async () => {
    const { reason, line } = await run(await attack('break-out'));
    expect({ reason, line }).toEqual({ reason: 'Error: </script>\'"`${1}\\ stays text', line: 5 });
    expectNoTraffic();
  });

  it('gives a figure that nobody sees its share of a busy processor', async () => {
    const priorities = await browser.executeObsidian(async ({ app }) => {
      const { getPriority } = window.require('node:os') as typeof import('node:os');
      const { remote } = window.require('electron') as typeof import('electron');
      const { Figure } = (window as unknown as TestWindow).figures;
      const seen: number[] = [];
      const kinds: [string, { state?: string }][] = [['export function frame() {}', {}], ['export function render() {}', { state: '{}' }]];
      for (const [code, options] of kinds) {
        const figure = new Figure(app.workspace.containerEl, code, options);
        await figure.ready;
        const contents = remote.webContents.fromId(document.querySelector<WebviewTag>('webview')!.getWebContentsId());
        seen.push(getPriority(contents.getOSProcessId()), ...contents.mainFrame.frames.map(({ osProcessId }) => getPriority(osProcessId)));
        figure.dispose();
      }
      return seen;
    });
    // Windows gives a hidden page 19, and it then waits for every other program.
    expect(priorities).toEqual([0, 0, 0]);
  });

  it('waits for a figure while other programs take the whole processor, but not for a loop', async () => {
    // Without a use of the processor, this looks like a figure that does not get it.
    const late = 'export const frame = () => new Promise((resolve) => setTimeout(resolve, 1500));';
    try {
      await seeProcessor('free');
      expect((await run(late)).reason).toBe('The figure was stopped because it did not answer within 0.8 seconds.');
      await seeProcessor('full');
      expect((await run(late)).reason).toBeNull();
      const loop = await run(await attack('loop-frame'));
      expect(loop.reason).toMatch(/stopped because/);
      expect(loop.ms).toBeLessThan(2000);
      // Code that never answers and uses nothing must end, too.
      expect((await run(await attack('never-settles'))).reason).toMatch(/stopped because/);
    } finally {
      await seeProcessor();
    }
  });

  for (const name of ['loop-load', 'loop-frame', 'never-settles', 'close', 'flood', 'svg-bomb', 'memory-loop']) {
    it(`stops ${name} within a second`, async () => {
      await seeProcessor('free');
      const outcome = await run(await attack(name)).finally(() => seeProcessor());
      expect(outcome).toMatchObject({ loaded: name !== 'loop-load', stopped: true, processAlive: false });
      expect(outcome.reason).toMatch(/stopped because|crashed/);
      expect(outcome.ms).toBeLessThan(1000);
      expect(outcome.stall).toBeLessThan(200);
    });
  }

  it('lets the author type while a figure loops', async () => {
    const seen = await browser.executeObsidian(async ({ app, obsidian }, code) => {
      const { run: runFigure } = (window as unknown as TestWindow).figures;
      const file = await app.vault.create('typing.md', '');
      await app.workspace.getLeaf().openFile(file, { state: { mode: 'source' } });
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      let done = false;
      const outcome = runFigure(code, {}).finally(() => (done = true));
      let typed = 0;
      let slowest = 0;
      while (!done) {
        const start = performance.now();
        editor.replaceSelection('x');
        typed++;
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
        slowest = Math.max(slowest, performance.now() - start);
      }
      return { ...(await outcome), typed, slowest, arrived: editor.getValue().length };
    }, await attack('loop-frame'));
    expect(seen.stopped).toBe(true);
    expect(seen.arrived).toBe(seen.typed);
    expect(seen.typed).toBeGreaterThan(20);
    expect(seen.slowest).toBeLessThan(200);
  });

  it('stops a memory leak without an effect on another figure', async () => {
    const seen = await browser.executeObsidian(async ({ app }, code) => {
      const { Figure, size, pid, alive } = (window as unknown as TestWindow).figures;
      const other = new Figure(app.workspace.containerEl, 'export function frame({ ctx }) { ctx.fillRect(0, 0, 9, 9); }');
      const leak = new Figure(app.workspace.containerEl, code);
      await Promise.all([other.ready, leak.ready]);
      const pids = [pid(other), pid(leak)];
      (await leak.draw({ ...size, params: {} })).bitmap.close();
      let frames = 0;
      let slowest = 0;
      const begin = performance.now();
      while (!leak.stopped && performance.now() - begin < 20_000) {
        const start = performance.now();
        (await other.draw({ ...size, params: {} })).bitmap.close();
        frames++;
        slowest = Math.max(slowest, performance.now() - start);
      }
      const ms = performance.now() - begin;
      for (let i = 0; i < 10; i++) (await other.draw({ ...size, params: {} })).bitmap.close();
      const result = {
        reason: leak.stopped?.message,
        otherStopped: other.stopped !== undefined,
        separate: pids[0] !== pids[1],
        leakAlive: alive(pids[1]!),
        otherAlive: alive(pids[0]!),
        frames,
        slowest,
        ms,
      };
      other.dispose();
      return result;
    }, await attack('memory-leak'));
    expect(seen).toMatchObject({ otherStopped: false, separate: true, leakAlive: false, otherAlive: true });
    expect(seen.reason).toMatch(/1 GB of memory/);
    expect(seen.frames).toBeGreaterThan(10);
  });

  it('refuses forged messages and survives changed built-ins', async () => {
    const forge = await attack('forge');
    const count = Number((await run(forge, { n: 999 })).reason!.replace('Error: count: ', ''));
    for (let n = 0; n < count; n++) {
      const outcome = await run(forge, { n });
      expect(outcome).toMatchObject({ loaded: true, reason: expect.any(String) });
      // Nothing answers after a message that is no object, or one whose text cannot be read.
      expect([n, outcome.stopped]).toEqual([n, [1, 13].includes(n)]);
      expect(outcome.reason!.length).toBeLessThanOrEqual(500);
      expect(outcome.line).toBeFalsy();
      expect(outcome.stall).toBeLessThan(200);
    }
    const outcome = await run(await attack('pollute'));
    expect(outcome.loaded).toBe(true);
    expect(outcome.reason).toMatch(endOf('pollute'));
    expect(await browser.executeObsidian(() => 'polluted' in {})).toBe(false);
    expect((await run('export function frame() { throw new Error("fine"); }')).reason).toBe('Error: fine');
  });
});

interface Seen {
  caption: string;
  error: string;
  prompt: boolean;
  /** The color of the picture at 25 % of its width and 10 % of its height, or null for an empty picture. */
  color: string | null;
  playing: boolean;
  time: number;
}
type PageWindow = Window & {
  figureElements: () => HTMLElement[];
  captionOf(figure: HTMLElement): string;
  seen: () => Record<string, Seen>;
  stall: number;
  meter: number;
};

/** Opens a note in the only tab. */
async function open(path: string, mode: 'editor' | 'reading' = 'editor'): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, path, mode) => {
      const state = { mode: mode === 'reading' ? 'preview' : 'source', source: false };
      await app.workspace.getLeaf(false).openFile(app.vault.getFileByPath(path)!, { active: true, state });
    },
    path,
    mode,
  );
}

/** Creates a paper note and opens it. */
async function openNew(path: string, body: string, mode?: 'editor' | 'reading'): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, path, text) => {
      await app.vault.create(path, text);
      for (let i = 0; i < 50 && !app.metadataCache.getCache(path)?.frontmatter; i++) await sleep(20);
    },
    path,
    `---\npaper: article\n---\n\n${body}`,
  );
  await open(path, mode);
}

/** The figures on the screen, by the start of their caption without the number. */
const seen = (): Promise<Record<string, Seen>> => browser.execute(() => (window as unknown as PageWindow).seen());

async function waitFor(what: string, check: (figures: Record<string, Seen>) => boolean, timeout = 8000): Promise<void> {
  let last: unknown;
  try {
    await browser.waitUntil(async () => check((last = await seen())), { timeout, interval: 50 });
  } catch {
    throw new Error(`Not reached: ${what}. The figures are ${JSON.stringify(last, null, 1)}`);
  }
}

/** Scrolls a figure into view, and waits until the editor has drawn it. */
async function show(name: string): Promise<void> {
  await browser.waitUntil(() =>
    browser.executeObsidian(({ app, obsidian }, name) => {
      const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const line = view.getViewData().split('\n').findIndex((text) => text.includes(`caption: ${name}`));
      const position = { line, ch: 0 };
      if (view.getMode() === 'preview') view.previewMode.applyScroll(line);
      else view.editor.scrollIntoView({ from: position, to: position }, true);
      return (window as unknown as PageWindow)
        .figureElements()
        .some((figure) => (window as unknown as PageWindow).captionOf(figure).includes(name));
    }, name),
  );
}

/** An element of the visible figure whose caption contains the name. */
async function part(name: string, selector: string) {
  return browser.$(
    await browser.execute(
      (name, selector) =>
        (window as unknown as PageWindow)
          .figureElements()
          .find((figure) => (window as unknown as PageWindow).captionOf(figure).includes(name))!
          .querySelector<HTMLElement>(selector)!,
      name,
      selector,
    ),
  );
}

/** The dialog that shows the code. */
const dialog = (selector = '') => browser.$(`.draftar-run ${selector}`);

/** Presses Run in the note, which opens the dialog. */
async function askToRun(name: string): Promise<void> {
  await waitFor(`the question of ${name}`, (figures) =>
    Object.values(figures).some(({ caption, prompt }) => prompt && caption.includes(name)),
  );
  // Obsidian can draw a part of the note again just after it opened, and then the click misses.
  await browser.waitUntil(async () => {
    await (await part(name, '.draftar-figure-prompt button')).click().catch(() => {});
    return dialog().isExisting();
  });
}

async function pressRun(name: string): Promise<void> {
  await askToRun(name);
  await dialog('.mod-cta').waitForEnabled();
  await dialog('.mod-cta').click();
}

/** The longest time in ms that the window did not react during the action and shortly after it. */
async function stallOf(action: () => Promise<unknown>): Promise<number> {
  await browser.execute(() => {
    const page = window as unknown as PageWindow;
    let last = performance.now();
    page.stall = 0;
    page.meter = window.setInterval(() => {
      const now = performance.now();
      page.stall = Math.max(page.stall, now - last);
      last = now;
    }, 5);
  });
  await action();
  await browser.pause(500);
  return browser.execute(() => {
    const page = window as unknown as PageWindow;
    window.clearInterval(page.meter);
    return page.stall;
  });
}

function live(caption: string, code: string, settings = ''): string {
  return `\`\`\`live\ncaption: ${caption}\nheight: 100\n${settings}---\n${code}\n\`\`\`\n`;
}

/** Installs the helper that reads the figures from the page. */
async function installReader(): Promise<void> {
  await browser.execute(() => {
    const page = window as unknown as PageWindow;
    // Reading view adds soft hyphens to captions.
    page.captionOf = (figure) => figure.querySelector('figcaption')!.textContent.replaceAll('\u00AD', '');
    page.figureElements = () =>
      [...activeDocument.querySelectorAll<HTMLElement>('.draftar-figure figure')].filter((figure) => figure.isShown());
    page.seen = () =>
      Object.fromEntries(
        page
          .figureElements()
          .map((figure) => {
            const canvas = figure.querySelector('canvas')!;
            const { width, height } = canvas;
            const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
            const at = 4 * (Math.floor(height / 10) * width + Math.floor(width / 4));
            const caption = page.captionOf(figure);
            return [
              caption.replace(/^Figure \d+\. /, '').replace(/\.$/, ''),
              {
                caption,
                // WebDriver cannot send half of a character pair.
                error: figure.querySelector('.draftar-figure-error')!.textContent.toWellFormed(),
                prompt: figure.querySelector<HTMLElement>('.draftar-figure-prompt')!.isShown(),
                color: data.some((value) => value > 0) ? [...data.slice(at, at + 4)].join() : null,
                playing: figure.querySelector('[aria-label="Pause"]') !== null,
                time: Number(figure.querySelector<HTMLInputElement>('[aria-label="Time"]')?.value ?? NaN),
              },
            ];
          }),
      );
  });
}

describe('live blocks', () => {
  before(installReader);

  it('run every scene of the format in the editor and in Reading view', async () => {
    const examples = readExamples().filter(({ result }) => /: scene,/.test(result));
    expect(examples.length).toBeGreaterThan(4);
    for (const { line, files } of examples) {
      const path = `format-${line}.md`;
      const [[, note], ...others] = [...files] as [[string, string], ...[string, string][]];
      for (const [name, text] of others) {
        await browser.executeObsidian(
          async ({ app }, name, text) => {
            const folder = name.split('/').slice(0, -1).join('/');
            if (folder && !app.vault.getFolderByPath(folder)) await app.vault.createFolder(folder);
            await app.vault.create(name, text);
          },
          name,
          text,
        );
      }
      await openNew(path, note);
      await waitFor(`the question of line ${line}`, (figures) => Object.values(figures)[0]?.prompt === true);
      expect(Object.values(await seen())[0]).toMatchObject({ color: null, error: '' });
      await pressRun('Figure 1.');
      const isAtRest = /^duration: 0$/m.test(note);
      const isDrawn = (figures: Record<string, Seen>) => {
        const [figure] = Object.values(figures);
        return figure !== undefined && figure.color !== null && figure.error === '' && (isAtRest || (figure.playing && figure.time > 0));
      };
      await waitFor(`the picture of line ${line} in the editor`, isDrawn);
      await open(path, 'reading');
      await waitFor(`the picture of line ${line} in Reading view`, isDrawn);
    }
  });

  it('show a canvas, an SVG string, a file, and a figure in a callout', async () => {
    for (const mode of ['editor', 'reading'] as const) {
      await open('figures.md', mode);
      for (const [name, color] of [
        ['A canvas with the value', '200,0,0,255'],
        ['An SVG string', null],
        ['Code from a file', null],
        ['Inside a callout', null],
      ] as const) {
        await show(name);
        if (mode === 'editor') await pressRun(name);
        await waitFor(`${name} in ${mode}`, (figures) =>
          Object.entries(figures).some(([key, figure]) => key.startsWith(name) && figure.color !== null && !figure.error),
        );
        const figure = Object.entries(await seen()).find(([key]) => key.startsWith(name))![1];
        if (color) expect(figure.color).toBe(color);
        expect(figure.caption).toMatch(/^Figure [1-4]\. /);
      }
    }
  });

  it('name the line of every error in the note', async () => {
    const note = (await readFile('test/vault/figures.md', 'utf8')).split(/\r?\n/);
    const lineOf = (text: string) => note.findIndex((line) => line.includes(text)) + 1;
    const errors: [name: string, start: string, runs: boolean][] = [
      ['A syntax error', `Line ${lineOf('9, 9;')}: SyntaxError: Unexpected token`, true],
      ['A runtime error', `Line ${lineOf('missing.value()')}: TypeError: `, true],
      ['A wrong setting', `Line ${lineOf('height: tall')}: "height" must be a number`, false],
      ['Not: YAML', `Line ${lineOf('Not: YAML')}: Nested mappings are not allowed`, false],
      ['A path out of the vault', '"src" must be the path of a file inside this vault.', false],
      ['A path to a web site', '"src" must be the path of a file inside this vault.', false],
      ['No such file', 'The vault has no file "figures/none.js".', false],
    ];
    for (const mode of ['editor', 'reading'] as const) {
      await open('figures.md', mode);
      for (const [name, start, runs] of errors) {
        await show(name);
        if (runs && mode === 'editor') await pressRun(name);
        await waitFor(`${start} in ${mode}`, (figures) =>
          Object.entries(figures).some(([key, figure]) => key.startsWith(name) && figure.error.startsWith(start)),
        );
        if (name === 'A syntax error') {
          await press(name, '[aria-label="Play"]', ' ');
          await browser.pause(200);
          expect((await seen())[name]!.error).toContain(start);
        }
      }
    }
  });

  it('keep the last good picture and the right line after an edit', async () => {
    const good = `export function frame({ ctx, w, h }) {\n  ctx.fillStyle = 'rgb(0, 0, 200)';\n  ctx.fillRect(0, 0, w, h);\n}`;
    await openNew('errors.md', `Text.\n\n${live('Breaks later', good)}\n^fig-breaks\n`);
    await pressRun('Breaks later');
    await waitFor('a picture', (figures) => figures['Breaks later']?.color === '0,0,200,255');
    const type = async (line: number, ...keys: string[]) => {
      await browser.executeObsidian(({ app, obsidian }, line) => {
        const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        editor.focus();
        editor.setCursor({ line, ch: editor.getLine(line).length });
      }, line);
      await browser.keys(keys);
      await leave();
    };
    await type(11, 'Enter', ...'null.x;');
    await waitFor('the error', (figures) => figures['Breaks later']?.error.startsWith('Line 13: TypeError') === true);
    expect((await seen())['Breaks later']!.color).toBe('0,0,200,255');
    await type(4, 'Enter', ...'More text.', 'Enter');
    await waitFor('the moved line', (figures) => figures['Breaks later']?.error.startsWith('Line 15: ') === true);
  });

  it('get single marks for their code, and the text around them gets pairs', async () => {
    await openNew('marks.md', `${live('Marks', '// one\n// two')}\nText.\n`);
    const typed = async (after: string, keys: string) => {
      await select(after);
      await browser.keys([...keys]);
      await leave();
    };
    await typed('// one', '\n(x - 3 * t); a_b * _c');
    await typed('// two', '\n`w: ${w[0]}`');
    await typed('Text.', ' *a');
    expect(await noteText()).toContain('// one\n(x - 3 * t); a_b * _c\n// two\n`w: ${w[0]}`\n```\n\nText. *a*\n');
    await select('3 * t', true);
    await browser.keys('*');
    await leave();
    expect(await noteText()).toContain('(x - *); a_b');
  });

  it('leave a note that is not a paper alone', async () => {
    const figures = await browser.executeObsidian(async ({ app }, body) => {
      await app.workspace.getLeaf(false).openFile(await app.vault.create('plain.md', body), {
        state: { mode: 'preview' },
      });
      await sleep(300);
      const pre = activeDocument.querySelector('.workspace-leaf.mod-active .markdown-preview-view pre.language-live')!;
      return [pre.textContent, document.querySelectorAll('.draftar-figure').length];
    }, live('Not a paper', 'export function frame() {}'));
    expect(figures).toEqual(['caption: Not a paper\nheight: 100\n---\nexport function frame() {}', 0]);
  });
});

/** Fills the picture with one color, so a test can see which code runs. */
const fill = (color: string) =>
  `export function frame({ ctx, w, h }) {\n  ctx.fillStyle = '${color}';\n  ctx.fillRect(0, 0, w, h);\n}`;
const RED = '255,0,0,255';
const BLUE = '0,0,255,255';
const LIME = '0,255,0,255';

/** Puts the cursor behind the text, or selects the text. */
async function select(text: string, whole = false): Promise<void> {
  await browser.executeObsidian(
    ({ app, obsidian }, text, whole) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const start = editor.getValue().indexOf(text);
      const end = editor.offsetToPos(start + text.length);
      editor.focus();
      editor.setSelection(whole ? editor.offsetToPos(start) : end, end);
    },
    text,
    whole,
  );
}

/** Does what a paste or a drop at the selection does, without a change of the author's clipboard. */
const paste = (text: string, isDrop = false) =>
  browser.executeObsidian(
    ({ app, obsidian }, text, isDrop) => {
      const { cm } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor as unknown as { cm: EditorView };
      const data = new DataTransfer();
      data.setData('text/plain', text);
      const options = { bubbles: true, cancelable: true };
      if (!isDrop) {
        cm.contentDOM.dispatchEvent(new ClipboardEvent('paste', { ...options, clipboardData: data }));
        return;
      }
      const { from, to } = cm.state.selection.main;
      cm.dispatch({ changes: { from, to } });
      const { left, top, bottom } = cm.coordsAtPos(from)!;
      cm.contentDOM.dispatchEvent(new DragEvent('drop', { ...options, dataTransfer: data, clientX: left, clientY: (top + bottom) / 2 }));
    },
    text,
    isDrop,
  );

/** Leaves the code, so that Obsidian draws the figure again. */
const leave = () =>
  browser.executeObsidian(({ app, obsidian }) => {
    app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor(0, 0);
  });

/** Types new text over the old text, as the author does. */
async function retype(old: string, text: string): Promise<void> {
  await select(old, true);
  await browser.keys(['Backspace', ...text]);
  await leave();
}

/** Changes a file as another program does. */
async function writeOutside(path: string, from: string, to: string): Promise<void> {
  await browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.save());
  const file = `${obsidianPage.getVaultPath()}/${path}`;
  const text = await readFile(file, 'utf8');
  expect(text).toContain(from);
  await writeFile(file, text.replace(from, to));
}

/** Repeats the command until the note contains the text. */
async function undoOrRedo(name: 'undo' | 'redo', text: string): Promise<void> {
  await browser.waitUntil(() =>
    browser.executeObsidian(
      ({ app, obsidian }, name, text) => {
        const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        editor[name]();
        return editor.getValue().includes(text);
      },
      name,
      text,
    ),
  );
}

const processes = () => browser.execute(() => document.querySelectorAll('webview').length);

const isAsking = (name: string) => (figures: Record<string, Seen>) => figures[name]?.prompt === true;
const isRunning = (name: string, color: string) => (figures: Record<string, Seen>) =>
  figures[name]?.color === color && !figures[name].prompt && figures[name].error === '';

describe('trust', () => {
  before(installReader);

  it('comes before any code runs, and lasts after the note was closed', async () => {
    await openNew('trust.md', `Text.\n\n${live('Trusted', fill('red'))}\n^fig-t\n`);
    await waitFor('the question', isAsking('Trusted'));
    await browser.pause(300);
    expect([await processes(), (await seen())['Trusted']!.color]).toEqual([0, null]);
    await pressRun('Trusted');
    await waitFor('the picture', isRunning('Trusted', RED));
    await open('normal.md');
    await open('trust.md');
    await waitFor('the picture without a question', isRunning('Trusted', RED));
  });

  it('stays while the author types, also with Enter, undo and redo', async () => {
    await select("'red'");
    await browser.keys(['Backspace', 'Backspace', 'Backspace', 'Backspace']);
    await browser.keys(['b', 'l', 'u', 'e', "'"]);
    await browser.keys('Enter');
    await leave();
    await waitFor('the edited figure', isRunning('Trusted', BLUE));
    await undoOrRedo('undo', "'red'");
    await leave();
    await waitFor('the figure after undo', isRunning('Trusted', RED));
    await undoOrRedo('redo', "'blue'\n");
    await leave();
    await waitFor('the figure after redo', isRunning('Trusted', BLUE));
  });

  it('ends when another program changes the code, also when that change comes back through redo', async () => {
    await writeOutside('trust.md', 'blue', 'lime');
    await waitFor('the question', isAsking('Trusted'));
    expect(await processes()).toBe(0);
    await undoOrRedo('undo', 'blue');
    await waitFor('the trusted code', isRunning('Trusted', BLUE));
    await undoOrRedo('redo', 'lime');
    await waitFor('the question again', isAsking('Trusted'));
    // An edit of code that is not trusted does not make it trusted.
    await select('lime');
    await browser.keys(['Backspace', 'e']);
    await leave();
    await waitFor('the question after an edit', isAsking('Trusted'));
    await pressRun('Trusted');
    await waitFor('the picture', isRunning('Trusted', LIME));
  });

  it('stays when only a setting changes from outside', async () => {
    await writeOutside('trust.md', 'caption: Trusted', 'caption: Renamed');
    await waitFor('the new caption', isRunning('Renamed', LIME));
  });

  it('follows a renamed note, and does not spread to a copy', async () => {
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getFileByPath('trust.md')!;
      await app.vault.copy(file, 'copy.md');
      await app.fileManager.renameFile(file, 'moved.md');
    });
    await open('normal.md');
    await open('moved.md');
    await waitFor('the picture in the renamed note', isRunning('Renamed', LIME));
    await open('copy.md');
    await waitFor('the question in the copy', isAsking('Renamed'));
  });

  it('does not pass to another figure that replaces a trusted one', async () => {
    const block = live('First', fill('red'));
    await openNew('replace.md', `Text.\n\n${block}\nEnd.\n`);
    await pressRun('First');
    await waitFor('the picture', isRunning('First', RED));
    await select(block, true);
    await paste(live('Second', fill('lime')));
    await leave();
    await waitFor('the question', isAsking('Second'));
  });

  it('ends when the author pastes or drops code, also when it comes back through redo', async () => {
    await openNew('paste.md', `Text.\n\n${live('Pasted', fill('red'))}\n^fig-p\n`);
    await pressRun('Pasted');
    await waitFor('the picture', isRunning('Pasted', RED));
    await retype("'red'", "'blue'");
    await waitFor('the edited figure', isRunning('Pasted', BLUE));
    // Text beside the figure changes nothing, and undo of the typing still works after it.
    await select('Text.');
    await paste(' More text.');
    await undoOrRedo('undo', "'red'");
    await leave();
    await waitFor('the figure after undo', isRunning('Pasted', RED));
    await undoOrRedo('redo', 'More text.');
    await leave();
    await waitFor('the figure after redo', isRunning('Pasted', BLUE));

    await select("'blue'", true);
    await paste("'lime'");
    // Typed at once, so that it is one step with the paste in the history.
    await browser.keys(' ');
    await leave();
    await waitFor('the question', isAsking('Pasted'));
    await undoOrRedo('undo', "'blue'");
    await leave();
    await waitFor('the trusted code', isRunning('Pasted', BLUE));
    await undoOrRedo('redo', "'lime'");
    await leave();
    await waitFor('the question again', isAsking('Pasted'));
    await pressRun('Pasted');
    await waitFor('the picture', isRunning('Pasted', LIME));
    await retype("'lime'", "'red'");
    await waitFor('the edited figure', isRunning('Pasted', RED));
    await undoOrRedo('undo', "'lime'");
    await leave();
    await waitFor('the figure after undo', isRunning('Pasted', LIME));

    await select("'lime'", true);
    await paste("'blue' ", true);
    await leave();
    await waitFor('the question after a drop', isAsking('Pasted'));
  });

  it('covers the content of a source file', async () => {
    await browser.executeObsidian(async ({ app }, code) => {
      await app.vault.create('figures/own.js', code);
    }, fill('red'));
    await openNew('source.md', '```live\ncaption: Own file\nheight: 100\nsrc: figures/own.js\n```\n');
    await pressRun('Own file');
    await waitFor('the picture', isRunning('Own file', RED));
    await writeOutside('figures/own.js', 'red', 'blue');
    await waitFor('the question', isAsking('Own file'));
    await pressRun('Own file');
    await waitFor('the new picture', isRunning('Own file', BLUE));
  });

  it('stays while the author uses a command without a name in a pop-out window', async () => {
    await openNew('popout.md', `Text.\n\n${live('Popped', fill('red'))}\n^fig-p\n`);
    await pressRun('Popped');
    await waitFor('the picture', isRunning('Popped', RED));
    const result = await browser.executeObsidian(async ({ app, obsidian }) => {
      interface TestedWindow {
        id: number;
        focus(): void;
        webContents: { sendInputEvent(event: { type: string; keyCode: string; modifiers: string[] }): void };
      }
      const { remote } = (
        window as unknown as {
          electron: { remote: { BrowserWindow: { getAllWindows(): TestedWindow[] }; getCurrentWindow(): TestedWindow } };
        }
      ).electron;
      const known = remote.BrowserWindow.getAllWindows().map(({ id }) => id);
      const leaf = app.workspace.openPopoutLeaf();
      await leaf.openFile(app.vault.getFileByPath('popout.md')!, { active: true, state: { mode: 'source', source: false } });
      const { editor, containerEl } = leaf.view as InstanceType<typeof obsidian.MarkdownView>;
      const shown = (selector: string) => containerEl.findAll(`.draftar-figure ${selector}`).find((el) => el.isShown());
      for (let i = 0; i < 100 && !shown('canvas'); i++) await sleep(50);
      const opened = remote.BrowserWindow.getAllWindows().find(({ id }) => !known.includes(id))!;
      opened.focus();
      app.workspace.setActiveLeaf(leaf, { focus: true });
      const line = editor.getValue().split('\n').findIndex((text) => text.includes("'red'"));
      editor.setCursor(line, 0);
      await sleep(300);
      for (const type of ['keyDown', 'keyUp']) opened.webContents.sendInputEvent({ type, keyCode: '/', modifiers: ['control'] });
      await sleep(300);
      const text = editor.getLine(line);
      editor.setCursor(0, 0);
      for (let i = 0; i < 60 && !shown('.draftar-figure-error')?.textContent && !shown('.draftar-figure-prompt'); i++) await sleep(50);
      const answer = {
        text,
        asks: shown('.draftar-figure-prompt') !== undefined,
        // WebDriver reserves the name `error` for its own failures.
        reason: shown('.draftar-figure-error')?.textContent,
      };
      leaf.detach();
      return answer;
    });
    expect(result).toMatchObject({ text: expect.stringMatching(/^%%/), asks: false });
    expect(result.reason).toContain('SyntaxError');
  });
});

describe('data files', () => {
  before(installReader);

  /** Shows what the figure received as its error message. */
  const report = `export function frame({ data }) {
  throw new Error(JSON.stringify(data, (_, value) => (ArrayBuffer.isView(value) ? [...value] : value)));
}`;
  const list = (...paths: string[]) => `data:\n${paths.map((path) => `  - ${path}\n`).join('')}`;
  const says = (name: string, text: string) => (figures: Record<string, Seen>) => figures[name]?.error.endsWith(text) === true;
  before(() =>
    browser.executeObsidian(async ({ app: { vault } }) => {
      await vault.createFolder('numbers');
      await vault.create('numbers/points.csv', 'x,y\n1,2\n3,4\n');
      await vault.create('numbers/shape.json', '{"color": "red"}');
      await vault.create('numbers/notes.txt', 'plain');
      await vault.createBinary('numbers/bytes.bin', new Uint8Array([0, 7]).buffer);
      await vault.create('numbers/secret.txt', 'secret');
    }),
  );

  it('reach the figure by name, and the dialog names them', async () => {
    const names = ['points.csv', 'shape.json', 'notes.txt', 'bytes.bin'];
    await openNew('data.md', live('Data', report, list(...names.map((name) => `numbers/${name}`))));
    await askToRun('Data');
    expect(await dialog('ul').getText()).toBe(names.map((name) => `numbers/${name}`).join('\n'));
    expect(await processes()).toBe(0);
    await dialog('.mod-cta').waitForEnabled();
    await dialog('.mod-cta').waitForEnabled();
    await dialog('.mod-cta').click();
    const data = { 'points.csv': [{ x: 1, y: 2 }, { x: 3, y: 4 }], 'shape.json': { color: 'red' }, 'notes.txt': 'plain', 'bytes.bin': [0, 7] };
    await waitFor('the data', says('Data', `Error: ${JSON.stringify(data)}`));
  });

  it('redraw the figure when they change, without a new question', async () => {
    const code = fill('red').replace("'red'", "data['shape.json'].color").replace('{ ctx,', '{ data, ctx,');
    await openNew('shape.md', `Text.\n\n${live('Shape', code, list('numbers/shape.json'))}\n^fig-d\n`);
    await pressRun('Shape');
    await waitFor('the picture', isRunning('Shape', RED));
    await writeOutside('numbers/shape.json', 'red', 'blue');
    await waitFor('the new picture', isRunning('Shape', BLUE));
    await writeOutside('numbers/shape.json', '{', '{{');
    await waitFor('the error', (figures) => figures['Shape']?.error.startsWith('SyntaxError: shape.json: ') === true);
    await writeOutside('numbers/shape.json', '{{', '{');
    await waitFor('the picture again', isRunning('Shape', BLUE));
  });

  it('need a new answer when the list grows, also when the author adds one', async () => {
    await retype("'shape.json'", "\"shape.json\"");
    await waitFor('the figure after an edit of its code', isRunning('Shape', BLUE));
    await writeOutside('shape.md', '  - numbers/shape.json\n', '  - numbers/shape.json\n  - numbers/secret.txt\n');
    await waitFor('the question', isAsking('Shape'));
    expect(await processes()).toBe(0);
    await undoOrRedo('undo', 'shape.json\n---');
    await waitFor('the figure without the new file', isRunning('Shape', BLUE));
    await retype('numbers/shape.json', 'numbers/shape.json, numbers/secret.txt]');
    await retype('data:\n  - ', 'data: [');
    await waitFor('the question again', isAsking('Shape'));
  });

  it('are refused outside the vault, over the size limit, and when two have one name', async () => {
    await browser.executeObsidian(async ({ app: { vault } }) => {
      await vault.createBinary('numbers/large.bin', new ArrayBuffer(10 * 2 ** 20 + 1));
      await vault.create('points.csv', 'x\n');
      const readBinary = vault.readBinary.bind(vault);
      const reads: string[] = [];
      (window as unknown as { reads: string[] }).reads = reads;
      vault.readBinary = (file) => {
        reads.push(file.path);
        return readBinary(file);
      };
    });
    const cases: [name: string, files: string[], error: string][] = [
      ['Outside', ['../points.csv'], '"data" must be the path of a file inside this vault.'],
      ['Address', ['file:///C:/Windows/win.ini'], '"data" must be the path of a file inside this vault.'],
      ['Missing', ['numbers/none.csv'], 'The vault has no file "numbers/none.csv".'],
      ['Large', ['numbers/large.bin'], 'The data files of a figure can have at most 10 MB together.'],
      ['Twice', ['numbers/points.csv', 'points.csv'], 'Two data files have the same name.'],
    ];
    try {
      const blocks = cases.map(([name, files]) => live(name, report, list(...files)).replace('height: 100', 'height: 20'));
      await openNew('refused.md', blocks.join('\n'), 'reading');
      for (const [name, , error] of cases) {
        await show(name);
        await waitFor(error, (figures) => figures[name]?.error === error && !figures[name].prompt);
      }
      const reads = await browser.execute(() => (window as unknown as { reads: string[] }).reads);
      expect(reads.filter((path) => !path.endsWith('.md'))).toEqual([]);
    } finally {
      await browser.executeObsidian(({ app }) => {
        delete (app.vault as Partial<typeof app.vault>).readBinary;
      });
    }
  });

  it('arrive without a long stall, up to the size limit', async () => {
    const code = `export function frame({ data, ctx, w, h }) {
  ctx.fillStyle = data['rows.csv'].length === 400000 ? 'blue' : 'red';
  ctx.fillRect(0, 0, w, h);
}`;
    await browser.executeObsidian(({ app }) => app.vault.create('numbers/rows.csv', `x,y\n${'12345678901,2.34567890\n'.repeat(400_000)}`).then(() => {}));
    await openNew('rows.md', live('Rows', code, list('numbers/rows.csv')));
    const stall = await stallOf(async () => {
      await pressRun('Rows');
      await waitFor('the picture', isRunning('Rows', BLUE), 15_000);
    });
    console.log(`Stall for a data file of 9 MB: ${stall.toFixed(0)} ms`);
    expect(stall).toBeLessThan(500);
  });
});

/** What a note from another person can do before and after its reader presses Run. */
describe('notes from other people', () => {
  before(installReader);

  /** The number of figures in the page, also of those that are not shown. */
  const count = () => browser.execute(() => document.querySelectorAll('.draftar-figure figure').length);

  it('cannot hang Obsidian with a caption that embeds its own note', async () => {
    for (const mode of ['editor', 'reading'] as const) {
      const path = `evil-${mode}.md`;
      await openNew(path, live(`"![[evil-${mode}]]"`, fill('red')), mode);
      await browser.waitUntil(async () => (await count()) > 0);
      await browser.pause(1000);
      const figures = await count();
      expect(figures).toBeLessThan(20);
      await browser.pause(500);
      expect(await count()).toBe(figures);
    }
  });

  it('cannot stall Obsidian with thousands of parameters', async () => {
    const params = Array.from({ length: 3000 }, (_, i) => `  p${i}: { min: 0, max: 1, value: 0 }\n`).join('');
    const stall = await stallOf(() => openNew('params.md', live('Many', CLOCK, `params:\n${params}`)));
    await waitFor('the error', (figures) =>
      Object.values(figures).some(({ error }) => error === 'Line 8: "params" can have at most 50 parameters.'),
    );
    expect(stall).toBeLessThan(1000);
  });

  it('cannot stall Obsidian with a few names for a very long value', async () => {
    const values = `params:\n  a: &a ${'x'.repeat(8_000_000)}\n  b: [${Array(48).fill('*a').join(', ')}]\n`;
    const stall = await stallOf(async () => {
      await openNew('names.md', live('Many names', 'export function render() {}', `type: widget\n${values}`), 'reading');
      await waitFor('the limit', (figures) => Object.values(figures).some(({ error }) => error.includes('at most 1 MB of text')), 20_000);
    });
    console.log(`Many names stopped the window for ${Math.round(stall)} ms.`);
    expect(stall).toBeLessThan(1500);
  });

  it('cannot stall Obsidian with a long row of fence marks', async () => {
    const stall = await stallOf(async () => {
      await openNew('ticks.md', `${live('Ticks', fill('red'))}\n${'`'.repeat(60_000)}a live figure\n`);
      await waitFor('the question', isAsking('Ticks'));
    });
    expect(stall).toBeLessThan(1000);
  });

  it('cannot pass off a change by another plugin as an edit of the author', async () => {
    await openNew('shared.md', `Text.\n\n${live('Shared', fill('red'))}\n^fig-s\n`);
    await pressRun('Shared');
    await waitFor('the picture', isRunning('Shared', RED));
    await select("'red'");
    await browser.executeObsidian(({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const { cm } = editor as unknown as { cm: EditorView };
      const at = cm.state.selection.main.head;
      cm.dispatch({ changes: { from: at - 4, to: at - 1, insert: 'blue' } });
    });
    await leave();
    await waitFor('the question', isAsking('Shared'));
    expect(await processes()).toBe(0);
  });

  for (const [i, pause] of ['the plugin was off', 'the note was closed'].entries()) {
    it(`cannot bring back code from outside through redo after ${pause}`, () => returnThroughRedo(`history-${i}.md`, i === 0));
  }
  async function returnThroughRedo(path: string, reload: boolean): Promise<void> {
    await openNew(path, `Text.\n\n${live('History', fill('red'))}\n^fig-h\n`);
    await pressRun('History');
    await waitFor('the picture', isRunning('History', RED));
    await writeOutside(path, 'red', 'blue');
    await waitFor('the question', isAsking('History'));
    if (reload) {
      await obsidianPage.disablePlugin('draftar');
      await obsidianPage.enablePlugin('draftar');
    } else {
      await open('normal.md');
      await open(path);
    }
    await undoOrRedo('undo', "'red'");
    await waitFor('the trusted code', isRunning('History', RED));
    await undoOrRedo('redo', "'blue'");
    await waitFor('the question again', isAsking('History'));
  }

  it('cannot hide the code that Run allows', async () => {
    const code = `${fill('red')}\n// <b>not HTML</b>`;
    const cover = '<div class="cover" style="position:fixed;inset:0;z-index:9999;pointer-events:none;background:white">Click here</div>';
    await openNew('cover.md', `${cover}\n\n${live('Covered', code)}`, 'reading');
    await browser.executeObsidian(({ app }) => {
      const { plugins } = (app as unknown as { plugins: { plugins: Record<string, DraftarPlugin> } }).plugins;
      const page = window as unknown as { trusted: string[] };
      page.trusted = [];
      plugins['draftar']!.figures.trust.on('trusted', (path) => page.trusted.push(path));
    });
    await askToRun('Covered');
    expect(await dialog('pre').getText()).toBe(code);
    await browser.pause(300);
    expect(await processes()).toBe(0);
    // Nothing of the note lies over the dialog.
    const top = await browser.execute(() => {
      const cover = activeDocument.querySelector<HTMLElement>('.cover')!;
      cover.setCssStyles({ pointerEvents: 'auto' });
      const { left, right, top, bottom } = activeDocument.querySelector('.draftar-run pre')!.getBoundingClientRect();
      return activeDocument.elementFromPoint((left + right) / 2, (top + bottom) / 2)!.tagName;
    });
    expect(top).toBe('PRE');
    await dialog('button:not(.mod-cta)').click();
    await waitFor('the question', isAsking('Covered'));
    expect(await processes()).toBe(0);
    await browser.execute(() => activeDocument.querySelector('.cover')!.remove());
    await pressRun('Covered');
    await waitFor('the picture', isRunning('Covered', RED));
    expect(await browser.execute(() => (window as unknown as { trusted: string[] }).trusted)).toEqual(['cover.md']);
  });

  it('cannot use a second click or a key for the question', async () => {
    await openNew('double.md', live('Double', fill('red')), 'reading');
    await waitFor('the question', isAsking('Double'));
    const place = await browser.execute(async () => {
      const { figureElements } = window as unknown as PageWindow;
      const button = figureElements()[0]!.querySelector<HTMLElement>('.draftar-figure-prompt button')!;
      const press = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      press(button);
      const run = activeDocument.querySelector<HTMLButtonElement>('.draftar-run .mod-cta')!;
      const { left, top, width, height } = run.getBoundingClientRect();
      return { x: Math.round(left + width / 2), y: Math.round(top + height / 2), focus: activeDocument.activeElement === run };
    });
    expect(place.focus).toBe(false);
    await browser.action('pointer').move({ x: place.x, y: place.y }).down().up().perform();
    expect(await dialog('.mod-cta').isEnabled()).toBe(false);
    expect(await dialog().isExisting()).toBe(true);
    await browser.keys('Enter');
    await browser.pause(300);
    expect(await dialog().isExisting()).toBe(true);
    await dialog('button:not(.mod-cta)').click();
    expect((await seen())['Double']).toMatchObject({ prompt: true, color: null });
    expect(await processes()).toBe(0);
  });

  it('gives the reader time to see very long code before it can run', async () => {
    await openNew('long.md', live('Long', `${fill('red')}${'\n//'.repeat(100_000)}`));
    const wait = await browser.executeObsidian(async () => {
      const button = [...activeDocument.querySelectorAll('.draftar-figure button')].find((el) => el.textContent === 'Run');
      (button as HTMLElement).click();
      const run = activeDocument.querySelector<HTMLButtonElement>('.draftar-run .mod-cta')!;
      const enabled = new Promise<number>((resolve) => {
        new MutationObserver(() => resolve(performance.now())).observe(run, { attributes: true, attributeFilter: ['disabled'] });
      });
      // A message that the first frame posts comes after its paint.
      const painted = await new Promise<number>((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => resolve(performance.now());
        window.requestAnimationFrame(() => port2.postMessage(null));
      });
      return (await enabled) - painted;
    });
    console.log(`The button of very long code became active ${Math.round(wait)} ms after the first paint.`);
    expect(wait).toBeGreaterThan(450);
    await dialog('button:not(.mod-cta)').click();
  });

  it('cannot change a source file behind the question', async () => {
    await browser.executeObsidian(async ({ app }, code) => {
      await app.vault.create('figures/swap.js', code);
    }, fill('red'));
    await openNew('swap.md', '```live\ncaption: Swapped\nheight: 100\nsrc: figures/swap.js\n```\n');
    await askToRun('Swapped');
    await writeOutside('figures/swap.js', 'red', 'blue');
    // The plugin has seen the change when Obsidian has.
    await browser.waitUntil(() =>
      browser.executeObsidian(async ({ app }) => (await app.vault.cachedRead(app.vault.getFileByPath('figures/swap.js')!)).includes('blue')),
    );
    expect(await dialog('pre').getText()).toBe(fill('red'));
    await dialog('.mod-cta').waitForEnabled();
    await dialog('.mod-cta').click();
    await browser.pause(300);
    expect((await seen())['Swapped']).toMatchObject({ prompt: true, color: null });
    expect(await processes()).toBe(0);
  });

  it('cannot make Obsidian read or parse very large code', async () => {
    await browser.executeObsidian(async ({ app }) => {
      await app.vault.create('figures/large.js', `//${'x'.repeat(2 ** 20)}`);
      const reads: string[] = [];
      const { vault } = app;
      const cachedRead = vault.cachedRead.bind(vault);
      vault.cachedRead = (file) => {
        reads.push(file.path);
        return cachedRead(file);
      };
      (window as unknown as { reads: string[] }).reads = reads;
    });
    try {
      const block = '```live\ncaption: Large file\nheight: 100\nsrc: figures/large.js\n```\n';
      await openNew('large.md', `${block}\n${live('Large block', `//${'x'.repeat(2 ** 20)}`)}`, 'reading');
      const isRefused = (figures: Record<string, Seen>, name: string) =>
        figures[name]?.error === 'The code of a figure can have at most 1 MB.' && !figures[name].prompt;
      await waitFor('the refusal of the file', (figures) => isRefused(figures, 'Large file'));
      await waitFor('the refusal of the block', (figures) => isRefused(figures, 'Large block'));
      expect(await browser.execute(() => (window as unknown as { reads: string[] }).reads)).not.toContain('figures/large.js');
    } finally {
      await browser.executeObsidian(({ app }) => {
        delete (app.vault as Partial<typeof app.vault>).cachedRead;
      });
    }
  });

  it('cannot fill the memory with several very large figures', async () => {
    const size = { width: 3000, height: 6500, deviceScaleFactor: 4, mobile: false };
    const names = ['Tall 1', 'Tall 2', 'Tall 3'];
    const blocks = names.map((name) => live(name, fill('red'), 'duration: 0\n').replace('height: 100', 'height: 2000'));
    await browser.sendCommand('Emulation.setDeviceMetricsOverride', size);
    try {
      await openNew('tall.md', blocks.join('\n'), 'reading');
      const pixels = () =>
        browser.execute(() =>
          (window as unknown as PageWindow).figureElements().map((figure) => {
            const { width, height } = figure.querySelector('canvas')!;
            return width * height;
          }),
        );
      await waitFor('the questions', (figures) => names.every((name) => figures[name]?.prompt));
      expect(Math.max(...(await pixels()))).toBeLessThan(100_000);
      await pressRun('Tall 1');
      await waitFor('the pictures', (figures) => names.every((name) => figures[name]?.color === RED), 20_000);
      expect(Math.max(...(await pixels()))).toBeLessThanOrEqual(16_100_000);
    } finally {
      await browser.sendCommand('Emulation.clearDeviceMetricsOverride', {});
    }
  });

  it('cannot keep the computer busy while the window is minimized', async () => {
    await openNew('busy.md', live('Busy', CLOCK));
    await pressRun('Busy');
    await waitFor('motion', (figures) => figures['Busy']?.playing === true);
    const inWindow = (action: 'minimize' | 'restore') =>
      browser.executeObsidian((_, action) => {
        const { remote } = (window as unknown as { electron: { remote: { getCurrentWindow(): Record<string, () => void> } } }).electron;
        remote.getCurrentWindow()[action]!();
      }, action);
    // A page that is always focused also never becomes hidden.
    const keepFocus = (enabled: boolean) => browser.sendCommand('Emulation.setFocusEmulationEnabled', { enabled });
    await keepFocus(false);
    await inWindow('minimize');
    try {
      await browser.waitUntil(() => browser.execute(() => document.hidden));
      await browser.waitUntil(async () => (await processes()) === 0, { timeout: 15_000 });
    } finally {
      await inWindow('restore');
      await keepFocus(true);
    }
    const { time } = (await seen())['Busy']!;
    await waitFor('motion again', (figures) => figures['Busy']!.playing && figures['Busy']!.time > time + 0.1);
  });
});

/** The red part of the color is 20 times the time, and the green part is 20 times the parameter. */
const CLOCK = `export function frame({ ctx, w, h, t, p }) {
  ctx.fillStyle = \`rgb(\${Math.round(t * 20)}, \${Math.round((p.a ?? 0) * 20)}, 0)\`;
  ctx.fillRect(0, 0, w, h);
}`;
const PARAM = 'params:\n  a: { min: 0, max: 10, value: 5 }\n';

const press = async (name: string, selector: string, ...keys: string[]) => {
  const target = await part(name, selector);
  await browser.execute((element) => (element).focus(), target);
  await browser.keys(keys);
};
const isAt = (name: string, time: number, param = 5, blue = 0) => (figures: Record<string, Seen>) =>
  figures[name]?.color === `${Math.round(time * 20)},${Math.round(param * 20)},${blue},255` &&
  !figures[name].playing &&
  Math.abs(figures[name].time - time) < 0.001;

describe('clock', () => {
  before(installReader);

  it('has controls that work by keyboard', async () => {
    await openNew('clock.md', `Text.\n\n${live('Clock', CLOCK, PARAM)}\n^fig-c\n\n${'More text.\n\n'.repeat(150)}`);
    await pressRun('Clock');
    await waitFor('motion', (figures) => figures['Clock']!.playing && figures['Clock']!.time > 0.2);
    await press('Clock', '[aria-label="Pause"]', ' ');
    await waitFor('a pause', (figures) => !figures['Clock']!.playing);
    const { time } = (await seen())['Clock']!;
    await browser.pause(300);
    expect((await seen())['Clock']!.time).toBe(time);

    await press('Clock', '[aria-label="Time"]', 'Home', 'ArrowRight', 'ArrowRight', 'ArrowRight');
    await waitFor('the third step', isAt('Clock', 0.3));
    await press('Clock', '.draftar-figure-param input', 'End', 'ArrowLeft');
    await waitFor('the parameter', isAt('Clock', 0.3, 9.9));

    await press('Clock', '[aria-label="Loop"]', ' ');
    await press('Clock', '[aria-label="Speed"]', 'End');
    await press('Clock', '[aria-label="Time"]', 'End', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft');
    const start = Date.now();
    await press('Clock', '[aria-label="Play"]', ' ');
    await waitFor('the end', isAt('Clock', 10, 9.9));
    expect(Date.now() - start).toBeLessThan(1500);
    await press('Clock', '[aria-label="Time"]', 'Home', 'ArrowRight', 'ArrowRight');
    await waitFor('the second step', isAt('Clock', 0.2, 9.9));
  });

  it('stays at the end after uneven frames', async () => {
    const ends = await browser.execute(async () => {
      const part = <T extends HTMLElement>(label: string) =>
        (window as unknown as PageWindow).figureElements()[0]!.querySelector<T>(`[aria-label="${label}"]`)!;
      const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
      // One long interval, then short ones, as after a pause of the window. The frames come slowly,
      // so that the figure always has its next pictures ready.
      const request = window.requestAnimationFrame.bind(window);
      let [now, count] = [performance.now(), 0];
      window.requestAnimationFrame = (callback) =>
        window.setTimeout(() => callback((now += count++ % 4 === 0 ? 100 : 1)), 60);
      const ends: number[] = [];
      for (let round = 0; round < 5; round++) {
        const time = part<HTMLInputElement>('Time');
        time.value = '9.5';
        time.dispatchEvent(new Event('input', { bubbles: true }));
        await wait(100);
        part('Play').click();
        await wait(900);
        ends.push(Number(part<HTMLInputElement>('Time').value));
      }
      window.requestAnimationFrame = request;
      return ends;
    });
    expect(ends).toEqual(Array.from({ length: 5 }, () => 10));
    // The next test continues at the second step.
    await press('Clock', '[aria-label="Time"]', 'Home', 'ArrowRight', 'ArrowRight');
    await waitFor('the second step', isAt('Clock', 0.2, 9.9));
  });

  it('keeps time and parameters after scrolling, edits nearby, and edits of the code', async () => {
    const run = (action: 'away' | 'above') =>
      browser.executeObsidian(({ app, obsidian }, action) => {
        const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
        const last = { line: editor.lastLine(), ch: 0 };
        if (action === 'away') editor.scrollIntoView({ from: last, to: last }, true);
        if (action === 'above') editor.replaceRange('New text.\n\n', { line: 4, ch: 0 });
      }, action);
    await run('away');
    await waitFor('an empty screen', (figures) => figures['Clock'] === undefined);
    await show('Clock');
    await waitFor('the same state after scrolling', isAt('Clock', 0.2, 9.9));
    await run('above');
    await browser.pause(400);
    await waitFor('the same state after an edit above', isAt('Clock', 0.2, 9.9));
    await retype('}, 0)', '}, 9)');
    await waitFor('the new code in the same state', isAt('Clock', 0.2, 9.9, 9));
    await open('clock.md', 'reading');
    await waitFor('the same state in Reading view', isAt('Clock', 0.2, 9.9, 9));
  });

  it('runs four figures and shows the still of a fifth one', async () => {
    const names = ['One', 'Two', 'Three', 'Four', 'Five'];
    const blocks = names.map((name) => live(name, CLOCK, 'still: 3\n').replace('height: 100', 'height: 20'));
    await openNew('five.md', blocks.join('\n'));
    // The five programs are equal, so one answer is enough for all of them.
    await pressRun('One');
    await show('Three'); // Then all five are on the screen.
    const moving = (figures: Record<string, Seen>) => names.filter((name) => figures[name]?.playing).join();
    await waitFor('four moving figures and a still', (figures) =>
      moving(figures) === 'One,Two,Three,Four' && isAt('Five', 3, 0)(figures),
    );
    await browser.waitUntil(async () => (await processes()) === 4);
    // The figure that the reader starts goes first.
    await press('Five', '[aria-label="Play"]', ' ');
    await waitFor('the fifth figure', (figures) => moving(figures) === 'One,Two,Three,Five');
    expect(await processes()).toBeLessThanOrEqual(4);
    expect(isAt('Four', (await seen())['Four']!.time, 0)(await seen())).toBe(true);
    await press('Two', '[aria-label="Pause"]', ' ');
    await waitFor('the fourth figure again', (figures) => moving(figures).includes('Four'), 25_000);
  });

  it('draws every figure at rest while others move, also when there are more than four', async () => {
    const names = Array.from({ length: 8 }, (_, i) => `Rest ${i}`);
    const blocks = names.map((name, i) =>
      [live(`Moving ${i}`, CLOCK), live(name, CLOCK, 'still: 3\nduration: 0\n')]
        .slice(i < 3 ? 0 : 1)
        .join('\n')
        .replaceAll('height: 100', 'height: 20'),
    );
    // A figure off the screen does not draw, so all of them must fit.
    const size = { width: 1000, height: 2000, deviceScaleFactor: 1, mobile: false };
    await browser.sendCommand('Emulation.setDeviceMetricsOverride', size);
    try {
      await openNew('rest.md', blocks.join('\n'), 'reading');
      await pressRun('Rest 0');
      await waitFor('eight pictures', (figures) => names.every((name) => figures[name]?.color === '60,0,0,255'));
    } finally {
      await browser.sendCommand('Emulation.clearDeviceMetricsOverride', {});
    }
  });

  it('moves in a pop-out window, and ends with the plugin', async () => {
    await open('normal.md');
    const moves = await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.openPopoutLeaf();
      await leaf.openFile(app.vault.getFileByPath('clock.md')!, { state: { mode: 'preview' } });
      const figure = () => leaf.view.containerEl.findAll('.draftar-figure figure').find((el) => el.isShown());
      for (let i = 0; i < 100 && !figure()?.querySelector('[aria-label="Play"]'); i++) await sleep(50);
      const result = [leaf.view.containerEl.win !== window];
      figure()!.querySelector<HTMLElement>('[aria-label="Play"]')!.click();
      const time = () => Number(figure()!.querySelector<HTMLInputElement>('[aria-label="Time"]')!.value);
      const start = time();
      for (let i = 0; i < 100 && time() <= start + 0.2; i++) await sleep(50);
      result.push(time() > start + 0.2);
      return result;
    });
    expect(moves).toEqual([true, true]);
    expect(await processes()).toBeGreaterThan(0);
    await obsidianPage.disablePlugin('draftar');
    expect(await processes()).toBe(0);
    await obsidianPage.enablePlugin('draftar');
    await browser.executeObsidian(({ app }) => {
      for (const leaf of app.workspace.getLeavesOfType('markdown')) if (leaf.view.containerEl.win !== window) leaf.detach();
    });
  });

  it('stops figures off screen, and ends their processes after a while', async () => {
    await open('clock.md');
    await show('Clock');
    await waitFor('motion', (figures) => figures['Clock']?.playing === true);
    await browser.waitUntil(async () => {
      await browser.executeObsidian(({ app, obsidian }) => {
        app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.scrollTo(null, 1e6);
      });
      return (await seen())['Clock'] === undefined;
    });
    await browser.waitUntil(async () => (await processes()) === 0, { timeout: 15_000 });
    await show('Clock');
    await waitFor('motion again', (figures) => figures['Clock']!.playing && figures['Clock']!.color !== null);
  });

  it('starts at the still when the reader prefers less motion', async () => {
    const prefer = (value: string) =>
      browser.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
    await prefer('reduce');
    try {
      await openNew('calm.md', live('Calm', CLOCK, 'still: 4\n'));
      await pressRun('Calm');
      await waitFor('the still', isAt('Calm', 4, 0));
    } finally {
      await prefer('');
    }
  });
});

/** The text of the open note, as the editor has it. */
const noteText = () =>
  browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.getValue());

const useAsStill = async (name: string) => (await part(name, '.draftar-figure-still')).click();

/** Renders a still through the plugin and draws it on a canvas. */
const still = (path: string, name: string, width: number, scale: number) =>
  browser.executeObsidian(
    async ({ app }, path, name, width, scale) => {
      const { plugins } = app as unknown as { plugins: { plugins: Record<string, DraftarPlugin> } };
      const text = await app.vault.read(app.vault.getFileByPath(path)!);
      const source = [...text.matchAll(/^```live\n([^]*?)\n```$/gm)].find((match) => match[1]!.includes(name))![1]!;
      const start = performance.now();
      const result = await plugins.plugins['draftar']!.figures.renderStill({ path, source }, { width, scale });
      const ms = performance.now() - start;
      const image = new Image(width * scale, result.height * scale);
      image.src = result.url;
      await image.decode();
      // The same pixels as the canvas in the note, so the two can be compared.
      const live = [...activeDocument.querySelectorAll<HTMLCanvasElement>('.draftar-figure canvas')].find((canvas) => canvas.isShown());
      const canvas = createEl('canvas', { attr: { width: live?.width ?? width, height: live?.height ?? result.height } });
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const drawn = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const shown = live?.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      const difference = shown ? drawn.reduce((sum, value, i) => sum + Math.abs(value - shown[i]!), 0) / drawn.length : null;
      return {
        url: result.url,
        type: result.url.slice(5, result.url.search(/[;,]/)),
        notice: result.notice ?? null,
        size: [result.width, result.height, image.naturalWidth, image.naturalHeight],
        filled: drawn.some((value) => value > 0),
        difference,
        ms,
      };
    },
    path,
    name,
    width,
    scale,
  );

describe('stills', () => {
  before(installReader);

  it('change only the time and the values, as one undo step', async () => {
    const styles: [name: string, before: string, after: string][] = [
      ['Flow', PARAM, 'params:\n  a: { min: 0, max: 10, value: 10 }\nstill: 0.2\n'],
      [
        'Lines',
        'still:   7 # seconds\nparams:\n  a:\n    min: 0\n    value: 5   # keep 5\n    max: 10\n  b: { value: 5, min: 0, max: 10 }\n',
        'still:   0.2 # seconds\nparams:\n  a:\n    min: 0\n    value: 10   # keep 5\n    max: 10\n  b: { value: 5, min: 0, max: 10 }\n',
      ],
      [
        'One line',
        'params: { b: { min: 0, max: 10, value: 5 }, "a": { "min": 0, "value": 5, "max": 10 } }\n',
        'params: { b: { min: 0, max: 10, value: 5 }, "a": { "min": 0, "value": 10, "max": 10 } }\nstill: 0.2\n',
      ],
    ];
    for (const [i, [name, before, after]] of styles.entries()) {
      for (const mode of ['editor', 'reading'] as const) {
        const block = live(name, CLOCK, before);
        // A callout puts a mark before each line of the block.
        const quote = (text: string) => (i === 0 ? text : `> [!note] Note\n${text.trimEnd().replace(/^/gm, '> ')}\n`);
        const path = `still-${i}-${mode}.md`;
        await openNew(path, `Text.\n\n${quote(block)}\nThe end.\n`, mode);
        const original = await noteText();
        await pressRun(name);
        // The parameter `a` has the slider in the row that names it.
        await waitFor('motion', (figures) => figures[name]?.playing === true);
        await press(name, '[aria-label="Time"]', 'Home', 'ArrowRight', 'ArrowRight');
        const row = name === 'One line' ? 2 : 1;
        await press(name, `.draftar-figure-param:nth-of-type(${row}) input`, 'End');
        await waitFor('the chosen picture', (figures) => figures[name]?.color === '4,200,0,255');
        if (mode === 'reading') {
          // The hidden editor of Reading view does not see this change, and the button must not undo it.
          await writeOutside(path, 'The end.', 'The new end.');
          await browser.waitUntil(() =>
            browser.executeObsidian(({ app, obsidian }) =>
              app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.getViewData().includes('new end'),
            ),
          );
        }
        await waitFor('the figure', (figures) => figures[name]?.color === '4,200,0,255');
        await useAsStill(name);
        const expected = (mode === 'reading' ? original.replace('The end.', 'The new end.') : original).split(quote(block));
        await browser.waitUntil(async () => (await noteText()) !== original);
        expect(await noteText()).toBe(expected.join(quote(live(name, CLOCK, after))));
        await browser.pause(300);
        await waitFor('the same picture without a question', (figures) =>
          figures[name]?.color === '4,200,0,255' && !figures[name].prompt && !figures[name].playing,
        );
        if (mode === 'reading') {
          const saved = () => readFile(`${obsidianPage.getVaultPath()}/${path}`, 'utf8');
          await browser.waitUntil(async () => (await saved()).includes('0.2'));
          expect(await saved()).toBe(await noteText());
          await open(path);
        }
        await browser.executeObsidian(({ app, obsidian }) => {
          app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.undo();
        });
        expect(await noteText()).toBe(expected.join(quote(block)));
      }
    }
  });

  it('match the live picture at three times the resolution', async () => {
    const code = `export function frame({ ctx, w, h, t, p }) {
  ctx.fillStyle = 'rgb(180, 40, 40)';
  ctx.beginPath(); ctx.arc(w * t / 10, h / 2, 4 * p.a, 0, 7); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgb(40, 40, 180)';
  ctx.beginPath(); for (let x = 0; x < w; x++) ctx.lineTo(x, h / 2 + 30 * Math.sin(x / 20 + t)); ctx.stroke();
}`;
    await openNew('match.md', live('Match', code, PARAM));
    await pressRun('Match');
    await waitFor('motion', (figures) => figures['Match']!.playing);
    await press('Match', '[aria-label="Time"]', 'Home', ...Array<string>(33).fill('ArrowRight'));
    await useAsStill('Match');
    await browser.executeObsidian(({ app, obsidian }) => app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.save());
    await waitFor('the still', (figures) => figures['Match']?.color !== null && figures['Match']?.time === 3.3);
    await browser.pause(300);
    const width = await browser.execute(
      () => (window as unknown as PageWindow).figureElements()[0]!.querySelector('canvas')!.clientWidth,
    );
    const first = await still('match.md', 'Match', width, 3);
    expect(first).toMatchObject({ type: 'image/png', notice: null, size: [width, 100, width * 3, 300], filled: true });
    expect(first.difference).toBeLessThan(1);
    const second = await still('match.md', 'Match', width, 3);
    console.log(`Still: ${first.ms.toFixed(0)} ms, from the cache ${second.ms.toFixed(1)} ms, difference ${first.difference!.toFixed(2)}`);
    expect(second.ms).toBeLessThan(first.ms / 5);
  });

  it('keep plain SVG as lines, and are a notice when the figure cannot be shown', async () => {
    const svg = (content: string) => `export const frame = ({ w, h }) => \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \${w} \${h}">${content}</svg>\`;`;
    const rect = '<rect width="50" height="50" fill="red"/>';
    const names = {
      Plain: svg(rect),
      Moving: svg('<rect width="50" height="50" fill="red"><animate attributeName="x" to="9" dur="1s"/></rect>'),
      Entity: `export const frame = () => '<!DOCTYPE svg [<!ENTITY e "x">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90">${rect}</svg>';`,
      Throws: 'export function frame() { throw new Error("no <b>picture</b> & more"); }',
      Loops: 'export function frame() { while (true); }',
      Untrusted: 'export function frame({ ctx }) { ctx.fillRect(0, 0, 9, 9); }',
    };
    const path = 'kinds.md';
    await openNew(path, Object.entries(names).map(([name, code]) => live(name, code)).join('\n'), 'reading');
    for (const name of Object.keys(names).slice(0, -1)) {
      await show(name);
      await pressRun(name);
    }
    const kinds: Record<string, [string, string | null]> = {};
    for (const name of Object.keys(names)) {
      const { type, notice, filled } = await still(path, name, 400, 3);
      expect(filled).toBe(true);
      kinds[name] = [type, notice];
    }
    expect(kinds).toEqual({
      Plain: ['image/svg+xml', null],
      Moving: ['image/png', null],
      Entity: ['image/png', null],
      Throws: ['image/svg+xml', 'Error: no <b>picture</b> & more'],
      Loops: ['image/svg+xml', expect.stringContaining('did not answer')],
      Untrusted: ['image/svg+xml', expect.stringContaining('Press Run')],
    });
  });
});

describe('stills of hostile figures', () => {
  before(installReader);

  it('are a notice for any text, and take no time for any SVG', async () => {
    const half = '"\\uD800 \\u0001 \\uFFFF": 1\n';
    const svg = (content: string) => `export const frame = () => ${content} + '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><style/></svg>';`;
    const names = {
      Setting: live('Setting', fill('red'), half),
      Thrown: live('Thrown', "export function frame() { throw new Error('\\uD800 \\u0001'); }"),
      Spaces: live('Spaces', svg("' '.repeat(190_000)")),
    };
    await openNew('hostile.md', Object.values(names).join('\n'), 'reading');
    for (const name of ['Thrown', 'Spaces']) {
      await show(name);
      await pressRun(name);
    }
    expect((await still('hostile.md', 'Setting', 400, 1)).notice).toContain('There is no setting named');
    expect((await still('hostile.md', 'Thrown', 400, 1)).notice).toContain('Error:');
    let spaces: Awaited<ReturnType<typeof still>>;
    const stall = await stallOf(async () => (spaces = await still('hostile.md', 'Spaces', 400, 1)));
    expect(spaces!).toMatchObject({ type: 'image/png', notice: null });
    console.log(`Stall for a still with a long row of spaces: ${stall.toFixed(0)} ms`);
    expect(stall).toBeLessThan(300);
  });
});

describe('starters', () => {
  before(installReader);

  /** Runs the command and picks a starter by its name. */
  async function insert(name: string): Promise<void> {
    await browser.executeObsidian(({ app }) => {
      const { commands } = app as unknown as { commands: { executeCommandById(id: string): boolean } };
      commands.executeCommandById('draftar:insert-live-figure');
    });
    await browser.$('.prompt-input').waitForExist();
    await browser.keys(name);
    await browser.keys('Enter');
  }
  const starters: [name: string, caption: string, old: string, changed: string][] = [
    ['Damped wave', 'A damped wave. Its height', 'Math.sin(2 * x - 4 * t)', 'Math.cos(5 * x)'],
    ['Function plot', 'The function', 'Math.sin(p.a * x) / x', 'x * x / 20'],
    ['Vector field', 'A vector field', 'Math.cos(y + t), Math.sin(x + t)', 'x, -y'],
    ['Random walk', 'Random walks', '(kit.random() < 0.5 ? -1 : 1)', '(kit.random() - 0.4)'],
  ];

  for (const [name, caption, old, changed] of starters) {
    it(`${name} runs without an edit, has a still, and follows its marked line`, async () => {
      const path = `${name}.md`;
      await openNew(path, 'Text.\n\nMore text.\n');
      await select('Text');
      await insert(name);
      const find = (figures: Record<string, Seen>) =>
        Object.entries(figures).find(([key]) => key.startsWith(caption))?.[1];
      const isDrawn = (figures: Record<string, Seen>) => {
        const figure = find(figures);
        return figure !== undefined && !figure.prompt && figure.error === '' && figure.color !== null;
      };
      await waitFor('a picture', isDrawn);
      const text = await noteText();
      expect(find(await seen())!.caption).toMatch(/^Figure 1\. /);
      // The caption is also on paper.
      expect(/^caption: (.*)$/m.exec(text)![1]).not.toMatch(/drag|slide|click|press|button/i);

      expect(text).toMatch(/^---\npaper: article\n---\n\nText\.\n\n```live\n[^]*\n```\n\n\^fig-[a-z]+\n\nMore text\.\n$/);
      const [mark, line] = text.slice(text.indexOf('// Change this line')).split('\n');
      expect(mark).toBeTruthy();
      expect(line).toContain(old);
      const picture = async () => {
        await browser.executeObsidian(({ app, obsidian }) =>
          app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.save(),
        );
        const result = await still(path, 'caption', 600, 2);
        expect(result).toMatchObject({ type: 'image/png', notice: null, filled: true });
        return result.url;
      };
      const before = await picture();
      await retype(old, changed);
      await waitFor('the changed picture', isDrawn);
      expect(await picture()).not.toBe(before);
    });
  }

  it('get an ID that the note does not use, and stay out of notes that are not papers', async () => {
    await insert('Random walk');
    await insert('Random walk');
    await browser.waitUntil(async () => (await noteText()).includes('^fig-walk-3'));
    expect((await noteText()).match(/^\^fig-.*$/gm)!.sort()).toEqual(['^fig-walk', '^fig-walk-2', '^fig-walk-3']);
    await open('normal.md');
    const isOffered = await browser.executeObsidian(({ app }) => {
      const { commands } = app as unknown as { commands: { executeCommandById(id: string): boolean } };
      commands.executeCommandById('draftar:insert-live-figure');
      return document.querySelector('.prompt-input') !== null;
    });
    expect(isOffered).toBe(false);
  });
});

describe('the end of the window', () => {
  /** How often the main process looks at the processor in one second. Each report of the watchdog does it once. */
  const reports = () =>
    browser.executeObsidian(async () => {
      const { remote } = window.require('electron') as typeof import('electron');
      const count = remote.require('node:vm').runInThisContext(`(os) => {
        if (!os.cpus.calls) {
          const { cpus } = os;
          const calls = { count: 0 };
          os.cpus = () => (calls.count++, cpus());
          os.cpus.calls = calls;
        }
        return os.cpus.calls.count;
      }`) as (os: unknown) => number;
      const before = count(remote.require('node:os'));
      await sleep(1000);
      return count(remote.require('node:os')) - before;
    });

  it('ends the watchdog in the main process', async () => {
    const startFigure = async () => {
      await browser.executeObsidian(async ({ plugins }) => {
        const program = { code: 'export function frame() {}', data: [], isWidget: false };
        await (plugins['draftar'] as DraftarPlugin).figures.start('normal.md', program, {}).ready;
      });
      expect(await reports()).toBeGreaterThan(3);
    };
    await startFigure();
    await browser.execute(() => {
      (window as unknown as { isOld: boolean }).isOld = true;
      window.location.reload();
    });
    // The helper of the test driver can load after the first leaf shows.
    const isNew = () =>
      !(window as unknown as { isOld?: boolean }).isOld && 'wdioObsidianService' in window && document.querySelector('.workspace-leaf') !== null;
    await browser.waitUntil(() => browser.execute(isNew).catch(() => false));
    expect(await reports()).toBe(0);

    // ChromeDriver does not survive a real crash, so only the event comes.
    await startFigure();
    await browser.execute(() => {
      const { remote } = window.require('electron') as typeof import('electron');
      const crash = remote.require('node:vm').runInThisContext(`(contents) => {
        contents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      }`) as (contents: unknown) => void;
      crash(remote.getCurrentWebContents());
    });
    expect(await reports()).toBe(0);
  });
});
