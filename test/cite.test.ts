import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { before, test } from 'node:test';
import { initSync } from '@retorquere/bibtex-parser';
import { formatCitation, formatEntry, citeEntries, numberCitations, readBib, type Run } from '../src/cite/bibliography.ts';
import { scanPaper } from '../src/index/scan.ts';

const bib = readFileSync(new URL('vault/refs.bib', import.meta.url), 'utf8');

before(() => {
  initSync({ module: readFileSync(fileURLToPath(import.meta.resolve('@retorquere/bibtex-parser/bibtex_parser_bg.wasm'))) });
});

/** Writes italic text as `*text*` and a link as `<text|address>`. */
const show = (runs: Run[]) =>
  runs.map(({ text, italic, href }) => (href ? `<${text}|${href}>` : italic ? `*${text}*` : text)).join('');

const format = (source: string) => {
  const entries = readBib(source);
  const numbers = new Map([...entries.keys()].map((key, n) => [key, n + 1]));
  return citeEntries(numbers, entries).list.map(({ key, runs }) => `${key}: ${show(runs)}`);
};

void test('formats every kind of entry in IEEE style', () => {
  // Without the DOI and the month of `guild`, this is what BibTeX prints with IEEEtran.bst.
  assert.deepEqual(format(bib), [
    'strand2021: É. Strand, J. A. van der Berg, and Ł. Novák, “Damping of NASA strings in Cold H₂O: a *very* long study,” *Journal of Wave Studies*, vol. 12, no. 3, pp. 101–118, Mar. 2021, doi: <10.1000/waves_1<2>|https://doi.org/10.1000/waves_1%3C2%3E>.',
    'lee2020: A.-M. Lee *et al.*, “Why do thin strings lose energy?” in *Proc. IEEE Conf. Waves & Strings*, Oslo, Norway, 2020, pp. 5–9.',
    'ito1999: K. Ito and J. Smith Jr., *The Theory of Waves*, 2nd ed. Bergen: Harbour Press Ltd., 1999.',
    'guild: World Guild of Strings and Waves, “Table of string rates,” Data set, May 2022. [Online]. Available: <https://example.org/rates?set=1&part=a_b|https://example.org/rates?set=1&part=a_b>',
    'undated: “A note without authors, journal, or year.”',
    // An address that is not http or https is never a link.
    'scripted: “A bad link.” [Online]. Available: javascript:alert(1)',
    'unclosed: “A missing brace,” 2020.',
    'last: “After the broken entry,” 2023.',
  ]);
});

void test('formats an entry with almost nothing', () => {
  assert.deepEqual(format('@misc{empty,}\n@book{edited, editor={Li, Bo and Ito, K.}, title={Waves}}\n@article{one, author={Bo Li}, pages={e7}}'), [
    'empty: empty.',
    'edited: B. Li and K. Ito, Eds., *Waves*.',
    'one: B. Li, p. e7.',
  ]);
});

void test('numbers citations by first use and marks a missing key', () => {
  const entries = readBib(bib);
  const index = scanPaper('One [@lee2020; @nobody].\n\nTwo [@strand2021; @lee2020].');
  const numbers = numberCitations(index, entries);
  assert.deepEqual(index.citations.map(({ keys }) => formatCitation(keys, { numbers, where: ' in “refs.bib”' })), [
    [{ text: '[1]', key: 'lee2020' }, { text: ', ' }, { text: '[?]', key: 'nobody', problem: 'There is no entry “nobody” in “refs.bib”.' }],
    [{ text: '[2]', key: 'strand2021' }, { text: ', ' }, { text: '[1]', key: 'lee2020' }],
  ]);
  assert.deepEqual(
    citeEntries(numbers, entries).list.map(({ key, number }) => [number, key]),
    [
      [1, 'lee2020'],
      [2, 'strand2021'],
    ],
  );
});

void test('numbers the citations in a footnote at its first call', () => {
  const text = [
    'First[^b] and [@lee2020] and^[inline [@guild]] and[^a].',
    '[^a]: Note [@undated].',
    '[^b]: Note [@ito1999][^c] and [@lee2020].',
    '[^c]: Deep [@last][^b].',
    '[^unused]: Note [@strand2021].',
  ].join('\n\n');
  assert.deepEqual([...numberCitations(scanPaper(text), readBib(bib)).keys()], [
    'ito1999',
    'last',
    'lee2020',
    'guild',
    'undated',
    'strand2021',
  ]);
});

void test('formats the entries again only when their order changes', () => {
  const entries = readBib(bib);
  const list = (text: string) => citeEntries(numberCitations(scanPaper(text), entries), entries).list;
  const first = list('One [@lee2020; @guild].');
  assert.equal(list('One more [@lee2020] and [@guild; @lee2020].'), first);
  const second = list('One [@guild; @lee2020].');
  assert.deepEqual(second.map(({ key }) => key), ['guild', 'lee2020']);
  assert.equal(second[1]!.runs, first[0]!.runs);
});

