import type { Extension, StateField } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import type { App } from 'obsidian';
import { formatCitation, type CitationPart, type CitedEntry } from '../cite/bibliography';
import { readCitations } from '../cite/library';
import { createCitation, createReferenceList, listLevel } from '../reading/citations';
import type { PaperNote } from '../index/note';
import { inlinePlugin } from './references';
import type { Sheet } from './sheet';

class CitationNumbers extends WidgetType {
  constructor(private parts: CitationPart[]) {
    super();
  }

  override eq({ parts }: CitationNumbers): boolean {
    return JSON.stringify(parts) === JSON.stringify(this.parts);
  }

  toDOM(): HTMLElement {
    return createCitation(this.parts);
  }

  /** A click on a missing key sets the cursor, which shows the text to correct. A click on a number opens its entry. */
  override ignoreEvent({ target }: Event): boolean {
    return (target as Element).closest('a') !== null;
  }
}

/** Shows citations as `[1], [2]` while the cursor is elsewhere. */
export const citationPlugin = (app: App, sheet: StateField<Sheet | null>): Extension =>
  inlinePlugin(
    sheet,
    ({ index }) => index.citations,
    ({ note, path }, { keys }, hasCursor) => {
      const citations = hasCursor ? undefined : readCitations(app, note, path);
      return citations ? Decoration.replace({ widget: new CitationNumbers(formatCitation(keys, citations)) }) : null;
    },
  );

/** The reference list below the last line. */
class ReferenceList extends WidgetType {
  constructor(
    readonly app: App,
    readonly note: PaperNote,
    readonly path: string,
    private list: CitedEntry[],
  ) {
    super();
  }

  override eq({ list, note }: ReferenceList): boolean {
    return list === this.list && listLevel(note) === listLevel(this.note);
  }

  toDOM(): HTMLElement {
    return createReferenceList(this)!;
  }

  /** A click sets the cursor. Otherwise a selection elsewhere would stay, and the next key would replace it. */
  override ignoreEvent({ target }: Event): boolean {
    return (target as Element).closest('a') !== null;
  }
}

/** A widget for the end of the note, or null when the note cites nothing. */
export function referenceList(app: App, note: PaperNote, path: string): Decoration | null {
  const list = readCitations(app, note, path)?.list ?? [];
  // The caption of a last figure stays above the list.
  return list.length > 0 ? Decoration.widget({ widget: new ReferenceList(app, note, path, list), block: true, side: 2 }) : null;
}
