import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import type DraftarPlugin from '../../src/main';

/** Each frame has its own picture: a color, a bar that shows the time, and a circle at the value of p. */
const SCENE = `export function frame({ ctx, w, h, t, p }) {
  ctx.fillStyle = \`rgb(\${Math.round(t * 200) % 256}, 90, 160)\`;
  ctx.fillRect(0, 0, w / 2, h);
  ctx.fillStyle = '#222';
  ctx.fillRect(0, h * 0.8, (w * t) / 2, h * 0.2);
  ctx.beginPath();
  ctx.arc(w * p.x, h / 2, 12, 0, 7);
  ctx.fill();
}`;
/** Its picture is a string, its state depends on every earlier step, and each frame takes 40 ms. */
const SLOW = `export const dt = 1 / 60;
export const init = () => ({ x: 0 });
export function step({ state }) { state.x += 1; }
export function frame({ w, h, state }) {
  const end = performance.now() + 40;
  while (performance.now() < end);
  return \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \${w} \${h}"><rect width="\${state.x * 8}" height="\${h}" fill="#4060a0"/></svg>\`;
}`;

let folder: string;

/** Answers the dialog of the system with this path, or cancels it. */
const answerDialog = (file: string | null) =>
  browser.executeObsidian((_, file) => {
    const { remote } = window.require('electron') as typeof import('electron');
    const { dialog } = remote;
    dialog.showSaveDialog = () => Promise.resolve(file === null ? { canceled: true } : { canceled: false, filePath: file });
    // Electron makes the object again when nothing holds it.
    Object.assign(window, { heldDialog: dialog });
  }, file);

async function openNew(name: string, code: string, settings: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app, plugins }, name, code, settings) => {
      const { trust } = (plugins['draftar'] as DraftarPlugin).figures;
      await trust.load();
      trust.add(name, { code, data: [], isWidget: false });
      const block = `\`\`\`live\ncaption: A film\nheight: 90\n${settings}---\n${code}\n\`\`\``;
      const file = await app.vault.create(name, `---\npaper: article\n---\n\n${block}\n`);
      for (let i = 0; i < 50 && !app.metadataCache.getCache(name)?.frontmatter; i++) await sleep(20);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
    },
    name,
    code,
    settings,
  );
  await browser.waitUntil(() => browser.execute(() => document.querySelector('.draftar-figure [aria-label="Pause"]') !== null));
}

async function choose(item: string): Promise<void> {
  await browser.$('.draftar-figure [aria-label="Export"]').click();
  await browser.$('.menu').$(`.menu-item-title=${item}`).click();
}

const notices = () => browser.execute(() => [...document.querySelectorAll('.notice')].map((el) => el.textContent));

interface Film {
  size: [width: number, height: number];
  /** Start of each frame in ms. */
  times: number[];
  duration: number;
  /** For each frame, the mean and the largest difference from the figure's own picture, from 0 to 255. */
  mean: number[];
  largest: number[];
  /** The frame that a player shows after a jump, compared in the same way. */
  jump?: number;
}

