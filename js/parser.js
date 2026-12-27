import { STATES, UNCONFIRMED_STATES, TYPES } from './rules.js';

const CIN_SHAPE = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
const LLPIN_SHAPE = /^[A-Z]{3}-\d{4}$/;
const LLPIN_SPLIT_SHAPE = /^[A-Z]{3}-?\d{4}$/;
const looksComplete = (s) => CIN_SHAPE.test(s) || LLPIN_SPLIT_SHAPE.test(s);

// Turn pasted text into [{ line, raw, value }].
export function splitInput(text) {
  const entries = [];
  text.split(/\r\n|\r|\n/).forEach((row, i) => {
    const clean = row.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/^\s*\d{1,4}[.)]\s+/, '');
    for (const piece of clean.split(/[,;\t|]+/)) {
      const raw = piece.trim();
      if (!raw) continue;
      const words = raw.toUpperCase().split(/\s+/);
      const shouldSplit = words.length > 1
        && words.some(looksComplete)
        && words.every((w) => w.length >= 7 && /\d/.test(w));
      const rawValues = shouldSplit ? words : [raw.toUpperCase()];
      for (const candidate of rawValues) {
        const value = candidate.replace(/\.+$/, '');
        if (!value) continue;
        entries.push({ line: i + 1, raw, value });
      }
    }
  });
  return entries;
}

// Check one segment; positions are 1-based.
function segment(errors, value, from, to, pattern, name, expected) {
  const part = value.slice(from - 1, to);
  if (pattern.test(part)) return true;
  const where = from === to ? `Position ${from}` : `Positions ${from}-${to}`;
  const fixed = part.replace(/O/g, '0').replace(/I/g, '1');
  const hint = fixed !== part && pattern.test(fixed) ? ` Did you mean "${fixed}"?` : '';
  errors.push(`${where} (${name}): expected ${expected}, found "${part}".${hint}`);
  return false;
}

function checkCin(r, currentYear) {
  const v = r.value;
  const flag = (keys, level) => {
    for (const key of keys) {
      if (r.flags[key] !== 'error') r.flags[key] = level;
    }
  };
  const wrongLength = v.length !== 21;
  if (wrongLength) r.errors.push(`A CIN has 21 characters; this has ${v.length}.`);
  const bad = v.match(/[^A-Z0-9]/g);
  if (bad) r.errors.push(`Illegal characters: ${[...new Set(bad)].map((c) => (c === ' ' ? 'space' : c)).join(' ')}`);

  if (segment(r.errors, v, 1, 1, /^[LU]$/, 'listing status', 'L or U')) {
    r.listing = v[0] === 'L' ? 'Listed' : 'Unlisted';
  }
  if (segment(r.errors, v, 2, 6, /^\d{5}$/, 'industry code', '5 digits')) r.industry = v.slice(1, 6);
  const code = v.slice(6, 8);
  if (STATES[code]) r.state = STATES[code];
  else if (UNCONFIRMED_STATES[code]) {
    r.state = UNCONFIRMED_STATES[code];
    r.warnings.push(`State code "${code}" is a newer or alternate code that this tool has not verified.`);
  } else r.errors.push(`Positions 7-8 (state): unknown code "${code}".`);

  if (wrongLength) {
    r.errors.push('Positions after 8 were not checked: characters may have shifted.');
    return;
  }
  if (segment(r.errors, v, 9, 12, /^\d{4}$/, 'year', '4 digits')) {
    const year = Number(v.slice(8, 12));
    if (year < 1850) r.errors.push(`Positions 9-12 (year): ${year} is too early.`);
    else if (year > currentYear) r.errors.push(`Positions 9-12 (year): ${year} is in the future.`);
    else r.year = year;
  }
  const type = v.slice(12, 15);
  if (TYPES[type]) r.type = TYPES[type];
  else r.errors.push(`Positions 13-15 (company type): unknown code "${type}".`);
  if (segment(r.errors, v, 16, 21, /^\d{6}$/, 'registration number', '6 digits')) r.regNo = v.slice(15);

  if (v[0] === 'L' && type === 'OPC') {
    r.errors.push('A one person company cannot be listed.');
    flag(['listing', 'type'], 'error');
  }
  if (v[0] === 'L' && type === 'PTC') {
    r.warnings.push('Marked listed, but the type is private limited. Please verify.');
    flag(['listing', 'type'], 'warning');
  }
  if (type === 'OPC' && r.year < 2014) {
    r.warnings.push('One person companies did not exist before 2014.');
    flag(['year', 'type'], 'warning');
  }
  if (r.regNo === '000000') {
    r.warnings.push('Registration number is all zeros.');
    flag(['regNo'], 'warning');
  }
  if (['DC', 'MR', 'ME', 'UW', 'WR'].includes(code) && r.year < 2026) {
    r.warnings.push('This ROC code is new in 2026 but the year is older.');
    flag(['state', 'year'], 'warning');
  }
}

