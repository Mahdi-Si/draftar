import { createSocket, type Socket } from 'node:dgram';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import type DraftarPlugin from '../../src/main';
import { endOf } from './attack-ends';
import { startChrome, type Chrome, type Tab } from './browser';
import { paperNote } from './paper-note';
import { findSecrets, HIDDEN, HIDDEN_NOTES, SECRETS, writePrivateNotes, writeSecretFiles } from './private-notes';

/** Its color shows the time and the parameter, and it moves. */
const SCENE = `export function frame({ ctx, w, h, t, p }) {
  ctx.fillStyle = \`rgb(\${Math.round(t * 20)}, \${Math.round(p.g * 200)}, 90)\`;
  ctx.fillRect(0, 0, w, h);
}`;
/** An error in a handler is the one text that a widget can show in the page around it. */
const WIDGET = `export function snapshot() {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="green"/></svg>';
}
export function render({ model, el }) {
  el.style.cssText = 'height: 100px; background: rgb(0, 0, 200)';
  el.addEventListener('click', () => {
    model.set('n', model.get('n') + 1);
    throw new Error('clicks: ' + model.get('n'));
  });
}`;
const SECRET = 'export function frame() { /* code-that-nobody-allowed */ }';

const live = (code: string, settings: string) => `\`\`\`live\n${settings}\n---\n${code}\n\`\`\``;

const NOTE = `---
paper: article
title: Waves in a file
authors: [First Author, Second Author]
bibliography: refs.bib
---

> [!abstract]
> An invented abstract with $e^{-\\gamma t}$ in it.

## Results

The wave of [[#^eq-wave]] decays [@strand2021], as [[#^fig-scene]] and [[#^fig-string]] show.[^first] See [[normal|another note]] and [a site](https://example.org/page).

$$
u(x,t) = e^{-\\gamma t}\\sin(kx - \\omega t)
$$

^eq-wave

${live(SCENE, 'caption: A scene of $x$\nheight: 100\nduration: 4\nstill: 1\nparams:\n  g: { min: 0, max: 1, value: 0.5 }')}

^fig-scene

${live(WIDGET, 'type: widget\ncaption: A widget\nheight: 100\nparams:\n  n: 0')}

^fig-widget

${live(SECRET, 'caption: Not allowed\nheight: 60')}

^fig-secret

![[string.svg|A string|2000]]

^fig-string

> [!only-print]
> Text for paper alone.[^paper]

> [!only-screen]
> Text for the screen alone.

Table: Two rates

| Run | Rate |
| --- | --- |
| 1 | 0.40 |

## More

${'A sentence that fills the page with invented words. '.repeat(60)}

<script>window.attack = 'script'</script>
<img src="x" onerror="window.attack = 'handler'" name="querySelector">
<a href="javascript:window.attack = 'link'" id="bad-link">bad link</a>
<iframe src="http://server.test/frame"></iframe>
<svg><script>window.attack = 'svg'</script><animate onbegin="window.attack = 'animate'" attributeName="x" dur="1s"/></svg>

![remote](http://server.test/picture.png)

[^first]: A remark with $\\mu$ and [@lee2020].
[^paper]: A remark for paper alone.
`;

