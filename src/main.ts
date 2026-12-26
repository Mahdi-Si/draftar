import { Plugin } from 'obsidian';
import { registerBibliography } from './cite/library';
import { registerCitationSuggest } from './cite/suggest';
import { registerChangeLabel } from './commands/change-label';
import { registerInsertEquation } from './commands/insert';
import { registerInsertCitation } from './commands/insert-citation';
import { registerInsertFigure } from './commands/insert-figure';
import { registerInsertPicture } from './commands/insert-picture';
import { registerInsertReference } from './commands/insert-reference';
import { registerInsertTable } from './commands/insert-table';
import { registerInsertTheorem } from './commands/insert-theorem';
import { registerNewPaper } from './commands/new-paper';
import type { FigureHost } from './figures/host';
import { registerFigures } from './figures/view';
import { registerHtmlExport } from './export/html';
import { registerPdfExport } from './export/pdf';
import { registerSourceExport } from './export/source';
import { registerSheet } from './editor/sheet';
import { registerMath } from './math/settings';
import { registerPagesView } from './pages/view';
import { registerBooks } from './index/book';
import { registerPaperClass } from './paper';
import { registerReadingView } from './reading/view';

/** Each surface registers itself, and its own cleanup, through one call here. */
export default class DraftarPlugin extends Plugin {
  /** Draws the stills that pages and exports need. */
  figures!: FigureHost;

  onload(): void {
    registerMath(this);
    registerBooks(this);
    // The first cleanup runs last, and it renders the open notes again without the other surfaces.
    registerPaperClass(this);
    registerSheet(this);
    registerReadingView(this);
    registerBibliography(this);
    registerCitationSuggest(this);
    this.figures = registerFigures(this);
    registerChangeLabel(this);
    registerInsertEquation(this);
    registerInsertFigure(this, this.figures);
    registerInsertPicture(this);
    registerInsertReference(this);
    registerInsertTable(this);
    registerInsertTheorem(this);
    registerInsertCitation(this);
    registerNewPaper(this);
    registerPagesView(this, this.figures);
    registerPdfExport(this, this.figures);
    registerHtmlExport(this, this.figures);
    registerSourceExport(this, this.figures);
  }
}
