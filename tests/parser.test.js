import test from 'node:test';
import assert from 'node:assert/strict';
import { parseList, getSegments } from '../js/parser.js';
import { buildCsv } from '../js/export.js';

const one = (text) => parseList(text, 2026)[0];

const cases = [
  ['L17110MH1973PLC019786', 'valid'],
  ['  u72200ka2015ptc123456  ', 'valid'],
  ['1. L17110MH1973PLC019786,', 'valid'],
  ['AAA-1234', 'valid'],
  ['AAA1234', 'invalid', /Did you mean AAA-1234/],
  ['L17110MH1973PLC01978', 'invalid', /this has 20/],
  ['U72200ZZ2015PTC123456', 'invalid', /unknown code "ZZ"/],
  ['U72200KA2027PTC123456', 'invalid', /future/],
  ['U72200KA1849PTC123456', 'invalid', /too early/],
  ['U72200KA20X5PTC123456', 'invalid', /year/],
  ['U72200KA2O15PTC123456', 'invalid', /Did you mean "2015"/],
  ['U72200KA2015ABC123456', 'invalid', /company type/],
  ['L72200KA2015OPC123456', 'invalid', /cannot be listed/],
  ['L72200KA2015PTC123456', 'warning'],
  ['U72200DC2026PTC123456', 'warning'],
  ['<script>alert(1)</script>', 'invalid']
];

for (const [input, status, message] of cases) {
  test(input, () => {
    const r = one(input);
    assert.equal(r.status, status, r.errors.join(' '));
    if (message) assert.match(r.errors.join(' '), message);
  });
}

test('reports several errors at once', () => {
  assert.equal(one('X1711AMH1973PLC019786').errors.length, 2);
});
test('decodes fields', () => {
  const r = one('L17110MH1973PLC019786');
  assert.deepEqual([r.listing, r.state, r.year], ['Listed', 'Maharashtra', 1973]);
});
test('blank input, duplicates, two on one line', () => {
  assert.equal(parseList('\n \r\n\t', 2026).length, 0);
  assert.equal(parseList('AAA-1234\r\naaa-1234', 2026)[1].duplicateOf, 1);
  assert.equal(parseList('AAA-1234 AAB-1234', 2026).length, 2);
});
test('5,000 lines', () => {
  assert.equal(parseList('AAA-1234\n'.repeat(5000), 2026).length, 5000);
});
test('getSegments decodes CIN and marks errors', () => {
  const segs = getSegments(one('X1711AMH1973PLC019786'));
  assert.equal(segs.length, 6);
  assert.equal(segs[0].state, 'error');
  assert.equal(segs[1].state, 'error');
  assert.equal(segs[2].state, 'ok');
});
test('buildCsv escapes spreadsheet formula prefixes', () => {
  const csv = buildCsv(parseList('=1+1', 2026));
  assert.match(csv, /'=1\+1/);
});
test('text with no digits is Not recognised', () => {
  const r = one('THISISJUSTPLAINWORDSWITHNODIGITS');
  assert.equal(r.kind, 'Unknown');
  assert.equal(r.status, 'invalid');
  assert.match(r.errors[0], /Not recognised/);
});
test('splits line when one word is complete and all have 7+ chars and a digit', () => {
  const rows = parseList('L17110MH1973PLC019786 BAD12345', 2026);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'valid');
  assert.equal(rows[1].status, 'invalid');
});
test('keeps broken single CIN with space unsplit', () => {
  const rows = parseList('L17110MH1973 PLC019786', 2026);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'invalid');
  assert.match(rows[0].errors.join(' '), /22|space/i);
});
