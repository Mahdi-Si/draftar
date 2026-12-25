import { parseYaml } from 'obsidian';
import { template } from '../templates';
import type { Book } from './book';
import type { NumberStyle } from './format';
import { scanPaper, type PaperIndex } from './scan';

/** Everything that a surface shows in the paper style, read from the text of one note. */
export interface PaperNote {
  index: PaperIndex;
  /** Value of the `paper` property, or undefined when the note is not a paper. */
  template: unknown;
  style: NumberStyle;
  title: string;
  authors: string[];
  keywords: string[];
  /** Value of the `bibliography` property. */
  bibliography: unknown;
  /** True when citations show as (Smith, 2024), and not as [1]. */
  authorYear: boolean;
  /** Language of the text in lower case, such as `en-us`. */
  lang: string;
  /** Value of the `chapters` property. */
  chapters: unknown;
  /** The notes of the paper, when there are several. Then the numbers, the template and the bibliography are those of the whole. */
  book?: Book;
  /** What is wrong with the parts of the paper. */
  problems: string[];
}

const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((item) => typeof item === 'string' || typeof item === 'number').map(String);

let lastYaml = { text: '', properties: {} as Record<string, unknown> };

/** Reads the properties. An edit seldom changes them, so the last result is kept. */
function readProperties(text: string): Record<string, unknown> {
  if (text !== lastYaml.text) {
    let properties: unknown;
    try {
      properties = parseYaml(text);
    } catch {
      properties = null; // Obsidian marks the YAML error itself.
    }
    lastYaml = { text, properties: typeof properties === 'object' && properties !== null ? { ...properties } : {} };
  }
  return lastYaml.properties;
}

/** Reads the text of one note, without the other notes of its book. `name` is the title of a note that sets none. */
export function readNote(source: string, name: string): PaperNote {
  const index = scanPaper(source);
  const yaml = index.frontmatterEnd < 0 ? '' : source.split(/\r\n?|\n/, index.frontmatterEnd).slice(1).join('\n');
  const { paper, title, authors, keywords, bibliography, citations, lang, chapters } = readProperties(yaml);
  return {
    index,
    template: paper,
    style: template({ template: paper }).style,
    title: list(title)[0] ?? name,
    authors: list(authors),
    keywords: list(keywords),
    bibliography,
    authorYear: citations === 'author-year',
    lang: (list(lang)[0] ?? 'en-us').toLowerCase(),
    chapters,
    problems: [],
  };
}
