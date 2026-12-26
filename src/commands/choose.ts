import { prepareSimpleSearch, SuggestModal, type App } from 'obsidian';
import { fold } from '../cite/suggest';

/** What the list shows for one item. The search looks at both lines. */
export interface Row {
  title: string;
  note?: string;
}

interface Choice<T> {
  /** The list keeps this order, also in a search. */
  items: readonly T[];
  row: (item: T) => Row;
  placeholder: string;
  /** What the list says when there are no items. */
  empty?: string;
  choose: (item: T) => void;
}

class Chooser<T> extends SuggestModal<Row & { item: T }> {
  private readonly rows: (Row & { item: T; text: string })[];

  constructor(
    app: App,
    private readonly choice: Choice<T>,
  ) {
    super(app);
    const { items, row, placeholder, empty } = choice;
    // Obsidian shows only 100 rows, and a long paper has more blocks.
    this.limit = 1000;
    this.modalEl.addClass('draftar-chooser');
    this.setPlaceholder(placeholder);
    if (empty !== undefined && items.length === 0) this.emptyStateText = empty;
    this.rows = items.map((item) => {
      const { title, note = '' } = row(item);
      return { title, note, item, text: fold(`${title} ${note}`) };
    });
  }

  getSuggestions(query: string): (Row & { item: T })[] {
    const search = prepareSimpleSearch(fold(query));
    return this.rows.filter(({ text }) => search(text));
  }

  renderSuggestion({ title, note }: Row, el: HTMLElement): void {
    el.createDiv({ cls: 'suggestion-title', text: title });
    if (note) el.createDiv({ cls: 'suggestion-note', text: note });
  }

  onChooseSuggestion({ item }: { item: T }): void {
    this.choice.choose(item);
  }
}

/** Opens a list with a search field. The list closes before `choose` runs. */
export const openChooser = <T>(app: App, choice: Choice<T>): void => new Chooser(app, choice).open();
