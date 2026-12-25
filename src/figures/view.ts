import {
  debounce,
  MarkdownRenderChild,
  MarkdownRenderer,
  MarkdownView,
  Notice,
  TFile,
  type App,
  type MarkdownPostProcessorContext,
  type Plugin,
} from 'obsidian';
import { captionLabel } from '../index/format';
import { openText, readPaper } from '../index/book';
import { exportFilm, type FilmFormat } from '../export/video';
import { isPaper, papers } from '../paper';
import { decorateInline } from '../reading/decorate';
import type { Template } from '../templates';
import {
  checkSyntax,
  DEFAULT_HEIGHT,
  findSection,
  parseLive,
  readProgram,
  type LiveBlock,
  type LiveSection,
  type Program,
} from './block';
import { Controls } from './controls';
import { FigureHost } from './host';
import { problemInCode, type Problem } from './problem';
import { RunModal } from './run-modal';
import { Scene, type SceneView } from './scene';
import { useAsStill } from './still';
import { Trust } from './trust';
import { plainMarks } from './typing';
import { Widget } from './widget';

/** One rendered `live` block, in the editor, in Reading view, or in a preview. */
class FigureView extends MarkdownRenderChild implements SceneView {
  width = 0;
  box!: HTMLElement;
  path: string;

  private readonly source: string;
  private section?: LiveSection;
  private scene?: Scene;
  private block?: LiveBlock;
  /** What must be trusted before it can run. */
  private untrusted?: Program;
  private paper = false;
  private template?: Template;
  private onScreen = false;
  private runs = 0;
  private observers: { disconnect(): void }[] = [];

  private canvas!: HTMLCanvasElement;
  private picture!: HTMLElement;
  private prompt!: HTMLElement;
  /** Stands in the place of a widget that does not run here. */
  private rest!: HTMLElement;
  private controls!: Controls;
  private errorEl!: HTMLElement;
  private label!: HTMLElement;
  private caption!: HTMLElement;

  constructor(
    el: HTMLElement,
    source: string,
    private readonly context: MarkdownPostProcessorContext,
    private readonly host: FigureHost,
    private readonly views: Set<FigureView>,
  ) {
    super(el);
    this.source = source.replaceAll('\r\n', '\n');
    this.path = context.sourcePath;
  }

  get win(): Window {
    return this.containerEl.win;
  }

  /** A minimized window still counts its content as on the screen. */
  get visible(): boolean {
    return this.onScreen && !this.containerEl.doc.hidden;
  }

  get dark(): boolean {
    return this.containerEl.doc.body.hasClass('theme-dark');
  }

  /** Whether the figure uses a file of this name, for its code or as data. */
  uses(name: string): boolean {
    const { src, data = [] } = this.block ?? {};
    return [src, ...data].some((path) => path !== undefined && path.slice(path.lastIndexOf('/') + 1) === name);
  }

  onload(): void {
    this.views.add(this);
    this.build();
    this.register(this.containerEl.onNodeInserted(() => this.observe()));
    this.register(this.containerEl.onWindowMigrated(() => this.observe()));
  }

  onunload(): void {
    this.views.delete(this);
    for (const observer of this.observers) observer.disconnect();
    this.onScreen = false;
    this.scene?.detach(this);
  }

  paint(picture: ImageBitmap): void {
    const { canvas } = this;
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.getContext('2d')!.drawImage(picture, 0, 0);
  }

  sync(): void {
    const { scene, errorEl, section } = this;
    if (!scene) return;
    this.controls.sync(scene, this.untrusted === undefined && this.block !== undefined);
    this.rest.toggle(scene instanceof Widget && scene.canStart && this.untrusted === undefined && !scene.isIn(this));
    const problem = this.untrusted === undefined ? scene.problem : undefined;
    let place = '';
    if (problem?.line) {
      if (problem.file !== undefined) place = `${problem.file}, line ${problem.line}: `;
      else if (section) place = `Line ${section.block.start + 1 + problem.line}: `;
      else place = `Line ${problem.line} of the block: `;
    }
    const text = problem ? place + problem.message : '';
    if (errorEl.textContent !== text) errorEl.setText(text);
  }

  /** Follows an edit in the rest of the note, which can move or renumber the figure. */
  refresh(text: string): void {
    if (isPaper(this.host.app, this.file) !== this.paper) {
      this.build();
      return;
    }
    if (!this.scene) return;
    const old = this.template;
    this.locate(text);
    if (this.template !== old) {
      // A process gets its font at the start.
      this.scene.close();
      this.scene.change(true);
    }
    this.numberCaption(text);
    this.sync();
  }

