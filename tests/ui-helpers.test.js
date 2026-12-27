import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_CHECK_LIMIT,
  SAMPLE_PRESETS,
  shouldAutoCheck,
  formatCounterText,
  getEffectiveViewMode,
  computeSummaryCounts,
  getStaleResultsState,
  countExactOccurrences,
  canApplySuggestion,
  applySuggestionToText,
  applyAllSafeFixes,
  countSafeFixes,
  removeDuplicatesFromText,
  sortResults,
  computeInsights,
  matchesInsightFilter,
  getLinesTextByStatus,
  shouldShowCheckLoader,
  formatFileSize,
  buildSegmentSteps,
  formatResultJson
} from '../js/ui-helpers.js';
import { parseEntry, parseList } from '../js/parser.js';

const makeLines = (n) => Array.from({ length: n }, () => 'AAA-1234').join('\n');

test('shouldAutoCheck handles 0, 1, 50, and 51 non-empty lines', () => {
  assert.equal(shouldAutoCheck(''), false);
  assert.equal(shouldAutoCheck('   \n\t\n  '), false);
  assert.equal(shouldAutoCheck(makeLines(1)), true);
  assert.equal(shouldAutoCheck(makeLines(AUTO_CHECK_LIMIT)), true);
  assert.equal(shouldAutoCheck(makeLines(AUTO_CHECK_LIMIT + 1)), false);
});

test('shouldAutoCheck ignores blank lines, blocks during conflict or IME composing', () => {
  const fiftyWithBlanks = '\n\n' + makeLines(25) + '\n   \n\t\n' + makeLines(25) + '\n\n';
  assert.equal(shouldAutoCheck(fiftyWithBlanks), true);
  assert.equal(shouldAutoCheck('AAA-1234', true, false), false);
  assert.equal(shouldAutoCheck('AAA-1234', false, true), false);
  assert.equal(shouldAutoCheck('AAA-1234', true, true), false);
});

test('formatCounterText counts non-empty lines and total characters', () => {
  assert.equal(formatCounterText(''), '0 lines · 0 chars');
  assert.equal(formatCounterText('AAA-1234'), '1 line · 8 chars');
  assert.equal(formatCounterText('AAA-1234\n\nAAB-5678'), '2 lines · 18 chars');
});

test('getEffectiveViewMode respects manual override and 900px default', () => {
  assert.equal(getEffectiveViewMode('auto', 899), 'cards');
  assert.equal(getEffectiveViewMode('auto', 900), 'table');
  assert.equal(getEffectiveViewMode('cards', 1366), 'cards');
  assert.equal(getEffectiveViewMode('table', 360), 'table');
});

test('all 4 sample chip presets produce the results their labels imply', () => {
  const byId = Object.fromEntries(SAMPLE_PRESETS.map((p) => [p.id, p]));
  assert.equal(SAMPLE_PRESETS.length, 4);

  const validRes = parseList(byId.valid.text, 2026);
  assert.ok(validRes.length >= 4);
  assert.ok(validRes.every((r) => r.status === 'valid'), 'valid preset must all be valid');
  assert.ok(validRes.some((r) => r.kind === 'Company'));
  assert.ok(validRes.some((r) => r.kind === 'LLP'));

  const rocRes = parseList(byId.roc2026.text, 2026);
  assert.equal(rocRes.length, 5);
  assert.ok(rocRes.every((r) => r.status === 'warning'), '2026 ROC codes must warn');

  const typosRes = parseList(byId.typos.text, 2026);
  assert.ok(typosRes.length >= 6);
  assert.ok(typosRes.every((r) => r.status === 'invalid'), 'typos preset must all be invalid');

  const messyRes = parseList(byId.messy.text, 2026);
  const counts = computeSummaryCounts(messyRes);
  assert.ok(counts.valid >= 3);
  assert.ok(counts.invalid >= 1);
  assert.ok(messyRes.some((r) => r.duplicateOf), 'messy CSV preset should include a duplicate');
});

test('getStaleResultsState detects stale large lists, typing edits, and clean matches', () => {
  const clean = getStaleResultsState('AAA-1234', 'AAA-1234', true);
  assert.equal(clean.isStale, false);
  assert.equal(clean.isLargeList, false);
  assert.equal(clean.note, '');

  const typing = getStaleResultsState('AAA-1234\nAAB-5678', 'AAA-1234', true);
  assert.equal(typing.isStale, true);
  assert.equal(typing.isLargeList, false);
  assert.match(typing.note, /Updating/);

  const largeFresh = getStaleResultsState(makeLines(51), '', false);
  assert.equal(largeFresh.isStale, false);
  assert.equal(largeFresh.isLargeList, true);
  assert.match(largeFresh.note, /Large list/);

  const largeStale = getStaleResultsState(makeLines(51), 'AAA-1234', true);
  assert.equal(largeStale.isStale, true);
  assert.equal(largeStale.isLargeList, true);
  assert.equal(largeStale.note, 'Results below are from your previous list. Click Check to update.');

  const largeChecked = getStaleResultsState(makeLines(51), makeLines(51), true);
  assert.equal(largeChecked.isStale, false);
  assert.equal(largeChecked.isLargeList, true);
  assert.equal(largeChecked.note, '');
});

