import { FuzzySuggestModal, MarkdownView, type App, type Editor, type Plugin } from 'obsidian';
import { liveSections, parseLive } from '../figures/block';
import type { FigureHost } from '../figures/host';
import { starters } from '../figures/starters';
import { EDIT_ORIGIN } from '../figures/trust';
import { scanPaper } from '../index/scan';
import { isPaper } from '../paper';

type Starter = (typeof starters)[number];

class StarterModal extends FuzzySuggestModal<Starter> {
  constructor(
    app: App,
    private readonly choose: (starter: Starter) => void,
  ) {
    super(app);
    this.setPlaceholder('Choose a figure to start from');
  }

  getItems(): Starter[] {
    return [...starters];
  }

  getItemText({ name }: Starter): string {
    return name;
  }

  onChooseItem(starter: Starter): void {
    this.choose(starter);
  }
}

/** Puts the starter below the block that holds the cursor, and gives it an ID that the note does not use. */
function insert(host: FigureHost, editor: Editor, path: string, { text }: Starter): void {
  const note = editor.getValue();
  const { blocks, labels, frontmatterEnd } = scanPaper(note);
  const cursor = editor.getCursor().line;
  const around = blocks.find(
    ({ start, end, idLine = 0, nested }) => !nested && start <= cursor && cursor <= Math.max(end, idLine),
  );
  const line = around ? Math.max(around.end, around.idLine ?? 0) : Math.max(cursor, frontmatterEnd);

  const id = /\^(\S+)\s*$/.exec(text)![1]!;
  let free = id;
  for (let n = 2; labels.has(free); n++) free = `${id}-${n}`;
  const figure = text.trim().replace(/\^\S+$/, `^${free}`);

  // The plugin wrote this code, so the author does not have to allow it.
  host.trust.add(path, { code: parseLive(liveSections(figure)[0]!.source).code, data: [], isWidget: false });
  const lineAt = (n: number) => (n >= 0 && n <= editor.lastLine() ? editor.getLine(n).trim() : undefined);
  const above = lineAt(line) ? '\n\n' : lineAt(line - 1) ? '\n' : '';
  // An ID needs an empty line below it.
  const inserted = above + figure + (lineAt(line + 1) === '' ? '' : '\n');
  // The spaces of an empty line go, because they would indent the fence.
  const to = { line, ch: editor.getLine(line).length };
  const from = lineAt(line) ? to : { line, ch: 0 };
  editor.transaction({ changes: [{ from, to, text: inserted }] }, EDIT_ORIGIN);
  editor.setCursor({ line: line + (above + figure).split('\n').length, ch: 0 });
}

export function registerInsertFigure(plugin: Plugin, host: FigureHost): void {
  plugin.addCommand({
    id: 'insert-live-figure',
    name: 'Insert live figure',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!file || !isPaper(plugin.app, file) || !(context instanceof MarkdownView)) return false;
      if (!checking) {
        new StarterModal(plugin.app, (starter) => {
          void host.trust.load().then(() => {
            // The view can show another note by now.
            if (context.file === file) insert(host, editor, file.path, starter);
          });
        }).open();
      }
      return true;
    },
  });
}
