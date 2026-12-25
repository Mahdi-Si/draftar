import { createHash } from 'node:crypto';
import { historyField } from '@codemirror/commands';
import { MapMode, type ChangeSet, type EditorState, type Extension, type Text, type Transaction } from '@codemirror/state';
import { ViewPlugin, type EditorView, type PluginValue, type ViewUpdate } from '@codemirror/view';
import { editorInfoField, Events, type App, type EventRef, type Plugin } from 'obsidian';
import { findData, liveSections, parseLive, type LiveSection, type Program } from './block';

/** Marks the plugin's own changes in the editor. */
export const EDIT_ORIGIN = 'draftar';
const RENEW_DELAY_MS = 500;

const hash = (code: string) => createHash('sha256').update(code).digest('base64');

/** The undo history as a hash, or nothing when it is empty. */
function historyHash(state: EditorState): string | undefined {
  const { history } = state.toJSON({ history: historyField }) as {
    history?: { done: unknown[]; undone: unknown[] };
  };
  return history && history.done.length + history.undone.length > 0 ? hash(JSON.stringify(history)) : undefined;
}

/**
 * What the author allowed: the code, whether it is a widget, the start values of a widget, and the paths of the
 * data files. The content of the data files can change later, and a widget can run text from it as code. A scene
 * cannot run text, so its parameters do not count.
 */
interface Grant {
  hash: string;
  /** Nothing while the settings are wrong. */
  rights?: string[];
}

/** No path in a vault starts with a slash. */
const WIDGET = '/widget';

const grantOf = ({ code, data, isWidget, values = '{}' }: Program) => ({
  // JSON has no zero character, so only one pair of values and code gives this text.
  hash: hash(isWidget ? `${values}\0${code}` : code),
  rights: [...(isWidget ? [WIDGET] : []), ...data.map(({ path }) => path).sort()],
});
/** What the settings file keeps. */
const write = ({ hash: code, rights = [] }: Grant) => (rights.length === 0 ? code : JSON.stringify([code, ...rights]));
const entryOf = (program: Program) => write(grantOf(program));

function read(entry: string): Required<Grant> {
  const [code, ...rights] = entry.startsWith('[') ? (JSON.parse(entry) as [string, ...string[]]) : [entry];
  return { hash: code, rights };
}

function grantIn(app: App, { source }: LiveSection, path: string): Grant | undefined {
  try {
    const block = parseLive(source);
    if (block.src !== undefined) return undefined;
    const { code, widget } = block;
    return grantOf({ code, data: findData(app, block, path), isWidget: widget !== undefined, values: JSON.stringify(widget?.values) });
  } catch {
    // Wrong settings do not change the code below them.
    const rule = /^---\s*$/m.exec(source);
    return rule ? { hash: hash(source.slice(rule.index + rule[0].length + 1)) } : undefined;
  }
}

/**
 * Remembers which code the author allowed to run in which note. The figure code of a note is
 * stored as hashes, so any change from outside the editor makes the plugin ask again.
 */
export class Trust extends Events {
  private notes = new Map<string, string[]>();
  private loading?: Promise<void>;
  private loaded = false;
  private readonly editors = new Set<EditWatcher>();
  private timer?: number;
  /** Undo histories of closed editors that hold only the author's own changes. */
  readonly ownHistories = new Set<string>();
  /** Code with pasted text that the author did not allow. Redo can bring it back. */
  private readonly pasted = new Set<string>();

  constructor(
    private readonly plugin: Plugin,
    private readonly onError: (error: unknown) => void,
  ) {
    super();
  }

  /** `trusted` comes after the author allowed code to run, with the path of its note. */
  on(name: 'trusted', callback: (path: string) => unknown): EventRef {
    return super.on(name, callback as (...data: unknown[]) => unknown);
  }

