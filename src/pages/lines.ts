/**
 * The number that a line of `old` has in `now`.
 * shortcut: it knows one changed part of the text, which is enough for the second until the next layout.
 */
export function mapLine(old: string, now: string, line: number): number {
  const [before, after] = [old.split('\n'), now.split('\n')];
  const least = Math.min(before.length, after.length);
  let start = 0;
  while (start < least && before[start] === after[start]) start++;
  if (line < start) return line;
  let end = 0;
  while (end < least - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  if (line >= before.length - end) return line + after.length - before.length;
  return Math.min(line, Math.max(after.length - end - 1, 0));
}
