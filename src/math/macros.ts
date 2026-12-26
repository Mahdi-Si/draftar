import { COMMANDS } from '../export/commands.ts';

/** A command that stands for other TeX code. */
export interface Macro {
  /** Number of arguments, with the optional one. */
  count: number;
  /** What the first argument is when the formula leaves it out. Only then is it optional. */
  preset?: string;
  body: string;
}
export type Macros = Map<string, Macro>;

/** Usual commands of LaTeX packages that Obsidian's MathJax does not know. */
const COMMON = String.raw`
\newcommand{\bm}[1]{\boldsymbol{#1}}
\newcommand{\emph}[1]{\textit{#1}}
\newcommand{\abs}[1]{\left\lvert #1\right\rvert}
\newcommand{\norm}[1]{\left\lVert #1\right\rVert}
\newcommand{\dv}[3][]{\frac{\mathrm{d}^{#1} #2}{\mathrm{d} {#3}^{#1}}}
\newcommand{\pdv}[3][]{\frac{\partial^{#1} #2}{\partial {#3}^{#1}}}
\DeclareMathOperator*{\argmax}{arg\,max}
\DeclareMathOperator*{\argmin}{arg\,min}
\newcommand{\nicefrac}[2]{{}^{#1}\!/\!_{#2}}
\newcommand{\sfrac}[2]{{}^{#1}\!/\!_{#2}}
\newcommand{\llbracket}{\mathopen{[\![}}
\newcommand{\rrbracket}{\mathclose{]\!]}}
\newcommand{\independent}{\mathrel{\perp\!\!\!\perp}}
\newcommand{\unit}[1]{\mathrm{#1}}
\newcommand{\si}[1]{\mathrm{#1}}
\newcommand{\qty}[2]{#1\,\mathrm{#2}}
\newcommand{\SI}[2]{#1\,\mathrm{#2}}
`;

