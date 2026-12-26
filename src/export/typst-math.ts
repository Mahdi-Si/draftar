import { symbols } from './symbols.ts';

/** Thrown for a formula that has no translation. The message names the part. */
export class UnsupportedMath extends Error {}

/** Functions of one argument that have a function of the same meaning in Typst. */
const FUNCTIONS: Record<string, string> = {
  sqrt: 'sqrt', hat: 'hat', widehat: 'hat', tilde: 'tilde', widetilde: 'tilde', bar: 'macron', overline: 'overline',
  underline: 'underline', vec: 'arrow', overrightarrow: 'arrow', dot: 'dot', ddot: 'dot.double', acute: 'acute', grave: 'grave',
  breve: 'breve', check: 'caron', cancel: 'cancel', overbrace: 'overbrace', underbrace: 'underbrace',
  mathbb: 'bb', mathcal: 'cal', mathscr: 'scr', mathfrak: 'frak', mathsf: 'sans', mathtt: 'mono', mathit: 'italic', boldsymbol: 'bold', bm: 'bold',
};
const OPERATORS = new Set(
  'arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim liminf limsup ln log max min Pr sec sin sinh sup tan tanh'.split(' '),
);
const SPACES: Record<string, string> = {
  ',': 'thin', ':': 'med', '>': 'med', ';': 'thick', '!': '#h(-0.167em)', quad: 'quad', qquad: 'wide', thinspace: 'thin', enspace: '#h(0.5em)',
};
const SIZES: Record<string, string> = { big: '1.2em', Big: '1.8em', bigg: '2.4em', Bigg: '3em' };
const DELIMITERS: Record<string, string> = { lbrace: '\\{', rbrace: '\\}', '{': '\\{', '}': '\\}', '|': '‖', lbrack: '\\[', rbrack: '\\]', vert: '\\|', lvert: '\\|', rvert: '\\|' };
/** The kinds of characters, which give the space around them. */
const CLASSES: Record<string, string> = { mathopen: 'opening', mathclose: 'closing', mathrel: 'relation', mathbin: 'binary', mathord: 'normal' };
/** Environments of rows and cells, with the delimiters of a matrix. */
const MATRICES: Record<string, string> = {
  matrix: '#none', smallmatrix: '#none', array: '#none', pmatrix: '"("', bmatrix: '"["', Bmatrix: '"{"', vmatrix: '"|"', Vmatrix: '"‖"',
};
const ALIGNED = /^(?:aligned|align|alignedat|alignat|gathered|gather|split|multline|equation|flalign)\*?$/;
/** Characters that have a meaning in the math of Typst. A plain bracket would also grow with its content. */
const RESERVED = /[()[\]{},;/#$&"'|\\_^@`~]/;

/** Text of a TeX command such as `\text{…}`, as a string of Typst. */
export const quote = (text: string) => `"${text.replace(/[\\"]/g, '\\$&')}"`;

/**
 * Translates the common part of TeX math to the math of Typst. Throws `UnsupportedMath` for the rest,
 * because a guess would change the meaning of a formula.
 */
export function translateMath(tex: string): string {
  const tokens: string[] = tex.replace(/(?<!\\)%.*/g, '').match(/\\[A-Za-z]+\*?|\\[^]|\s+|\d+(?:\.\d+)?|[^]/gu) ?? [];
  let at = 0;
  const fail = (what: string): never => {
    throw new UnsupportedMath(what);
  };
  const skipSpace = () => {
    while (/^\s/.test(tokens[at] ?? '')) at++;
  };
  const peek = () => {
    skipSpace();
    return tokens[at];
  };
  const expect = (token: string) => {
    if (peek() !== token) fail(tokens[at] ?? 'its end');
    at++;
  };

  /** The raw text of a group, for names and text. */
  const raw = (): string => {
    expect('{');
    let text = '';
    for (let depth = 1; ; at++) {
      const token = tokens[at] ?? fail('an open brace');
      depth += token === '{' ? 1 : token === '}' ? -1 : 0;
      if (depth === 0) break;
      text += token;
    }
    at++;
    return text;
  };
  const plain = (): string => {
    const text = raw().replace(/\\([ %&#_$])/g, '$1').replace(/\\[,:;]/g, '\u2009').replaceAll('~', ' ');
    return /[\\{}$]/.test(text) ? fail(`text with “${text}”`) : text;
  };
  /** One argument: a group or a single token. */
  const argument = (): string => {
    if (peek() !== '{') return atom() ?? fail('a missing argument');
    at++;
    const value = row(() => peek() === '}');
    expect('}');
    return value || '""';
  };
  const delimiter = (): string => {
    const token = peek() ?? fail('a missing delimiter');
    at++;
    const name = token.slice(token.length > 1 ? 1 : 0);
    if (token === '.') return '';
    if (token.length > 1) return (Object.hasOwn(DELIMITERS, name) ? DELIMITERS[name] : symbols.get(name)) ?? fail(token);
    return RESERVED.test(token) ? `\\${token}` : token;
  };

  /** The cells of an environment, up to its end. */
  const cells = (name: string): string[][] => {
    const rows: string[][] = [[]];
    for (;;) {
      rows.at(-1)!.push(row(() => ['&', '\\\\', '\\cr', '\\end', undefined].includes(peek())));
      const token = tokens[at++];
      if (token === '\\end') break;
      if (token === undefined) fail(`a missing \\end{${name}}`);
      if (token !== '&') {
        if (tokens[at] === '*') at++;
        if (tokens[at] === '[') while (tokens[at++] !== ']') if (at >= tokens.length) fail('[');
        rows.push([]);
      }
    }
    if (raw() !== name) fail(`a missing \\end{${name}}`);
    if (rows.at(-1)!.join('') === '') rows.pop();
    return rows;
  };
  const matrix = (delim: string, rows: string[][]) => `mat(delim: ${delim}, ${rows.map((row) => row.map((cell) => cell || '""').join(', ')).join('; ')})`;

  const environment = (): string => {
    const start = at - 1;
    const name = raw();
    if (name === 'cases') return `cases(${cells(name).map((row) => row.join(' quad & ')).join(', ')})`;
    if (name === 'array' && /[^lcr\s]/.test(raw())) fail('lines in an array');
    if (Object.hasOwn(MATRICES, name)) return matrix(MATRICES[name]!, cells(name));
    if (!ALIGNED.test(name)) return fail(`\\begin{${name}}`);
    if (/^alignedat|^alignat/.test(name)) raw();
    const rows = cells(name);
    // Only a whole formula can have rows. Inside one, a grid keeps the rows.
    const whole = tokens.slice(0, start).every(isBlank) && tokens.slice(at).every(isBlank);
    return whole ? rows.map((row) => row.join(' & ')).join(' \\ ') : matrix('#none', rows);
  };

  const command = (token: string): string | undefined => {
    const star = token.endsWith('*') && token.length > 2;
    const name = token.slice(1, star ? -1 : undefined);
    // The star belongs to `\operatorname` alone. After another command it is a sign.
    if (star && name !== 'operatorname') tokens[--at] = '*';
    if (isBlank(name)) return 'space';
    if (Object.hasOwn(SPACES, name)) return SPACES[name];
    if (symbols.has(name)) return symbols.get(name);
    if (OPERATORS.has(name)) return name;
    if (Object.hasOwn(FUNCTIONS, name)) {
      if (name === 'sqrt' && peek() === '[') {
        at++;
        const degree = row(() => peek() === ']');
        at++;
        return `root(${degree}, ${argument()})`;
      }
      const value = argument();
      if (/^(?:over|under)brace$/.test(name) && peek() === (name === 'overbrace' ? '^' : '_')) {
        at++;
        return `${name}(${value}, ${argument()})`;
      }
      return `${FUNCTIONS[name]}(${value})`;
    }
    if (Object.hasOwn(CLASSES, name)) return `class("${CLASSES[name]}", ${argument()})`;
    if (Object.hasOwn(DELIMITERS, name)) return DELIMITERS[name];
    if (/^[%&#_$]$/.test(name)) return `\\${name}`;
    const size = /^(big|Big|bigg|Bigg)[lrm]?$/.exec(name)?.[1];
    if (size) return `lr(size: #${SIZES[size]}, ${delimiter()})`;
    switch (name) {
      case 'frac':
      case 'cfrac':
        return `frac(${argument()}, ${argument()})`;
      case 'dfrac':
        return `display(frac(${argument()}, ${argument()}))`;
      case 'tfrac':
        return `inline(frac(${argument()}, ${argument()}))`;
      case 'binom':
        return `binom(${argument()}, ${argument()})`;
      case 'text':
      case 'textrm':
      case 'textnormal':
      case 'mbox':
        return quote(plain());
      case 'textbf':
        return `bold(${quote(plain())})`;
      case 'textit':
      case 'emph':
        return `italic(${quote(plain())})`;
      case 'mathrm':
        if (peek() === '{' && /^\{[A-Za-z\d\s]+\}$/.test(tokens.slice(at, tokens.indexOf('}', at) + 1).join(''))) {
          return `upright(${quote(raw().replace(/\s/g, ''))})`;
        }
        return `upright(${argument()})`;
      case 'mathbf':
        return `upright(bold(${argument()}))`;
      case 'operatorname':
        return `op(${quote(plain().replaceAll(' ', ''))}${star ? ', limits: #true' : ''})`;
      case 'left': {
        const open = delimiter();
        const body = row(() => tokens[at] === '\\right' || peek() === '\\right');
        expect('\\right');
        return `lr(${open} ${body} ${delimiter()})`;
      }
      case 'middle':
        return `mid(${delimiter()})`;
      case 'begin':
        return environment();
      case 'substack': {
        const rows = argumentRows();
        return matrix('#none', rows);
      }
      case 'overset':
      case 'stackrel': {
        const above = argument();
        return `attach(limits(${argument()}), t: ${above})`;
      }
      case 'underset': {
        const below = argument();
        return `attach(limits(${argument()}), b: ${below})`;
      }
      case 'pmod':
        return `\\( mod thick ${argument()} \\)`;
      case 'bmod':
        return 'mod';
      case 'not': {
        const next = peek();
        at++;
        if (next === '=') return '≠';
        if (next === '\\in') return '∉';
        return fail('\\not');
      }
      case 'displaystyle':
      case 'textstyle':
      case 'label':
      case 'nonumber':
      case 'notag':
        if (name === 'label') raw();
        return '';
      default:
        return fail(token);
    }
  };
  const argumentRows = (): string[][] => {
    expect('{');
    const rows: string[][] = [];
    do rows.push([row(() => ['}', '\\\\', undefined].includes(peek()))]);
    while (tokens[at++] === '\\\\');
    return rows;
  };

  /** One token or group, without its scripts, or undefined at the end of the group around it. */
  const atom = (): string | undefined => {
    const token = peek();
    if (token === undefined || token === '}') return undefined;
    at++;
    if (token === '{') {
      at--;
      return argument();
    }
    if (token.startsWith('\\')) return command(token);
    if (token === '~') return 'space.nobreak';
    if (token === '&') return fail('& outside rows');
    return RESERVED.test(token) ? `\\${token}` : token;
  };

  /** Atoms with their scripts, until `ends`. */
  const row = (ends: () => boolean): string => {
    const parts: string[] = [];
    while (!ends()) {
      const token = peek();
      if (token === undefined) break;
      let base = '""';
      if (!/^[_^']$/.test(token)) {
        if (token === '\\\\') fail('a line break outside rows');
        base = atom() ?? fail(token);
        if (base === '') continue;
      }
      if (/^\\(?:no)?limits$/.test(peek() ?? '')) base = `${tokens[at++] === '\\limits' ? 'limits' : 'scripts'}(${base})`;
      const scripts = { b: '', t: '' };
      for (let mark = peek(); mark !== undefined && /^[_^']$/.test(mark); mark = peek()) {
        at++;
        if (mark === "'") scripts.t += scripts.t ? ' ′' : '′';
        else if (mark === '_') scripts.b += argument();
        else scripts.t += `${scripts.t ? ' ' : ''}${argument()}`;
      }
      const { b, t } = scripts;
      parts.push(b || t ? `attach(${[base, b && `b: ${b}`, t && `t: ${t}`].filter(Boolean).join(', ')})` : base);
    }
    return parts.join(' ');
  };

  const result = row(() => false);
  if (at < tokens.length) fail(tokens[at]!);
  return result;
}

const isBlank = (text: string) => !/\S/.test(text);
