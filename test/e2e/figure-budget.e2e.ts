import { readFile } from 'node:fs/promises';
import { browser, expect } from '@wdio/globals';

type PageWindow = Window & { paints: Map<HTMLCanvasElement, number[]> };
const HEIGHT = 200;
const SECONDS = 5;

describe('figure budget', function () {
  this.timeout(120_000);

  after(() => browser.sendCommand('Emulation.clearDeviceMetricsOverride', {}));

  it('paints four figures at 55 frames per second, and a fifth one not at all', async () => {
    // All five figures must fit on the screen, because a figure off the screen stops.
    await browser.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 1200,
      height: 1900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const vision = (await readFile('docs/vision.md', 'utf8')).replaceAll('\r\n', '\n');
    const example = /^```live\n[^]*?\n```$/m.exec(vision)![0].replace(/^height: .*$/m, `height: ${HEIGHT}`);
    const note = `---\npaper: article\n---\n\n${Array(5).fill(example).join('\n\n')}\n`;
    const { sizes, rates, gaps } = await browser.executeObsidian(
      async ({ app }, note, seconds) => {
        const page = window as unknown as PageWindow;
        page.paints = new Map();
        // A picture on the screen is one `drawImage` call on the canvas in the note.
        const { drawImage } = CanvasRenderingContext2D.prototype as { drawImage: (...args: unknown[]) => void };
        CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
          const times = page.paints.get(this.canvas) ?? [];
          times.push(performance.now());
          page.paints.set(this.canvas, times);
          drawImage.apply(this, args);
        };
        const file = await app.vault.create('figure-budget.md', note);
        await sleep(300);
        await app.workspace.getLeaf(false).openFile(file, { active: true, state: { mode: 'preview' } });
        const find = <T extends HTMLElement>(selector: string) =>
          [...document.querySelectorAll<T>(`.draftar-figure ${selector}`)].filter((element) => element.isShown());
        while (find('.draftar-figure-prompt button').length < 5) await sleep(50);
        find('.draftar-figure-prompt button')[0]!.click();
        const run = document.querySelector<HTMLButtonElement>('.draftar-run .mod-cta')!;
        while (run.disabled) await sleep(50);
        run.click();
        while (find('[aria-label="Pause"]').length < 4) await sleep(50);
        await sleep(2000);
        const start = performance.now();
        await sleep(seconds * 1000);
        const end = performance.now();
        CanvasRenderingContext2D.prototype.drawImage = drawImage;
        const canvases = find<HTMLCanvasElement>('canvas');
        const times = canvases.map((canvas) => (page.paints.get(canvas) ?? []).filter((time) => time >= start && time <= end));
        return {
          sizes: canvases.map(({ width, height }) => [width, height]),
          rates: times.map((list) => (list.length / (end - start)) * 1000),
          gaps: times.map((list) => Math.max(0, ...list.slice(1).map((time, i) => time - list[i]!))),
        };
      },
      note,
      SECONDS,
    );
    console.log(
      `Figures of ${sizes[0]!.join(' x ')} pixels, frames per second: ${rates.map((rate) => rate.toFixed(1)).join(' / ')};` +
        ` longest gap in ms: ${gaps.map((gap) => gap.toFixed(0)).join(' / ')}`,
    );
    expect(sizes[0]![1]).toBe(HEIGHT * 1.5);
    expect(Math.min(...rates.slice(0, 4))).toBeGreaterThanOrEqual(55);
    expect(rates[4]).toBe(0);
  });
});