const DEFINITION =
  /\\(?:(?:re)?newcommand\*?|def|DeclareMathOperator(?<star>\*?))\s*(?:\{\s*\\(?<braced>[A-Za-z]+)\s*\}|\\(?<bare>[A-Za-z]+))\s*(?:\[(?<count>[1-9])\]\s*(?:\[(?<preset>[^\]]*)\]\s*)?|(?<marks>(?:#[1-9])+)\s*)?(?=\{)/y;

/** The end of the group that starts at `start`, or -1 when its last brace is missing. */
function groupEnd(tex: string, start: number): number {
  for (let at = start, depth = 0; at < tex.length; at++) {
    if (tex[at] === '\\') at++;
    else if (tex[at] === '{') depth++;
    else if (tex[at] === '}' && --depth === 0) return at + 1;
  }
  return -1;
}

/** Reads definitions such as `\newcommand{\R}{\mathbb{R}}`, and names the lines that are something else. */
export function readMacros(text: string): { macros: Macros; unknown: string[] } {
  const tex = text.replace(/(\\[^])|%.*/g, '$1');
  const macros: Macros = new Map();
  const unknown: string[] = [];
  for (let at = 0; at < tex.length; ) {
    if (/\s/.test(tex[at]!)) {
      at++;
      continue;
    }
    DEFINITION.lastIndex = at;
    const match = DEFINITION.exec(tex);
    const start = match ? DEFINITION.lastIndex : at;
    const end = match ? groupEnd(tex, start) : -1;
    if (!match || end < 0) {
      const line = tex.indexOf('\n', at);
      unknown.push(tex.slice(at, line < 0 ? undefined : line).trim());
      at = line < 0 ? tex.length : line;
      continue;
    }
    const { star, braced, bare, count, preset, marks = '' } = match.groups!;
    const body = tex.slice(start + 1, end - 1);
    macros.set((braced ?? bare)!, {
      count: count === undefined ? marks.length / 2 : Number(count),
      ...(preset !== undefined && { preset }),
      body: star === undefined ? body : `\\operatorname${star}{${body}}`,
    });
    at = end;
  }
  return { macros, unknown };
}

export const common = readMacros(COMMON).macros;

/** The definitions as a formula that shows nothing. */
export const writeMacros = (macros: Macros) =>
  [...macros]
    .map(([name, { count, preset, body }]) => `\\newcommand{\\${name}}${count ? `[${count}]` : ''}${preset === undefined ? '' : `[${preset}]`}{${body}}`)
    .join('');

/**
 * What an export has to replace in the formulas of a paper with these notes. The exports know some of the common
 * commands themselves. A definition in the paper counts more than one here.
 */
export function macrosFor(own: Macros, texts: string[]): Macros {
  const text = texts.join('\n');
  // This package gives many of the common commands another meaning.
  const isOther = /\\require\s*\{physics\}/.test(text);
  const macros = new Map([...(isOther ? [] : [...common].filter(([name]) => !COMMANDS.has(name))), ...own]);
  for (const [, name] of text.matchAll(/\\(?:(?:re)?newcommand|def|let|DeclareMathOperator|DeclarePairedDelimiter\w*)\s*\*?\s*\{?\s*\\([A-Za-z]+)/g)) macros.delete(name!);
  return macros;
}

/** The arguments after a command, and the code behind them. Undefined when one is missing. */
function readArguments(tex: string, { count, preset }: Macro): { args: string[]; rest: string } | undefined {
  const args: string[] = [];
  let rest = tex;
  if (preset !== undefined) {
    const given = /^\s*\[([^\]]*)\]/.exec(rest);
    args.push(given ? given[1]! : preset);
    if (given) rest = rest.slice(given[0].length);
  }
  while (args.length < count) {
    rest = rest.trimStart();
    const end = rest.startsWith('{') ? groupEnd(rest, 0) : (/^(?:\\[A-Za-z]+|\\[^]|[^}&])/u.exec(rest)?.[0].length ?? -1);
    if (end < 0) return undefined;
    args.push(rest.startsWith('{') ? rest.slice(1, end - 1) : rest.slice(0, end));
    rest = rest.slice(end);
  }
  return { args, rest };
}

/**
 * The end of code that takes the next token as its argument, so more than one token needs braces.
 * shortcut: it misses the second argument of `\frac{a}\R`, so parse the arguments if somebody writes that.
 */
const TAKES_ARGUMENT =
  /(?:[\^_]|\\(?:[cdt]?frac(?:\s*\d)?|[dt]?binom(?:\s*\d)?|sqrt|(?:wide)?(?:hat|tilde)|bar|vec|d?dot|check|acute|grave|breve|overline|underline|boldsymbol|bm|math(?:rm|bf|it|sf|tt|bb|cal|scr|frak)))\s*$/;
const MAX_STEPS = 1000;
const MAX_LENGTH = 100_000;

/** Puts the code of each command in its place. A definition that uses itself has no end, so its formula stays as it is. */
export function expandMacros(tex: string, macros: Macros): string {
  let done = '';
  let rest = tex;
  let steps = 0;
  for (let match; (match = /\\(?:([A-Za-z]+)|[^])/.exec(rest)); ) {
    done += rest.slice(0, match.index);
    const after = rest.slice(match.index + match[0].length);
    const macro = match[1] === undefined ? undefined : macros.get(match[1]);
    const call = macro && readArguments(after, macro);
    if (!call) {
      done += match[0];
      rest = after;
      continue;
    }
    let body = macro.body.replace(/\\[^]|#([1-9])/g, (token, n?: string) => (n ? (call.args[Number(n) - 1] ?? '') : token));
    if (TAKES_ARGUMENT.test(done)) body = `{${body}}`;
    // Without a space, a letter would go on with the name of the command before it.
    if (/\\[A-Za-z]+$/.test(done) && /^[A-Za-z]/.test(body)) body = ` ${body}`;
    if (/\\[A-Za-z]+$/.test(body) && /^[A-Za-z]/.test(call.rest)) body += ' ';
    rest = body + call.rest;
    if (++steps > MAX_STEPS || rest.length > MAX_LENGTH) return tex;
  }
  return done + rest;
}
