/** A place in the note that the author should change, because no layout makes it look good. */
export interface Warning {
  /** First source line of the block, from 0. */
  line: number;
  message: string;
}

/** Equations and tables stay easy to read down to this share of their size. */
const LEAST = 0.85;
const FITTED = '.math-block, table';

/**
 * Shrinks the equations and tables that are wider than their column. When an equation needs more
 * than that, its number goes below it.
 * shortcut: footnotes and formulas in a line of text keep their size, until a paper needs more.
 */
export function fitWidth(blocks: HTMLElement[]): Warning[] {
  // A table that is a little too wide shrinks before the text in its cells breaks.
  const tables = blocks.flatMap((block) => (block.matches('table') ? [block] : [...block.querySelectorAll<HTMLElement>('table')]));
  for (const table of tables) table.classList.add('lp-whole-lines');
  const tooWide = tables.filter((table) => {
    const { width } = table.getBoundingClientRect();
    return width * LEAST > table.parentElement!.clientWidth;
  });
  for (const table of tooWide) table.classList.remove('lp-whole-lines');
  const parts = blocks.flatMap((block) =>
    (block.matches(FITTED) ? [block] : [...block.querySelectorAll<HTMLElement>(FITTED)]).map((el) => {
      const isTable = el.matches('table');
      const row = el.closest('.lp-equation');
      const column = (row ?? (isTable ? el.parentElement! : el)).clientWidth;
      const number = row?.querySelector('.lp-number')?.getBoundingClientRect().width ?? 0;
      const { width } = ((isTable ? null : el.querySelector('mjx-math')) ?? el).getBoundingClientRect();
      return { block, el, isTable, row, width, column, room: column - number };
    }),
  );
  // All reads come first, because a read after a change makes the browser lay out the text again.
  return parts.filter(({ width, room }) => width > room).flatMap(({ block, el, isTable, row, width, column, room }) => {
    const isLegible = room / width >= LEAST;
    if (!isLegible) row?.classList.add('lp-below');
    const scale = Math.min((isLegible ? room : column) / width, 1);
    // Rounded down, because the browser rounds the widths of the parts.
    el.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(el).fontSize) * scale * 100) / 100}px`;
    if (isLegible) return [];
    return [{ line: Number(block.dataset['line']), message: `This ${isTable ? 'table' : 'equation'} is too wide for its column.` }];
  });
}
