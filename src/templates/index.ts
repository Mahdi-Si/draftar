import type { NumberStyle } from '../index/format';
import article from './article.css';
import base from './base.css';
import lecture from './lecture.css';
import twocolumn from './twocolumn.css';

/** Custom properties that the editor sheet, Reading view and the pages share. Sizes are in em of the text. */
interface Look {
  '--lp-font': string;
  /** Also places the row of authors, so only `start` or `center`. */
  '--lp-title-align': string;
  '--lp-title-size': string;
  '--lp-title-weight': string;
  /** Sections are headings of the first two levels, and subsections those of the third. */
  '--lp-section-font': string;
  '--lp-section-size': string;
  '--lp-section-weight': string;
  '--lp-section-align': string;
  '--lp-section-rule': string;
  '--lp-subsection-size': string;
  '--lp-subsection-weight': string;
  '--lp-subsection-style': string;
  '--lp-caption-size': string;
  '--lp-label-weight': string;
  '--lp-table-caption-font': string;
  /** `block` puts the number of a table on its own line. */
  '--lp-table-label-display': string;
}

/** Sizes of a printed page and its text. The editor and Reading view have one column as wide as the window allows. */
interface Page {
  width: string;
  height: string;
  top: string;
  side: string;
  bottom: string;
  gap: string;
  text: string;
  line: string;
}

/** Everything that differs between two kinds of paper. A new template needs an entry here and a stylesheet, but no code. */
export interface Template {
  /** Name in a list of templates. */
  name: string;
  columns: number;
  /** Family of the text in `textFonts`. */
  font: string;
  style: NumberStyle;
  look: Look;
  /** Whether a heading of level 4 or more stands in the first line of its paragraph. */
  runIn: boolean;
  /** All styles of a page. */
  css: string;
}

function define(name: string, columns: number, font: string, style: NumberStyle, page: Page, look: Omit<Look, '--lp-font'>, css: string, runIn = false): Template {
  const all: Look = { '--lp-font': `'${font}'`, ...look };
  const properties = Object.entries(all).map(([property, value]) => `${property}: ${value};`).join(' ');
  const settings = `
    @page { size: ${page.width} ${page.height}; margin: 0; }
    .lp-page, .lp-text { ${properties} --lp-page-side: ${page.side}; --lp-text-size: ${page.text}; }
    .lp-page { width: ${page.width}; height: ${page.height}; padding: ${page.top} ${page.side} ${page.bottom}; }
    .lp-page-body { column-gap: ${page.gap}; }
    .lp-text { font: ${page.text}/${page.line} '${font}', serif; }`;
  return { name, columns, font, style, look: all, runIn, css: [settings, base, css].join('\n') };
}

/** By the value of the `paper` property. */
export const templates = {
  article: define(
    'Article: one column',
    1,
    'LP Roman',
    { sections: 'arabic', captions: 'full' },
    { width: '8.5in', height: '11in', top: '72pt', side: '90pt', bottom: '80pt', gap: '0pt', text: '11pt', line: '13.6pt' },
    {
      '--lp-title-align': 'center',
      '--lp-title-size': '1.75em',
      '--lp-title-weight': '400',
      '--lp-section-font': "'LP Roman'",
      '--lp-section-size': '1.35em',
      '--lp-section-weight': '700',
      '--lp-section-align': 'start',
      '--lp-section-rule': '0',
      '--lp-subsection-size': '1.15em',
      '--lp-subsection-weight': '700',
      '--lp-subsection-style': 'normal',
      '--lp-caption-size': '0.9em',
      '--lp-label-weight': '700',
      '--lp-table-caption-font': "'LP Roman'",
      '--lp-table-label-display': 'inline',
    },
    article,
  ),
  twocolumn: define(
    'Two columns: IEEE style',
    2,
    'LP Termes',
    { sections: 'roman', captions: 'ieee' },
    { width: '8.5in', height: '11in', top: '49.4pt', side: '48.96pt', bottom: '70.5pt', gap: '12pt', text: '10pt', line: '12pt' },
    {
      '--lp-title-align': 'center',
      '--lp-title-size': '2.4em',
      '--lp-title-weight': '400',
      '--lp-section-font': "'LP Termes Caps'",
      '--lp-section-size': '1em',
      '--lp-section-weight': '400',
      '--lp-section-align': 'center',
      '--lp-section-rule': '0',
      '--lp-subsection-size': '1em',
      '--lp-subsection-weight': '400',
      '--lp-subsection-style': 'italic',
      '--lp-caption-size': '0.8em',
      '--lp-label-weight': '400',
      '--lp-table-caption-font': "'LP Termes Caps'",
      '--lp-table-label-display': 'block',
    },
    twocolumn,
    true,
  ),
  lecture: define(
    'Lecture notes: large text',
    1,
    'LP Roman',
    { sections: 'arabic', captions: 'full' },
    { width: '8.5in', height: '11in', top: '78pt', side: '84pt', bottom: '78pt', gap: '0pt', text: '12pt', line: '16.5pt' },
    {
      '--lp-title-align': 'start',
      '--lp-title-size': '2.1em',
      '--lp-title-weight': '700',
      '--lp-section-font': "'LP Roman'",
      '--lp-section-size': '1.5em',
      '--lp-section-weight': '700',
      '--lp-section-align': 'start',
      '--lp-section-rule': '1px solid',
      '--lp-subsection-size': '1.2em',
      '--lp-subsection-weight': '700',
      '--lp-subsection-style': 'normal',
      '--lp-caption-size': '0.9em',
      '--lp-label-weight': '700',
      '--lp-table-caption-font': "'LP Roman'",
      '--lp-table-label-display': 'inline',
    },
    lecture,
  ),
} satisfies Record<string, Template>;

export const isTemplate = (name: unknown): name is keyof typeof templates => typeof name === 'string' && Object.hasOwn(templates, name);

/** The template of a note, or `article` when the `paper` property has another value. */
export function template({ template: name }: { template: unknown }): Template {
  return templates[isTemplate(name) ? name : 'article'];
}
