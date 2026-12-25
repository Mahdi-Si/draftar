import type { App } from 'obsidian';
import { findBibliography } from '../cite/library';
import { findFile, parseLive } from '../figures/block';
import { IMAGE_FILE } from '../index/scan';
import { partAt, type RenderedNote } from '../pages/render';
import { findEmbedded, findImage } from './embed';

/** The paths of the notes in an export, and of the images and files that each of them brings in. */
export type NoteFiles = Map<string, Set<string>>;

export function addFiles(found: NoteFiles, note: string, files: string[] = []): void {
  found.set(note, new Set([...(found.get(note) ?? []), ...files]));
}

/** The files that a live figure reads. */
export function figureFiles(app: App, source: string, notePath: string): string[] {
  const find = (setting: 'src' | 'data' | 'image', name: string | undefined) => {
    try {
      return name === undefined ? [] : [findFile(app, setting, name, notePath).path];
    } catch {
      return []; // The picture of a widget shows also when another file is missing.
    }
  };
  try {
    const { src, data, widget } = parseLive(source);
    return [...find('src', src), ...data.flatMap((name) => find('data', name)), ...find('image', widget?.image)];
  } catch {
    return []; // A figure with an error is only a notice.
  }
}

/** What an export holds from other files. */
export interface Sources {
  /** The other notes whose text goes into it. */
  notes: string[];
  /** The images and files that the main note brings in. */
  files: string[];
}

/** Names each note except the main one, with the files that are not in the main note, too. The author can miss what a note hides. */
export function nameSources(found: NoteFiles, main: string): Sources {
  const own = found.get(main) ?? new Set<string>();
  const folder = main.slice(0, main.lastIndexOf('/') + 1);
  // The author expects the files that are near the note, so the others come first.
  const isNear = (path: string) => (folder ? path.startsWith(folder) : !path.includes('/'));
  const sort = (paths: string[]) => paths.sort((a, b) => Number(isNear(a)) - Number(isNear(b)));
  const notes = sort([...found.keys()]).flatMap((note) => {
    if (note === main) return [];
    const others = sort([...found.get(note)!].filter((file) => !own.has(file))).map((file) => `“${file}”`);
    return `“${note.replace(/\.md$/, '')}”${others.length > 0 ? `, with ${others.join(', ')}` : ''}`;
  });
  return { notes, files: sort([...own]).map((file) => `“${file}”`) };
}

/** What the pages or the HTML file hold from other files: the parts of the paper, the embedded notes, the images, the files of figures, and the bibliography. */
export function findSources(app: App, { note, parts, blocks, figures }: RenderedNote): Sources {
  const found: NoteFiles = new Map();
  const tools = new Set<string>();
  for (const { file } of parts) addFiles(found, file.path);
  const main = parts[0]!.file.path;
  const bib = blocks.some(({ el }) => el.matches('.lp-entry')) && findBibliography(app, note, main);
  if (bib) addFiles(found, main, [bib.path]);
  for (const { path, section } of figures.values()) addFiles(found, path, figureFiles(app, section.source, path));
  for (const { el, line } of blocks) {
    const note = partAt(parts, line)!.file.path;
    const findAll = (selector: string) => [...(el.matches(selector) ? [el] : []), ...el.findAll(selector)];
    for (const embed of findAll('.internal-embed')) {
      const path = findEmbedded(app, embed, note)?.path;
      // An embed without text is a sound or a video.
      if (path && !IMAGE_FILE.test(path) && (embed.textContent.trim() || embed.find('img'))) addFiles(found, path);
    }
    for (const image of findAll('img:not([data-still])') as HTMLImageElement[]) {
      const file = findImage(app, image.src);
      if (!file) continue;
      let holder = image.closest<HTMLElement>('.internal-embed');
      let path: string | undefined;
      for (; holder && !path; holder = holder.parentElement!.closest<HTMLElement>('.internal-embed')) {
        const embedded = findEmbedded(app, holder, note)?.path;
        if (embedded && !IMAGE_FILE.test(embedded)) path = embedded;
      }
      addFiles(found, path ?? note, [file.path]);
    }
    // A base, or a block of another plugin, can show any note.
    for (const { className } of findAll('[class*="block-language-"]')) {
      const [, language] = /block-language-([\w-]{0,40})/.exec(className)!;
      if (language !== 'live') tools.add(`a “${language}” block, which can show text of any note`);
    }
  }
  const { notes, files } = nameSources(found, main);
  return { notes: [...notes, ...tools], files };
}
