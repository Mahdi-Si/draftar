import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readData } from '../src/figures/data.ts';

const read = (name: string, content: string | Buffer) =>
  readData([{ name, base64: Buffer.from(content).toString('base64') }])[name];

void test('reads a CSV file as one object for each row', () => {
  const csv = '\ufeffname,x,"a ""big"" one"\r\n"Smith, J.",1.5,-2e3\n"two\nlines","7",\n\n"""",,x';
  assert.deepEqual(read('a.CSV', csv), [
    { name: 'Smith, J.', x: 1.5, 'a "big" one': -2000 },
    { name: 'two\nlines', x: 7, 'a "big" one': '' },
    { name: '"', x: '', 'a "big" one': 'x' },
  ]);
  assert.deepEqual(read('b.csv', 'a,b\n1'), [{ a: 1, b: '' }]);
  assert.deepEqual(read('c.csv', 'a,b\n1,'), [{ a: 1, b: '' }]);
  assert.deepEqual(read('d.csv', ''), []);
});

void test('reads JSON, other text and bytes', () => {
  assert.deepEqual(read('a.json', '{"a": [1, null]}'), { a: [1, null] });
  assert.equal(read('a.dat', '1 2\né'), '1 2\né');
  assert.equal(read('a.constructor', '1'), '1');
  assert.deepEqual(read('a.bin', Buffer.from([0, 1, 2])), new Uint8Array([0, 1, 2]));
  assert.deepEqual(read('a.png', Buffer.from([0x89, 0x50])), new Uint8Array([0x89, 0x50]));
});

void test('names the file that it cannot read', () => {
  assert.throws(() => read('a.json', '{'), /^SyntaxError: a\.json: /);
  assert.throws(() => read('a.csv', 'a\n"b'), /a\.csv: A quoted value has no end/);
  assert.throws(() => read('b.csv', Buffer.from([0xe9])), /b\.csv: /);
});
