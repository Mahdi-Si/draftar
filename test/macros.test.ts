import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkMath } from '../src/export/safe.ts';
import { translateMath } from '../src/export/typst-math.ts';
import { common, expandMacros, macrosFor, readMacros, writeMacros } from '../src/math/macros.ts';

const R = String.raw;

void test('reads definitions, and names what is not one', () => {
  const { macros, unknown } = readMacros(R`
% The numbers: \newcommand{\no}{}
\newcommand{\R}{\mathbb{R}} \renewcommand\eps{\varepsilon}
\newcommand{\diff}[2][x]{\frac{d#2}{d#1}}
\def\pair#1#2{\{#1,#2\}}
\DeclareMathOperator{\tr}{tr}
\usepackage{bm}
\newcommand{\open}{x`);
  assert.deepEqual([...macros], [
    ['R', { count: 0, body: R`\mathbb{R}` }],
    ['eps', { count: 0, body: R`\varepsilon` }],
    ['diff', { count: 2, preset: 'x', body: R`\frac{d#2}{d#1}` }],
    ['pair', { count: 2, body: R`\{#1,#2\}` }],
    ['tr', { count: 0, body: R`\operatorname{tr}` }],
  ]);
  assert.deepEqual(unknown, [R`\usepackage{bm}`, R`\newcommand{\open}{x`]);
  assert.deepEqual(readMacros(writeMacros(macros)).macros, macros);
});

void test('puts the code of a command in its place', () => {
  const { macros } = readMacros(R`\newcommand{\R}{\mathbb{R}}\newcommand{\eps}{\varepsilon}\newcommand{\e}{e}\newcommand{\diff}[2][x]{\frac{d#2}{d#1}}
\newcommand{\set}[1]{\{#1\}}\newcommand{\loop}{\loop}\newcommand{\grow}[1]{\grow{#1#1}}`);
  for (const [tex, result] of [
    [R`x^\R \in \R^n`, R`x^{\mathbb{R}} \in \mathbb{R}^n`],
    [R`\eps x + \alpha\e \\R`, R`\varepsilon x + \alpha e \\R`],
    [R`\eps{}x\Rx`, R`\varepsilon{}x\Rx`],
    [R`\hat\R\frac1\R`, R`\hat{\mathbb{R}}\frac1{\mathbb{R}}`],
    [R`\diff{f}+\diff[t] f`, R`\frac{df}{dx}+\frac{df}{dt}`],
    [R`\set{\set{\R} \} }`, R`\{\{\mathbb{R}\} \} \}`],
    [R`{\set}`, R`{\set}`],
    [R`a\loop`, R`a\loop`],
    [R`\grow{xx}`, R`\grow{xx}`],
  ] as const) {
    assert.equal(expandMacros(tex, macros), result);
  }
});

void test('lets both exports write the common commands', () => {
  const macros = macrosFor(new Map(), []);
  const CALLS = R`\bm{x} \emph{a} \abs{x} \norm{x} \dv{f}{x} \dv[2]{f}{x} \pdv{f}{x} \argmax_x \argmin_x \nicefrac{1}{2} \sfrac{1}{2} \llbracket \rrbracket \independent \unit{m} \si{m/s} \qty{3}{m} \SI{3}{kg}`;
  for (const name of common.keys()) assert.ok(CALLS.includes(`\\${name}`), name);
  const tex = expandMacros(CALLS, macros);
  assert.doesNotThrow(() => checkMath(tex, new Set()));
  assert.doesNotThrow(() => translateMath(tex));
});

void test('leaves the commands that a paper defines itself', () => {
  const { macros: own } = readMacros(R`\newcommand{\R}{\mathbb{R}}\renewcommand{\epsilon}{\varepsilon}`);
  const read = (text: string, tex: string) => expandMacros(tex, macrosFor(own, [text]));
  assert.equal(read('', R`\epsilon\R\bm x`), R`\varepsilon\mathbb{R}\bm x`);
  assert.equal(read(R`$\newcommand{\R}{r}$ $\DeclarePairedDelimiter{\norm}{|}{|}$`, R`\R\norm{x}`), R`\R\norm{x}`);
  assert.equal(read(R`$\require{physics}$`, R`\dv{x}\R`), R`\dv{x}\mathbb{R}`);
});
