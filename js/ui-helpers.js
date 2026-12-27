// Pure UI helpers for Phase 1 redesign (no DOM access).

import { countNonEmptyLines } from './upload.js';
import { getSegments } from './parser.js';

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

export function applyAllSafeFixes(fullText, results) {
  let nextText = String(fullText ?? '');
  let count = 0;
  for (const r of results || []) {
    if (!r || !r.suggestion) continue;
    const step = applySuggestionToText(nextText, r.line, r.raw, r.suggestion);
    if (step.ok) {
      nextText = step.nextText;
      count++;
    }
  }
  return { ok: count > 0, count, nextText };
}

export function countSafeFixes(fullText, results) {
  return applyAllSafeFixes(fullText, results).count;
}

export function removeDuplicatesFromText(fullText, results) {
  const text = String(fullText ?? '');
  const dupsByLine = new Map();
  let dupTotal = 0;

  for (const r of results || []) {
    if (!r || !r.duplicateOf) continue;
    dupTotal++;
    if (!dupsByLine.has(r.line)) dupsByLine.set(r.line, []);
    dupsByLine.get(r.line).push(r);
  }
  if (!dupTotal) return { ok: false, count: 0, nextText: text };

  const allByLine = new Map();
  for (const r of results || []) {
    if (!r) continue;
    if (!allByLine.has(r.line)) allByLine.set(r.line, []);
    allByLine.get(r.line).push(r);
  }

  const parts = text.split(/(\r\n|\r|\n)/);
  const out = [];
  let removed = 0;

  for (let i = 0; i < parts.length; i += 2) {
    const lineText = parts[i];
    const lineEnd = parts[i + 1] ?? '';
    const lineNum = i / 2 + 1;
    const lineDups = dupsByLine.get(lineNum);

    if (!lineDups || !lineDups.length) {
      out.push(lineText, lineEnd);
      continue;
    }

    const lineAll = allByLine.get(lineNum) || [];
    if (lineAll.length === lineDups.length) {
      // Every entry on this line is a duplicate — drop the whole line.
      removed += lineDups.length;
      continue;
    }

    // Remove only duplicate tokens on a multi-ID line without damaging other IDs.
    const normalize = (s) => String(s ?? '').trim().toUpperCase().replace(/\.+$/, '');
    const seenKeep = new Map();
    for (const r of lineAll) {
      if (!r.duplicateOf) seenKeep.set(r.value, (seenKeep.get(r.value) || 0) + 1);
    }

    const hasDelim = /[,;\t|]/.test(lineText);
    if (hasDelim) {
      const segments = lineText.split(/([,;\t|]+)/);
      const kept = [];
      const prefixStrip = lineText.match(/^\s*\d{1,4}[.)]\s+/);
      let firstPrefix = prefixStrip ? prefixStrip[0] : '';

      for (let s = 0; s < segments.length; s += 2) {
        const seg = segments[s];
        const cleanSeg = s === 0 && firstPrefix ? seg.slice(firstPrefix.length) : seg;
        const rawTrim = cleanSeg.trim();
        if (!rawTrim) continue;

        const key = normalize(rawTrim);
        const dupIdx = lineDups.findIndex((d) => d.value === key || normalize(d.raw) === key);
        if (dupIdx !== -1 && !seenKeep.get(key)) {
          lineDups.splice(dupIdx, 1);
          removed++;
          continue;
        }
        if (dupIdx !== -1 && seenKeep.get(key) > 0) {
          seenKeep.set(key, seenKeep.get(key) - 1);
        }
        kept.push((s === 0 && firstPrefix ? firstPrefix : '') + rawTrim);
        firstPrefix = '';
      }
      out.push(kept.join(', '), lineEnd);
    } else {
      const tokens = lineText.trim().split(/\s+/);
      const kept = [];
      for (const tok of tokens) {
        const key = normalize(tok);
        const dupIdx = lineDups.findIndex((d) => d.value === key || normalize(d.raw) === key);
        if (dupIdx !== -1 && !seenKeep.get(key)) {
          lineDups.splice(dupIdx, 1);
          removed++;
          continue;
        }
        if (dupIdx !== -1 && seenKeep.get(key) > 0) {
          seenKeep.set(key, seenKeep.get(key) - 1);
        }
        kept.push(tok);
      }
      if (kept.length) out.push(kept.join(' '), lineEnd);
    }
  }

  // Clean dangling trailing line break if the last line was dropped.
  if (out.length >= 2 && out[out.length - 1] !== '' && out[out.length - 2] === '') {
    out.pop();
  }

  return { ok: removed > 0, count: removed, nextText: out.join('') };
}

