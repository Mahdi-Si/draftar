import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { arrayBufferToBase64, FileSystemAdapter, getLinkpath, normalizePath, type App, type TFile } from 'obsidian';
import { IMAGE_FILE } from '../index/scan';
import { unhyphenate } from '../reading/hyphenate';

/** Elements that load or run something by themselves, or that change an address later, and the hidden properties of an embedded note. */
const REMOVED = '.frontmatter, script, style, link, meta, base, animate, animateMotion, animateTransform, set';
/** A link that stays. Any other one would become the full path of a file on the computer of the author. */
const LINK = /^(?:#|https?:|mailto:)/i;
/** Attributes with an address that the browser loads. An `href` is a link only on `a` and `area`. */
const ADDRESSES = new Set(['src', 'srcset', 'srcdoc', 'imagesrcset', 'poster', 'background', 'data', 'code', 'codebase', 'archive', 'lowsrc', 'dynsrc', 'action', 'formaction', 'ping']);
/** An address in a style. A backslash can hide one. */
const STYLE_ADDRESS = /\b(?:url|src|image|image-set)\(|\\/i;

const hasAddress = (style: string) => STYLE_ADDRESS.test(style.replace(/url\((["']?)#[^)\\]*\1\)/gi, ''));

/** The image of the vault that an address in a rendered note shows. Obsidian shows files as `app://<id>/<path>`, also those outside the vault. */
export function findImage({ vault }: App, src: string): TFile | null {
  const { adapter } = vault;
  if (!src.startsWith('app:') || !(adapter instanceof FileSystemAdapter)) return null;
  try {
    const file = fileURLToPath(`file://${new URL(src).pathname}`);
    const found = vault.getFileByPath(normalizePath(path.relative(adapter.getBasePath(), file)));
    return found && IMAGE_FILE.test(`.${found.extension}`) ? found : null;
  } catch {
    return null; // The address names no file.
  }
}

/** The file that an embed in the note `path` shows, or null when there is none. The embed can stand in the text of another one. */
export function findEmbedded(app: App, embed: HTMLElement, path: string): TFile | null {
  const outer = embed.parentElement?.closest<HTMLElement>('.internal-embed');
  const from = (outer && findEmbedded(app, outer, path)?.path) ?? path;
  return app.metadataCache.getFirstLinkpathDest(getLinkpath(embed.getAttribute('src') ?? ''), from);
}

/**
 * Makes `root` safe to give away: it holds the images of the vault as data and no hidden text, and
 * nothing in it leads to another file or to the web, except links to the web. `root` must be in a document that
 * loads nothing. The elements keep their boxes under the styles `css`, so the layout stays.
 */
export async function embedImages(app: App, root: HTMLElement, css: string): Promise<void> {
  for (const el of root.querySelectorAll(REMOVED)) el.remove();
  removeHidden(root, css);
  const images = new Map<HTMLImageElement, string>();
  for (const el of root.querySelectorAll<HTMLElement | SVGElement>('*')) {
    if (el.localName === 'img') images.set(el as HTMLImageElement, el.getAttribute('src') ?? '');
    for (const { name, localName, value } of [...el.attributes]) {
      const isAddress = /^(?:xlink:)?href$/.test(localName) ? !(el.matches('a, area') ? LINK : /^#/).test(value) : ADDRESSES.has(localName);
      if (isAddress || (name !== 'style' && /url\(/i.test(value) && hasAddress(value))) el.removeAttribute(name);
    }
    for (const property of [...(el.style ?? [])]) {
      if (hasAddress(el.style.getPropertyValue(property))) el.style.removeProperty(property);
    }
  }
  const urls = new Map<string, Promise<string>>();
  await Promise.all(
    [...images].map(async ([image, src]) => {
      if (!urls.has(src)) urls.set(src, toDataUrl(app, src));
      image.setAttribute('src', await urls.get(src)!);
    }),
  );
}

/** Takes out the comments, paths and other source text that Obsidian leaves in the HTML. */
function removeHidden(root: HTMLElement, css: string): void {
  // The rules of the layout engine select on such data and read sizes from it. The program of an HTML file finds the figures by `data-still`.
  const kept = new Set([...css.matchAll(/data-[\w-]+/g)].map(([name]) => name).concat('data-still'));
  const comments = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  while (comments.nextNode()) (comments.currentNode as Comment).data = '';
  for (const el of root.querySelectorAll<HTMLElement | SVGElement>('*')) {
    if (el.hasAttribute('hidden') || el.style?.display === 'none') el.remove();
    for (const { name } of [...el.attributes]) {
      const isHidden =
        // Obsidian also keeps the source of headings and links in such attributes.
        (name.startsWith('data-') && !kept.has(name)) ||
        // Obsidian shows this as a tooltip. Only an image and the list of footnotes have a name for a screen reader here.
        (name === 'aria-label' && !el.matches('[role="img"], .lp-notes')) ||
        (name === 'alt' && el.localName !== 'img');
      if (isHidden) el.removeAttribute(name);
    }
  }
  for (const image of root.querySelectorAll('img[alt]')) {
    const alt = readAlt(image);
    if (alt) image.setAttribute('alt', alt);
    else image.removeAttribute('alt');
  }
}

/** The caption that the reader sees, or the text of the author without its source. */
function readAlt(image: Element): string {
  const figure = image.closest('figure');
  const caption = figure?.querySelector('figcaption');
  if (caption && figure!.querySelectorAll('img').length === 1) {
    const copy = caption.cloneNode(true) as HTMLElement;
    copy.querySelector('.lp-label')?.remove();
    unhyphenate(copy);
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }
  const alt = image.getAttribute('alt')!;
  const text = alt.replace(/%%[^]*?%%/g, '').replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\s+/g, ' ').trim();
  const isSource = /%%|\[\[|\]\(|<!--/.test(text) || IMAGE_FILE.test(text) || alt === image.closest('.internal-embed')?.getAttribute('src');
  return isSource ? '' : text;
}

/** An image that is not in the vault stays blank. */
async function toDataUrl(app: App, src: string): Promise<string> {
  if (/^data:image\//i.test(src)) return src;
  const file = findImage(app, src);
  if (!file) return 'data:,';
  const type = file.extension.toLowerCase();
  return `data:image/${type === 'svg' ? 'svg+xml' : type.replace('jpg', 'jpeg')};base64,${arrayBufferToBase64(await app.vault.readBinary(file))}`;
}
