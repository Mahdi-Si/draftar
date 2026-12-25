import { createBox } from './handlers';

/** A link that shows the page of its target instead of a text. The value is the id of the target. */
const PAGE_LINK = 'a[data-page-of]';

/** Writes the running header and the page numbers. The template says which pages show them. */
export function writeFurniture(pages: HTMLElement[]): void {
  const title = pages[0]?.querySelector('.lp-title')?.textContent ?? '';
  pages.forEach((page, i) => {
    page.classList.toggle('lp-first', i === 0);
    const number = String(i + 1);
    page.querySelector('.lp-page-header')!.replaceChildren(createBox('lp-running-title', title), createBox('lp-page-number', number));
    page.querySelector('.lp-page-footer')!.replaceChildren(createBox('lp-page-number', number));
  });
}

/**
 * The page numbers inside the text. A number must have its final width before the text around it is
 * laid out, and all digits have the same width. So a guess with the right count of digits is enough.
 */
export class PageLinks {
  private links: HTMLElement[] = [];

  /** `known` holds the page of each target in the last layout, if there was one. */
  constructor(private readonly known: ReadonlyMap<string, string>) {}

  add(el: HTMLElement): void {
    const links = el.querySelectorAll<HTMLElement>(PAGE_LINK);
    for (const link of links) link.textContent = this.known.get(link.dataset['pageOf']!) ?? '1';
    this.links.push(...links);
  }

  /** Fills in the links that are not laid out yet, for text on `page`. `find` gives the page of a target before it. */
  guess(page: number, find: (id: string) => number | undefined): void {
    this.links = this.links.filter((link) => link.closest('[data-later]'));
    for (const link of this.links) {
      const id = link.dataset['pageOf']!;
      link.textContent = this.known.get(id) ?? String(find(id) ?? page);
    }
  }

  /** Writes the page numbers, and returns them when a guess had another count of digits. */
  static write(pages: HTMLElement[]): Map<string, string> | null {
    const found = new Map<string, string>();
    let isRight = true;
    for (const link of pages.flatMap((page) => [...page.querySelectorAll<HTMLElement>(PAGE_LINK)])) {
      const id = link.dataset['pageOf']!;
      if (!found.has(id)) found.set(id, String(pages.findIndex((page) => page.querySelector(`#${CSS.escape(id)}`)) + 1));
      const number = found.get(id)!;
      isRight &&= number.length === link.textContent.length;
      link.textContent = number;
    }
    return isRight ? null : found;
  }
}
