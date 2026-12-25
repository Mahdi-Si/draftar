/** Everything in an embedded note belongs to that note, with its own numbers. */
export const EMBED = '.markdown-embed, .internal-embed:not(.image-embed)';

/** All elements that match, except those inside an embed. */
export const findAll = (el: HTMLElement, selector: string) =>
  el.findAll(selector).filter((found) => {
    const embed = found.parentElement?.closest(EMBED);
    return !embed || !el.contains(embed);
  });
