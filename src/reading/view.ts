import { MarkdownRenderChild, type App, type MarkdownPostProcessorContext, type Plugin, type TFile } from 'obsidian';
import { readPaper } from '../index/book';
import type { PaperNote } from '../index/note';
import { isPaper, papers, tryBlock, turnOff } from '../paper';
import { createReferenceList, goToEntry, handleCitations } from './citations';
import { createTitleBlock, decorateBlock, decorateInline, removeForged } from './decorate';
import { copyWithoutHyphens, hyphenate, unhyphenate } from './hyphenate';

interface Section {
  ctx: MarkdownPostProcessorContext;
  child: MarkdownRenderChild;
}

const footnoteTexts = new WeakMap<HTMLElement, string>();

/** Obsidian counts the footnotes of each note from 1. The parts of a paper go on from the parts before them. */
function numberFootnotes(el: HTMLElement, { index }: PaperNote): void {
  const before = (index.footnoteCalls[0]?.number ?? 1) - 1;
  for (const link of el.findAll('a.footnote-link')) {
    const text = footnoteTexts.get(link) ?? link.textContent;
    footnoteTexts.set(link, text);
    link.setText(text.replace(/\d+/, (number) => String(Number(number) + before)));
  }
  el.find(':scope > section.footnotes > ol')?.setAttribute('start', String(before + 1));
}

/**
 * One Reading view. Obsidian renders a section again only when its own text changes, so this class
 * keeps every rendered section, and renumbers them all when the note changes.
 */
class ReadingSurface {
  private sections = new Map<HTMLElement, Section>();
  private text: string | null = null;
  private note!: PaperNote;
  private observer: MutationObserver;
  private resizeObserver: ResizeObserver;
  private searchArea: HTMLElement;
  private list: HTMLElement | null = null;
  private stopCitations: () => void;

  constructor(
    private app: App,
    readonly file: TFile,
    private container: HTMLElement,
    private onDestroy: (surface: ReadingSurface) => void,
  ) {
    // Obsidian has no event for a new version of the text. Most versions change the sections or their height.
    this.observer = new MutationObserver(() => {
      this.refresh();
      this.placeList();
    });
    this.observer.observe(container, { childList: true, attributes: true, attributeFilter: ['style'] });
    // A new block ID changes neither, but the author adds it in the editor, and this view then has no size.
    this.resizeObserver = new ResizeObserver(() => this.refresh());
    this.resizeObserver.observe(container);
    container.addEventListener('copy', copyWithoutHyphens);
    this.searchArea = container.closest<HTMLElement>('.markdown-reading-view')!;
    this.searchArea.addEventListener('focusin', this.onFocus);
    this.stopCitations = handleCitations(
      container,
      () => this.source,
      (key) => void goToEntry(container.parentElement!, key),
    );
  }

  private get source() {
    return { app: this.app, note: this.note, path: this.file.path };
  }

  /** The reference list starts Obsidian's footer, which comes after all sections and is absent while it is far away. */
  private placeList(): void {
    if (this.list && !this.list.isConnected) this.container.find(':scope > .mod-footer')?.prepend(this.list);
  }

  private updateList(): void {
    const list = createReferenceList(this.source);
    if (list && this.list?.isEqualNode(list)) return;
    this.list?.remove();
    this.list = list;
    this.placeList();
  }

  /** Obsidian's search compares the text on the screen, so a word with a soft hyphen would not match. */
  private onFocus = ({ target }: FocusEvent) => {
    if ((target as HTMLElement).matches('.document-search-input input')) {
      for (const el of this.sections.keys()) unhyphenate(el);
    }
  };

  add(el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    const child = new MarkdownRenderChild(el);
    const section = { ctx, child };
    child.register(() => {
      if (this.sections.get(el) === section) this.sections.delete(el);
      if (this.sections.size === 0) this.destroy();
    });
    ctx.addChild(child);
    removeForged(el);
    this.refresh(ctx.getSectionInfo(el)!.text);
    this.sections.set(el, section);
    tryBlock(() => this.decorate(el, section));
    hyphenate(el, this.note.lang);
  }

  /** Numbers all sections again when the text is new, or always with `force`, as for a new linked note. */
  refresh(text = this.currentText(), force = false): void {
    if (text === undefined || (!force && text === this.text)) return;
    try {
      this.note = readPaper(this.app, this.file, text);
      this.text = text;
      for (const [el, section] of this.sections) {
        // Obsidian empties the sections that it is about to render again, and `add` gets those.
        if (el.childElementCount > 0) tryBlock(() => this.decorate(el, section));
      }
      this.updateList();
    } catch (error) {
      turnOff(this.file, error);
    }
  }

  private currentText(): string | undefined {
    const [first] = this.sections;
    return first?.[1].ctx.getSectionInfo(first[0])?.text;
  }

  private decorate(el: HTMLElement, { ctx, child }: Section): void {
    const start = ctx.getSectionInfo(el)?.lineStart;
    if (el.find(':scope > .frontmatter')) {
      const block = createTitleBlock(this.note, true);
      const old = el.find(':scope > .lp-title-block');
      if (!old) el.append(block);
      else if (!old.isEqualNode(block)) old.replaceWith(block);
      return;
    }
    const block = this.note.index.blocks.find((next) => !next.nested && next.start === start);
    if (block) decorateBlock(el, block, { ...this.source, component: child });
    // Obsidian collects the footnotes in a section of its own, which has no lines in the note.
    else if (el.find(':scope > section.footnotes')) decorateInline(el, this.source);
    numberFootnotes(el, this.note);
  }

  destroy(): void {
    this.observer.disconnect();
    this.resizeObserver.disconnect();
    this.container.removeEventListener('copy', copyWithoutHyphens);
    this.searchArea.removeEventListener('focusin', this.onFocus);
    this.stopCitations();
    this.list?.remove();
    this.onDestroy(this);
  }
}

/** Shows paper notes with their final typography in Reading view. Embeds and hover previews stay as they are. */
export function registerReadingView(plugin: Plugin): void {
  const { app } = plugin;
  const surfaces = new Map<HTMLElement, ReadingSurface>();
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    const file = app.vault.getFileByPath(ctx.sourcePath);
    if (!isPaper(app, file)) return;
    // `containerEl` is not in the public typings. In Reading view it holds all sections.
    const { containerEl: container } = ctx as unknown as { containerEl?: HTMLElement };
    if (!container?.closest('.markdown-reading-view') || container.closest('.markdown-embed') || !ctx.getSectionInfo(el)) return;
    try {
      let surface = surfaces.get(container);
      if (surface?.file !== file) {
        surface?.destroy();
        surface = new ReadingSurface(app, file, container, (old) => {
          if (surfaces.get(container) === old) surfaces.delete(container);
        });
        surfaces.set(container, surface);
      }
      surface.add(el, ctx);
    } catch (error) {
      turnOff(file, error);
    }
  }, 100);
  plugin.registerEvent(papers.on('change', () => surfaces.forEach((surface) => surface.refresh(undefined, true))));
  plugin.register(() => surfaces.forEach((surface) => surface.destroy()));
}