const STATUS_RANK = { invalid: 0, warning: 1, valid: 2 };

export function sortResults(results, sortKey = 'line', sortDir = 'asc') {
  const dir = sortDir === 'desc' ? -1 : 1;
  const list = [...(results || [])];

  list.sort((a, b) => {
    if (sortKey === 'line') {
      return (a.line - b.line) * dir;
    }
    if (sortKey === 'value') {
      const cmp = String(a.value || '').localeCompare(String(b.value || ''), 'en', { sensitivity: 'base' });
      return cmp !== 0 ? cmp * dir : a.line - b.line;
    }
    if (sortKey === 'status') {
      const cmp = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9);
      return cmp !== 0 ? cmp * dir : a.line - b.line;
    }
    if (sortKey === 'state') {
      const sa = a.kind === 'Company' && a.state && a.state !== 'Not applicable (LLPIN)' ? a.state : '';
      const sb = b.kind === 'Company' && b.state && b.state !== 'Not applicable (LLPIN)' ? b.state : '';
      if (!sa && !sb) return a.line - b.line;
      if (!sa) return 1;
      if (!sb) return -1;
      const cmp = sa.localeCompare(sb, 'en', { sensitivity: 'base' });
      return cmp !== 0 ? cmp * dir : a.line - b.line;
    }
    if (sortKey === 'year') {
      const ya = typeof a.year === 'number' ? a.year : NaN;
      const yb = typeof b.year === 'number' ? b.year : NaN;
      if (Number.isNaN(ya) && Number.isNaN(yb)) return a.line - b.line;
      if (Number.isNaN(ya)) return 1;
      if (Number.isNaN(yb)) return -1;
      return ya !== yb ? (ya - yb) * dir : a.line - b.line;
    }
    return a.line - b.line;
  });

  return list;
}

export function computeInsights(results) {
  const statesMap = new Map();
  const typesMap = new Map();
  const decadesMap = new Map();

  for (const r of results || []) {
    if (!r || r.kind !== 'Company') continue;
    if (r.state && r.state !== 'Not applicable (LLPIN)') {
      statesMap.set(r.state, (statesMap.get(r.state) || 0) + 1);
    }
    if (r.type && r.type !== 'Not applicable (LLPIN)') {
      typesMap.set(r.type, (typesMap.get(r.type) || 0) + 1);
    }
    if (typeof r.year === 'number') {
      const decade = Math.floor(r.year / 10) * 10;
      const label = `${decade}s`;
      decadesMap.set(label, (decadesMap.get(label) || 0) + 1);
    }
  }

  const toSorted = (map) =>
    Array.from(map.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return {
    states: toSorted(statesMap),
    types: toSorted(typesMap),
    decades: toSorted(decadesMap)
  };
}

export function matchesInsightFilter(result, insightFilter) {
  if (!insightFilter) return true;
  if (!result || result.kind !== 'Company') return false;
  if (insightFilter.kind === 'state') return result.state === insightFilter.value;
  if (insightFilter.kind === 'type') return result.type === insightFilter.value;
  if (insightFilter.kind === 'decade') {
    if (typeof result.year !== 'number') return false;
    return `${Math.floor(result.year / 10) * 10}s` === insightFilter.value;
  }
  return true;
}

export function getLinesTextByStatus(results, status) {
  return (results || [])
    .filter((r) => r.status === status)
    .map((r) => r.value)
    .join('\n');
}

export const LARGE_CHECK_LOADER_LIMIT = 250;

export function shouldShowCheckLoader(text) {
  return countNonEmptyLines(String(text ?? '')) >= LARGE_CHECK_LOADER_LIMIT;
}

export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildSegmentSteps(result) {
  return getSegments(result).map((seg) => ({
    label: seg.label,
    pos: seg.pos,
    text: seg.text,
    detail: seg.meaning,
    state: seg.state === 'error' ? 'error' : seg.state === 'warning' || seg.state === 'shifted' ? 'warning' : 'pass'
  }));
}

export function formatResultJson(result) {
  if (!result) return '{}';
  const payload = {
    line: result.line,
    value: result.value,
    kind: result.kind,
    status: result.status,
    listing: result.listing ?? null,
    industry: result.industry ?? null,
    state: result.state ?? null,
    year: result.year ?? null,
    type: result.type ?? null,
    regNo: result.regNo ?? null,
    errors: result.errors || [],
    warnings: result.warnings || []
  };
  if (result.suggestion) payload.suggestion = result.suggestion;
  if (result.duplicateOf) payload.duplicateOf = result.duplicateOf;
  return JSON.stringify(payload, null, 2);
}
