import { mathFonts } from './math';
import romanRegular from './lproman-regular.woff2';
import romanItalic from './lproman-italic.woff2';
import romanBold from './lproman-bold.woff2';
import romanBoldItalic from './lproman-bolditalic.woff2';
import romanCaps from './lpromancaps-regular.woff2';
import termesRegular from './lptermes-regular.woff2';
import termesItalic from './lptermes-italic.woff2';
import termesBold from './lptermes-bold.woff2';
import termesBoldItalic from './lptermes-bolditalic.woff2';
import termesCaps from './lptermescaps-regular.woff2';

/** `url` is a data URL, so it works in a `FontFace` and in an exported file. */
export interface PaperFont {
  family: string;
  weight: string;
  style: string;
  url: string;
}

const font = (family: string, url: string, weight = '400', style = 'normal'): PaperFont => ({
  family,
  weight,
  style,
  url,
});

/** Latin Modern (`LP Roman`), TeX Gyre Termes (`LP Termes`), and the small capitals of both (`… Caps`). */
export const textFonts: readonly PaperFont[] = [
  font('LP Roman', romanRegular),
  font('LP Roman', romanItalic, '400', 'italic'),
  font('LP Roman', romanBold, '700'),
  font('LP Roman', romanBoldItalic, '700', 'italic'),
  font('LP Roman Caps', romanCaps),
  font('LP Termes', termesRegular),
  font('LP Termes', termesItalic, '400', 'italic'),
  font('LP Termes', termesBold, '700'),
  font('LP Termes', termesBoldItalic, '700', 'italic'),
  font('LP Termes Caps', termesCaps),
];

const facesOf = new WeakMap<Document, FontFace[]>();

/** Adds the text and math fonts to one window's document. Returns null when that was done before. */
export function loadFonts(doc: Document): Promise<unknown> | null {
  const view = doc.defaultView;
  if (view === null || facesOf.has(doc)) return null;
  const faces = [...textFonts, ...mathFonts].map(({ family, url, weight, style }) => {
    const face = new view.FontFace(family, `url(${url})`, { weight, style });
    doc.fonts.add(face);
    return face;
  });
  facesOf.set(doc, faces);
  return Promise.all(faces.map((face) => face.load()));
}

export function unloadFonts(doc: Document): void {
  facesOf.get(doc)?.forEach((face) => doc.fonts.delete(face));
  facesOf.delete(doc);
}