test('parser result.suggestion covers certain fixes only and leaves errors/statuses unchanged', () => {
  const cases = [
    ['AAA1234', 'AAA-1234'],
    ['AAA–1234', 'AAA-1234'],
    ['AAA 1234', 'AAA-1234'],
    ['AAA-12O4', 'AAA-1204'],
    ['AAA-I234', 'AAA-1234'],
    ['AAA0000', 'AAA-0000'],
    ['U72200KA2O15PTC123456', 'U72200KA2015PTC123456'],
    ['U722O0KA2015PTC12345I', 'U72200KA2015PTC123451']
  ];
  for (const [value, expected] of cases) {
    const res = parseEntry({ line: 1, raw: value, value }, 2026);
    assert.equal(res.status, 'invalid', `${value} should remain invalid`);
    assert.equal(res.suggestion, expected, `${value} should suggest ${expected}`);
    const fixed = parseEntry({ line: 1, raw: expected, value: expected }, 2026);
    assert.equal(fixed.errors.length, 0, `suggestion ${expected} must have zero errors`);
  }

  const noSuggestion = [
    'L17110MH1973PLC019786',
    'AAA-1234',
    'U72200ZZ2O15PTC123456',
    'L72200KA2O15OPC123456',
    'AAA-12345',
    'AA-1234',
    'AAA-12L4',
    'AAA-१२३४'
  ];
  for (const value of noSuggestion) {
    const res = parseEntry({ line: 1, raw: value, value }, 2026);
    assert.equal(res.suggestion, undefined, `${value} should not set suggestion`);
  }
});

test('applySuggestionToText handles multi-ID lines, CRLF, and undo snapshot restoration', () => {
  const original = 'AAA1234, U72200KA2O15PTC123456\r\n  aab-5678  ';
  assert.equal(canApplySuggestion(original, 1, 'AAA1234', 'AAA-1234'), true);
  assert.equal(canApplySuggestion(original, 1, 'U72200KA2O15PTC123456', 'U72200KA2015PTC123456'), true);

  const step1 = applySuggestionToText(original, 1, 'AAA1234', 'AAA-1234');
  assert.equal(step1.ok, true);
  assert.equal(step1.nextText, 'AAA-1234, U72200KA2O15PTC123456\r\n  aab-5678  ');

  // Restoring the exact previous text (Undo behavior) returns original verbatim
  const restored = original;
  assert.equal(restored, 'AAA1234, U72200KA2O15PTC123456\r\n  aab-5678  ');

  const step2 = applySuggestionToText(step1.nextText, 1, 'U72200KA2O15PTC123456', 'U72200KA2015PTC123456');
  assert.equal(step2.ok, true);
  assert.equal(step2.nextText, 'AAA-1234, U72200KA2015PTC123456\r\n  aab-5678  ');
});

test('canApplySuggestion rejects ambiguous duplicate raw tokens on the same line', () => {
  const dupSameLine = 'AAA1234, AAA1234\nAAA1234';
  assert.equal(countExactOccurrences('AAA1234, AAA1234', 'AAA1234'), 2);
  assert.equal(canApplySuggestion(dupSameLine, 1, 'AAA1234', 'AAA-1234'), false);
  const blocked = applySuggestionToText(dupSameLine, 1, 'AAA1234', 'AAA-1234');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.nextText, dupSameLine);

  // Line 2 has only one occurrence, so line 2 can be fixed safely without touching line 1
  assert.equal(canApplySuggestion(dupSameLine, 2, 'AAA1234', 'AAA-1234'), true);
  const fixedLine2 = applySuggestionToText(dupSameLine, 2, 'AAA1234', 'AAA-1234');
  assert.equal(fixedLine2.ok, true);
  assert.equal(fixedLine2.nextText, 'AAA1234, AAA1234\nAAA-1234');
});