  load(): Promise<void> {
    this.loading ??= this.plugin.loadData().then((data: { trust?: Record<string, string[]> } | null) => {
      this.notes = new Map(Object.entries(data?.trust ?? {}));
      this.loaded = true;
    });
    return this.loading;
  }

  /** Call `load` first. */
  has(path: string, program: Program): boolean {
    this.renewAll();
    return this.notes.get(path)?.includes(entryOf(program)) ?? false;
  }

  add(path: string, program: Program): void {
    this.pasted.delete(grantOf(program).hash);
    if (!this.has(path, program)) this.set(path, [...(this.notes.get(path) ?? []), entryOf(program)]);
    this.trigger('trusted', path);
  }

  /** Obsidian reports a rename only when it did the rename itself. */
  move(from: string, to: string): void {
    const hashes = this.notes.get(from);
    if (!hashes) return;
    this.notes.delete(from);
    this.set(to, hashes);
  }

  /** Keeps the trust of a figure while the author edits its code. */
  readonly extension: Extension = ViewPlugin.define((view) => new EditWatcher(this, view));

  /** Waits for a pause in typing, so that not every key writes the settings file. */
  schedule(editor: EditWatcher): void {
    this.editors.add(editor);
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.renewAll(), RENEW_DELAY_MS);
  }

  /** Must run before any check, because Obsidian draws a figure at once when the cursor leaves its code. */
  renewAll(): void {
    window.clearTimeout(this.timer);
    for (const editor of this.editors) editor.flush();
    this.editors.clear();
  }

  /** Remembers the code that a paste gives a figure, and what the author then makes of it. */
  markPasted(path: string, before: Text, after: Text, isPaste: boolean): void {
    if (!isPaste && this.pasted.size === 0) return;
    const hashesIn = (text: Text) => liveSections(text.toString()).flatMap((section) => grantIn(this.plugin.app, section, path)?.hash ?? []);
    const old = hashesIn(before);
    if (!isPaste && !old.some((code) => this.pasted.has(code))) return;
    const allowed = this.notes.get(path)?.map((entry) => read(entry).hash) ?? [];
    for (const code of hashesIn(after)) if (!old.includes(code) && !allowed.includes(code)) this.pasted.add(code);
  }

  /** Moves the trust of each figure that the author edited to its new code. */
  renew(path: string, before: Text, changes: ChangeSet): void {
    if (!this.loaded) {
      void this.load().then(() => this.renew(path, before, changes));
      return;
    }
    const known = this.notes.get(path);
    if (!known?.length) return;
    const after = changes.apply(before);
    const sections = liveSections(after.toString());
    const { app } = this.plugin;
    const grants = sections.map((section) => grantIn(app, section, path));
    /** While its settings are wrong, a figure keeps every right that its code had. */
    const covers = (grant: Grant | undefined, entry: string) =>
      grant !== undefined && (grant.rights ? write(grant) === entry : read(entry).hash === grant.hash);
    let hashes = known;
    for (const section of liveSections(before.toString())) {
      const grant = grantIn(app, section, path);
      const old = known.filter((entry) => covers(grant, entry));
      if (old.length === 0) continue;
      // The place is lost when the opening fence was deleted or replaced: that is another figure.
      const at = changes.mapPos(before.line(section.block.start + 1).from, 1, MapMode.TrackAfter);
      if (at === null) continue;
      const line = after.lineAt(at).number - 1;
      const next = grants[sections.findIndex(({ block }) => block.start === line)];
      if (!next || this.pasted.has(next.hash)) continue;
      for (const entry of old) {
        const { rights } = read(entry);
        // The dialog names the rights, so a new one asks again.
        if (next.rights?.some((right) => !rights.includes(right))) continue;
        const renewed = write({ rights, ...next });
        if (renewed === entry) continue;
        hashes = hashes.filter((other) => other !== entry || grants.some((used) => covers(used, entry)));
        if (!hashes.includes(renewed)) hashes = [...hashes, renewed];
      }
    }
    if (hashes !== known) this.set(path, hashes);
  }

  private set(path: string, hashes: string[]): void {
    this.notes.set(path, hashes);
    this.save().catch(this.onError);
  }

  private async save(): Promise<void> {
    const data = (await this.plugin.loadData()) as object | null;
    await this.plugin.saveData({ ...data, trust: Object.fromEntries(this.notes) });
  }
}

