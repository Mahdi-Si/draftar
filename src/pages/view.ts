import { Component, debounce, ItemView, MarkdownRenderer, MarkdownView, TFile, type App, type Plugin, type TAbstractFile, type WorkspaceLeaf } from 'obsidian';
import type { FigureHost } from '../figures/host';
import { loadFonts } from '../fonts/text';
import type { PaperNote } from '../index/note';
import { isPaper, papers } from '../paper';
import { handleCitations } from '../reading/citations';
import { composePages, pageSize, type Layout } from './composer';
import { mapLine } from './lines';
import { findProblems, type Problem } from './problems';
import { NoteRenderer, partAt, showStills, type RenderedNote } from './render';
import viewCss from './view.css';

const VIEW_TYPE = 'draftar-pages';
/**
 * After this pause in typing, the changed blocks are rendered, which takes little work but 0.1 s of
 * waiting when they have formulas. The layout, which is much work, starts after twice this pause.
 */
const DELAY_MS = 150;
/** The scale of a page that has all the room it wants. */
const MAX_SCALE = 1.5;

/** A place in the text of a note. */
interface Place {
  file: TFile;
  line: number;
  ch: number;
}

/** Shows the pages of the active paper note, and lays them out again after each edit. */
class PagesView extends ItemView {
  icon = 'book-open';
  navigation = false;

  private file: TFile | null = null;
  private renderer?: NoteRenderer;
  private running?: AbortController;
  /** True when the pages are older than the note. */
  private stale = true;
  private layout: Layout | null = null;
  private stills: RenderedNote['stills'] = new Map();
  private figureSections: RenderedNote['figures'] = new Map();
  /** The texts that the pages show, and what the first one says. */
  private parts: RenderedNote['parts'] = [];
  private note?: PaperNote;
  private blocks: RenderedNote['blocks'] = [];
  /** Where to scroll to when there are pages. */
  private wanted?: Place;
  /** The figure that plays in place of its still. */
  private live?: { key: string; source: string; el: HTMLElement; component: Component };

