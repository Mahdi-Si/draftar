import { readFileSync } from 'node:fs';

/** One example of the format specification: its files by name, the main note first, and what they give. */
export interface Example {
  /** Line of docs/format.md where the example starts. */
  line: number;
  files: Map<string, string>;
  result: string;
}

/**
 * Reads the examples of docs/format.md. Each one is a row of fences with a file name after the
 * language, and then a fence with the language `result`. A note without properties is an article.
 */
export function readExamples(): Example[] {
  const text = readFileSync('docs/format.md', 'utf8').replaceAll('\r\n', '\n');
  const examples: Example[] = [];
  let files = new Map<string, string>();
  let line = 0;
  for (const { groups, index } of text.matchAll(/^(?<fence>`{3,})(?<language>\w*)(?: (?<name>.+))?\n(?<body>[^]*?)^\k<fence>$/gm)) {
    const { language, name, body } = groups!;
    if (language === 'result') {
      examples.push({ line, files, result: body! });
      files = new Map();
      continue;
    }
    if (files.size === 0) line = text.slice(0, index).split('\n').length;
    if (!name) throw new Error(`The example in line ${line} has no file name.`);
    files.set(name, body!);
  }
  if (files.size > 0) throw new Error(`The example in line ${line} has no result.`);
  return examples;
}
