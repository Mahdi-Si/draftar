import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { browser } from '@wdio/globals';
import { build as bundleCode } from 'esbuild';
import type { embedImages as EmbedImages } from '../../src/export/embed';
import type { printPages as PrintPages } from '../../src/export/pdf';
import type { composePages as ComposePages, PageBlock } from '../../src/pages/composer';
import type DraftarPlugin from '../../src/main';
import type { NoteRenderer } from '../../src/pages/render';
import type { templates as Templates } from '../../src/templates';
import { program } from '../program.ts';

/** What the specs use from the page code. The plugin has no test hook: the specs bring their own build. */
interface PageCode {
  composePages: typeof ComposePages;
  printPages: typeof PrintPages;
  embedImages: typeof EmbedImages;
  templates: typeof Templates;
  /** The two-column template. */
  css: string;
  /** Renders a note of the vault. */
  render: (path: string) => Promise<PageBlock[]>;
}
interface CodeModule extends Omit<PageCode, 'render'> {
  NoteRenderer: typeof NoteRenderer;
}
export type PageWindow = Window & { pageCode: PageCode };

/** Loads the page code into Obsidian as `window.pageCode`. */
export async function loadPageCode(): Promise<void> {
  const contents = `
    export * from './src/pages/composer';
    export * from './src/pages/render';
    export * from './src/export/pdf';
    export * from './src/export/embed';
    import { templates } from './src/templates';
    export { templates };
    export const { css } = templates.twocolumn;`;
  const bundle = await bundleCode({
    stdin: { contents, resolveDir: '.', loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2024',
    loader: { '.woff2': 'dataurl', '.css': 'text' },
    plugins: [
      program,
      {
        // As in the build of the plugin.
        name: 'wasm',
        setup: (build) => build.onLoad({ filter: /\.wasm$/ }, async ({ path }) => ({ contents: gzipSync(await readFile(path)).toString('base64'), loader: 'text' })),
      },
      {
        // As in the build of the plugin.
        name: 'patterns',
        setup: (build) =>
          build.onLoad({ filter: /[\\/]hyphen[\\/]patterns[\\/]/ }, async ({ path }) => ({
            // eslint-disable-next-line no-unsanitized/method -- The path is that of an installed package.
            contents: JSON.stringify(((await import(pathToFileURL(path).href)) as { default: unknown }).default),
            loader: 'text',
          })),
      },
      {
        name: 'host',
        setup: (build) => {
          build.onResolve({ filter: /^(obsidian|electron|node:.*)$/ }, ({ path }) => ({ path, namespace: 'host' }));
          build.onLoad({ filter: /./, namespace: 'host' }, ({ path }) => ({
            contents: `module.exports = ${path === 'obsidian' ? 'window.obsidianModule' : `window.require('${path}')`}`,
          }));
        },
      },
    ],
  });
  await browser.executeObsidian(async ({ app, obsidian }, source) => {
    Object.assign(window, { obsidianModule: obsidian });
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    // eslint-disable-next-line no-unsanitized/method -- The spec runs its own build.
    const code = (await import(url)) as CodeModule;
    const { figures } = (app as unknown as { plugins: { plugins: Record<string, DraftarPlugin> } }).plugins.plugins['draftar']!;
    const pageCode: PageCode = {
      ...code,
      render: async (path) => {
        const file = app.vault.getFileByPath(path)!;
        const renderer = new code.NoteRenderer(app, figures, file);
        return (await renderer.render(await app.vault.read(file))).blocks;
      },
    };
    Object.assign(window, { pageCode });
  }, bundle.outputFiles[0]!.text);
}

/** Empty when the texts are equal. A diff of two 20-page texts takes minutes. */
export function firstDifference(actual: string, expected: string): string {
  if (actual === expected) return '';
  let at = 0;
  while (actual[at] === expected[at]) at++;
  const show = (text: string) => text.slice(Math.max(at - 20, 0), at + 60);
  return `at ${at}: got "${show(actual)}", expected "${show(expected)}"`;
}