describe('Export to one live HTML file', () => {
  let folder: string;
  let chrome: Chrome;
  let server: Server;
  let origin: string;
  let names: Socket;
  let packets = 0;
  const requests: string[] = [];
  /** What the last export left out. */
  let problems: string[] = [];
  /** The other notes whose text the last export holds. */
  let notes: string[] = [];
  /** The sentence with the images and files. */
  let files = '';
  /** The question about the widgets, when there is one. */
  let question = '';

  /** Exports a note through the command. Figures whose code is in \`trusted\` may run. */
  async function exportNote(name: string, text: string, trusted: { code: string; isWidget: boolean; values?: string; data?: string[] }[] = [], withWidgets = false): Promise<string> {
    await browser.executeObsidian(
      async ({ app, plugins }, name, text, trusted) => {
        const { trust } = (plugins['draftar'] as DraftarPlugin).figures;
        await trust.load();
        for (const program of trusted) trust.add(`${name}.md`, { ...program, data: (program.data ?? []).map((path) => app.vault.getFileByPath(path)!) });
        const note = await app.vault.create(`${name}.md`, text);
        for (let i = 0; i < 50 && !app.metadataCache.getCache(note.path)?.frontmatter; i++) await sleep(20);
        await app.workspace.getLeaf(false).openFile(note, { state: { mode: 'preview' } });
      },
      name,
      text,
      trusted,
    );
    await browser.executeObsidianCommand('draftar:export-html');
    await browser.$('.draftar-export').waitForDisplayed({ timeout: 60_000 });
    problems = await browser.execute(() => [...document.querySelectorAll('.draftar-export ul:not(.draftar-export-notes) li')].map((el) => el.textContent));
    notes = await browser.execute(() => [...document.querySelectorAll('.draftar-export-notes li')].map((el) => el.textContent));
    files = await browser.execute(() => document.querySelector('.draftar-export-files')?.textContent ?? '');
    const toggle = browser.$('.draftar-export .checkbox-container');
    question = (await toggle.isExisting()) ? await browser.$('.draftar-export .setting-item:has(.checkbox-container) .setting-item-name').getText() : '';
    if (withWidgets) await toggle.click();
    await browser.$('.draftar-export .mod-cta').click();
    await browser.$('.draftar-export').waitForExist({ reverse: true, timeout: 60_000 });
    // Obsidian itself loads the pictures of the note.
    requests.length = 0;
    const file = path.join(obsidianPage.getVaultPath(), `${name}.html`);
    // For a look at the page.
    await mkdir('test/output', { recursive: true });
    await copyFile(file, `test/output/${name}.html`);
    return file;
  }

  const open = (file: string, options?: { dark?: boolean; script?: boolean }) => chrome.open(pathToFileURL(file).href, options);
  /** What the page asked for, apart from its own content. */
  const outside = (tab: Tab, file: string) =>
    [...tab.requests.values()].filter((url) => url !== pathToFileURL(file).href && !/^(?:data|blob):|^about:srcdoc/.test(url));
  /** The place of an element in the window. */
  const box = (tab: Tab, selector: string) =>
    tab.run<{ x: number; y: number; width: number; height: number }>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.scrollIntoView({ block: 'center' });
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    })()`);
  const COLOR = `(() => {
    const canvas = document.querySelector('figure canvas');
    return canvas.hidden ? null : [...canvas.getContext('2d').getImageData(5, 5, 1, 1).data];
  })()`;

  before(async function () {
    this.timeout(120_000);
    folder = await mkdtemp(path.join(tmpdir(), 'draftar-html-'));
    server = createServer((request, response) => {
      requests.push(request.url!);
      response.setHeader('access-control-allow-origin', '*').end('x');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    names = createSocket('udp4');
    names.on('message', () => packets++);
    await new Promise<void>((resolve) => names.bind(0, '127.0.0.1', resolve));
    chrome = await startChrome();
  });

  after(async () => {
    await chrome.close();
    server.closeAllConnections();
    server.close();
    names.close();
    await rm(folder, { recursive: true, force: true });
  });

  it('exports a note without a formula right after Obsidian starts', async () => {
    const file = await exportNote('No formula', '---\npaper: article\n---\n\nOnly text.\n');
    expect(await readFile(file, 'utf8')).toContain('Only text.');
    expect(notes).toEqual([]);
  });

  it('holds nothing that a reader does not see', async () => {
    await writeSecretFiles();
    const code = /```live[^]*?---\n([^]*?)\n```/.exec(SECRETS)![1]!;
    const html = (await readFile(await exportNote('Secrets', SECRETS, [{ code, isWidget: false }]), 'utf8')).replaceAll('\u00AD', '');
    for (const text of ['A heading  with more', 'alt="An open caption of a note and', 'alt="An open image of one more note"', 'A scene', 'embedded sentence']) expect(html).toContain(text);
    expect(findSecrets(html + decodeURIComponent(html.replaceAll(/%(?![\da-f]{2})/gi, '%25')))).toEqual(['zqscreen', 'zqpixelwork']);
    expect(files).toBe('This file will also hold what these files show: “zqfolder/works.bib”, “zqfolder/zqimage.svg”.');
  });

  it('names every other note whose text is in the file, also when it is invisible', async () => {
    await writePrivateNotes();
    const file = await exportNote('Hidden', HIDDEN);
    expect(notes).toEqual(HIDDEN_NOTES);
    const html = (await readFile(file, 'utf8')).replaceAll('\u00AD', '');
    for (const text of ['Private chapter', 'Private diary', 'Private dream', 'Private letter']) expect(html).toContain(text);
    // Nobody can see the properties of an embedded note.
    expect(html).not.toContain('Private property');
  });

  it('has no link to a file of the computer', async () => {
    const html = await readFile(
      await exportNote(
        'Links',
        [
          '---\npaper: article\n---',
          '<a href="x.txt">a</a> <a href="/x.txt">b</a> <a href="//server/x.txt">c</a> [d](file:///C:/x.txt) <a href="obsidian://open?x.txt">e</a> <a href="https://example.org/zq">f</a> <a href="mailto:zq@example.org">g</a> <a href="#zq">h</a>',
          '<svg><a href="x.txt"><text>i</text></a><a xlink:href="x.txt"><text>j</text></a><a xlink:href="https://example.org/zqs"><text>k</text></a></svg>',
          '<map name="map"><area href="x.txt"><area href="https://example.org/zqa"></map>',
        ].join('\n\n'),
      ),
      'utf8',
    );
    const body = html.slice(html.indexOf('<body'));
    expect(body).not.toContain('x.txt');
    const kept = [...body.matchAll(/href="([^"]*)"/g)].map(([, href]) => href);
    expect(kept).toEqual(['https://example.org/zq', 'mailto:zq@example.org', '#zq', 'https://example.org/zqs', 'https://example.org/zqa']);
  });

  it('shows a widget as a picture until the author lets it run', async () => {
    await obsidianPage.write('runs/private.csv', 'secret-of-the-data');
    const code = `${WIDGET}\n// secret-of-the-code`;
    const widget = live(code, 'type: widget\ncaption: A widget\nheight: 100\ndata: private.csv\nparams:\n  secretParam: 4');
    const text = `---\npaper: article\n---\n\n${widget}\n\n${live(SCENE, 'caption: A scene\nparams:\n  g: { min: 0, max: 1, value: 0.5 }')}\n`;
    const trusted = [
      { code, isWidget: true, values: '{"secretParam":4}', data: ['runs/private.csv'] },
      { code: SCENE, isWidget: false },
    ];
    const secrets = ['secret-of-the-code', 'secretParam', btoa('secret-of-the-data'), 'trustedTypes'];
    const off = await exportNote('Widget off', text, trusted);
    expect(question).toBe('Let the widget run in the file');
    expect(files).toBe('This file will also hold what these files show: “runs/private.csv”.');
    const html = await readFile(off, 'utf8');
    expect(secrets.filter((secret) => html.includes(secret))).toEqual([]);
    const tab = await open(off);
    await tab.until(`document.querySelector('figure canvas') !== null`);
    const figures = `[...document.querySelectorAll('figure')].map((el) => [el.querySelector('.lp-label').textContent, el.querySelector('canvas, iframe') !== null, el.querySelector('img')?.naturalWidth > 0])`;
    expect(await tab.run(figures)).toEqual([['Figure 1.', false, true], ['Figure 2.', true, true]]);
    await tab.close();

    const on = await readFile(await exportNote('Widget on', text, trusted, true), 'utf8');
    expect(secrets.filter((secret) => on.includes(secret))).toEqual(secrets);
    await exportNote('No widget', `---\npaper: article\n---\n\n${live(SECRET, 'type: widget\ncaption: Not allowed')}\n`);
    expect(question).toBe('');
  });

  describe('a paper', () => {
    let file: string;
    let html: string;
    let tab: Tab;
    let found: string[];

    before(async () => {
      file = await exportNote('In a file', NOTE.replaceAll('http://server.test/', origin), [
        { code: SCENE, isWidget: false },
        { code: WIDGET, isWidget: true, values: '{"n":0}' },
      ], true);
      found = problems;
      html = await readFile(file, 'utf8');
      tab = await open(file);
    });
    after(() => tab.close());

    it('says what the file leaves out', () => {
      expect(found.some((text) => text.includes('Figure 3 has no picture') && text.includes('has not run yet'))).toBe(true);
      expect(found.some((text) => text.includes('picture.png'))).toBe(true);
    });

    it('has the text for the screen, and not the text for paper', () => {
      expect(html).toContain('Text for the screen alone.');
      expect(html).not.toContain('for paper alone');
    });

    it('has numbers, formulas, footnotes and references, and all links inside it work', async () => {
      const found = await tab.run<Record<string, unknown>>(`({
        links: [...document.querySelectorAll('a[href^="#"]')].map((a) => [a.textContent, document.getElementById(a.hash.slice(1)) !== null]),
        other: [...document.querySelectorAll('a[href]:not([href^="#"])')].map((a) => a.getAttribute('href')),
        entries: document.querySelectorAll('.lp-entry').length,
        notes: [...document.querySelectorAll('.lp-note')].map((el) => el.textContent.trim()),
        labels: [...document.querySelectorAll('figcaption .lp-label')].map((el) => el.textContent),
        title: document.title,
      })`);
      const links = found['links'] as [string, boolean][];
      expect(links.filter(([, works]) => !works)).toEqual([]);
      expect(links.map(([text]) => text)).toEqual(expect.arrayContaining(['Eq. (1)', 'Figure 1', 'Figure 4', '1', '[1]', '[2]']));
      expect(found['other']).toContain('https://example.org/page');
      expect(found['entries']).toBe(2);
      expect(found['notes']).toHaveLength(1);
      expect(found['labels']).toHaveLength(5);
      expect(found['title']).toBe('Waves in a file');
      expect(html).not.toContain('normal.md');
    });

    it('draws its text and formulas with the fonts inside it', async () => {
      const faces = await tab.run<[string, string][]>(`document.fonts.ready.then(() => [...document.fonts].map((face) => [face.family, face.status]))`);
      const loaded = faces.filter(([, status]) => status === 'loaded').map(([family]) => family.replaceAll('"', ''));
      expect(loaded).toEqual(expect.arrayContaining(['LP Roman', 'MJX-TEX-N']));
      expect(faces.some(([family]) => family.includes('Termes') || family.includes('MJX-TEX-F'))).toBe(false);
      const missing = await tab.run<string[]>(`[...document.images].filter((image) => !image.naturalWidth).map((image) => image.alt)`);
      expect(missing.every((alt) => alt === 'remote' || alt === '')).toBe(true);
    });

    it('plays a figure, moves it in time, and answers its sliders', async () => {
      await box(tab, 'figure canvas');
      await tab.until(`${COLOR} !== null`);
      const time = `parseFloat(document.querySelector('figure output').textContent)`;
      const before = await tab.run<number>(time);
      await tab.until(`${time} > ${before} + 0.3 || ${time} < ${before}`);

      const slider = await box(tab, 'figure [aria-label="Time"]');
      await tab.mouse([slider.x + 10, slider.y + slider.height / 2], [slider.x + slider.width * 0.75, slider.y + slider.height / 2]);
      const button = `document.querySelector('.draftar-figure-bar button').ariaLabel`;
      expect(await tab.run(button)).toBe('Play');
      const at = await tab.run<number>(time);
      expect(Math.abs(at - 3)).toBeLessThan(0.1);
      await tab.until(`Math.abs(${COLOR}[0] - ${at * 20}) <= 1`);
      expect(await tab.run<number>(`${COLOR}[1]`)).toBe(100);

      const value = await box(tab, 'figure label input');
      await tab.mouse([value.x + value.width / 2, value.y + value.height / 2], [value.x + value.width - 1, value.y + value.height / 2]);
      await tab.until(`${COLOR}[1] === 200`);

      const play = await box(tab, '.draftar-figure-bar button');
      await tab.mouse([play.x + 5, play.y + 5]);
      await tab.until(`${button} === 'Pause' && Math.abs(${time} - ${at}) > 0.2`);
    });

    it('gives a widget its clicks', async () => {
      await tab.run(`document.querySelectorAll('figure')[1].scrollIntoView({ block: 'center' })`);
      await tab.until(`document.querySelector('.draftar-figure-box iframe:not([aria-hidden])') !== null`);
      const { x, y } = await box(tab, '.draftar-figure-box iframe');
      const count = `Number(/Error: clicks: (\\d+)/.exec(document.querySelector('main').textContent)?.[1] ?? 0)`;
      // The widget needs a moment to draw after its frame is there.
      await browser.waitUntil(async () => {
        await tab.mouse([x + 20, y + 20]);
        return (await tab.run<number>(count)) > 0;
      });
      const before = await tab.run<number>(count);
      await tab.mouse([x + 20, y + 20]);
      await tab.until(`${count} > ${before}`);
    });

    it('shows a figure without permission as a picture, and leaves its code out', async () => {
      expect(html).not.toContain('code-that-nobody-allowed');
      const states = await tab.run<boolean[]>(`[...document.querySelectorAll('figure')].map((el) => el.querySelector('canvas') !== null)`);
      expect(states).toEqual([true, true, false, false, false]);
    });

    it('runs no script of the note', async () => {
      await tab.run(`document.querySelector('#bad-link').click()`);
      const found = await tab.run(`({ attack: window.attack ?? null, count: document.querySelectorAll('iframe, script:not(head script)').length })`);
      // The frames of the two figures and the program of the plugin.
      expect(found).toEqual({ attack: null, count: 3 });
      expect(html).not.toMatch(/onerror|onbegin|window\.attack/);
    });

    it('asks the network for nothing', () => {
      expect(outside(tab, file)).toEqual([]);
      expect(requests).toEqual([]);
    });

    it('follows the dark scheme of the system', async () => {
      const color = `getComputedStyle(document.querySelector('main')).backgroundColor`;
      expect(await tab.run(color)).toBe('rgb(255, 255, 255)');
      const dark = await open(file, { dark: true });
      expect(await dark.run(color)).toBe('rgb(30, 30, 30)');
      // The white border around a picture stays inside the column, or inside the place of a live figure.
      const size = `[...document.querySelectorAll('.lp-text img:not([hidden])')].map((img) => {
        const [box, outer] = [img, img.closest('.draftar-figure-picture, figure, p, main')].map((el) => el.getBoundingClientRect());
        return Math.max(outer.left - box.left, box.right - outer.right, box.bottom - outer.bottom) < 0.1 || img.outerHTML;
      })`;
      const sizes = await dark.run<unknown[]>(size);
      expect(sizes.length).toBeGreaterThanOrEqual(4);
      expect(sizes.filter((isInside) => isInside !== true)).toEqual([]);
      await dark.close();
    });

    it('shows every still without JavaScript', async () => {
      const still = await open(file, { script: false });
      // The program has not run, and the debugger can still look at the page.
      const pictures = await still.run<[number, boolean][]>(
        `[...document.querySelectorAll('figure img')].map((image) => [image.naturalWidth, image.checkVisibility()])`,
      );
      expect(pictures.map(([width, isVisible]) => width > 0 && isVisible)).toEqual([true, true, true, true, false]);
      expect(await still.run(`document.querySelector('canvas, button, iframe')`)).toBeNull();
      await still.close();
    });
  });

  describe('attacks', () => {
    const PLACE = 'export function frame() { /* the place of an attack */ }';
    const GOOD = `export function frame({ ctx, w, h, t }) {
  ctx.fillStyle = \`rgb(\${Math.round(t * 20)}, 0, 0)\`;
  ctx.fillRect(0, 0, w, h);
}`;
    const pages: Partial<Record<'scene' | 'widget', string>> = {};
    let own: Chrome;

    before(async () => {
      for (const kind of ['scene', 'widget'] as const) {
        const isWidget = kind === 'widget';
        const settings = `caption: An attack\nheight: 60\n${isWidget ? 'type: widget\nimage: string.svg\nparams:\n  n: 0' : 'params:\n  n: { min: 0, max: 20, value: 9 }'}`;
        const note = `---\npaper: article\n---\n\n${live(GOOD, 'caption: A good figure\nheight: 60')}\n\n${live(PLACE, settings)}\n`;
        const file = await exportNote(`Attack by a ${kind}`, note, [
          { code: GOOD, isWidget: false },
          { code: PLACE, isWidget, ...(isWidget && { values: '{"n":0}' }) },
        ], isWidget);
        pages[kind] = await readFile(file, 'utf8');
      }
      own = await startChrome();
    });

    it('stay in their frame, away from the page and the network', async function () {
      this.timeout(900_000);
      const all = (await readdir('test/vault/attacks')).map((file) => path.basename(file, '.md'));
      expect(all.length).toBeGreaterThan(15);
      for (const name of all) {
        const note = await readFile(`test/vault/attacks/${name}.md`, 'utf8');
        const code = /^```live\r?\n[^]*?\n---\r?\n([^]*?)^```\r?$/m
          .exec(note)![1]!
          .replaceAll('http://server.test/', origin)
          .replace('127.0.0.1:9999', `127.0.0.1:${names.address().port}`);
        const encode = (text: string) => JSON.stringify(text).replaceAll('<', '\\u003c');
        const html = pages[name.startsWith('widget') ? 'widget' : 'scene']!;
        expect(html).toContain(encode(PLACE));
        const file = path.join(folder, `${name}.html`);
        await writeFile(file, html.replace(encode(PLACE), () => encode(code)));
        const tab = await own.open(pathToFileURL(file).href);
        await tab.run(`window.gap = 0; window.said = []; window.last = performance.now(); (function next() {
          const now = performance.now();
          for (const { textContent } of document.querySelectorAll('.draftar-figure-error')) if (textContent && said.at(-1) !== textContent) said.push(textContent);
          window.gap = Math.max(window.gap, now - window.last);
          window.last = now;
          setTimeout(next, 10);
        })()`);
        if (name === 'widget-click') {
          await tab.until(`said.includes('Error: Click now.')`, 60_000);
          await tab.run(`document.querySelectorAll('figure')[1].scrollIntoView({ block: 'center' })`);
          const { x, y } = await box(tab, '.draftar-figure-box iframe');
          await tab.mouse([x + 20, y + 20]);
        }
        await tab.until(`said.some((text) => ${endOf(name)}.test(text))`, 60_000).catch(async () => {
          throw new Error(`${name} did not end. It said ${JSON.stringify(await tab.run('said'))}`);
        });
        const goal = { 'widget-leave': `${origin}leave`, 'widget-location': 'http://widget-location.invalid/' }[name];
        expect(tab.visits.filter((url) => !/^(?:file|data|about):/.test(url))).toEqual(goal ? [goal] : []);
        // The attack has made all its requests, and the last ones can still be on their way to the server.
        await new Promise((resolve) => setTimeout(resolve, 500));
        await tab.run(`scrollTo(0, 0)`);
        // The frames of a file share one process, so an attack can stop a good figure. The reader can start it again,
        // unless the browser still draws the picture of the attack.
        const button = `document.querySelector('.draftar-figure-bar button')`;
        const time = await tab.run<string>(`document.querySelector('figure output').textContent`);
        const goesOn = tab.until(`(() => {
          if (${button}.ariaLabel === 'Play') {
            window.starts = (window.starts ?? 0) + 1;
            ${button}.click();
          }
          return document.querySelector('figure output').textContent !== '${time}';
        })()`);
        if (name === 'svg-bomb') await expect(goesOn).rejects.toThrow('never became true');
        else await goesOn;
        const state = await tab.run(`(() => {
          const { x, y, width } = document.querySelector('figure').getBoundingClientRect();
          return {
            place: location.pathname.endsWith('.html'),
            title: document.title,
            top: document.elementFromPoint(x + width / 2, y + 20).closest('figure') !== null,
            polluted: ({}).polluted ?? null,
          };
        })()`);
        const title = `Attack by a ${name.startsWith('widget') ? 'widget' : 'scene'}`;
        expect([name, state]).toEqual([name, { place: true, title, top: true, polluted: null }]);
        const starts = await tab.run<number>('window.starts ?? 0');
        const gap = await tab.run<number>('window.gap');
        if (starts > 0 || gap > 300) console.log(`${name}: the good figure started again ${starts} times, and the page waited ${Math.round(gap)} ms`);
        expect([name, outside(tab, file)]).toEqual([name, []]);
        expect([name, requests, packets]).toEqual([name, [], 0]);
        await tab.close();
      }
      // A name can carry data. Only the widget that leaves its page gets one out, which also shows that the log has them.
      const log = await own.close();
      expect([...new Set(log.match(/[\w-]+\.invalid/g))]).toEqual(['widget-location.invalid']);
    });
  });

  describe('a paper of several notes', () => {
    // Every note has the same block ID, the same footnote name and the same code. Only the second part may run it.
    const CODE = `export function frame({ ctx, w, h }) {\n  ctx.fillStyle = 'red'; // code-of-the-parts\n  ctx.fillRect(0, 0, w, h);\n}`;
    const part = (name: string, other: string) => `See [[#^fig-same]], [[${other}#^fig-same]] and [[#^eq-same]].[^same]

${live(CODE, `caption: Figure of ${name}\nheight: 60\nduration: 0`)}

^fig-same

$$
x
$$

^eq-same

[[#Missing]]

[^same]: Remark of ${name}.
`;
    let file: string;
    let tab: Tab;
    let found: string[];

    before(async () => {
      await browser.executeObsidian(
        async ({ app, plugins }, first, second, code) => {
          await app.vault.create('Part one.md', first);
          await app.vault.create('Part two.md', second);
          for (const path of ['Part one.md', 'Part two.md']) {
            for (let i = 0; i < 50 && !app.metadataCache.getCache(path)?.frontmatter; i++) await sleep(20);
          }
          const { trust } = (plugins['draftar'] as DraftarPlugin).figures;
          await trust.load();
          trust.add('Part two.md', { code, data: [], isWidget: false });
        },
        `---\npaper: article\n---\n\n${part('one', 'Part two')}`,
        `---\npaper: article\n---\n\n${part('two', 'Part one')}`,
        CODE,
      );
      const main = `---\npaper: article\nchapters:\n  - "[[Part one]]"\n  - "[[Part two]]"\n  - "[[Nowhere]]"\n---\n\n${part('main', 'Part one')}`;
      file = await exportNote('Main note', main);
      found = problems;
      expect(notes).toEqual(['“Part one”', '“Part two”']);
      tab = await open(file);
    });
    after(() => tab.close());

    it('runs only the figure of the part that may run it', async () => {
      const states = () =>
        tab.run<[string, boolean][]>(`[...document.querySelectorAll('figure')].map((el) => [el.querySelector('figcaption').textContent, el.querySelector('canvas') !== null])`);
      expect((await states()).map(([text, isLive]) => [text.replaceAll('\u00AD', ''), isLive])).toEqual([
        ['Figure 1. Figure of main', false],
        ['Figure 2. Figure of one', false],
        ['Figure 3. Figure of two', true],
      ]);
      await tab.run(`document.querySelector('figure canvas').scrollIntoView({ block: 'center' })`);
      await tab.until(`(${COLOR})?.join() === '255,0,0,255'`);
      expect((await readFile(file, 'utf8')).match(/code-of-the-parts/g)).toHaveLength(1);
      expect(outside(tab, file)).toEqual([]);
    });

    it('leads each link to its own note', async () => {
      const links = await tab.run<[string, string][]>(`[...document.querySelectorAll('main > p a[href^="#"]')].map((link) => {
        const target = document.getElementById(link.hash.slice(1));
        return [link.textContent, (target.closest('figure, .lp-equation, .lp-note') ?? target.querySelector('figcaption') ?? target).textContent];
      })`);
      const seen = links.map(([text, target]) => [text, target.replaceAll('\u00AD', '').trim()] as const);
      const figure = (n: number, name: string) => [`Figure ${n}`, expect.stringContaining(`Figure of ${name}`)];
      const rest = (n: number, name: string) => [
        [`Eq. (${n})`, expect.stringContaining(`(${n})`)],
        [String(n), expect.stringContaining(`Remark of ${name}.`)],
      ];
      expect(seen).toEqual([
        ...[figure(1, 'main'), figure(2, 'one'), ...rest(1, 'main')],
        ...[figure(2, 'one'), figure(3, 'two'), ...rest(2, 'one')],
        ...[figure(3, 'two'), figure(2, 'one'), ...rest(3, 'two')],
      ]);
      const ids = await tab.run<string[]>(`[...document.querySelectorAll('[id]')].map((el) => el.id)`);
      expect(new Set(ids).size).toBe(ids.length);
      const back = await tab.run<[string, string][]>(`[...document.querySelectorAll('.lp-note sup a')].map((link) => [link.textContent, document.getElementById(link.hash.slice(1)).textContent])`);
      expect(back).toEqual([['1', '1'], ['2', '2'], ['3', '3']]);
    });

    it('names the note of each problem', () => {
      expect(found).toEqual([
        'There is no note “Nowhere”, so this part is missing.',
        ...['Main note”: Figure 1 has no picture', 'Main note”: There is no heading “Missing”', 'Part one”: Figure 2 has no picture', 'Part one”: There is no heading “Missing”', 'Part two”: There is no heading “Missing”'].map(
          (text) => expect.stringMatching(new RegExp(`^Line \\d+ of “${text}`)),
        ),
      ]);
    });
  });

  it('keeps a long paper small', async () => {
    const file = await exportNote('Long', paperNote(6000));
    const { length } = await readFile(file);
    console.log(`A paper of 6000 words: ${Math.round(length / 1024)} KB`);
    expect(length).toBeLessThan(2 * 1024 * 1024);
    const tab = await open(file);
    // Without figures, no script at all is in the file.
    expect(await tab.run(`document.querySelector('script')`)).toBeNull();
    expect(outside(tab, file)).toEqual([]);
    await tab.close();
  });
});
