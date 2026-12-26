import { MarkdownView, type Editor, type Plugin } from 'obsidian';
import { liveSections, parseLive } from '../figures/block';
import type { FigureHost } from '../figures/host';
import { starters } from '../figures/starters';
import { freeLabel } from '../index/label';
import { scanPaper } from '../index/scan';
import { isPaper } from '../paper';
import { openChooser } from './choose';
import { insertBlock } from './insert';

type Starter = (typeof starters)[number];

/** Puts the starter below the block that holds the cursor, and gives it a label that the note does not use. */
function insert(host: FigureHost, editor: Editor, path: string, { text }: Starter): void {
  const [, block, words] = /^([^]*\S)\s+\^fig-(\S+)\s*$/.exec(text)!;
  const label = freeLabel(scanPaper(editor.getValue()), 'fig', editor.getCursor().line, words);
  // The plugin wrote this code, so the author does not have to allow it.
  host.trust.add(path, { code: parseLive(liveSections(block!)[0]!.source).code, data: [], isWidget: false });
  insertBlock(editor, block!, label);
}

export function registerInsertFigure(plugin: Plugin, host: FigureHost): void {
  plugin.addCommand({
    id: 'insert-live-figure',
    name: 'Insert live figure',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!file || !isPaper(plugin.app, file) || !(context instanceof MarkdownView)) return false;
      if (!checking) {
        openChooser(plugin.app, {
          items: starters,
          row: ({ name }) => ({ title: name }),
          placeholder: 'Choose a figure to start from',
          choose: (starter) =>
            void host.trust.load().then(() => {
              // The view can show another note by now.
              if (context.file === file) insert(host, editor, file.path, starter);
            }),
        });
      }
      return true;
    },
  });
}
