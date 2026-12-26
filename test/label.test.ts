import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freeLabel, labelChange } from '../src/index/label.ts';
import { scanPaper } from '../src/index/scan.ts';

/** The innermost block that starts at the line gets the label. The result is the whole note, or null. */
const CASES: Record<string, [text: string, line: number, label: string, expected: string | null]> = {
  'equation at the end': ['$$\nx\n$$', 0, 'eq-a', '$$\nx\n$$\n\n^eq-a'],
  'equation with an empty line below': ['$$\nx\n$$\n\nText', 0, 'eq-a', '$$\nx\n$$\n\n^eq-a\n\nText'],
  'equation with text directly below': ['$$\nx\n$$\nText', 0, 'eq-a', '$$\nx\n$$\n\n^eq-a\n\nText'],
  'equation in one line': ['$$x$$\n\nText', 0, 'eq-a', '$$x$$ ^eq-a\n\nText'],
  'last line of a paragraph': ['Where\n$$x$$\n\nText', 1, 'eq-a', 'Where\n$$x$$ ^eq-a\n\nText'],
  'middle of a paragraph': ['Where\n$$x$$\nholds.', 1, 'eq-a', null],
  'first line of a paragraph in a callout': ['> [!proof]\n> $$x$$\n> holds.', 1, 'eq-a', null],
  'equation in a callout': ['> [!proof]\n> $$\n> x\n> $$\n> Text', 1, 'eq-a', '> [!proof]\n> $$\n> x\n> $$\n>\n> ^eq-a\n>\n> Text'],
  'callout in a callout': [
    '> [!theorem] A\n> > [!lemma] B\n> > Text\n>\n> Text',
    1,
    'thm-b',
    '> [!theorem] A\n> > [!lemma] B\n> > Text\n>\n> ^thm-b\n>\n> Text',
  ],
  'theorem with the label of its text': ['> [!lemma] A\n> Text ^p-a\n## B', 0, 'thm-a', null],
  'theorem with an equation at its end': [
    '> [!lemma] A\n> $$x$$ ^eq-a\n## B',
    0,
    'thm-a',
    '> [!lemma] A\n> $$x$$ ^eq-a\n\n^thm-a\n\n## B',
  ],
  'first line of a list item': ['- $$\n  x\n  $$\n- Text', 0, 'eq-a', '- $$\n  x\n  $$\n\n  ^eq-a\n\n- Text'],
  'list item with another equation directly below': ['- $$\n  x\n  $$\n$$\ny\n$$', 0, 'eq-a', null],
  'indent that is wider than the list item needs': ['- Text\n\n    $$\n    x\n    $$', 2, 'eq-a', '- Text\n\n    $$\n    x\n    $$\n\n  ^eq-a'],
  'indent with a tab': ['1. Text\n\n\t![[a.png|A]]', 2, 'fig-a', '1. Text\n\n\t![[a.png|A]]\n\n\t^fig-a'],
  'callout in a list item in a callout': [
    '> [!note]\n> 1. > [!lemma]\n>    > Text',
    1,
    'thm-a',
    '> [!note]\n> 1. > [!lemma]\n>    > Text\n>\n>    ^thm-a',
  ],
  'first line of a footnote': ['[^long]: $$\n    x\n    $$\n[^b]: B', 0, 'eq-a', '[^long]: $$\n    x\n    $$\n\n    ^eq-a\n\n[^b]: B'],
  'table with a caption': [
    'Table: A\n\n| a |\n| - |\n| 1 |\nText\n\nTable: B\n\n| b |\n| - |',
    2,
    'tbl-a',
    'Table: A\n\n| a |\n| - |\n| 1 |\n\n^tbl-a\n\nText\n\nTable: B\n\n| b |\n| - |',
  ],
  'figure': ['![[a.png|A]]\n## B', 0, 'fig-a', '![[a.png|A]]\n\n^fig-a\n\n## B'],
  'live figure': ['```live\ncaption: A\n---\n```\nText', 0, 'fig-a', '```live\ncaption: A\n---\n```\n\n^fig-a\n\nText'],
  'heading': ['## A\nText', 0, 'sec-a', '## A ^sec-a\nText'],
  'heading with closing marks': ['## A ##', 0, 'sec-a', '## A ^sec-a ##'],
  'heading with a line below': ['A #\n---\nText', 0, 'sec-a', 'A # ^sec-a\n---\nText'],
  'equation without an end': ['$$\nx', 0, 'eq-a', null],
  'label that the note uses': ['$$\nx\n$$\n\nText ^EQ-a', 0, 'eq-a', null],
  'block with a label': ['$$\nx\n$$\n\n^eq-old', 0, 'eq-a', null],
};

void test('labels a block without a change to the other blocks', () => {
  for (const [name, [text, start, label, expected]] of Object.entries(CASES)) {
    const change = labelChange(text, scanPaper(text).blocks.findLast((block) => block.start === start)!, label);
    const lines = text.split('\n');
    if (change) {
      const { line, ch } = change;
      lines[line] = lines[line]!.slice(0, ch) + change.text + lines[line]!.slice(ch);
    }
    assert.equal(change && lines.join('\n'), expected, name);
  }
});

void test('makes a free label from words or from the heading above', () => {
  const index = scanPaper('## Méthodes d’été\n\n$$x$$ ^EQ-Energy\n\n$$y$$ ^eq-energy-2\n\n## 方法');
  assert.equal(freeLabel(index, 'eq', 2), 'eq-methodes-dete');
  assert.equal(freeLabel(index, 'fig', 2, 'Über the first four words'), 'fig-uber-the-first-four');
  assert.equal(freeLabel(index, 'eq', 2, 'Energy'), 'eq-energy-3');
  assert.equal(freeLabel(index, 'eq', 6), 'eq-a');
});
