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

// Check one segment; positions are 1-based (code-point indexed).
function segment(errors, chars, from, to, pattern, name, expected) {
  const part = chars.slice(from - 1, to).join('');
  if (pattern.test(part)) return true;
  const where = from === to ? `Position ${from}` : `Positions ${from}-${to}`;
  const fixed = part.replace(/O/g, '0').replace(/I/g, '1');
  const hint = fixed !== part && pattern.test(fixed) ? ` Did you mean "${fixed}"?` : '';
  errors.push(`${where} (${name}): expected ${expected}, found "${part}".${hint}`);
  return false;
}

function checkCin(r, currentYear) {
  const v = r.value;
  const chars = Array.from(v);
  const flag = (keys, level) => {
    for (const key of keys) {
      if (r.flags[key] !== 'error') r.flags[key] = level;
    }
  };
  const wrongLength = chars.length !== 21;
  if (wrongLength) r.errors.push(`A CIN has 21 characters; this has ${chars.length}.`);
  const bad = chars.filter((c) => !/^[A-Z0-9]$/.test(c));
  if (bad.length) r.errors.push(`Illegal characters: ${[...new Set(bad)].map((c) => (c === ' ' ? 'space' : c)).join(' ')}`);

  if (segment(r.errors, chars, 1, 1, /^[LU]$/, 'listing status', 'L or U')) {
    r.listing = chars[0] === 'L' ? 'Listed' : 'Unlisted';
  }
  if (segment(r.errors, chars, 2, 6, /^\d{5}$/, 'industry code', '5 digits')) r.industry = chars.slice(1, 6).join('');
  const code = chars.slice(6, 8).join('');
  if (STATES[code]) r.state = STATES[code];
  else if (UNCONFIRMED_STATES[code]) {
    r.state = UNCONFIRMED_STATES[code];
    r.warnings.push(`State code "${code}" is a newer or alternate ROC code — double-check against official MCA notices.`);
  } else r.errors.push(`Positions 7-8 (state): unknown code "${code}".`);

  if (wrongLength) {
    r.errors.push('Positions after 8 were not checked: characters may have shifted.');
    return;
  }
  if (segment(r.errors, chars, 9, 12, /^\d{4}$/, 'year', '4 digits')) {
    const year = Number(chars.slice(8, 12).join(''));
    if (year < 1850) r.errors.push(`Positions 9-12 (year): ${year} is too early.`);
    else if (year > currentYear) r.errors.push(`Positions 9-12 (year): ${year} is in the future.`);
    else r.year = year;
  }
  const type = chars.slice(12, 15).join('');
  if (TYPES[type]) r.type = TYPES[type];
  else r.errors.push(`Positions 13-15 (company type): unknown code "${type}".`);
  if (segment(r.errors, chars, 16, 21, /^\d{6}$/, 'registration number', '6 digits')) r.regNo = chars.slice(15).join('');

  if (chars[0] === 'L' && type === 'OPC') {
    r.errors.push('A one person company cannot be listed.');
    flag(['listing', 'type'], 'error');
  }
  if (chars[0] === 'L' && type === 'PTC') {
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

function matchLlpinNearMiss(value) {
  const m = value.match(/^([A-Z]{2,5})[\-\u2010-\u2015]([A-Z0-9]{4,6})$/);
  if (!m) return null;
  const [, left, right] = m;
  if (left.length === 3 && /^\d{4}$/.test(right)) return null;
  if (right.length >= 5 && (left.length < 2 || left.length > 4)) return null;
  const isAllDigits = /^\d{4,6}$/.test(right);
  const digitCount = (right.match(/[0-9]/g) || []).length;
  const isLookalikeNum = (right.length === 4 && digitCount >= 2 && /^[0-9OIL]+$/.test(right))
    || (right.length >= 5 && right.length <= 6 && digitCount >= 3 && /^[0-9OIL]+$/.test(right));
  if (!isAllDigits && !isLookalikeNum) return null;
  return [m[0], left, right];
}

function computeSuggestion(entry, result, currentYear) {
  const { value } = entry;
  if (!value) return undefined;

  let candidate;
  const llpin = value.match(/^([A-Z]{3})[\s\-\u2010-\u2015]*(\d{4})$/);
  if (llpin) {
    const normal = `${llpin[1]}-${llpin[2]}`;
    if (value !== normal) candidate = normal;
  } else {
    const nearMiss = matchLlpinNearMiss(value);
    if (nearMiss && nearMiss[1].length === 3 && nearMiss[2].length === 4 && !/^\d+$/.test(nearMiss[2])) {
      if (/^[0-9OI]+$/.test(nearMiss[2])) {
        const fixedNum = nearMiss[2].replace(/O/g, '0').replace(/I/g, '1');
        if (/^\d{4}$/.test(fixedNum)) candidate = `${nearMiss[1]}-${fixedNum}`;
      }
    } else if (result.kind === 'Company') {
      const chars = Array.from(value);
      if (chars.length === 21) {
        const fixRange = (from, to) => {
          for (let i = from; i < to; i++) {
            if (chars[i] === 'O') chars[i] = '0';
            else if (chars[i] === 'I') chars[i] = '1';
          }
        };
        fixRange(1, 6);
        fixRange(8, 12);
        fixRange(15, 21);
        const joined = chars.join('');
        if (joined !== value) candidate = joined;
      }
    }
  }

  if (!candidate || candidate === value) return undefined;
  const rechecked = parseEntryInternal({ ...entry, value: candidate }, currentYear, false);
  return rechecked.errors.length === 0 ? candidate : undefined;
}

function parseEntryInternal(entry, currentYear, includeSuggestion) {
  const { value } = entry;
  const charLen = Array.from(value).length;
  const r = { ...entry, kind: 'Unknown', errors: [], warnings: [], flags: {} };
  const llpin = value.match(/^([A-Z]{3})[\s\-\u2010-\u2015]*(\d{4})$/);
  const llpinNearMiss = !llpin ? matchLlpinNearMiss(value) : null;
  if (llpin) {
    r.kind = 'LLP';
    const normal = `${llpin[1]}-${llpin[2]}`;
    if (value !== normal) r.errors.push(`Write an LLPIN with one hyphen. Did you mean ${normal}?`);
    if (llpin[2] === '0000') {
      r.warnings.push('LLPIN number is all zeros.');
      r.flags.digits = 'warning';
    }
    for (const field of ['listing', 'state', 'year', 'industry', 'regNo']) r[field] = 'Not applicable (LLPIN)';
    r.type = 'Limited liability partnership';
  } else if (llpinNearMiss) {
    r.kind = 'LLP';
    const [, letters, numPart] = llpinNearMiss;
    if (letters.length !== 3) {
      r.errors.push(`LLPIN must have 3 letters before the hyphen; found ${letters.length} ("${letters}").`);
      r.flags.prefix = 'error';
    }
    if (/^\d+$/.test(numPart)) {
      if (numPart.length !== 4) {
        r.errors.push(`LLPIN must have 4 digits after the hyphen; found ${numPart.length} ("${numPart}").`);
        r.flags.digits = 'error';
      } else if (numPart === '0000') {
        r.warnings.push('LLPIN number is all zeros.');
        r.flags.digits = 'warning';
      }
    } else {
      const fixed = numPart.replace(/O/g, '0').replace(/[IL]/g, '1');
      const hint = fixed !== numPart && /^\d{4}$/.test(fixed)
        ? ` Did you mean ${letters}-${fixed}?`
        : '';
      r.errors.push(`LLPIN number part must be 4 digits, found "${numPart}".${hint}`);
      r.flags.digits = 'error';
    }
    for (const field of ['listing', 'state', 'year', 'industry', 'regNo']) r[field] = 'Not applicable (LLPIN)';
    r.type = 'Limited liability partnership';
  } else if (/\d/.test(value) && (
    /^[LU]\d/.test(value) ||
    /^[A-Z0-9]{15,25}$/.test(value) ||
    (charLen >= 18 && charLen <= 25 && /^\d{5}[A-Z]{2}\d{4}/.test(value.replace(/^[^\x00-\x7F]/u, '')))
  )) {
    r.kind = 'Company';
    checkCin(r, currentYear);
  } else {
    r.errors.push('Not recognised: a CIN has 21 characters and an LLPIN looks like AAA-1234.');
  }
  r.status = r.errors.length ? 'invalid' : r.warnings.length ? 'warning' : 'valid';
  if (includeSuggestion && r.errors.length > 0) {
    const suggestion = computeSuggestion(entry, r, currentYear);
    if (suggestion) r.suggestion = suggestion;
  }
  return r;
}

export function parseEntry(entry, currentYear = new Date().getFullYear()) {
  return parseEntryInternal(entry, currentYear, true);
}

export function getSegments(result) {
  const v = result.value || '';
  const chars = Array.from(v);
  if (result.kind === 'LLP') {
    const flags = result.flags || {};
    const sepMatch = v.match(/^([A-Z]+)([\s\-\u2010-\u2015]*)([A-Z0-9]*)$/);
    const prefix = sepMatch ? sepMatch[1] : chars.slice(0, 3).join('');
    const sepRaw = sepMatch ? sepMatch[2] : '';
    const digits = sepMatch ? sepMatch[3] : chars.slice(-4).join('');
    const hasSingleHyphen = sepRaw === '-';
    const prefixState = flags.prefix || (/^[A-Z]{3}$/.test(prefix) ? 'ok' : 'error');
    const sepState = hasSingleHyphen ? 'ok' : 'error';
    const digitsState = flags.digits || (/^\d{4}$/.test(digits) ? 'ok' : 'error');
    const prefixLen = Array.from(prefix).length;
    const digitsLen = Array.from(digits).length;
    const digitsStart = hasSingleHyphen ? prefixLen + 2 : prefixLen + 2;
    const digitsPos = hasSingleHyphen
      ? `${digitsStart}–${digitsStart + Math.max(digitsLen - 1, 0)}`
      : 'expected 5–8';
    return [
      { key: 'prefix', label: 'Letters', pos: prefixLen > 0 ? `1–${prefixLen}` : 'expected 1–3', text: prefix || '—', meaning: '3 letters', state: prefixState },
      { key: 'sep', label: 'Hyphen', pos: String(prefixLen + 1), text: sepRaw ? sepRaw : 'missing', meaning: 'Separator', state: sepState },
      { key: 'digits', label: 'Number', pos: digitsPos, text: digits || '—', meaning: '4 digits', state: digitsState }
    ];
  }
  if (result.kind !== 'Company') return [];
  const wrongLength = chars.length !== 21;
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
    const text = chars.slice(d.from, d.to).join('');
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
