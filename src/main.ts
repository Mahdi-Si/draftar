import { Plugin } from 'obsidian';
import { registerBibliography } from './cite/library';
import { registerCitationSuggest } from './cite/suggest';
import { registerInsertFigure } from './commands/insert-figure';
import { registerNewPaper } from './commands/new-paper';
import type { FigureHost } from './figures/host';
import { registerFigures } from './figures/view';
import { registerHtmlExport } from './export/html';
import { registerPdfExport } from './export/pdf';
import { registerSourceExport } from './export/source';
import { registerSheet } from './editor/sheet';
import { registerPagesView } from './pages/view';
import { registerBooks } from './index/book';
import { registerPaperClass } from './paper';
import { registerReadingView } from './reading/view';

/** Each surface registers itself, and its own cleanup, through one call here. */
export default class DraftarPlugin extends Plugin {
  /** Draws the stills that pages and exports need. */
  figures!: FigureHost;

  onload(): void {
    registerBooks(this);
    // The first cleanup runs last, and it renders the open notes again without the other surfaces.
    registerPaperClass(this);
    registerSheet(this);
    registerReadingView(this);
    registerBibliography(this);
    registerCitationSuggest(this);
    this.figures = registerFigures(this);
    registerInsertFigure(this, this.figures);
    registerNewPaper(this);
    registerPagesView(this, this.figures);
    registerPdfExport(this, this.figures);
    registerHtmlExport(this, this.figures);
    registerSourceExport(this, this.figures);
  }
}