/** Decodes a film, and compares each frame with the picture that the figure draws for its time. */
async function decode(file: string, name: string, code: string, params: object, fps: number, scale: number): Promise<Film> {
  return browser.executeObsidian(
    async ({ plugins }, file, name, code, params, fps, scale) => {
      const { readFileSync } = window.require('node:fs') as typeof import('node:fs');
      const bytes = new Uint8Array(readFileSync(file));
      const width = document.querySelector('.draftar-figure-picture')!.clientWidth;
      const { figures } = plugins['draftar'] as DraftarPlugin;
      const figure = figures.start(name, { code, data: [], isWidget: false });
      await figure.ready;

      const canvas = createEl('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const pixels = (picture: CanvasImageSource, w: number, h: number) => {
        canvas.width = w;
        canvas.height = h;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(picture, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h).data;
      };
      const film = { size: [0, 0] as [number, number], times: [] as number[], duration: 0, mean: [] as number[], largest: [] as number[] };
      const compare = async (picture: CanvasImageSource, w: number, h: number, t: number): Promise<[number, number]> => {
        const seen = pixels(picture, w, h);
        const { bitmap } = await figure.draw({ t, params: params as Record<string, unknown>, width, height: 90, pixelRatio: scale });
        const wanted = pixels(bitmap, w, h);
        bitmap.close();
        let sum = 0;
        let largest = 0;
        for (let i = 0; i < seen.length; i++) {
          const difference = Math.abs(seen[i]! - wanted[i]!);
          sum += difference;
          largest = Math.max(largest, difference);
        }
        return [sum / seen.length, largest];
      };

      let jump: number | undefined;
      if (file.endsWith('.gif')) {
        const decoder = new ImageDecoder({ data: bytes, type: 'image/gif' });
        await decoder.tracks.ready;
        await decoder.completed;
        for (let i = 0; i < decoder.tracks.selectedTrack!.frameCount; i++) {
          const { image } = await decoder.decode({ frameIndex: i });
          film.size = [image.displayWidth, image.displayHeight];
          film.times.push(image.timestamp / 1000);
          film.duration += image.duration! / 1000;
          const [mean, largest] = await compare(image, ...film.size, i / fps);
          film.mean.push(mean);
          film.largest.push(largest);
          image.close();
        }
      } else {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
        const video = createEl('video', { attr: { src: url, muted: true } });
        await new Promise((resolve, reject) => {
          video.addEventListener('loadeddata', resolve);
          video.addEventListener('error', () => reject(new Error(video.error!.message)));
        });
        film.size = [video.videoWidth, video.videoHeight];
        film.duration = video.duration * 1000;
        const last = Math.round(video.duration * fps) - 1;
        const jumped = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
        video.currentTime = (last - 0.5) / fps;
        await jumped;
        [jump] = await compare(video, ...film.size, (last - 1) / fps);

        // The blocks of the file, with the unit of time that the file names.
        const chunks: { time: number; type: 'key' | 'delta'; data: Uint8Array }[] = [];
        let unit = 0;
        let cluster = 0;
        const walk = (from: number, to: number) => {
          for (let at = from; at < to; ) {
            const idLength = Math.clz32(bytes[at]!) - 23;
            const id = [...bytes.slice(at, at + idLength)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
            at += idLength;
            const sizeLength = Math.clz32(bytes[at]!) - 23;
            let size = bytes[at]! & (0xff >> sizeLength);
            for (let i = 1; i < sizeLength; i++) size = size * 256 + bytes[at + i]!;
            at += sizeLength;
            const content = bytes.subarray(at, at + size);
            const number = () => content.reduce((sum, byte) => sum * 256 + byte, 0);
            if (['18538067', '1549a966', '1f43b675'].includes(id)) walk(at, at + size);
            else if (id === '2ad7b1') unit = number() / 1e6;
            else if (id === 'e7') cluster = number();
            else if (id === 'a3') {
              const time = (cluster + new DataView(bytes.buffer, at + 1, 2).getInt16(0)) * unit;
              chunks.push({ time, type: content[3]! & 0x80 ? 'key' : 'delta', data: content.slice(4) });
            }
            at += size;
          }
        };
        walk(0, bytes.length);
        const frames: VideoFrame[] = [];
        const errors: string[] = [];
        const decoder = new VideoDecoder({ output: (frame) => frames.push(frame), error: (error) => errors.push(error.message) });
        decoder.configure({ codec: 'vp09.00.62.08' });
        let i = 0;
        const check = async () => {
          for (const frame of frames.splice(0)) {
            const [mean, largest] = await compare(frame, ...film.size, i++ / fps);
            film.mean.push(mean);
            film.largest.push(largest);
            frame.close();
          }
        };
        for (const { time, type, data } of chunks) {
          film.times.push(time);
          decoder.decode(new EncodedVideoChunk({ type, timestamp: Math.round(time * 1000), data }));
          if (decoder.decodeQueueSize > 4) await new Promise((resolve) => decoder.addEventListener('dequeue', resolve, { once: true }));
          await check();
        }
        await decoder.flush();
        await check();
        if (errors.length > 0) throw new Error(errors.join());
        URL.revokeObjectURL(url);
      }
      figure.dispose();
      return { ...film, jump };
    },
    file,
    name,
    code,
    params,
    fps,
    scale,
  );
}

/** Waits for the end of an export. Returns its time and the longest time that the window did not react, in ms. */
const exported = async (file: string) => {
  const start = Date.now();
  await browser.execute(() => {
    const page = window as unknown as { stall: number; meter: number };
    let last = performance.now();
    page.stall = 0;
    page.meter = window.setInterval(() => {
      page.stall = Math.max(page.stall, performance.now() - last);
      last = performance.now();
    }, 5);
  });
  await browser.waitUntil(async () => (await notices()).some((text) => text.includes(file)), {
    timeout: 50_000,
    timeoutMsg: 'The export did not end.',
  });
  const ms = Date.now() - start;
  const stall = await browser.execute(() => {
    const page = window as unknown as { stall: number; meter: number };
    window.clearInterval(page.meter);
    return Math.round(page.stall);
  });
  await browser.executeObsidian(() => document.querySelectorAll<HTMLElement>('.notice').forEach((el) => el.click()));
  return { ms, stall };
};

/** Temporary folders of an export. */
const leftovers = async () => (await readdir(tmpdir())).filter((name) => name.startsWith('draftar-film-'));

describe('film export', () => {
  let old: string[];
  before(async () => {
    old = await leftovers();
    folder = await mkdtemp(path.join(tmpdir(), 'film-'));
    await obsidianPage.openFile('normal.md');
  });
  after(() => rm(folder, { recursive: true, force: true }));

  it('writes one loop as a video at 60 frames per second, with the values of the sliders', async () => {
    await openNew('film.md', SCENE, 'duration: 2.5\nparams:\n  x: { min: 0, max: 1, value: 0.2 }\n');
    await browser.execute(() => {
      const slider = [...document.querySelectorAll<HTMLInputElement>('.draftar-figure-param input')].at(-1)!;
      slider.valueAsNumber = 0.7;
      slider.dispatchEvent(new Event('input'));
    });
    const file = path.join(folder, 'film.webm');
    await writeFile(file, 'an older file');
    await answerDialog(file);
    await choose('Export as video');
    const cost = await exported(file);
    expect(cost.stall).toBeLessThan(200);
    const width = await browser.execute(() => document.querySelector('.draftar-figure-picture')!.clientWidth);
    const film = await decode(file, 'film.md', SCENE, { x: 0.7 }, 60, 2);
    console.log(`video: ${JSON.stringify(cost)}, size ${film.size.join()}, mean ${Math.max(...film.mean).toFixed(2)}, largest ${Math.max(...film.largest)}, jump ${film.jump}, bytes ${(await readFile(file)).length}`);
    expect(film.size).toEqual([width * 2, 180]);
    expect(film.mean).toHaveLength(150);
    expect(film.duration).toBeCloseTo(2500, 0);
    film.times.forEach((time, i) => expect(Math.abs(time - (i * 1000) / 60)).toBeLessThan(0.001));
    expect(Math.max(...film.mean)).toBeLessThan(1.5);
    // A shifted edge gives 200 and more. The smaller color planes give less.
    expect(Math.max(...film.largest)).toBeLessThan(100);
    expect(film.jump).toBeLessThan(1.5);
  });

  it('writes one loop as a GIF at 20 frames per second', async () => {
    const file = path.join(folder, 'film.gif');
    await answerDialog(file);
    await choose('Export as GIF');
    const cost = await exported(file);
    expect(cost.stall).toBeLessThan(200);
    const width = await browser.execute(() => document.querySelector('.draftar-figure-picture')!.clientWidth);
    const film = await decode(file, 'film.md', SCENE, { x: 0.7 }, 20, 1);
    console.log(`gif: ${JSON.stringify(cost)}, mean ${Math.max(...film.mean).toFixed(2)}, largest ${Math.max(...film.largest)}, bytes ${(await readFile(file)).length}`);
    expect(film.size).toEqual([Math.ceil(width / 2) * 2, 90]);
    expect(film.times).toEqual(Array.from({ length: 50 }, (_, i) => i * 50));
    expect(film.duration).toBe(2500);
    expect(Math.max(...film.mean)).toBeLessThan(1.5);
  });

  it('writes a smooth film of a slow simulation that draws an SVG string', async () => {
    await openNew('slow.md', SLOW, 'duration: 1\n');
    const file = path.join(folder, 'slow.webm');
    await answerDialog(file);
    const start = Date.now();
    await choose('Export as video');
    await exported(file);
    expect(Date.now() - start).toBeGreaterThan(60 * 40);
    const film = await decode(file, 'slow.md', SLOW, {}, 60, 2);
    expect(film.mean).toHaveLength(60);
    expect(film.duration).toBeCloseTo(1000, 0);
    film.times.forEach((time, i) => expect(Math.abs(time - (i * 1000) / 60)).toBeLessThan(0.001));
    expect(Math.max(...film.mean)).toBeLessThan(1.5);
  });

  it('shows its progress, and leaves no file after a cancel', async () => {
    await openNew('cancel.md', SLOW, 'duration: 60\n');
    await answerDialog(null);
    await choose('Export as video');
    await browser.pause(300);
    expect(await notices()).toEqual([]);
    const file = path.join(folder, 'cancel.webm');
    await answerDialog(file);
    await choose('Export as video');
    await browser.waitUntil(async () => /Exporting frame [1-9]\d* of 3600/.test((await notices()).join()));
    // Obsidian stays usable meanwhile, and a second export waits for the first.
    await choose('Export as GIF');
    await browser.waitUntil(async () => (await notices()).some((text) => text.startsWith('Another figure is being exported')));
    await browser.$('.draftar-export button').click();
    await browser.waitUntil(async () => !(await notices()).some((text) => text.includes('Exporting')));
    await browser.pause(500);
    expect((await readdir(folder)).filter((name) => name.startsWith('cancel'))).toEqual([]);
    expect(await leftovers()).toEqual(old);
  });

  it('keeps the older file when the figure fails, and when the plugin is turned off', async () => {
    const file = path.join(folder, 'old.webm');
    await writeFile(file, 'an older file');
    await writeFile(`${file}.part`, 'a file of the user');
    await answerDialog(file);
    await openNew('fails.md', 'export function frame({ t, w }) { if (t > 0.3 && w > 0) throw new Error("late"); }', 'duration: 5\n');
    await choose('Export as video');
    await browser.waitUntil(async () => (await notices()).includes('The export failed. Error: late'));
    await openNew('unload.md', SLOW, 'duration: 60\n');
    await choose('Export as video');
    await browser.waitUntil(async () => /Exporting frame [1-9]/.test((await notices()).join()));
    await browser.executeObsidian(async ({ app }) => {
      const { plugins } = app as unknown as { plugins: { disablePlugin(id: string): Promise<void>; enablePlugin(id: string): Promise<void> } };
      await plugins.disablePlugin('draftar');
      await sleep(1000);
    });
    expect((await notices()).filter((text) => text.includes('Exporting'))).toEqual([]);
    expect(await readFile(file, 'utf8')).toBe('an older file');
    expect(await readFile(`${file}.part`, 'utf8')).toBe('a file of the user');
    expect((await readdir(folder)).filter((name) => name.startsWith('old.')).sort()).toEqual(['old.webm', 'old.webm.part']);
    expect(await leftovers()).toEqual(old);
    await browser.executeObsidian(async ({ app }) => {
      await (app as unknown as { plugins: { enablePlugin(id: string): Promise<void> } }).plugins.enablePlugin('draftar');
    });
  });
});
