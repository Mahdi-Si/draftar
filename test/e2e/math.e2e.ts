import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';

const R = String.raw;
const COMMON = R`\bm{\ell}+\emph{b}+\abs{x}+\norm{\frac{x}{2}}+\dv{f}{x}+\dv[2]{f}{x}+\pdv{f}{x}+\argmax_x x+\argmin_x x+\nicefrac{1}{2}+\sfrac{1}{2}+\llbracket x\rrbracket+(a\independent b)+\unit{m}+\si{m/s}+\qty{3}{m}+\SI{3}{kg}`;
const OWN = R`\newcommand{\Reals}{\mathbb{R}}
\DeclareMathOperator{\tr}{tr}
\newcommand{\pair}[2][0]{\langle #1, #2\rangle}`;
const NOTE = R`---
paper: article
---

> [!theorem] Decay ^thm-decay
> For $x \in \Reals^n$, $\tr A = \pair{x}$.

$$
${COMMON}
$$

^eq-all

End.`;

interface Plugins {
  plugins: {
    plugins: Record<string, { loadData(): Promise<unknown>; saveData(data: unknown): Promise<void> }>;
    disablePlugin(id: string): Promise<void>;
    enablePlugin(id: string): Promise<void>;
  };
}

/** Draws a formula as Obsidian does, and returns its text and the commands that MathJax does not know. */
const draw = (tex: string) =>
  browser.executeObsidian(async ({ obsidian }, tex) => {
    await obsidian.loadMathJax();
    const el = obsidian.renderMath(tex, true);
    activeDocument.body.append(el);
    await obsidian.finishRenderMath();
    const unknown = [...el.querySelectorAll<HTMLElement>('mjx-merror, mjx-mtext')].filter((part) => part.matches('mjx-merror') || getComputedStyle(part).color === 'rgb(255, 0, 0)');
    // MathJax puts an invisible sign after the name of a function.
    const result = { text: el.textContent.replaceAll('\u2061', ''), unknown: unknown.map((part) => part.textContent) };
    el.remove();
    return result;
  }, tex);

const has = (command: string) => spawnSync(command, ['--version'], { stdio: 'ignore' }).status === 0;
const TYPST = process.env['TYPST'] ?? 'typst';

describe('math commands', function () {
  this.timeout(120_000);

  it('draws the common commands', async () => {
    expect((await draw(R`${COMMON}+\text{\emph{a}}`)).unknown).toEqual([]);
  });

  it('takes commands from the settings, and keeps the trust of the figures there', async () => {
    const data = () =>
      browser.executeObsidian(({ app }) => (app as unknown as Plugins).plugins.plugins['draftar']!.loadData());
    await browser.executeObsidian(async ({ app }) => {
      await (app as unknown as Plugins).plugins.plugins['draftar']!.saveData({ trust: { 'a.md': ['x'] } });
      const { setting } = app as unknown as { setting: { open(): void; openTabById(id: string): void } };
      setting.open();
      setting.openTabById('draftar');
    });
    const main = await browser.getWindowHandle();
    // Obsidian opens the settings in a window of their own.
    await browser.waitUntil(async () => (await browser.getWindowHandles()).length > 1);
    await browser.switchToWindow((await browser.getWindowHandles()).find((handle) => handle !== main)!);
    const area = browser.$('.vertical-tab-content textarea');
    const tab = browser.$('.vertical-tab-content');
    await area.waitForDisplayed();
    await area.setValue(OWN);
    await area.addValue('\nnonsense');
    await browser.waitUntil(async () => (await tab.getText()).includes('is not saved: nonsense'));
    await area.setValue(OWN);
    await browser.waitUntil(async () => !(await tab.getText()).includes('nonsense'));
    await browser.switchToWindow(main);
    await browser.executeObsidian(({ app }) => (app as unknown as { setting: { close(): void } }).setting.close());
    expect(await data()).toEqual({ trust: { 'a.md': ['x'] }, commands: OWN });
    expect(await draw(R`\Reals\tr\pair{x}`)).toEqual({ text: 'ℝtr⟨0,𝑥⟩', unknown: [] });
  });

  it('reads them again when the plugin starts', async () => {
    await draw(R`\renewcommand{\Reals}{no}`);
    await browser.executeObsidian(async ({ app }) => {
      const { plugins } = app as unknown as Plugins;
      await plugins.disablePlugin('draftar');
      await plugins.enablePlugin('draftar');
    });
    await browser.waitUntil(async () => (await draw(R`\Reals`)).text === 'ℝ');
  });

  it('shows no space after the name of a theorem with a label', async () => {
    await obsidianPage.write('commands.md', NOTE);
    await obsidianPage.openFile('commands.md');
    await browser.waitUntil(async () => (await browser.execute(() => document.querySelector('.mod-active .lp-name')?.textContent)) === 'Decay');
  });

  for (const [format, folder, extension, program, args] of [
    ['latex', 'LaTeX', 'tex', 'pdflatex', ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error']],
    ['typst', 'Typst', 'typ', TYPST, ['compile']],
  ] as const) {
    it(`writes them as ${folder} that compiles`, async function () {
      await browser.executeObsidianCommand(`draftar:export-${format}`);
      await browser.$('.draftar-export').waitForDisplayed();
      expect(await browser.execute(() => [...document.querySelectorAll('.draftar-export ul:not(.draftar-export-notes) li')].map((el) => el.textContent))).toEqual([]);
      await browser.$('.draftar-export .mod-cta').click();
      await browser.waitUntil(async () => !(await browser.$('.draftar-export').isExisting()));
      const target = mkdtempSync(join(tmpdir(), 'draftar-test-'));
      cpSync(join(obsidianPage.getVaultPath(), `commands (${folder})`), target, { recursive: true });
      const file = `commands.${extension}`;
      expect(readFileSync(join(target, file), 'utf8')).toContain(format === 'latex' ? R`$x \in \mathbb{R}^n$` : 'attach(bb(R), t: n)');
      if (!has(program)) this.skip();
      const run = spawnSync(program, [...args, file], { cwd: target, encoding: 'latin1' });
      if (run.status !== 0) throw new Error(`${target}\n${run.stdout.slice(-2000)}${run.stderr}`);
      if (process.env['KEEP']) console.log(target);
      else rmSync(target, { recursive: true, force: true });
    });
  }
});
