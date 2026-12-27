// CSV export (formula-safe), copy invalid lines, and URL hash sharing.

const MAX_SHARE_LENGTH = 8000;

function escapeCsvCell(value) {
  let str = value == null ? '' : String(value);
  // Prevent spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(results) {
  const headers = [
    'Line',
    'Identifier',
    'Kind',
    'Status',
    'Listing',
    'NIC Code',
    'State / ROC',
    'Year',
    'Company Type',
    'Reg. No.',
    'Duplicate Of Line',
    'Errors',
    'Warnings'
  ];

  const rows = results.map((r) => [
    r.line,
    r.value,
    r.kind,
    r.status,
    r.listing || '',
    r.industry || '',
    r.state || '',
    r.year ?? '',
    r.type || '',
    r.regNo || '',
    r.duplicateOf ?? '',
    r.errors.join(' | '),
    r.warnings.join(' | ')
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function downloadCsv(results, filename = 'cin-check-results.csv') {
  const csv = buildCsv(results);
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function getInvalidLinesText(results) {
  return results
    .filter((r) => r.status === 'invalid')
    .map((r) => r.value)
    .join('\n');
}

export function buildShareUrl(text, baseUrl) {
  const encoded = encodeURIComponent(text);
  const base = baseUrl !== undefined
    ? baseUrl
    : `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const full = `${base}#list=${encoded}`;
  if (full.length > MAX_SHARE_LENGTH) {
    return { ok: false, reason: 'List is too long for a share link. Use CSV export instead.' };
  }
  return { ok: true, url: full };
}

export function readSharedTextFromHash(hashValue) {
  const hash = hashValue !== undefined ? hashValue : (window.location.hash || '');
  if (!hash.startsWith('#list=')) return '';
  try {
    return decodeURIComponent(hash.slice(6));
  } catch {
    return '';
  }
}