  private message!: HTMLElement;
  private warnings!: HTMLElement;
  private scroller!: HTMLElement;
  private host!: HTMLElement;
  private root!: ShadowRoot;
  private css = '';
  private sized?: ResizeObserver;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly figures: FigureHost,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return 'Paper pages';
  }

  async onOpen(): Promise<void> {
    const { app, contentEl } = this;
    contentEl.addClass('draftar-pages');
    this.message = contentEl.createDiv({ cls: 'pane-empty', attr: { role: 'status' } });
    this.warnings = contentEl.createEl('details', 'draftar-pages-warnings');
    this.scroller = contentEl.createDiv({ cls: 'draftar-pages-scroll', attr: { tabindex: '0' } });
    this.host = this.scroller.createDiv();
    this.root = this.host.attachShadow({ mode: 'open' });

    this.registerDomEvent(this.host, 'click', (event) => this.onClick(event));
    this.register(
      handleCitations(
        this.root,
        () => this.file && this.note && { app, note: this.note, path: this.file.path },
        (key) => this.root.querySelector(`.lp-entry[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' }),
      ),
    );
    this.observe();
    this.register(contentEl.onWindowMigrated(() => this.observe()));
    this.registerEvent(app.workspace.on('file-open', () => this.follow()));
    this.registerEvent(app.workspace.on('layout-change', () => this.follow()));
    // Also when a linked note has new numbers.
    this.registerEvent(
      papers.on('change', () => {
        this.follow();
        this.invalidate();
      }),
    );
    this.registerEvent(
      app.workspace.on('editor-change', (_, { file }) => {
        if (file === this.file || this.parts.some((part) => part.file === file)) this.invalidate();
      }),
    );
    this.registerEvent(app.vault.on('create', (file) => this.onVaultChange(file)));
    this.registerEvent(app.vault.on('modify', (file) => this.onVaultChange(file)));
    this.registerEvent(app.vault.on('delete', (file) => this.onVaultChange(file)));
    this.registerEvent(
      app.vault.on('rename', (file) => {
        if (file === this.file) this.setFile(null);
        this.follow();
        this.onVaultChange(file);
      }),
    );
    this.registerEvent(
      this.figures.trust.on('trusted', (path) => {
        if (this.parts.some(({ file }) => file.path === path)) void this.showStills();
      }),
    );
    this.follow();
  }

  async onClose(): Promise<void> {
    this.setFile(null);
    this.sized?.disconnect();
  }

  /**
   * Shows the active note when it is a paper. Another note leaves the last paper here, as long as that is
   * open. The pages of a main note also stay while the author works in one of its parts.
   */
  follow(): void {
    const { app } = this;
    const active = app.workspace.getActiveViewOfType(MarkdownView)?.file ?? null;
    if (isPaper(app, active)) {
      if (!isPaper(app, this.file) || !this.parts.some(({ file }) => file === active)) this.setFile(active);
      return;
    }
    const open = markdownViews(app).flatMap(({ file }) => (isPaper(app, file) ? [file] : []));
    this.setFile(open.find((file) => file === this.file) ?? open[0] ?? null);
  }

  private setFile(file: TFile | null): void {
    if (file === this.file) return;
    this.file = file;
    this.renderer?.clear();
    this.renderer = file ? new NoteRenderer(this.app, this.figures, file) : undefined;
    this.running?.abort();
    this.stop();
    this.wanted = undefined;
    this.parts = [];
    this.show(null);
    this.list([]);
    this.message.setText(file ? '' : 'Open a paper note to see its pages.');
    this.scroller.scrollTop = 0;
    this.stale = true;
    void this.refresh();
  }

  /** The files that the pages show can have changed, such as an image. */
  private onVaultChange(file: TAbstractFile): void {
    const { file: note, app } = this;
    // The editor tells about the note itself.
    if (!note || file === note || !(file instanceof TFile)) return;
    if (file.extension === 'md' && !app.metadataCache.resolvedLinks[note.path]?.[file.path]) return;
    this.renderer?.clear();
    this.invalidate();
  }

  /** Stops the layout of the old text at once, so that typing does not wait for it. */
  private invalidate(): void {
    this.running?.abort();
    this.stale = true;
    this.refreshSoon();
  }

  private readonly refreshSoon = debounce(() => void this.refresh(), DELAY_MS, true);

  private async refresh(): Promise<void> {
    const { file, renderer } = this;
    // A hidden pane waits until it is shown.
    if (!this.stale || !file || !renderer || !this.scroller.isShown()) return;
    this.stale = false;
    this.running?.abort();
    const { signal } = (this.running = new AbortController());
    try {
      // A view that has just opened the note does not have its text yet.
      const text = openView(this.app, file)?.getViewData() || (await this.app.vault.cachedRead(file));
      const [{ note, parts, blocks, template, stills, figures }] = await Promise.all([renderer.render(text, signal), sleep(DELAY_MS)]);
      const layout = await composePages(blocks, template, signal, this.layout ?? undefined);
      this.stills = stills;
      this.figureSections = figures;
      this.parts = parts;
      this.note = note;
      this.blocks = blocks;
      // Saving a note tells every surface to update, and most of the time nothing has changed.
      if (layout !== this.layout) {
        const { width, height } = pageSize(template);
        this.host.setCssProps({ '--lp-page-width': `${width}px`, '--lp-page-height': `${height}px` });
        this.show(layout);
        this.fit();
      }
      this.message.setText('');
      if (this.wanted) this.showPlace(this.wanted);
      await this.showStills();
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      // The last pages stay, because they are of more use than none.
      this.message.setText(`The pages could not be made. ${error instanceof Error ? error.message : ''}`);
    }
  }

  private show(layout: Layout | null): void {
    this.layout = layout;
    const pages = layout?.pages ?? [];
    if (layout && layout.css !== this.css) {
      this.css = layout.css;
      this.setStyles();
    }
    // The pages that stay are not touched, so the browser does not draw them again.
    for (const frame of [...this.root.children]) if (!pages.includes(frame.firstElementChild as HTMLElement)) frame.remove();
    for (const [i, page] of pages.entries()) {
      if (this.root.children[i]?.firstElementChild === page) continue;
      const frame = createDiv({ cls: 'lp-frame' });
      frame.append(page);
      this.root.insertBefore(frame, this.root.children[i] ?? null);
    }
    this.placeLive();
  }

  private list(problems: Problem[]): void {
    const { warnings } = this;
    warnings.empty();
    warnings.toggle(problems.length > 0);
    warnings.createEl('summary', { text: problems.length === 1 ? '1 warning' : `${problems.length} warnings` });
    for (const { line, text } of problems) {
      if (line === undefined) warnings.createDiv({ text });
      else warnings.createEl('button', { cls: 'clickable-icon', text }).addEventListener('click', () => void this.goTo(line));
    }
  }

  private setStyles(): void {
    // The sheet must come from the window that shows the pages.
    const sheet = new (this.contentEl.win as Window & typeof globalThis).CSSStyleSheet();
    sheet.replaceSync(`${this.css}\n${viewCss}`);
    this.root.adoptedStyleSheets = [sheet];
  }

  private async showStills(): Promise<void> {
    const { app, layout, note, parts, blocks } = this;
    if (!layout || !note) return;
    const notices = await showStills(layout.pages, this.stills, Math.max(2, this.contentEl.win.devicePixelRatio));
    // The stills of a newer text can be ready first.
    if (blocks === this.blocks) this.list(findProblems(app, { note, parts, blocks }, [...layout.warnings, ...notices]));
  }

  /** Watches the pane from the window that it is in. */
  private observe(): void {
    const { win, doc } = this.contentEl;
    void loadFonts(doc);
    this.setStyles();
    this.sized?.disconnect();
    this.sized = new (win as Window & typeof globalThis).ResizeObserver(() => {
      this.fit();
      void this.refresh();
    });
    this.sized.observe(this.scroller);
  }

  /** Gives the pages the width of the pane. The place in the text stays. */
  private fit(): void {
    const { host, scroller } = this;
    const width = parseFloat(host.style.getPropertyValue('--lp-page-width'));
    if (!width || scroller.clientWidth === 0) return;
    const old = Number(host.style.getPropertyValue('--lp-scale'));
    const scale = Math.min(host.clientWidth / width, MAX_SCALE);
    if (scale === old) return;
    const { scrollTop } = scroller;
    host.setCssProps({ '--lp-scale': String(scale) });
    if (old) scroller.scrollTop = (scrollTop * scale) / old;
  }

  private onClick(event: MouseEvent): void {
    const target = event.composedPath()[0] as HTMLElement;
    if (this.live?.el.contains(target)) {
      if (target.matches('canvas')) this.stop();
      return;
    }
    const link = target.closest<HTMLAnchorElement>('a[href]');
    if (link) {
      event.preventDefault();
      const href = link.getAttribute('href')!;
      if (href.startsWith('#')) this.root.getElementById(href.slice(1))?.scrollIntoView({ block: 'center' });
      else if (/^(?:https?|mailto|obsidian):/i.test(href)) window.open(href);
      return;
    }
    // The end of a selection is also a click.
    if ((this.root as ShadowRoot & { getSelection(): Selection }).getSelection().type === 'Range') return;
    const still = target.dataset['still'];
    const block = target.closest<HTMLElement>('[data-line]');
    if (still !== undefined) void this.play(still);
    else if (block) void this.goTo(Number(block.dataset['line']));
  }

  /** Runs the live figure over its still, with the same controls and the same question as in the note. */
  private async play(key: string): Promise<void> {
    const { app, host } = this;
    const figure = this.figureSections.get(key);
    if (!figure) return;
    const { path, section } = figure;
    this.stop();
    const el = host.createDiv({ cls: 'draftar-pages-figure', attr: { slot: key } });
    const component = this.addChild(new Component());
    this.live = { key, source: section.source, el, component };
    this.placeLive();
    const fence = '`'.repeat(Math.max(3, ...[...section.source.matchAll(/`+/g)].map(([marks]) => marks.length + 1)));
    await MarkdownRenderer.render(app, `${fence}live\n${section.source}\n${fence}`, el, path, component);
    if (this.live?.el === el) this.figures.scene(`${path}#${section.key}`).play();
  }

  /** Shows the still again. */
  private stop(): void {
    const { live } = this;
    if (!live) return;
    this.live = undefined;
    this.removeChild(live.component);
    live.el.remove();
    this.root.querySelector('slot')?.remove();
  }

  /** Puts the live figure over its still, also after a new layout. */
  private placeLive(): void {
    if (!this.live) return;
    this.root.querySelector('slot')?.remove();
    const { key, source } = this.live;
    const still = this.root.querySelector(`img[data-still="${key}"]`);
    // The code of a figure that runs cannot change.
    if (still && this.figureSections.get(key)?.section.source === source) {
      still.after(createEl('slot', { attr: { name: key } }));
    } else {
      this.stop();
    }
  }

  /** Scrolls to the part of a block that shows this place of the note, or does so when the pages are ready. */
  showPlace(place: Place): void {
    const { app, root } = this;
    const { line, ch } = place;
    this.wanted = place;
    const note = this.parts.find(({ file }) => file === place.file);
    const parts = [...root.querySelectorAll<HTMLElement>('[data-line]')];
    if (!note || parts.length === 0) return;
    this.wanted = undefined;
    const { file, text, first } = note;
    const now = openView(app, file)?.getViewData() ?? text;
    const shown = first + mapLine(now, text, line);
    const starts = parts.map((part) => Number(part.dataset['line']));
    // The properties of a part are not on the pages.
    const start = Math.max(Math.min(...starts.filter((next) => next >= first)), ...starts.filter((next) => next <= shown));
    const end = Math.min(...starts.filter((next) => next > start));
    const found = parts.filter((_, i) => starts[i] === start);

    // A block can continue in the next column. About the same share of its text comes before the place.
    const lines = text.split('\n').slice(start - first, end - first);
    const before = lines.slice(0, Math.max(shown - start, 0)).join('\n').length + ch;
    let left = (before / Math.max(lines.join('\n').trimEnd().length, 1)) * found.reduce((sum, el) => sum + el.textContent.length, 0);
    const el = found.find((part) => (left -= part.textContent.length) < 0) ?? found.at(-1);
    el?.scrollIntoView({ block: 'center' });
    el?.animate([{ backgroundColor: 'rgb(255 208 0 / 45%)' }, { backgroundColor: 'transparent' }], 1500);
  }

  /** The note that has a line of the pages, and the line there. */
  /** Moves the cursor to the source of a line of the pages, and opens a part that is closed. */
  private async goTo(shown: number): Promise<void> {
    const { app } = this;
    const part = partAt(this.parts, shown);
    if (!part) return;
    const { file, text, line } = part;
    if (!openView(app, file)) {
      // The new tab opens beside a note, not on top of the pages.
      const near = markdownViews(app)[0]?.leaf;
      if (near) app.workspace.setActiveLeaf(near);
      await app.workspace.getLeaf('tab').openFile(file);
    }
    const view = openView(app, file);
    if (!view) return;
    app.workspace.setActiveLeaf(view.leaf, { focus: true });
    view.containerEl.win.focus();
    // The note can be newer than the pages.
    const place = { line: mapLine(text, view.getViewData(), line), ch: 0 };
    if (view.getMode() === 'preview') {
      view.setEphemeralState(place);
      return;
    }
    // Obsidian writes a table again, with other spaces, when the cursor enters it outside of a cell.
    place.ch = /^\s*\|\s*/.exec(view.editor.getLine(place.line))?.[0].length ?? 0;
    view.editor.setCursor(place);
    view.editor.scrollIntoView({ from: place, to: place }, true);
  }
}

const markdownViews = (app: App) =>
  app.workspace.getLeavesOfType('markdown').flatMap(({ view }) => (view instanceof MarkdownView ? [view] : []));

/** The view of a note that is open. The active one comes first. */
function openView(app: App, file: TFile): MarkdownView | undefined {
  const active = app.workspace.getActiveViewOfType(MarkdownView);
  return active?.file === file ? active : markdownViews(app).find((view) => view.file === file);
}

/** Adds the pane that shows the pages of the active paper note beside the editor. */
export function registerPagesView(plugin: Plugin, figures: FigureHost): void {
  const { app } = plugin;
  plugin.registerView(VIEW_TYPE, (leaf) => new PagesView(leaf, figures));
  plugin.addCommand({
    id: 'open-pages',
    name: 'Open pages',
    checkCallback: (checking) => {
      if (!isPaper(app, app.workspace.getActiveFile())) return false;
      if (!checking) void openPages(app);
      return true;
    },
  });
  plugin.addCommand({
    id: 'show-line-in-pages',
    name: 'Show current line in pages',
    editorCheckCallback: (checking, editor, { file }) => {
      if (!isPaper(app, file)) return false;
      if (!checking) void openPages(app).then((view) => view?.showPlace({ file, ...editor.getCursor() }));
      return true;
    },
  });
}

/** The cursor stays in the note. */
async function openPages(app: App): Promise<PagesView | null> {
  const { workspace } = app;
  const note = workspace.getActiveViewOfType(MarkdownView)?.leaf;
  let [leaf] = workspace.getLeavesOfType(VIEW_TYPE);
  if (!leaf) {
    leaf = workspace.getLeaf('split', 'vertical');
    await leaf.setViewState({ type: VIEW_TYPE });
  }
  await workspace.revealLeaf(leaf);
  if (note) workspace.setActiveLeaf(note, { focus: true });
  if (!(leaf.view instanceof PagesView)) return null;
  leaf.view.follow();
  return leaf.view;
}