  /** Reads the code again and decides whether it may run. */
  async update(): Promise<void> {
    if (!this.scene) return;
    const run = ++this.runs;
    const { host, scene, path, block } = this;
    if (!block) return;
    let program: Program | undefined;
    let problem: Problem | undefined;
    let trusted = false;
    try {
      program = await readProgram(host.app, block, path);
      await host.trust.load();
      trusted = host.trust.has(path, program);
      if (trusted && !scene.hasCode(program.code)) checkSyntax(program.code);
    } catch (error) {
      problem = program ? problemInCode(error, block, program.file) : { message: (error as Error).message };
    }
    // A newer update, or the end of this view, may have come first.
    if (run !== this.runs || !this.views.has(this)) return;
    this.untrusted = problem || trusted ? undefined : program;
    this.prompt.toggle(this.untrusted !== undefined);
    this.canvas.toggle(this.untrusted === undefined && !block.widget);
    scene.setBlock(block, trusted && !problem ? program : undefined);
    if (problem) scene.setProblem(problem);
    this.sync();
  }

  private get file(): TFile | null {
    return this.host.app.vault.getFileByPath(this.path);
  }

  private build(): void {
    const { containerEl: el, host } = this;
    el.empty();
    this.scene?.detach(this);
    this.scene = undefined;
    this.paper = isPaper(host.app, this.file);
    el.toggleClass('draftar-figure', this.paper);
    if (!this.paper) {
      // Another note must look as it does without this plugin.
      el.createEl('pre', 'language-live').createEl('code', { text: this.source, cls: 'language-live' });
      return;
    }

    let problem: Problem | undefined;
    try {
      this.block = parseLive(this.source);
    } catch (error) {
      problem = error as Problem;
    }

    const figure = el.createEl('figure');
    this.picture = figure.createDiv('draftar-figure-picture');
    this.canvas = this.picture.createEl('canvas');
    this.prompt = this.picture.createDiv('draftar-figure-prompt');
    this.prompt.createEl('p', { text: 'This figure is a program from this note. Run it only if you trust where the note came from.' });
    const button = this.prompt.createEl('button', { text: 'Run', cls: 'mod-cta' });
    button.addEventListener('click', (event) => {
      // In the editor, a click that reaches a callout opens the source of the callout.
      event.stopPropagation();
      this.ask();
    });
    this.prompt.hide();
    this.box = this.picture.createDiv('draftar-figure-box');
    this.rest = this.picture.createDiv('draftar-figure-prompt');
    this.rest.createEl('p', { text: 'This widget is not running here.' });
    this.rest.createEl('button', { text: 'Start' }).addEventListener('click', (event) => {
      event.stopPropagation();
      if (this.scene instanceof Widget) this.scene.startIn(this);
    });
    this.rest.hide();
    this.controls = new Controls(figure, () => this.useAsStill(), (format) => this.exportAs(format));
    this.errorEl = figure.createDiv({ cls: 'draftar-figure-error', attr: { role: 'status' } });
    const captionEl = figure.createEl('figcaption');
    this.label = captionEl.createSpan('draftar-figure-label');

    const start = (text: string) => this.start(text, captionEl, problem);
    // Obsidian gives no text in some places, for example in a callout in the editor.
    const text = this.context.getSectionInfo(el)?.text ?? openText(host.app, this.path);
    if (text !== undefined) {
      start(text);
      return;
    }
    void readNote(host.app, this.path).then((note) => {
      if (!this.scene && this.views.has(this)) start(note);
    });
  }

  private start(text: string, captionEl: HTMLElement, problem?: Problem): void {
    this.locate(text);
    this.caption = captionEl.createSpan();
    this.setCaption(text);
    const scene = this.scene!;
    if (scene.picture) this.paint(scene.picture);
    // The controls appear at once, so the text below does not move when the code is ready.
    if (this.block && !scene.block) scene.setBlock(this.block);
    const height = (this.block ?? scene.block)?.height ?? DEFAULT_HEIGHT;
    this.picture.setCssProps({ '--figure-height': `${height}px` });
    this.observe();
    if (problem) scene.setProblem({ message: problem.message, line: problem.line });
    this.sync();
    void this.update();
  }

  /** Finds the number, the lines and the state of this figure. */
  private locate(text: string): void {
    this.section = findSection(text, this.source, this.context.getSectionInfo(this.containerEl));
    this.template = this.host.template(this.path);
    const block = this.section?.block;
    const note = this.file && readPaper(this.host.app, this.file, text);
    // The section counts only the figures of this note.
    const numbered = note?.index.blocks.find(({ start }) => start === block?.start);
    this.label.setText(numbered?.number === undefined ? '' : `${captionLabel(numbered, note!.style)} `);
    const key = `${this.path}#${this.section?.key ?? `?${this.source}`}`;
    if (key === this.scene?.key) return;
    if (this.scene) {
      this.host.move(this.scene, key);
    } else {
      const kind = this.block?.widget ? Widget : Scene;
      this.scene = this.host.scene(key, this.block && kind);
      this.scene.attach(this);
    }
  }

