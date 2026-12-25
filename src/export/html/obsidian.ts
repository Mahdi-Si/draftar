/**
 * Stands in for the parts of Obsidian that the controls below a figure use, because an exported file
 * opens in a normal browser.
 */
const { document: page } = window;

interface Options {
  cls?: string;
  text?: string;
  attr?: Record<string, unknown>;
}

function createEl(this: Element, tag: string, options: string | Options = {}): Element {
  const { cls, text, attr = {}, ...properties } = typeof options === 'string' ? { cls: options } : options;
  const el = page.createElement(tag);
  if (cls !== undefined) el.className = cls;
  if (text !== undefined) el.textContent = text;
  for (const [name, value] of Object.entries(attr)) el.setAttribute(name, String(value));
  Object.assign(el, properties);
  this.append(el);
  return el;
}

Object.assign(Element.prototype, {
  createEl,
  createDiv(this: Element, options?: string | Options) {
    return createEl.call(this, 'div', options);
  },
  createSpan(this: Element, options?: string | Options) {
    return createEl.call(this, 'span', options);
  },
  empty(this: Element) {
    this.replaceChildren();
  },
  findAll(this: Element, selector: string) {
    return [...this.querySelectorAll(selector)];
  },
  setText(this: Element, text: string) {
    this.textContent = text;
  },
  toggle(this: HTMLElement, isShown: boolean) {
    this.hidden = !isShown;
  },
  toggleClass(this: Element, name: string, isOn: boolean) {
    this.classList.toggle(name, isOn);
  },
});
Object.assign(window, { sleep: (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms)) });

const ICONS: Record<string, string> = {
  play: 'M7 4v16l13-8z',
  pause: 'M7 4v16M17 4v16',
  repeat: 'M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
};

export function setIcon(parent: HTMLElement, name: string): void {
  const space = 'http://www.w3.org/2000/svg';
  const icon = page.createElementNS(space, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  const path = page.createElementNS(space, 'path');
  path.setAttribute('d', ICONS[name]!);
  icon.append(path);
  parent.replaceChildren(icon);
}

/** The controls name it, but a file has no menu. */
export class Menu {}
