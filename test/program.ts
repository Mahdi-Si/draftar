import path from 'node:path';
import { build, type Plugin } from 'esbuild';

/** Bundles the worker that reads a bibliography as text, as in the build of the plugin. */
export const program: Plugin = {
  name: 'program',
  setup: (bundle) => {
    bundle.onResolve({ filter: /\?program$/ }, ({ path: file, resolveDir }) => ({ path: path.join(resolveDir, file.split('?')[0]!), namespace: 'program' }));
    bundle.onLoad({ filter: /./, namespace: 'program' }, async ({ path: file }) => {
      const { outputFiles } = await build({ entryPoints: [file], bundle: true, write: false, format: 'iife' });
      return { contents: outputFiles[0]!.text, loader: 'text' };
    });
  },
};
