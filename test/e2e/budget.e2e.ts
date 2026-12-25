import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { loadPageCode, type PageWindow } from './pages.ts';
import { longNote, paperNote } from './paper-note.ts';
import { measureFirstKeys, measureTyping, percentile } from './typing.ts';

const NOTE = 'budget.md';
const TYPED = 'the wave decays and the string rests '.repeat(3);

/** Opens a note in the current tab. Obsidian copies each key to every other tab that shows the note. */
async function openInPlace(path: string): Promise<void> {
  await browser.executeObsidian(
    ({ app }, path) => app.workspace.getLeaf(false).openFile(app.vault.getFileByPath(path)!, { active: true }),
    path,
  );
}

/** Opens a fresh copy of the note with the cursor in a paragraph halfway down. */
async function openAtMiddle(text: string): Promise<void> {
  await obsidianPage.write(NOTE, text);
  await openInPlace(NOTE);
  await browser.executeObsidian(({ app, obsidian }, offset) => {
    const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
    const position = editor.offsetToPos(offset);
    editor.focus();
    editor.setCursor(position);
    editor.scrollIntoView({ from: position, to: position }, true);
  }, text.indexOf('We measured', text.length / 2));
  await browser.pause(1500); // Lets the math and the metadata cache settle.
}

describe('budget', function () {
  this.timeout(300_000);

  it('adds under 8 ms per keystroke in a 10,000-word paper', async () => {
    const text = paperNote(10_000);
    const times = { on: [] as number[], off: [] as number[] };
    // Alternating runs spread a slow moment of the machine over both sides.
    for (const side of ['off', 'on', 'on', 'off', 'off', 'on'] as const) {
      await (side === 'on' ? obsidianPage.enablePlugin('draftar') : obsidianPage.disablePlugin('draftar'));
      await openAtMiddle(text);
      await measureTyping('warm up ');
      times[side].push(...(await measureTyping(TYPED)));
    }
    await obsidianPage.enablePlugin('draftar');

    const [on, off] = [times.on, times.off].map((side) => [50, 95].map((percent) => percentile(side, percent)));
    const show = (side: number[] | undefined) => side!.map((time) => time.toFixed(1)).join(' / ');
    console.log(`Keystroke, median / 95th percentile in ms: on ${show(on)}, off ${show(off)}`);
    expect(on![1]! - off![1]!).toBeLessThan(8);
  });

  it('adds under 8 ms per keystroke while the pages of a 20-page paper are open', async () => {
    const text = longNote({ sections: 20 });
    const times = { open: [] as number[], closed: [] as number[] };
    const waits = { open: [] as number[], closed: [] as number[] };
    for (const side of ['closed', 'open', 'open', 'closed', 'closed', 'open'] as const) {
      await openAtMiddle(text);
      if (side === 'open') await browser.executeObsidianCommand('draftar:open-pages');
      else await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));
      await browser.pause(3000); // The first layout also renders all blocks.
      await measureTyping('warm up ');
      times[side].push(...(await measureTyping(TYPED.slice(0, 60))));
      waits[side].push(...(await measureFirstKeys(25)));
    }
    await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType('draftar-pages'));

    const show = (values: number[]) => [50, 95].map((percent) => percentile(values, percent).toFixed(1)).join(' / ');
    console.log(`Keystroke, median / 95th percentile in ms: pages open ${show(times.open)}, closed ${show(times.closed)}`);
    console.log(`Wait of the first key after a pause: pages open ${show(waits.open)}, closed ${show(waits.closed)}`);
    expect(percentile(times.open, 95) - percentile(times.closed, 95)).toBeLessThan(8);
    // At most one key waits for a step of the layout. No reader notices less than 50 ms.
    expect(percentile(waits.open, 95)).toBeLessThan(50);
  });

  it('shows the new pages of a 20-page paper in under 500 ms after an edit pause', async () => {
    await openAtMiddle(longNote({ sections: 20 }));
    await browser.executeObsidianCommand('draftar:open-pages');
    // The first layout can take longer than a fixed pause on a busy machine, and is not a refresh.
    await browser.waitUntil(() => browser.execute(() => (document.querySelector('.draftar-pages-scroll > div')?.shadowRoot?.childElementCount ?? 0) > 0), { timeout: 30_000 });
    await browser.pause(3000);
    const times = await browser.executeObsidian(async ({ app, obsidian }) => {
      const { editor } = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
      const root = document.querySelector('.draftar-pages-scroll > div')!.shadowRoot!;
      const times: number[] = [];
      for (let run = 0; run < 7; run++) {
        const shown = new Promise<number>((resolve) => {
          const observer = new MutationObserver(() => {
            observer.disconnect();
            window.requestAnimationFrame(() => window.setTimeout(() => resolve(performance.now())));
          });
          observer.observe(root, { childList: true });
        });
        editor.replaceSelection('More words. ');
        const start = performance.now() + 300;
        times.push((await shown) - start);
        await sleep(300);
      }
      app.workspace.detachLeavesOfType('draftar-pages');
      return times;
    });
    const [median, slowest] = [percentile(times, 50), Math.max(...times)];
    console.log(`New pages after an edit pause in ms: median ${median.toFixed(0)}, slowest ${slowest.toFixed(0)}, all ${times.map(Math.round).join(' ')}`);
    expect(slowest).toBeLessThan(500);
  });

  it('starts in under 50 ms', async () => {
    await openInPlace('paper.md'); // The worst case: the start also loads the fonts.
    const starts = await browser.executeObsidian(async ({ app }) => {
      const { plugins } = app as unknown as {
        plugins: {
          enablePlugin(id: string): Promise<boolean>;
          disablePlugin(id: string): Promise<void>;
          plugins: Record<string, { load(): void; unload(): void }>;
        };
      };
      const results: { total: number; onload: number }[] = [];
      for (let run = 0; run < 7; run++) {
        await plugins.disablePlugin('draftar');
        const start = performance.now();
        await plugins.enablePlugin('draftar');
        const total = performance.now() - start;
        const plugin = plugins.plugins['draftar']!;
        plugin.unload();
        const reload = performance.now();
        plugin.load();
        results.push({ total, onload: performance.now() - reload });
      }
      return results;
    });
    const total = percentile(starts.map((start) => start.total), 50);
    const onload = percentile(starts.map((start) => start.onload), 50);
    console.log(`Start, median in ms: read, compile and load ${total.toFixed(1)}, onload alone ${onload.toFixed(1)}`);
    expect(total).toBeLessThan(50);
  });

  it('lays out a 20-page, two-column note in under 1 s from nothing, in steps that do not hold up typing', async () => {
    await obsidianPage.write(NOTE, longNote({ sections: 20 }));
    await loadPageCode();
    const { pages, times, steps } = await browser.executeObsidian(async (_, note) => {
      const { composePages, css, render } = (window as unknown as PageWindow).pageCode;
      const blocks = await render(note);
      const times: number[] = [];
      let pages = 0;
      // The times without a turn for other work, such as typing. A message to itself arrives at
      // every turn; a timer would come up to 4 ms later.
      const steps: number[] = [];
      const { port1, port2 } = new MessageChannel();
      let last = performance.now();
      port1.onmessage = () => {
        steps.push(performance.now() - last);
        last = performance.now();
        port2.postMessage(null);
      };
      port2.postMessage(null);
      for (let run = 0; run < 7; run++) {
        const start = performance.now();
        pages = (await composePages(blocks, { css, columns: 2 })).pages.length;
        times.push(performance.now() - start);
      }
      port1.close();
      return { pages, times, steps };
    }, NOTE);
    const [median, slowest] = [percentile(times, 50), Math.max(...times)];
    // A key can come at any moment, so a step counts by its length.
    const inOrder = steps.toSorted((a, b) => a - b);
    let left = 0.95 * inOrder.reduce((sum, step) => sum + step, 0);
    const wait = inOrder.find((step) => (left -= step) <= 0)!;
    console.log(
      `Layout of ${pages} pages in ms: median ${median.toFixed(0)}, slowest ${slowest.toFixed(0)}, 95% of the time in steps up to ${wait.toFixed(1)}, longest steps ${inOrder.slice(-5).map((step) => step.toFixed(1)).join(' ')}`,
    );
    expect(pages).toBeGreaterThanOrEqual(20);
    // Only the first layout after opening a note is a full one. A refresh after an edit has the test above.
    expect(slowest).toBeLessThan(1000);
    // One frame of the screen. The test with open pages above measures what typing really waits.
    expect(wait).toBeLessThan(16);
  });
});