/** The input of the reader that the browser is handling right now. */
function currentEvent(): Event | undefined {
  // The main window holds the event also for a pop-out window, because the plugin and the editor run there.
  // The browser marks `event` as deprecated, but nothing else tells what started a change.
  return (window as { event?: Event }).event;
}

/** Whether the browser is handling a key, a click or another input of the reader right now. */
function isInputHandled({ dom }: EditorView): boolean {
  const event = currentEvent();
  return event instanceof UIEvent || event instanceof (dom.win as Window & typeof globalThis).UIEvent;
}

/** Pasted or dropped text can come from anywhere, so the author may not have read it. */
const isPaste = (transaction: Transaction) =>
  ['input.paste', 'input.drop', 'move.drop'].some((event) => transaction.isUserEvent(event)) || /^(?:paste|drop)$/.test(currentEvent()?.type ?? '');

/** Collects the author's own changes in one editor. */
class EditWatcher implements PluginValue {
  private edits?: { path: string; before: Text; changes: ChangeSet };
  /** True when the undo history may hold text from outside this editor. */
  private mixed: boolean;

  constructor(
    private readonly trust: Trust,
    private readonly view: EditorView,
  ) {
    // Obsidian gives a note its old history again. Nobody watched the changes in an unknown one, for
    // example from before the plugin was turned on.
    const known = historyHash(view.state);
    this.mixed = known !== undefined && !trust.ownHistories.has(known);
  }

  update({ transactions, startState }: ViewUpdate): void {
    for (const transaction of transactions) {
      if (!transaction.docChanged) continue;
      const path = startState.field(editorInfoField, false)?.file?.path;
      if (path !== undefined) {
        const isPasted = isPaste(transaction);
        if (isPasted) this.flush();
        this.trust.markPasted(path, transaction.startState.doc, transaction.newDoc, isPasted);
        if (isPasted) continue;
      }
      if (path === undefined || !this.isByAuthor(transaction)) {
        this.flush();
        // Obsidian also sets the text that is already there, for example when it opens a note.
        this.mixed ||= !transaction.newDoc.eq(transaction.startState.doc);
        continue;
      }
      if (this.edits) this.edits.changes = this.edits.changes.compose(transaction.changes);
      else this.edits = { path, before: transaction.startState.doc, changes: transaction.changes };
      this.trust.schedule(this);
    }
  }

  destroy(): void {
    const own = this.mixed ? undefined : historyHash(this.view.state);
    if (own !== undefined) this.trust.ownHistories.add(own);
    this.flush();
  }

  flush(): void {
    const { edits } = this;
    this.edits = undefined;
    if (edits) this.trust.renew(edits.path, edits.before, edits.changes);
  }

  private isByAuthor(transaction: Transaction): boolean {
    if (['input', 'delete', 'move', EDIT_ORIGIN].some((event) => transaction.isUserEvent(event))) return true;
    if (['undo', 'redo'].some((event) => transaction.isUserEvent(event))) return !this.mixed;
    // Obsidian uses `set` for text from the file, which another program or another tab changed.
    if (transaction.isUserEvent('set')) return false;
    // Enter and the comment command have no name. Both happen while a key or a click is handled, which
    // a change by another plugin does not, and both change only lines with a cursor or selection.
    if (!isInputHandled(this.view)) return false;
    const { doc, selection } = transaction.startState;
    let near = true;
    transaction.changes.iterChangedRanges((from, to) => {
      near &&= selection.ranges.some((range) => from >= doc.lineAt(range.from).from && to <= doc.lineAt(range.to).to);
    });
    return near;
  }
}
