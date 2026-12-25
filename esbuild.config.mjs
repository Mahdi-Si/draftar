import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

/** Limits the memory of a WebAssembly module to 512 MB, so that a file cannot make it take 4 GB. */
function limitMemory(code) {
  for (let at = 8; at < code.length; ) {
    const section = at++;
    let size = 0;
    for (let shift = 0, byte = 128; byte & 128; shift += 7) size |= ((byte = code[at++]) & 127) << shift;
    // One memory without a limit. The limit counts pages of 64 KB, as LEB128.
    if (code[section] === 5 && code[at] === 1 && code[at + 1] === 0) {
      return Buffer.concat([code.subarray(0, section), Buffer.from([5, size + 2, 1, 1]), code.subarray(at + 2, at + size), Buffer.from([0x80, 0x40]), code.subarray(at + size)]);
    }
    at += size;
  }
  throw new Error('The memory of the bibliography parser changed. Check that it has a limit.');
}
/** Compresses WebAssembly, which halves its share of main.js. */
const wasm = {
  name: 'wasm',
  setup: ({ onLoad }) =>
    onLoad({ filter: /\.wasm$/ }, async ({ path: file }) => ({
      contents: `export default '${gzipSync(limitMemory(await readFile(file)), { level: 9 }).toString('base64')}';`,
    })),
};
/** Loads hyphenation patterns as JSON text. V8 skips over a string, but it reads these big literals twice at every start. */
const patterns = {
  name: 'patterns',
  setup: ({ onLoad }) =>
    onLoad({ filter: /[\\/]hyphen[\\/]patterns[\\/]/ }, async ({ path: file }) => ({
      contents: JSON.stringify((await import(pathToFileURL(file).href)).default),
      loader: 'text',
    })),
};
/** Bundles the program of the HTML export as text. It runs in a browser, where a small file stands in for Obsidian. */
const program = {
  name: 'program',
  setup: ({ onResolve, onLoad }) => {
    onResolve({ filter: /\?program$/ }, ({ path: file, resolveDir }) => ({ path: path.join(resolveDir, file.split('?')[0]), namespace: 'program' }));
    onLoad({ filter: /./, namespace: 'program' }, async ({ path: file }) => {
      const { outputFiles } = await build({
        entryPoints: [file],
        bundle: true,
        write: false,
        format: 'iife',
        target: 'es2022',
        minify: true,
        alias: { obsidian: path.join(path.dirname(file), 'obsidian.ts') },
      });
      return { contents: outputFiles[0].text, loader: 'text' };
    });
  },
};
// Obsidian installs only main.js, so the licences of the fonts and packages travel inside it.
const licences = await Promise.all(
  [
    ...['NOTICE', 'LICENSE-GUST', 'LICENSE-Apache-2.0'].map((name) => `src/fonts/${name}.txt`),
    'src/reading/NOTICE.txt',
    'src/cite/NOTICE.txt',
    'src/pages/NOTICE.txt',
    ...['acorn/LICENSE', 'gifenc/LICENSE.md', 'hyphen/LICENSE', '@pagedjs/fragmentainers/LICENSE', '@retorquere/bibtex-parser/LICENSE'].map((file) => `node_modules/${file}`),
  ].map(async (file) => `${file}\n\n${await readFile(file, 'utf8')}`),
);

const { metafile } = await build({
  entryPoints: ['src/main.ts'],
  outfile: 'main.js',
  bundle: true,
  format: 'cjs',
  target: 'es2024',
  minify: true,
  plugins: [wasm, patterns, program],
  banner: { js: `/*\n${licences.join('\n')}*/` },
  loader: { '.woff2': 'dataurl', '.css': 'text', '.md': 'text' },
  // Obsidian supplies these at run time.
  external: ['obsidian', 'electron', 'node:*', '@codemirror/*', '@lezer/*'],
  logLevel: 'warning',
  metafile: true,
});

// esbuild escapes every character outside ASCII, except in a regular expression. One such character makes
// V8 store all of main.js with two bytes per character, which slows every start.
const code = await readFile('main.js', 'utf8');
const [found] = /.{0,40}[^\0-\x7f]/.exec(code) ?? [];
if (found) throw new Error(`Write the last character as \\u… in the regular expression: ${found}`);

for (const file of Object.keys(metafile.inputs)) {
  const [folder] = /^node_modules\/(?:@[^/]+\/)?[^/]+\//.exec(file) ?? [];
  if (folder && !code.includes(`${folder}LICENSE`)) throw new Error(`Add the licence of ${folder} to main.js.`);
}
