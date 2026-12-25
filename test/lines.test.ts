import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapLine } from '../src/pages/lines.ts';

void test('finds a line again after an edit', () => {
  const old = 'a\n\nb\n\nc\n\nb\n';
  const map = (now: string) => [0, 2, 4, 6].map((line) => mapLine(old, now, line));
  assert.deepEqual(map(old), [0, 2, 4, 6]);
  assert.deepEqual(map('a\n\nnew\n\nb\n\nc\n\nb\n'), [0, 4, 6, 8]);
  assert.deepEqual(map('a\n\nb\n\nc is longer\n\nb\n'), [0, 2, 4, 6]);
  assert.deepEqual(map('a\n\nb\n'), [0, 2, 3, 3]);
  assert.deepEqual(map(''), [0, 0, 0, 0]);
});
