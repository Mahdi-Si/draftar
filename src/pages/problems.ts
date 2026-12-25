import type { App } from 'obsidian';
import { findEmbedded, findImage } from '../export/embed';
import type { Warning } from './fit';
import { nameLine, partAt, type RenderedNote } from './render';

/** Something in a paper that the author should change. `line` is a line of the pages. */
export interface Problem {
  line?: number;
  text: string;
}

/**
 * All problems of a paper, in the order of its lines: parts that are missing, targets of links, entries of citations and
 * images that are not there, and the `warnings` of the layout and of the stills. The pane and the exports show the same ones.
 */
export function findProblems(app: App, { note, parts, blocks }: Pick<RenderedNote, 'note' | 'parts' | 'blocks'>, warnings: Warning[]): Problem[] {
  const gaps = blocks.flatMap(({ el, line }) => findGaps(app, el, partAt(parts, line)!.file.path).map((message) => ({ line, message })));
  const inText = [...gaps, ...warnings].sort((a, b) => a.line - b.line).map(({ line, message }) => ({ line, text: `${nameLine(parts, line)}: ${message}` }));
  const problems: Problem[] = [...note.problems.map((text) => ({ text })), ...inText];
  return [...new Map(problems.map((problem) => [problem.text, problem])).values()];
}

/** A name from the note. With a quote mark in it, the name could go on as a sentence of the plugin. */
const nameOf = (name: string | null) => (name ?? '').replace(/[\u201C\u201D]/g, '"');

/** What is missing in a block of the note `path`. */
function findGaps(app: App, el: HTMLElement, path: string): string[] {
  // A block can be a single element, such as an image.
  const findAll = (selector: string) => [...(el.matches(selector) ? [el] : []), ...el.findAll(selector)];
  return [
    // A formula can have any class, but no such text.
    ...findAll('.lp-broken[aria-label]').map((broken) => broken.getAttribute('aria-label')!),
    // The renderer takes the address from a link that leads nowhere.
    ...findAll('a.internal-link[data-href^="#"]:not([href], .lp-broken)').map((link) => `There is no heading “${nameOf(link.dataset['href']!.slice(1))}” in this note.`),
    ...findAll('.internal-embed.mod-empty, .internal-embed.mod-empty-attachment')
      .filter((embed) => !findEmbedded(app, embed, path))
      .map((embed) => `There is no file “${nameOf(embed.getAttribute('src'))}”.`),
    ...(findAll('img:not([data-still])') as HTMLImageElement[])
      .filter(({ src }) => !src.startsWith('data:') && !findImage(app, src))
      .map(({ src }) => `The image “${src}” is not in the vault, so its place stays empty.`),
    ...findAll('iframe, object, embed, video, audio').map(() => 'The file cannot hold a video, a sound or a web page, so its place stays empty.'),
  ];
}
