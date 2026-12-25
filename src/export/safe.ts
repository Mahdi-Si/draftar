import { COMMANDS, ENVIRONMENTS } from './commands.ts';

/** A command, or `\begin` and `\end` with the name behind them. A backslash at the end has an empty name. */
const COMMAND = String.raw`\\(?:(?<side>begin|end)\s*\{(?<environment>[^{}]*)\}|(?<name>[A-Za-z]+|[^]|$))`;
const DEFINITION = /\\(?:(?:re)?newcommand|def|let|DeclareMathOperator)(?![A-Za-z])\*?\s*\{?\s*\\([A-Za-z]+)/g;
const DEFINES = new Set(['newcommand', 'renewcommand', 'def', 'let', 'DeclareMathOperator']);

const isEnvironment = (name: string) => ENVIRONMENTS.has(name.replace(/\*$/, ''));
/** `\@` could become a part of an internal command, such as `\@input`, in the files that LaTeX writes. */
const isMark = (name: string) => /^[^A-Za-z@]$/.test(name);

/** Thrown for a formula that the export must not write as LaTeX. The message names the part. */
export class UnsafeMath extends Error {}

/**
 * Returns a formula that can do nothing but show characters, or throws `UnsafeMath`. A note comes from
 * anyone, but LaTeX runs a formula as a program that can read and write files.
 *
 * `own` holds the commands that the formulas before this one define, and gets those of this one. They
 * become `\my…`, because LaTeX forgets a definition at the end of its formula, and a name such as
 * `\input` would then have its first meaning again.
 */
export function checkMath(tex: string, own: Set<string>): { tex: string; hasOwn: boolean } {
  const fail = (what: string): never => {
    throw new UnsafeMath(what);
  };
  if (tex.includes('^^')) fail('^^');
  const defined = new Set(own);
  for (const [, name] of tex.matchAll(DEFINITION)) if (!COMMANDS.has(name!)) defined.add(name!);
  let depth = 0;
  let hasOwn = false;
  const safe = tex.replace(new RegExp(`${COMMAND}|[{}]`, 'g'), (token: string, ...rest: unknown[]) => {
    const { environment, name } = rest.at(-1) as Record<string, string | undefined>;
    if (environment !== undefined) return isEnvironment(environment) ? token : fail(token);
    if (name === undefined) {
      depth += token === '{' ? 1 : -1;
      return depth < 0 ? fail('a brace without its pair') : token;
    }
    if (DEFINES.has(name)) hasOwn = true;
    else if (defined.has(name)) {
      hasOwn = true;
      return `\\my${name}`;
    } else if (!COMMANDS.has(name) && !isMark(name)) fail(token);
    return token;
  });
  if (depth > 0) fail('a brace without its pair');
  for (const name of defined) own.add(name);
  return { tex: safe, hasOwn };
}

/** Names that Windows keeps for devices, with any extension. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;

/** The name of an exported file, without its extension, that no system and no program reads as something else. */
export function fileName(name: string, fallback: string): string {
  const clean = name.normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
  return DEVICE.test(clean) ? `${fallback}-${clean}` : clean;
}

/** The name of the exported bibliography. A program such as latexmk runs a file with a name such as `latexmkrc`. */
export const bibName = (name: string) => (/^\w[\w.-]*\.bib$/.test(name) && !DEVICE.test(name.split('.')[0]!) ? name : 'references.bib');

/** Commands of text that a bibliography can use, but that MathJax does not know. `\a` would build a name from its argument. */
const TEXT_COMMANDS = new Set('ae b c d DH dh DJ dj G H i j k l L o O r ss SS t TH th u url U v aa AE oe OE ng NG P'.split(' '));

/** What a reference list can print. Programs add private fields, such as the path of the PDF, a summary, and remarks. */
const FIELDS = new Set(
  (
    'address archive archiveprefix assignee author booksubtitle booktitle chapter collaboration crossref date day dayfiled doi edition editor ' +
    'editora editoratype eprint eprintclass eprinttype eventdate eventtitle howpublished institution intype isbn issn issue issuetitle journal ' +
    'journaltitle key langid language location maintitle month monthfiled nationality note number organization pages pagetotal paper primaryclass ' +
    'publisher pubmed revision school series subtitle title translator type url urldate venue version volume volumes xdata year yearfiled'
  ).split(' '),
);
/** Fields for any text. A style prints them, but they can also hold a private remark. */
const REMARKS = new Set(['note', 'howpublished']);
/** A path on the computer of the author, such as `C:/Users/…`, at the start of a word. */
const LOCAL_PATH = /(?:^[\s:;"'<([]*|[\s"'<([])(?:file:[\\/]|[a-z]\\?:[\\/]+[\w.]|~\/|\\{2,}[\w.-]+\\|\/(?:home|media|mnt|private|root|tmp|users|var|volumes)\/\w)/i;
/** Fields with an address. Here also a slash at the start is a path, but a title or a page can start with one, and a sloppy DOI too. */
const ADDRESSES = new Set(['address', 'archive', 'doi', 'eprint', 'location', 'pubmed', 'url']);
const LOCAL_ADDRESS = /^[\s:;"'<([]*(?:file:|\/(?!10\.))/i;
/** Fields with the keys of entries that this entry takes fields from. */
const PARENTS = new Set(['crossref', 'xdata']);

function isLocal(field: string, value: string): boolean {
  const text = value
    .replace(/\\textbackslash(?![a-z])/gi, '\\')
    .replace(/\\textasciitilde(?![a-z])/gi, '~')
    .replace(/\\[a-z]+\s*\{/gi, ' ')
    .replace(/[{}]/g, '');
  return LOCAL_PATH.test(text) || (ADDRESSES.has(field) && LOCAL_ADDRESS.test(text));
}

/** Shows the start of a long text only. */
const cut = (text: string) => (text.length > 200 ? `${text.slice(0, 200)}…` : text);

/** The text of a `.bib` file for an export. */
export interface CleanBib {
  text: string;
  /** The keys of all entries in the file. */
  keys: Set<string>;
  /** What the exported text lost. */
  dropped: Set<string>;
  /** The texts of the fields that can hold a private remark, each with the key of its entry. */
  remarks: string[];
}

/** An entry, or one definition of a string. The key of a string starts with `#`, which no entry has. */
interface Item {
  key: string;
  type: string;
  /** The parts of each value between `#`. A text starts with a brace, and the others are names of strings or numbers. */
  fields: { name: string; parts: string[] }[];
  /** The keys of the strings and entries that this one takes text from. */
  needs: string[];
  remarks: string[];
}

/**
 * Writes the `cited` entries of a `.bib` file, and the strings and entries that these need. LaTeX runs the
 * commands in a field, and Typst runs the code after a `#` in the formula of a field. Both can read files.
 */
export function cleanBib(bib: string, cited: Set<string>): CleanBib {
  const keys = new Set<string>();
  const dropped = new Set<string>();
  let at = 0;
  const read = (pattern: RegExp): string | undefined => {
    const sticky = new RegExp(pattern, 'y');
    sticky.lastIndex = at;
    const match = sticky.exec(bib);
    if (match) at = sticky.lastIndex;
    return match?.[0].trim();
  };
  /** The text up to the end of a value. As in BibTeX, a backslash before a brace changes nothing. */
  const readText = (end: string): string | undefined => {
    const start = at;
    for (let depth = 0; at < bib.length; at++) {
      const char = bib[at]!;
      if (char === end && depth === 0) return bib.slice(start, at++);
      depth += char === '{' ? 1 : char === '}' ? -1 : 0;
      if (depth < 0) break;
    }
    return undefined;
  };

  const clean = (value: string, isJoined: boolean): string => {
    // Outside a formula it is only a character, for example in an address.
    const escapesCode = isJoined || value.includes('$');
    // Typst does not count a brace after a backslash, so the braces must also have pairs without these.
    let depth = 0;
    const isBalanced = (value.replace(/\\[^]/g, '').match(/[{}]/g) ?? []).every((brace) => (depth += brace === '{' ? 1 : -1) >= 0) && depth === 0;
    return (isBalanced ? value : value.replace(/(?<!\\)\\*[{}]/g, ' '))
      .replace(new RegExp(`${COMMAND}|\\^(?=\\^)|#`, 'g'), (token: string, ...rest: unknown[]) => {
        const { environment, name } = rest.at(-1) as Record<string, string | undefined>;
        if (token === '#') return escapesCode ? '\\#' : token;
        if (token === '^') return '^{}';
        if (environment !== undefined ? isEnvironment(environment) : COMMANDS.has(name!) || TEXT_COMMANDS.has(name!) || isMark(name!)) return token;
        dropped.add(token);
        return '{}';
      })
      // The next value of the same field could go on with the name or with `^^`.
      .replace(/(?:\\[A-Za-z]+|\^)$/, '$& ');
  };
  /** The parts of a value, or undefined when the file breaks off. */
  const readValue = (): string[] | undefined => {
    const parts: string[] = [];
    do {
      const open = read(/\s*["{]/);
      const text = open ? readText(open === '{' ? '}' : '"') : read(/\s*[^\s"#%'(),={}\\~]+/);
      if (text === undefined) return undefined;
      parts.push(open ? `{${text}` : text);
    } while (read(/\s*#/));
    return parts;
  };

  const items: Item[] = [];
  const strings = new Map<string, string>();
  while ((at = bib.indexOf('@', at)) >= 0) {
    at++;
    const type = read(/\s*[A-Za-z]+/)?.toLowerCase();
    if (!type || type === 'comment' || !read(/\s*[({]/)) continue;
    if (type === 'preamble') {
      dropped.add('@preamble');
      continue;
    }
    const isString = type === 'string';
    const key = isString ? '' : read(/\s*[^\s,{}"#%~\\^$&]+/);
    if (key === undefined || (!isString && !read(/\s*,/))) continue;
    const entry: Item = { key, type, fields: [], needs: [], remarks: [] };
    for (let name; (name = read(/[\s,]*[A-Za-z][\w:.+/-]*(?=\s*=)/)); ) {
      read(/\s*=/);
      const parts = readValue();
      if (parts === undefined) break;
      name = name.replace(/^[\s,]+/, '');
      const field = name.toLowerCase();
      if (!isString && !FIELDS.has(field)) continue;
      const texts = parts.map((part) => (part.startsWith('{') ? part.slice(1) : (strings.get(part.toLowerCase()) ?? part)));
      // Cut at each step, because strings of strings can make a text of any length.
      const shown = cut(texts.join(''));
      if (!isString && !REMARKS.has(field) && [shown, ...texts].some((text) => isLocal(field, text))) continue;
      const item = isString ? { ...entry, key: `#${field}`, fields: [], needs: [] } : entry;
      item.fields.push({ name, parts });
      for (const part of parts) if (!part.startsWith('{')) item.needs.push(`#${part.toLowerCase()}`);
      if (isString) {
        strings.set(field, shown);
        items.push(item);
      } else if (REMARKS.has(field)) item.remarks.push(shown);
      else if (PARENTS.has(field)) for (const parent of shown.split(',')) item.needs.push(parent.trim().toLowerCase());
    }
    if (isString || keys.has(key)) continue;
    keys.add(key);
    items.push(entry);
  }

  const named = Map.groupBy(items, ({ key }) => key.toLowerCase());
  const found = new Set(items.filter(({ key }) => keys.has(key) && cited.has(key)));
  const seen = new Set<string>();
  // The loop also reaches the items that it adds.
  for (const { needs } of found) {
    for (const need of needs) {
      if (seen.has(need)) continue;
      seen.add(need);
      for (const item of named.get(need) ?? []) found.add(item);
    }
  }
  const kept = items.filter((item) => found.has(item));
  const texts = kept.map(({ key, type, fields }) => {
    const isString = type === 'string';
    const values = fields.map(({ name, parts }) => {
      const cleaned = parts.map((part) => (part.startsWith('{') ? `{${clean(part.slice(1), isString || parts.length > 1)}}` : part));
      return `${name} = ${cleaned.join(' # ')}`;
    });
    return isString ? `@string{${values.join('')}}` : `@${type}{${[key, ...values].join(',\n  ')}\n}`;
  });
  return { text: `${texts.join('\n\n')}\n`, keys, dropped, remarks: kept.flatMap(({ key, remarks }) => remarks.map((text) => `“${text}” (${key})`)) };
}
