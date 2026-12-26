import type { EditorView } from '@codemirror/view';
import { MarkdownView, Notice, type App, type Editor, type Plugin, type TFile } from 'obsidian';
import { revealImage } from '../editor/captions';
import { freeLabel } from '../index/label';
import { IMAGE_FILE, scanPaper } from '../index/scan';
import { isPaper } from '../paper';
import { openChooser } from './choose';
import { insertBlock } from './insert';

const CAPTION = 'Caption';

/** Puts the picture below the block that holds the cursor, and selects its caption. */
function insert({ fileManager, metadataCache }: App, editor: Editor, path: string, picture: TFile): void {
  let image = `!${fileManager.generateMarkdownLink(picture, path, undefined, CAPTION)}`;
  const isWiki = image.startsWith('![[');
  if (!isWiki) {
    // Obsidian escapes only the spaces, and then a name with a percent sign or one bracket gives a broken link.
    const written = image.slice(`![${CAPTION}](`.length, -1).replaceAll('%20', ' ');
    const target = picture.path.includes('%') ? metadataCache.fileToLinktext(picture, path) : written;
    const address = target.replace(/[ %()[\]]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
    image = `![${CAPTION}](${address})`;
  }
  // Obsidian reads the text after a `#` as a heading in the file, also when it is escaped.
  if (image.includes('#') || scanPaper(image).blocks[0]?.kind !== 'figure') {
    new Notice(`Draftar cannot link to “${picture.path}”. Take the characters #, | and ] out of its path, and try again.`);
    return;
  }
  const label = freeLabel(scanPaper(editor.getValue()), 'fig', editor.getCursor().line, picture.basename);
  // The name of the file can hold the same word.
  const start = isWiki ? image.lastIndexOf(CAPTION) : '!['.length;
  insertBlock(editor, image, label, start, start + CAPTION.length);
  editor.focus();
  // Without this, Obsidian writes the typed text behind the picture and not into its caption.
  const [from, to] = [editor.getCursor('from'), editor.getCursor('to')];
  revealImage((editor as Editor & { cm: EditorView }).cm, editor.posToOffset(from));
  editor.setSelection(from, to);
}

export function registerInsertPicture(plugin: Plugin): void {
  const { app } = plugin;
  plugin.addCommand({
    id: 'insert-figure',
    name: 'Insert figure',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!isPaper(app, file) || !(context instanceof MarkdownView)) return false;
      if (!checking) {
        openChooser(app, {
          items: app.vault
            .getFiles()
            .filter(({ extension }) => IMAGE_FILE.test(`.${extension}`))
            .sort((a, b) => b.stat.mtime - a.stat.mtime),
          row: ({ path }) => ({ title: path }),
          placeholder: 'Search for a picture',
          empty: 'This vault has no pictures yet.',
          choose: (picture) => {
            // The view can show another note by now.
            if (context.file === file) insert(app, editor, file.path, picture);
          },
        });
      }
      return true;
    },
  });
}
