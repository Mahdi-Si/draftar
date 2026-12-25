import { arrayBufferToBase64, type App } from 'obsidian';
import { textFonts, type PaperFont } from '../fonts/text';
import { readProperties } from '../paper';
import { template, type Template } from '../templates';
import type { Program } from './block';
import { Figure } from './sandbox';
import { Stage } from './scene';
import { renderStill, type LiveFigure, type Still, type StillSize } from './still';
import type { Trust } from './trust';

/** Runs the figures of all notes in Obsidian. */
export class FigureHost extends Stage {
  /** Finished stills, by code and settings. */
  readonly stills = new Map<string, Promise<string>>();
  /** Ends the export that runs now, if there is one. */
  exporting?: AbortController;

  constructor(
    readonly app: App,
    readonly trust: Trust,
  ) {
    super();
  }

  /** Holds the hidden processes. It is in the main window, because a pop-out window can close. */
  get parent(): HTMLElement {
    return this.app.workspace.containerEl;
  }

  template(path: string): Template {
    return template({ template: readProperties(this.app, this.app.vault.getFileByPath(path))?.['paper'] });
  }

  /** The upright and the italic face of the note's font, which the kit uses. */
  fonts(path: string): PaperFont[] {
    const { font: family } = this.template(path);
    return textFonts.filter((font) => font.family === family && font.weight === '400');
  }

  /** Forgets the pictures of figures whose note is closed. Their time and parameters stay. */
  clean(isOpen: (path: string) => boolean): void {
    for (const scene of this.scenes) {
      if (scene.attached || isOpen(scene.path)) continue;
      scene.close();
      scene.forgetPicture();
    }
  }

  override start(path: string, { code, data }: Program, { parent = this.parent, state }: { parent?: HTMLElement; state?: string } = {}): Figure {
    const { vault } = this.app;
    const files = data.map(async (file) => ({ name: file.name, base64: arrayBufferToBase64(await vault.readBinary(file)) }));
    return new Figure(parent, code, { fonts: this.fonts(path), data: Promise.all(files), state });
  }

  /** Draws the still of a figure for a page or an export, also when no view shows it. */
  renderStill(figure: LiveFigure, size: StillSize): Promise<Still> {
    return renderStill(this, figure, size);
  }

  override close(): void {
    this.exporting?.abort();
    super.close();
  }
}