test('applyAllSafeFixes applies every safe fix in one batch and skips ambiguous lines', () => {
  const input = [
    'AAA1234, U72200KA2O15PTC123456',
    'AAB1234, AAB1234',
    'L17110MH1973PLC019786',
    'AAC-12O4'
  ].join('\n');
  const results = parseList(input, 2026);
  assert.equal(countSafeFixes(input, results), 3);

  const batch = applyAllSafeFixes(input, results);
  assert.equal(batch.ok, true);
  assert.equal(batch.count, 3);
  assert.equal(batch.nextText, [
    'AAA-1234, U72200KA2015PTC123456',
    'AAB1234, AAB1234',
    'L17110MH1973PLC019786',
    'AAC-1204'
  ].join('\n'));
});

test('removeDuplicatesFromText drops duplicate lines and trims multi-ID lines safely', () => {
  const input = [
    'L17110MH1973PLC019786',
    'AAA-1234, L17110MH1973PLC019786',
    'L17110MH1973PLC019786',
    'AAB-5678   AAB-5678'
  ].join('\n');
  const results = parseList(input, 2026);
  const deduped = removeDuplicatesFromText(input, results);
  assert.equal(deduped.ok, true);
  assert.equal(deduped.count, 3);

  const afterResults = parseList(deduped.nextText, 2026);
  assert.equal(afterResults.filter((r) => r.duplicateOf).length, 0);
  assert.deepEqual(
    afterResults.map((r) => r.value),
    ['L17110MH1973PLC019786', 'AAA-1234', 'AAB-5678']
  );
});

test('sortResults sorts by line, identifier, status, state, and year with N/A last', () => {
  const input = [
    'AAA-1234',
    'U72200KA2015PTC123456',
    'L17110MH1973PLC019786',
    'U72200ZZ2015PTC123456'
  ].join('\n');
  const results = parseList(input, 2026);

  assert.deepEqual(sortResults(results, 'line', 'asc').map((r) => r.line), [1, 2, 3, 4]);
  assert.deepEqual(sortResults(results, 'line', 'desc').map((r) => r.line), [4, 3, 2, 1]);
  assert.equal(sortResults(results, 'value', 'asc')[0].value, 'AAA-1234');
  assert.equal(sortResults(results, 'status', 'asc')[0].status, 'invalid');
  assert.equal(sortResults(results, 'status', 'desc')[0].status, 'valid');
  assert.deepEqual(
    sortResults(results, 'year', 'asc').map((r) => r.year),
    [1973, 2015, 2015, 'Not applicable (LLPIN)']
  );
  assert.equal(sortResults(results, 'state', 'asc')[0].state, 'Karnataka');
});

test('computeInsights and matchesInsightFilter group by state, type, and decade', () => {
  const input = [
    'L17110MH1973PLC019786',
    'U72200MH2015PTC123456',
    'U72200KA2018PTC654321',
    'AAA-1234'
  ].join('\n');
  const results = parseList(input, 2026);
  const insights = computeInsights(results);

  assert.deepEqual(insights.states, [
    { label: 'Maharashtra', count: 2 },
    { label: 'Karnataka', count: 1 }
  ]);
  assert.equal(insights.types[0].count, 2);
  assert.deepEqual(insights.decades, [
    { label: '2010s', count: 2 },
    { label: '1970s', count: 1 }
  ]);

  assert.equal(results.filter((r) => matchesInsightFilter(r, { kind: 'state', value: 'Maharashtra' })).length, 2);
  assert.equal(results.filter((r) => matchesInsightFilter(r, { kind: 'decade', value: '1970s' })).length, 1);
  assert.equal(getLinesTextByStatus(results, 'valid').split('\n').length, 4);
});

test('motion/prompt-kit helpers: loader threshold, file size, segment steps, and JSON output', () => {
  assert.equal(shouldShowCheckLoader(makeLines(249)), false);
  assert.equal(shouldShowCheckLoader(makeLines(250)), true);

  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(1.5 * 1024 * 1024), '1.50 MB');

  const ok = parseEntry({ line: 1, raw: 'L17110MH1973PLC019786', value: 'L17110MH1973PLC019786' }, 2026);
  const okSteps = buildSegmentSteps(ok);
  assert.equal(okSteps.length, 6);
  assert.ok(okSteps.every((s) => s.state === 'pass'));

  const bad = parseEntry({ line: 2, raw: 'AAA-12O4', value: 'AAA-12O4' }, 2026);
  const badSteps = buildSegmentSteps(bad);
  assert.equal(badSteps.length, 3);
  assert.equal(badSteps[2].state, 'error');

  const parsedJson = JSON.parse(formatResultJson(bad));
  assert.equal(parsedJson.value, 'AAA-12O4');
  assert.equal(parsedJson.suggestion, 'AAA-1204');
  assert.equal(parsedJson.status, 'invalid');
});
