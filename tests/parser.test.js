import test from 'node:test';
import assert from 'node:assert/strict';
import { parseList, getSegments, filterResults } from '../js/parser.js';
import { buildCsv, buildShareUrl, readSharedTextFromHash } from '../js/export.js';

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
test('item 1: cross-field flags highlight decoder segments and never downgrade error to warning', () => {
  const listedOpc = one('L17110MH2020OPC000000');
  assert.equal(listedOpc.flags.listing, 'error');
  assert.equal(listedOpc.flags.type, 'error');
  assert.equal(listedOpc.flags.regNo, 'warning');
  const segs = Object.fromEntries(getSegments(listedOpc).map((s) => [s.key, s.state]));
  assert.equal(segs.listing, 'error');
  assert.equal(segs.type, 'error');
  assert.equal(segs.regNo, 'warning');

  const listedPtc = one('L72200KA2015PTC123456');
  assert.equal(listedPtc.flags.listing, 'warning');
  assert.equal(listedPtc.flags.type, 'warning');

  const earlyOpc = one('U72200KA2013OPC123456');
  assert.equal(earlyOpc.flags.year, 'warning');
  assert.equal(earlyOpc.flags.type, 'warning');

  const newRocOldYear = one('U72200DC2020PTC123456');
  assert.equal(newRocOldYear.flags.state, 'warning');
  assert.equal(newRocOldYear.flags.year, 'warning');
});
test('item 2: splits two hyphenless LLPINs on one line', () => {
  const rows = parseList('AAA1234 AAB1234', 2026);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].value, 'AAA-1234'.replace('-', ''));
  assert.equal(rows[1].value, 'AAB1234');
});
test('item 3: strips trailing periods while keeping raw and skips dot-only entries', () => {
  const rows = parseList('L17110MH1973PLC019786...\n...', 2026);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].value, 'L17110MH1973PLC019786');
  assert.equal(rows[0].raw, 'L17110MH1973PLC019786...');
  assert.equal(rows[0].status, 'valid');
});
test('item 5: exact status and listing search filters strictly', () => {
  const sample = parseList('L17110MH1973PLC019786\nU72200KA2015PTC123456\nL72200KA2015PTC123456\nBAD12345', 2026);
  assert.equal(filterResults(sample, 'all', 'valid').length, 2);
  assert.equal(filterResults(sample, 'all', 'warning').length, 1);
  assert.equal(filterResults(sample, 'all', 'invalid').length, 1);
  assert.equal(filterResults(sample, 'all', 'listed').length, 2);
  assert.equal(filterResults(sample, 'all', 'unlisted').length, 1);
});
test('item 8: LLPIN without hyphen labels digits as expected 5–8', () => {
  const segs = getSegments(one('AAA1234'));
  assert.equal(segs[2].pos, 'expected 5–8');
});
test('share-link building and reading round-trip and reject overly long lists', () => {
  const built = buildShareUrl('AAA-1234\nL17110MH1973PLC019786', 'https://example.com/');
  assert.equal(built.ok, true);
  const hash = built.url.slice(built.url.indexOf('#'));
  assert.equal(readSharedTextFromHash(hash), 'AAA-1234\nL17110MH1973PLC019786');
  assert.equal(buildShareUrl('A'.repeat(9000), 'https://example.com/').ok, false);
});
test('emoji surrogate pair length, illegal char, and position slicing stay intact', () => {
  const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  const trailing = one('U62013MH2023PTC411571🚀');
  assert.equal(trailing.status, 'invalid');
  assert.match(trailing.errors.join(' '), /this has 22\./);
  assert.match(trailing.errors.join(' '), /Illegal characters: 🚀/);
  assert.ok(!loneSurrogate.test(trailing.errors.join(' ')));

  const leading = one('🚀17110MH1973PLC019786');
  assert.equal(leading.status, 'invalid');
  assert.match(leading.errors.join(' '), /Illegal characters: 🚀/);
  assert.match(leading.errors.join(' '), /found "🚀"/);
  assert.ok(!loneSurrogate.test(leading.errors.join(' ')));
  const segs = getSegments(leading);
  assert.equal(segs[0].text, '🚀');
});
test('updated ROC warning message avoids implying live verification', () => {
  for (const code of ['DC', 'UW', 'MR', 'ME', 'WR', 'OD', 'TS']) {
    const r = one(`U72200${code}2026PTC123456`);
    assert.equal(r.status, 'warning');
    const warnText = r.warnings.join(' ');
    assert.match(warnText, new RegExp(`State code "${code}" is a newer or alternate ROC code`));
    assert.match(warnText, /official MCA notices/);
    assert.doesNotMatch(warnText, /not verified/i);
  }
});
test('LLPIN near-misses give targeted diagnostics while Devanagari stays invalid', () => {
  const typo = one('AAA-12O4');
  assert.equal(typo.kind, 'LLP');
  assert.equal(typo.status, 'invalid');
  assert.match(typo.errors[0], /Did you mean AAA-1204\?/);
  assert.equal(getSegments(typo)[2].state, 'error');

  const fiveDigits = one('AAA-12345');
  assert.equal(fiveDigits.kind, 'LLP');
  assert.equal(fiveDigits.status, 'invalid');
  assert.match(fiveDigits.errors[0], /found 5 \("12345"\)/);
  assert.equal(getSegments(fiveDigits)[2].state, 'error');

  const twoLetters = one('AA-1234');
  assert.equal(twoLetters.kind, 'LLP');
  assert.equal(twoLetters.status, 'invalid');
  assert.match(twoLetters.errors[0], /found 2 \("AA"\)/);
  assert.equal(getSegments(twoLetters)[0].state, 'error');

  const devanagari = one('AAA-१२३४');
  assert.equal(devanagari.status, 'invalid');
  assert.equal(devanagari.kind, 'Unknown');
});
test('LLPIN all-zeros emits warning while AAA-0001 stays valid', () => {
  const zeros = one('AAA-0000');
  assert.equal(zeros.kind, 'LLP');
  assert.equal(zeros.status, 'warning');
  assert.match(zeros.warnings[0], /all zeros/i);
  assert.equal(getSegments(zeros)[2].state, 'warning');
  assert.match(buildCsv([zeros]), /warning.*all zeros/i);

  const oneLlpin = one('AAA-0001');
  assert.equal(oneLlpin.status, 'valid');
  assert.equal(oneLlpin.warnings.length, 0);
});
test('formula-like noise stays Unknown and CSV-escaped', () => {
  for (const input of ['=HYPERLINK("https://example.com","click")', "+cmd|' /C calc'!A0", '-2+3']) {
    const r = one(input);
    assert.equal(r.kind, 'Unknown', input);
    assert.equal(r.status, 'invalid', input);
    const csv = buildCsv([r]);
    assert.match(csv, /'[=+\-]/);
  }
});
test('hyphenated non-LLPIN words stay Unknown and invalid', () => {
  const nonLlp = [
    'CO-OP', 'E-MAIL', 'SR-NO', 'CIN-ID', 'NON-IT', 'NO-DATA',
    'ABC-DEFG', 'HTTP-200', 'PAGE-1', 'A-1', 'V-2', 'Q-1',
    'FY-26', 'ISO-900', 'COVID-19', 'G-2026'
  ];
  for (const word of nonLlp) {
    const r = one(word);
    assert.equal(r.kind, 'Unknown', word);
    assert.equal(r.status, 'invalid', word);
  }
});
test('strict LLPIN near-misses classify as LLP invalid with compound errors', () => {
  const nearMisses = [
    'AAA-12O4', 'AAA-123O', 'AAA-12I4', 'AAA-12L4',
    'AAA-12345', 'AAA-123456', 'AAA-1234O', 'AA-1234', 'AAAA-1234',
    'AA-12345', 'AA-12O4'
  ];
  for (const code of nearMisses) {
    const r = one(code);
    assert.equal(r.kind, 'LLP', code);
    assert.equal(r.status, 'invalid', code);
    const segs = getSegments(r);
    assert.ok(segs.every((s) => !String(s.text).includes('undefined')), code);
  }

  const aaFive = one('AA-12345');
  assert.equal(aaFive.errors.length, 2, 'AA-12345 must report both errors');
  assert.match(aaFive.errors[0], /3 letters before the hyphen/);
  assert.match(aaFive.errors[1], /4 digits after the hyphen/);

  const aaLookalike = one('AA-12O4');
  assert.equal(aaLookalike.errors.length, 2, 'AA-12O4 must report both errors');
  assert.match(aaLookalike.errors[0], /3 letters before the hyphen/);
  assert.match(aaLookalike.errors[1], /Did you mean AA-1204\?/);

  const missingHyphenZeros = one('AAA0000');
  assert.equal(missingHyphenZeros.kind, 'LLP');
  assert.equal(missingHyphenZeros.status, 'invalid');
  assert.match(missingHyphenZeros.errors.join(' '), /Did you mean AAA-0000\?/);
  assert.match(missingHyphenZeros.warnings.join(' '), /LLPIN number is all zeros\./);
});

test('CIN-like classification rejects HTML/formulas while keeping short or hyphenated CINs as Company', () => {
  const html = one('<script>alert(1)</script>');
  assert.equal(html.kind, 'Unknown');
  assert.equal(html.status, 'invalid');
  assert.match(html.errors[0], /^Not recognised:/);

  const formula = one('=HYPERLINK("https://example.com",1)');
  assert.equal(formula.kind, 'Unknown');
  assert.equal(formula.status, 'invalid');
  assert.match(formula.errors[0], /^Not recognised:/);

  const shortCin = one('L17110MH1973PLC01978');
  assert.equal(shortCin.kind, 'Company');
  assert.equal(shortCin.status, 'invalid');
  assert.match(shortCin.errors.join(' '), /21 characters/);

  const hyphenCin = one('L17110-MH1973PLC019786');
  assert.equal(hyphenCin.kind, 'Company');
  assert.equal(hyphenCin.status, 'invalid');
  assert.match(hyphenCin.errors.join(' '), /21 characters|Illegal characters/);
});
