// Pure UI helpers for Phase 1 redesign (no DOM access).

import { countNonEmptyLines } from './upload.js';

export const AUTO_CHECK_LIMIT = 50;
export const AUTO_CHECK_DELAY_TYPING = 700;
export const AUTO_CHECK_DELAY_INSTANT = 150;

export const SAMPLE_PRESETS = [
  {
    id: 'valid',
    label: 'Valid CIN + LLPIN',
    text: [
      'L17110MH1973PLC019786',
      'U72200KA2015PTC123456',
      'L28920MH1945PLC004520',
      'AAA-1234',
      'AAB-5678'
    ].join('\n')
  },
  {
    id: 'roc2026',
    label: '2026 ROC codes',
    text: [
      'U72200DC2026PTC123456',
      'U72200UW2026PTC123456',
      'U72200MR2026PTC123456',
      'U72200ME2026PTC123456',
      'U72200WR2026PTC123456'
    ].join('\n')
  },
  {
    id: 'typos',
    label: 'Typos & near-misses',
    text: [
      'AAA1234',
      'AAA-12O4',
      'AAA-12345',
      'AA-1234',
      'U72200KA2O15PTC123456',
      'L17110MH1973PLC01978',
      'X1711AMH1973PLC019786',
      'L72200KA2015OPC123456'
    ].join('\n')
  },
  {
    id: 'messy',
    label: 'Messy CSV paste',
    text: [
      '1.   l17110mh1973plc019786,',
      '2) U72200KA2015PTC123456;   ',
      '  aaa-1234   aab-5678',
      'U72200ZZ2015PTC123456,',
      'L17110MH1973PLC019786'
    ].join('\n')
  }
];

export function shouldAutoCheck(text, hasPendingConflict = false, isComposing = false) {
  if (hasPendingConflict || isComposing) return false;
  const count = countNonEmptyLines(String(text ?? ''));
  return count >= 1 && count <= AUTO_CHECK_LIMIT;
}

export function formatCounterText(text) {
  const str = String(text ?? '');
  const lines = countNonEmptyLines(str);
  const chars = str.length;
  return `${lines.toLocaleString('en-IN')} line${lines === 1 ? '' : 's'} · ${chars.toLocaleString('en-IN')} char${chars === 1 ? '' : 's'}`;
}

export function getPresetById(id) {
  return SAMPLE_PRESETS.find((p) => p.id === id) || null;
}

export function getEffectiveViewMode(manualMode, viewportWidth) {
  if (manualMode === 'table' || manualMode === 'cards') return manualMode;
  return viewportWidth >= 900 ? 'table' : 'cards';
}

export function computeSummaryCounts(results) {
  const total = results.length;
  const valid = results.filter((r) => r.status === 'valid').length;
  const warning = results.filter((r) => r.status === 'warning').length;
  const invalid = results.filter((r) => r.status === 'invalid').length;
  return { total, valid, warning, invalid };
}

export function getStaleResultsState(currentText, lastCheckedText, hasResults) {
  const cur = String(currentText ?? '');
  const last = String(lastCheckedText ?? '');
  const isLargeList = countNonEmptyLines(cur) > AUTO_CHECK_LIMIT;
  const isStale = Boolean(hasResults) && cur !== last;

  let note = '';
  if (isStale && isLargeList) {
    note = 'Results below are from your previous list. Click Check to update.';
  } else if (isLargeList && (!hasResults || cur !== last)) {
    note = 'Large list — click Check';
  } else if (isStale) {
    note = 'Updating results…';
  }

  return { isStale, isLargeList, note };
}

export function countExactOccurrences(text, token) {
  const haystack = String(text ?? '');
  const needle = String(token ?? '');
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count++;
    pos += needle.length;
  }
  return count;
}

export function canApplySuggestion(fullText, lineNumber, rawToken, suggestion) {
  if (!rawToken || !suggestion || !Number.isInteger(lineNumber) || lineNumber < 1) return false;
  const lines = String(fullText ?? '').split(/\r\n|\r|\n/);
  const line = lines[lineNumber - 1];
  if (line === undefined) return false;
  return countExactOccurrences(line, rawToken) === 1;
}

export function applySuggestionToText(fullText, lineNumber, rawToken, suggestion) {
  const text = String(fullText ?? '');
  if (!canApplySuggestion(text, lineNumber, rawToken, suggestion)) {
    return { ok: false, nextText: text };
  }
  const parts = text.split(/(\r\n|\r|\n)/);
  const idx = (lineNumber - 1) * 2;
  const line = parts[idx];
  const at = line.indexOf(rawToken);
  if (at === -1) return { ok: false, nextText: text };
  parts[idx] = line.slice(0, at) + suggestion + line.slice(at + rawToken.length);
  return { ok: true, nextText: parts.join('') };
}
