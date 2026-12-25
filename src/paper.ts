import { Events, MarkdownView, Notice, type App, type FrontMatterCache, type Plugin, type TFile } from 'obsidian';
import { loadFonts, unloadFonts } from './fonts/text';
import { isTemplate, template, type Template } from './templates';

export const PAPER_CLASS = 'draftar';

/** Sends `change` when notes became papers or stopped, or when the numbers in a linked note can be different. */
export const papers = new Events();

/** The look that each paper view has now. */
const looks = new WeakMap<MarkdownView, Template>();
/** Version of the file format in docs/format.md. */
const FORMAT = 1;

/** Open papers with a template name that does not exist, so that each one gives one notice. */
const unknown = new Set<TFile>();
/** Open papers in a newer format than this plugin knows. */
const newer = new Set<TFile>();

/** Papers that a surface could not show. Each one stays off until its last tab closes. */
const failed = new Set<TFile>();

const lastProperties = new WeakMap<TFile, FrontMatterCache | undefined>();

/** The properties of a note. After each save, Obsidian has none until it has read the note again, and then the last ones count. */
export function readProperties(app: App, file: TFile | null): FrontMatterCache | undefined {
  const cache = file && app.metadataCache.getFileCache(file);
  if (cache) lastProperties.set(file, cache.frontmatter);
  return file ? lastProperties.get(file) : undefined;
}

/** A note is a paper when its frontmatter has the `paper` property, whatever the value. */
export function isPaper(app: App, file: TFile | null): file is TFile {
  return file !== null && !failed.has(file) && readProperties(app, file)?.['paper'] !== undefined;
}

/** Turns paper mode off for a note after an error, so that the note stays editable. */
export function turnOff(file: TFile, error: unknown): void {
  if (failed.has(file)) return;
  failed.add(file);
  console.error(error);
  // The error can come from the middle of an editor update, which must end first.
  window.setTimeout(() => {
    new Notice(`Paper mode is off for “${file.basename}” because of an error. Close the note and open it to try again.`);
    papers.trigger('change');
  });
}

/** Shows the notice when something becomes wrong with an open note, and not again while it stays wrong. */
function warnOnce(files: Set<TFile>, file: TFile, isWrong: boolean, message: string): void {
  if (!isWrong) files.delete(file);
  else if (!files.has(file)) {
    files.add(file);
    new Notice(message);
  }
}

/** Errors of single blocks that the console already shows. */
const reported = new Set<string>();

/** Decorates one block. When that fails, the block keeps Obsidian's look, and the rest of the note stays a paper. */
export function tryBlock(decorate: () => void): void {
  try {
    decorate();
  } catch (error) {
    // The editor tries again after every key, so each error comes once.
    if (!reported.has(String(error))) console.error(error);
    reported.add(String(error));
  }
}

/** Keeps the paper class on the content element of every paper view, in all windows. */
export function registerPaperClass(plugin: Plugin): void {
  const { app } = plugin;
  const refreshAll = () => {
    app.workspace.iterateAllLeaves(({ view }) => {
      if (view instanceof MarkdownView) view.editor.refresh();
    });
  };
  const setClasses = (enabled: boolean) => {
    const open = new Set<TFile>();
    let changed = false;
    app.workspace.iterateAllLeaves(({ view }) => {
      if (!enabled) unloadFonts(view.containerEl.doc);
      if (!(view instanceof MarkdownView)) return;
      if (view.file) open.add(view.file);
      const { file } = view;
      const paper = enabled && isPaper(app, file);
      const { paper: name, 'paper-format': format } = readProperties(app, file) ?? {};
      const old = looks.get(view);
      const next = paper ? template({ template: name }) : undefined;
      if (old !== next) {
        changed = true;
        view.contentEl.toggleClass(PAPER_CLASS, paper);
        for (const property of Object.keys(old?.look ?? {})) view.contentEl.style.removeProperty(property);
        if (next) {
          view.contentEl.setCssProps({ ...next.look });
          looks.set(view, next);
        } else looks.delete(view);
        view.editor.refresh(); // The editor does not notice that a class changed its line heights.
        if (!old || !next) view.previewMode.rerender(true);
      }
      if (file) {
        const isUnknown = paper && typeof name === 'string' && name !== '' && !isTemplate(name);
        warnOnce(unknown, file, isUnknown, `There is no template “${String(name)}”, so “${file.basename}” uses “article”.`);
        const isNewer = paper && Number(format) > FORMAT;
        warnOnce(newer, file, isNewer, `“${file.basename}” has a newer paper format than this version of Draftar knows. Update the plugin to see all of it.`);
      }
      if (paper) void loadFonts(view.containerEl.doc)?.then(refreshAll);
    });
    for (const files of [failed, unknown, newer]) for (const file of files) if (!open.has(file)) files.delete(file);
    if (changed) papers.trigger('change');
  };
  const update = () => setClasses(true);

  // Obsidian runs the last cleanup first, so the events below are off before this removes the classes.
  plugin.register(() => setClasses(false));
  app.workspace.onLayoutReady(update);
  plugin.registerEvent(app.workspace.on('layout-change', update));
  plugin.registerEvent(app.workspace.on('file-open', update));
  plugin.registerEvent(app.metadataCache.on('changed', update));
  // Runs after each save, and after a file appears or disappears, which can change the text of a link.
  plugin.registerEvent(app.metadataCache.on('resolved', () => papers.trigger('change')));
  plugin.registerEvent(papers.on('change', update));
}
