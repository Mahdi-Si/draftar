import { parse } from 'yaml';

/** The few parts of Obsidian that reading a note needs, so that the format can be tested without it. */
export const parseYaml = (text: string): unknown => parse(text);
export const normalizePath = (path: string) => path.replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, '');
export const getLinkpath = (link: string) => link.replace(/#.*$/, '');
export const base64ToArrayBuffer = (text: string) => Uint8Array.from(Buffer.from(text, 'base64')).buffer;
export class MarkdownView {}
export class Notice {}
export class Events {
  on(): void {}
  trigger(): void {}
}