  /** Shows the links and the citations of the caption as numbers. */
  private numberCaption(text: string): void {
    const { host, path, file, section, block } = this;
    if (!file || !/\[[[@]/.test(section?.block.caption ?? block?.caption ?? '')) return;
    decorateInline(this.caption, { app: host.app, note: readPaper(host.app, file, text), path });
  }

  private setCaption(text: string): void {
    const el = this.caption;
    const caption = this.section?.block.caption ?? this.block?.caption;
    if (!caption) return;
    // Obsidian limits how deep notes embed each other by the elements around them, so the caption
    // renders in its place. Without that limit, a caption that embeds its own note never ends.
    const holder = el.createDiv();
    void MarkdownRenderer.render(this.host.app, caption, holder, this.path, this).then(() => {
      // A caption is one line of text, so the paragraph around it goes.
      const only = holder.childElementCount === 1 && holder.firstElementChild?.tagName === 'P';
      holder.remove();
      el.append(...(only ? holder.firstElementChild : holder).childNodes);
      this.numberCaption(text);
    });
  }

  private observe(): void {
    for (const observer of this.observers) observer.disconnect();
    this.observers = [];
    if (!this.scene) return;
    // The observers must come from the window that shows the figure.
    const { IntersectionObserver, ResizeObserver } = this.win as Window & typeof globalThis;
    const show = () => {
      if (this.visible && this.scene?.picture) this.paint(this.scene.picture);
      this.scene?.change();
      this.sync();
    };
    const seen = new IntersectionObserver((entries) => {
      this.onScreen = entries.at(-1)!.isIntersecting;
      show();
    });
    const sized = new ResizeObserver(() => {
      const width = this.picture.clientWidth;
      if (width === 0 || width === this.width) return;
      this.width = width;
      this.scene?.change(true);
    });
    seen.observe(this.picture);
    sized.observe(this.picture);
    const { doc } = this.containerEl;
    doc.addEventListener('visibilitychange', show);
    this.observers = [seen, sized, { disconnect: () => doc.removeEventListener('visibilitychange', show) }];
  }

  private ask(): void {
    const program = this.untrusted;
    if (!program) return;
    // The code can change while the reader looks at it, and the answer is only for what was shown.
    new RunModal(this.host.app, program, () => this.host.trust.add(this.path, program)).open();
  }

  private exportAs(format: FilmFormat): void {
    const { path, width, scene, host } = this;
    const { program, params, block } = scene!;
    if (!program || !block || width === 0) return;
    void exportFilm(host, { path, program, params, duration: block.duration, width, height: block.height }, format);
  }

  private useAsStill(): void {
    const scene = this.scene!;
    // The number in the note is rounded, so the picture moves to exactly that time.
    scene.seek(Number(scene.time.toFixed(3)));
    const { path, source, section } = this;
    useAsStill(this.host.app, { path, source, section }, this.containerEl, scene.time, scene.params);
  }
}

async function readNote(app: App, path: string): Promise<string> {
  const text = openText(app, path);
  if (text !== undefined) return text;
  const file = app.vault.getFileByPath(path);
  return file ? app.vault.cachedRead(file) : '';
}

/** Draws every `live` block of a paper note. Returns the host, which also draws stills for pages. */
export function registerFigures(plugin: Plugin): FigureHost {
  const { app } = plugin;
  const trust = new Trust(plugin, (error) => {
    console.error(error);
    new Notice('Draftar could not save which figures you trust.');
  });
  const host = new FigureHost(app, trust);
  const views = new Set<FigureView>();

  plugin.registerEditorExtension([trust.extension, plainMarks(app)]);
  plugin.registerEvent(
    trust.on('trusted', (path) => {
      for (const view of views) if (view.path === path) void view.update();
    }),
  );
  plugin.registerMarkdownCodeBlockProcessor('live', (source, el, context) => {
    context.addChild(new FigureView(el, source, context, host, views));
  });

  const refresh = debounce(async () => {
    for (const path of new Set([...views].map((view) => view.path))) {
      const text = await readNote(app, path);
      for (const view of views) if (view.path === path) view.refresh(text);
    }
  }, 200, true);
  const updateSources = (path: string) => {
    for (const view of views) if (view.uses(path.slice(path.lastIndexOf('/') + 1))) void view.update();
  };
  plugin.registerEvent(app.workspace.on('editor-change', refresh));
  plugin.registerEvent(app.metadataCache.on('changed', refresh));
  plugin.registerEvent(papers.on('change', refresh));
  plugin.registerEvent(app.workspace.on('css-change', () => host.redraw()));
  plugin.registerEvent(
    app.workspace.on('layout-change', () => {
      const open = new Set(app.workspace.getLeavesOfType('markdown').map(({ view }) => (view as MarkdownView).file?.path));
      host.clean((path) => open.has(path));
    }),
  );
  plugin.registerEvent(app.vault.on('modify', ({ path }) => updateSources(path)));
  plugin.registerEvent(app.vault.on('create', ({ path }) => updateSources(path)));
  plugin.registerEvent(app.vault.on('delete', ({ path }) => updateSources(path)));
  plugin.registerEvent(
    app.vault.on('rename', async (file, oldPath) => {
      updateSources(oldPath);
      updateSources(file.path);
      if (!(file instanceof TFile)) return;
      await trust.load();
      trust.move(oldPath, file.path);
      for (const view of views) if (view.path === oldPath) view.path = file.path;
      void refresh();
    }),
  );
  plugin.register(() => {
    trust.renewAll();
    for (const view of views) view.unload();
    host.close();
  });
  return host;
}