export function parseEntry(entry, currentYear = new Date().getFullYear()) {
  const { value } = entry;
  const r = { ...entry, kind: 'Unknown', errors: [], warnings: [], flags: {} };
  const llpin = value.match(/^([A-Z]{3})[\s\-\u2010-\u2015]*(\d{4})$/);
  if (llpin) {
    r.kind = 'LLP';
    const normal = `${llpin[1]}-${llpin[2]}`;
    if (value !== normal) r.errors.push(`Write an LLPIN with one hyphen. Did you mean ${normal}?`);
    for (const field of ['listing', 'state', 'year', 'industry', 'regNo']) r[field] = 'Not applicable (LLPIN)';
    r.type = 'Limited liability partnership';
  } else if (/\d/.test(value) && (value.length >= 15 || /^[LU]\d/.test(value))) {
    r.kind = 'Company';
    checkCin(r, currentYear);
  } else {
    r.errors.push('Not recognised: a CIN has 21 characters and an LLPIN looks like AAA-1234.');
  }
  r.status = r.errors.length ? 'invalid' : r.warnings.length ? 'warning' : 'valid';
  return r;
}

export function getSegments(result) {
  const v = result.value || '';
  if (result.kind === 'LLP') {
    const ok = result.errors.length === 0;
    const hasHyphen = v.includes('-');
    return [
      { key: 'prefix', label: 'Letters', pos: '1–3', text: v.slice(0, 3), meaning: '3 letters', state: /^[A-Z]{3}$/.test(v.slice(0, 3)) ? 'ok' : 'error' },
      { key: 'sep', label: 'Hyphen', pos: '4', text: hasHyphen ? '-' : 'missing', meaning: 'Separator', state: ok ? 'ok' : 'error' },
      { key: 'digits', label: 'Number', pos: hasHyphen ? '5–8' : 'expected 5–8', text: v.replace(/[^0-9]/g, '') || v.slice(-4), meaning: '4 digits', state: /^\d{4}$/.test(v.slice(-4)) && ok ? 'ok' : (v.match(/\d{4}$/) ? 'ok' : 'error') }
    ];
  }
  if (result.kind !== 'Company') return [];
  const wrongLength = v.length !== 21;
  const flags = result.flags || {};
  const defs = [
    { key: 'listing', label: 'Listing', pos: '1', from: 0, to: 1, meaning: result.listing || 'Invalid' },
    { key: 'industry', label: 'NIC Code', pos: '2–6', from: 1, to: 6, meaning: result.industry ? 'Industry code' : 'Invalid' },
    { key: 'state', label: 'State / ROC', pos: '7–8', from: 6, to: 8, meaning: result.state || 'Unknown code' },
    { key: 'year', label: 'Year', pos: '9–12', from: 8, to: 12, meaning: result.year ? 'Incorporation year' : 'Invalid' },
    { key: 'type', label: 'Type', pos: '13–15', from: 12, to: 15, meaning: result.type || 'Unknown code' },
    { key: 'regNo', label: 'Reg. No.', pos: '16–21', from: 15, to: 21, meaning: result.regNo ? 'ROC serial' : 'Invalid' }
  ];
  return defs.map((d) => {
    const text = v.slice(d.from, d.to);
    const shifted = wrongLength && d.from >= 8;
    let state = 'ok';
    if (shifted) state = 'shifted';
    else if (d.key === 'listing' && !result.listing) state = 'error';
    else if (d.key === 'industry' && !result.industry) state = 'error';
    else if (d.key === 'state') {
      if (!result.state) state = 'error';
      else if (UNCONFIRMED_STATES[text]) state = 'warning';
    } else if (d.key === 'year' && !result.year) state = 'error';
    else if (d.key === 'type' && !result.type) state = 'error';
    else if (d.key === 'regNo' && !result.regNo) state = 'error';

    if (!shifted && state !== 'error' && flags[d.key]) {
      state = flags[d.key];
    }
    return { key: d.key, label: d.label, pos: d.pos, text: text || '—', meaning: shifted ? 'May have shifted' : d.meaning, state };
  });
}

export function filterResults(results, filter = 'all', query = '') {
  const q = String(query ?? '').trim().toLowerCase();
  const isExactStatus = q === 'valid' || q === 'invalid' || q === 'warning';
  const isExactListing = q === 'listed' || q === 'unlisted';

  return results.filter((r) => {
    if (filter === 'valid' && r.status !== 'valid') return false;
    if (filter === 'warning' && r.status !== 'warning') return false;
    if (filter === 'invalid' && r.status !== 'invalid') return false;
    if (filter === 'company' && r.kind !== 'Company') return false;
    if (filter === 'llp' && r.kind !== 'LLP') return false;
    if (!q) return true;
    if (isExactStatus) return r.status === q;
    if (isExactListing) return String(r.listing || '').toLowerCase() === q;
    const haystack = [
      r.value, r.raw, r.kind, r.status, r.listing, r.state,
      r.year, r.type, r.industry, r.regNo,
      ...r.errors, ...r.warnings
    ].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

export function parseList(text, currentYear) {
  const seen = new Map();
  return splitInput(text).map((entry) => {
    const result = parseEntry(entry, currentYear);
    if (seen.has(result.value)) result.duplicateOf = seen.get(result.value);
    else seen.set(result.value, result.line);
    return result;
  });
}
