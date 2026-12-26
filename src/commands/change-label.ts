import { getLinkpath, MarkdownView, Modal, Notice, parseLinktext, Setting, type App, type Editor, type Plugin, type TFile } from 'obsidian';
import { EDIT_ORIGIN } from '../figures/trust';
import { freeLabel, labelChange } from '../index/label';
import { scanPaper, type Block, type PaperIndex } from '../index/scan';
import { isPaper } from '../paper';

/** The start of an automatic label, for each kind of block that can have a number. */
const STARTS = { equation: 'eq', figure: 'fig', table: 'tbl', theorem: 'thm', heading: 'sec' } as const;
/** Notes that the dialog names before it only counts the rest. */
const MAX_NOTES = 10;

const canHaveNumber = (block: Block): block is Block & { kind: keyof typeof STARTS } =>
  block.kind in STARTS && !(block.kind === 'heading' && block.id?.toLowerCase().startsWith('nonum'));

/** The innermost block that can have a number at this line. The caption of a table and the line of a label count, too. */
function blockAt({ blocks }: PaperIndex, line: number) {
  return blocks.filter(canHaveNumber).findLast((block) => {
    const hasCaption = block.kind === 'table' && block.caption !== undefined;
    const { start } = hasCaption ? blocks.findLast(({ kind, start }) => kind === 'caption' && start < block.start)! : block;
    return start <= line && line <= Math.max(block.end, block.idLine ?? 0);
  });
}

/** Whether a link to the ID of the block leads to it, and not to a later block with the same ID. */
const isLinked = ({ labels }: PaperIndex, block: Block) => block.id !== undefined && labels.get(block.id.toLowerCase()) === block;

/** The other notes with a link to this block ID. */
function linkingNotes({ metadataCache }: App, file: TFile, id: string): string[] {
  return Object.keys(metadataCache.resolvedLinks).filter((source) => {
    if (source === file.path || !metadataCache.resolvedLinks[source]![file.path]) return false;
    const { links = [], embeds = [], frontmatterLinks = [] } = metadataCache.getCache(source) ?? {};
    return [...links, ...embeds, ...frontmatterLinks].some(({ link }) => {
      const { path, subpath } = parseLinktext(link);
      return subpath.toLowerCase() === `#^${id.toLowerCase()}` && metadataCache.getFirstLinkpathDest(path, source) === file;
    });
  });
}

class LabelModal extends Modal {
  private readonly input: HTMLInputElement;

  constructor(app: App, file: TFile, index: PaperIndex, block: NonNullable<ReturnType<typeof blockAt>>, choose: (label: string) => void) {
    super(app);
    this.setTitle('Change label');
    const { kind, id } = block;
    const start = kind === 'theorem' || kind === 'heading' ? '' : `${STARTS[kind]}-`;
    // The browser does not submit a form while a text in it has a problem.
    const form = this.contentEl.createEl('form');
    const { infoEl, controlEl } = new Setting(form).setName('Label').setDesc('Letters from a to z, digits and hyphens.');
    infoEl.id = 'draftar-label-name';
    const input = (this.input = controlEl.createEl('input', {
      type: 'text',
      value: id ?? freeLabel(index, STARTS[kind], block.start, block.title ?? block.caption),
      attr: { spellcheck: 'false', 'aria-labelledby': infoEl.id, 'aria-describedby': 'draftar-label-result draftar-label-notes' },
    }));
    const result = form.createEl('p', { attr: { id: 'draftar-label-result' } });
    const problem = form.createEl('p', { cls: 'mod-warning', attr: { role: 'status' } });

    const notes = id !== undefined && isLinked(index, block) ? linkingNotes(app, file, id) : [];
    if (notes.length > 0) {
      const names = notes.slice(0, MAX_NOTES).map((path) => `“${path.replace(/\.md$/, '')}”`);
      if (notes.length > MAX_NOTES) names.push(`${notes.length - MAX_NOTES} more`);
      form.createEl('p', {
        text: `Other notes link to ^${id}: ${names.join(', ')}. Draftar does not change those links.`,
        attr: { id: 'draftar-label-notes' },
      });
    }

    let label = '';
    const update = () => {
      const typed = input.value.trim();
      label = typed.toLowerCase().startsWith(start) ? typed : start + typed;
      const user = index.labels.get(label.toLowerCase());
      let text = '';
      if (label.length === start.length) text = 'Type a label.';
      else if (!/^[a-z0-9-]+$/i.test(label)) text = 'A label can have only letters from a to z, digits and hyphens.';
      else if (user && user !== block) text = 'Another block in this note has this label.';
      else if (kind === 'heading' && /^nonum/i.test(label)) text = 'A section with a label that starts with “nonum” has no number.';
      result.setText(`The label will be ^${label}`);
      problem.setText(text);
      input.setCustomValidity(text);
    };
    input.addEventListener('input', update);
    update();

    new Setting(form).addButton((button) => button.setButtonText('Change').setCta());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.close();
      choose(label);
    });
  }

  onOpen(): void {
    this.input.select();
  }
}

