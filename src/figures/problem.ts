import type { LiveBlock } from './block';

/** `line` and `column` start at 1 and count within the figure code. A syntax error has none. */
export class FigureError extends Error {
  constructor(
    message: string,
    readonly line?: number,
    readonly column?: number,
  ) {
    super(message);
  }
}

/** What went wrong. `line` counts from 1, within the block, or within `file` when the code has its own file. */
export interface Problem {
  message: string;
  line?: number;
  file?: string;
}

/** Gives an error of the figure code its place in the block or in the code's own file. */
export function problemInCode(error: unknown, block: LiveBlock, file?: string): Problem {
  const { message, line } = error as FigureError;
  if (file !== undefined) return { message, line, file };
  return { message, line: line && line + block.codeStart };
}
