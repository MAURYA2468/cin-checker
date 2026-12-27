import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_CHECK_LIMIT,
  SAMPLE_PRESETS,
  shouldAutoCheck,
  formatCounterText,
  getEffectiveViewMode,
  computeSummaryCounts,
  getStaleResultsState
} from '../js/ui-helpers.js';
import { parseList } from '../js/parser.js';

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