/**
 * The changes that give the block another label and take the links in this note along, or null when the label
 * would not stay on this block alone.
 * shortcut: an embed such as `![[#^eq-energy]]` keeps the old label; change it when `references` has embeds.
 */
function relabel(app: App, file: TFile, note: string, index: PaperIndex, block: Block, label: string) {
  const old = block.id!;
  const lines = note.split('\n');
  const places = [{ line: block.idLine!, ch: lines[block.idLine!]!.lastIndexOf(`^${old}`) + 1 }];
  if (isLinked(index, block)) {
    for (const { path, id, line, start } of index.references) {
      if (index.labels.get(id.toLowerCase()) !== block) continue;
      if (path && app.metadataCache.getFirstLinkpathDest(getLinkpath(path), file.path) !== file) continue;
      places.push({ line, ch: lines[line]!.indexOf(id, lines[line]!.indexOf('#^', start) + 2) });
    }
  }
  // From right to left, because each change moves the text behind it.
  for (const { line, ch } of places.toSorted((a, b) => b.ch - a.ch)) {
    lines[line] = lines[line]!.slice(0, ch) + label + lines[line]!.slice(ch + old.length);
  }

  const { blocks, labels } = scanPaper(lines.join('\n'));
  const at = index.blocks.indexOf(block);
  const isSafe =
    blocks.length === index.blocks.length &&
    blocks.every(({ kind, start, id }, n) => {
      const before = index.blocks[n]!;
      return kind === before.kind && start === before.start && id === (n === at ? label : before.id);
    }) &&
    labels.get(label.toLowerCase()) === blocks[at] &&
    [...index.labels].every(([id, before]) => before === block || blocks.indexOf(labels.get(id)!) === index.blocks.indexOf(before));
  return isSafe ? places.map(({ line, ch }) => ({ from: { line, ch }, to: { line, ch: ch + old.length }, text: label })) : null;
}

function change(app: App, file: TFile, editor: Editor, note: string, index: PaperIndex, block: Block, label: string): void {
  if (label === block.id) return;
  let changes;
  if (block.id === undefined) {
    const place = labelChange(note, block, label);
    changes = place && [{ from: place, text: place.text }];
  } else {
    changes = relabel(app, file, note, index, block, label);
  }
  if (changes) editor.transaction({ changes }, EDIT_ORIGIN);
  else new Notice(`Draftar cannot put ^${label} on this block alone, so it changed nothing. An empty line above and below the block can help.`);
}

export function registerChangeLabel(plugin: Plugin): void {
  const { app } = plugin;
  plugin.addCommand({
    id: 'change-label',
    name: 'Change label',
    editorCheckCallback: (checking, editor, context) => {
      const { file } = context;
      if (!isPaper(app, file) || !(context instanceof MarkdownView)) return false;
      const note = editor.getValue();
      const index = scanPaper(note);
      const block = blockAt(index, editor.getCursor().line);
      if (!block) return false;
      if (!checking) {
        new LabelModal(app, file, index, block, (label) => {
          // The view can show another note by now, and a sync can change this one.
          if (context.file !== file || editor.getValue() !== note) {
            new Notice('The note changed while the dialog was open, so Draftar did not change the label.');
            return;
          }
          change(app, file, editor, note, index, block, label);
          editor.focus();
        }).open();
      }
      return true;
    },
  });
}