void test('reads an accent on an accented letter', () => {
  const names = {
    'Nguy{\\~{\\^e}}n': 'Nguyễn',
    'Nguy{\\~\\^{e}}n': 'Nguyễn',
    'Ph{\\d{\\u{a}}}m': 'Phặm',
    'V{\\~{\\uhorn}}': 'Vữ',
    'H{\\h{\\^o}}': 'Hổ',
    'Th{\\h{a}}o': 'Thảo',
    'Garc{\\\'\\i}a': 'García',
  };
  const source = Object.keys(names).map((name, n) => `@misc{k${n}, author={${name}, Bo}}`);
  const read = [...readBib(source.join('\n')).values()].map(({ fields }) => fields.author![0]!.lastName);
  assert.deepEqual(read, Object.values(names));
});

void test('refuses strings that make a very long text of a small file', () => {
  const strings = Array.from({ length: 4 }, (_, n) => `@string{s${n + 1} = ${Array(10).fill(`s${n}`).join(' # ')}}`).join('\n');
  const read = (count: number) => readBib(`@string{s0 = {ten letters}}\n${strings}\n${Array.from({ length: count }, (_, n) => `@misc{k${n}, title = s4}`).join('\n')}`);
  assert.equal(read(1).size, 1);
  assert.throws(() => read(20), /much longer than the file/);
});

void test('formats a hostile entry in under 1 s', () => {
  const start = performance.now();
  formatEntry({ key: 'a', type: 'misc', fields: { pages: `1${'\u00A0'.repeat(200_000)}2` } });
  assert.ok(performance.now() - start < 1000);
});

void test('cites by author and year', () => {
  const entries = readBib(`${bib}
@article{leeB, author={Lee, Ana-Maria and Wu, Bo and Ito, K.}, title={Thin Strings Again}, journal=jws, year=2020}
@book{itoA, author={Ito, Keiko}, title={Waves}, publisher=harbour, year=1999}
@article{itoB, author={Ito, Keiko}, title={A Short Note}, journal=jws, volume=2, pages={7}, year=1999}
@misc{ito, author={Ito, Keiko}, title={Is this new?}}
@misc{itoC, author={Ito, Keiko}, title={An undated note}}
@misc{edited, editor={Ito, Keiko}, title={Edited}, date={1999-02}}`);
  const text = 'One [@strand2021; @lee2020; @nobody], [@itoB; @itoA; @ito], [@guild; @undated; @ito1999; @leeB; @itoC; @edited].';
  const index = scanPaper(text);
  const numbers = numberCitations(index, entries);
  const { labels, list } = citeEntries(numbers, entries, true);
  const parts = index.citations.map(({ keys }) => formatCitation(keys, { numbers, labels, where: '' }));
  assert.deepEqual(parts.map((part) => part.map((each) => each.text).join('')), [
    '(Strand et al., 2021; Lee et al., 2020a; ?)',
    '(Ito, 1999a; Ito, 1999c; Ito, n.d.-b)',
    '(World Guild of Strings and Waves, 2022; “A note without authors, journal, or year,” n.d.; Ito and Smith, 1999; Lee et al., 2020b; Ito, n.d.-a; Ito, 1999b)',
  ]);
  assert.equal(parts[0]!.find(({ key }) => key === 'nobody')!.problem, 'There is no entry “nobody”.');
  assert.deepEqual(list.map(({ number, runs }) => (number === undefined ? show(runs) : number)), [
    'A note without authors, journal, or year (n.d.).',
    'Ito, K. (1999a). A short note. *Journal of Wave Studies*, vol. 2, p. 7.',
    'Ito, K., Ed. (1999b). Edited.',
    'Ito, K. (1999c). *Waves*. Harbour Press.',
    'Ito, K. (n.d.-a). An undated note.',
    'Ito, K. (n.d.-b). Is this new?',
    'Ito, K. and Smith, J., Jr. (1999). *The Theory of Waves*, 2nd ed. Bergen: Harbour Press Ltd.',
    'Lee, A.-M. *et al.* (2020a). Why do thin strings lose energy? in *Proc. IEEE Conf. Waves & Strings*, Oslo, Norway, pp. 5–9.',
    'Lee, A.-M., Wu, B., and Ito, K. (2020b). Thin strings again. *Journal of Wave Studies*.',
    'Strand, É., van der Berg, J. A., and Novák, Ł. (2021). Damping of NASA strings in Cold H₂O: a *very* long study. *Journal of Wave Studies*, vol. 12, no. 3, pp. 101–118, doi: <10.1000/waves_1<2>|https://doi.org/10.1000/waves_1%3C2%3E>.',
    'World Guild of Strings and Waves (2022). Table of string rates. Data set. [Online]. Available: <https://example.org/rates?set=1&part=a_b|https://example.org/rates?set=1&part=a_b>',
  ]);
});
