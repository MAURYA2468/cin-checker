// Pure client-side file validation, decoding, CSV/TSV/TXT parsing, and column detection.

import { parsePdfContent } from './pdf-import.js';

export const MAX_FILES = 5;
export const MAX_TOTAL_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_ENTRIES = 10000;

const ALLOWED_EXTENSIONS = new Set(['.txt', '.csv', '.tsv', '.pdf']);
const EXCEL_EXTENSIONS = new Set(['.xlsx', '.xls']);

const CIN_LIKE = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
const LLPIN_LIKE = /^[A-Z]{3}-\d{4}$/;

const EXACT_HEADERS = new Set([
  'cin',
  'cin numbers',
  'llpin',
  'cin/llpin',
  'cin/llpin number',
  'llpin/cin',
  'cin number',
  'cin no',
  'cin no.',
  'company cin',
  'llpin number',
  'llpin no',
  'llpin no.',
  'corporate identity number',
  'corporate identification number'
]);

export function getExtension(filename = '') {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateBatch(files) {
  if (!files || !files.length) {
    return { ok: false, reason: 'No files selected.' };
  }
  if (files.length > MAX_FILES) {
    return {
      ok: false,
      reason: `Too many files (${files.length}). Maximum is ${MAX_FILES} files at once. Nothing was loaded.`
    };
  }
  const totalBytes = Array.from(files).reduce((sum, f) => sum + (Number(f.size) || 0), 0);
  if (totalBytes > MAX_TOTAL_BYTES) {
    return {
      ok: false,
      reason: `Files exceed the 2 MB total limit (${formatBytes(totalBytes)}). Nothing was loaded.`
    };
  }
  return { ok: true, totalBytes };
}

export function validateFileMeta(file) {
  const ext = getExtension(file.name);
  if (EXCEL_EXTENSIONS.has(ext)) {
    return { ok: false, reason: 'Save the sheet as CSV, or copy the column and paste it.' };
  }
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { ok: false, reason: `Unsupported file type "${ext || 'none'}". Use .txt, .csv, .tsv, or .pdf.` };
  }
  if (!file.size) {
    return { ok: false, reason: 'File is empty.' };
  }
  return { ok: true, ext };
}

export function decodeBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length) {
    return { ok: false, reason: 'File is empty.' };
  }

  let encoding = 'utf-8';
  let text;

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    encoding = 'utf-8 (BOM)';
    text = new TextDecoder('utf-8').decode(bytes.subarray(3));
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    encoding = 'utf-16le';
    text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    encoding = 'utf-16be';
    text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      encoding = 'utf-8';
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes);
      encoding = 'windows-1252';
    }
  }

  if (text.includes('\0')) {
    return { ok: false, reason: 'File appears to be binary (contains NUL bytes).' };
  }

  if (!text.trim()) {
    return { ok: false, reason: 'File is empty.' };
  }

  return { ok: true, text, encoding };
}

function isExactHeaderName(cell) {
  const norm = String(cell ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .toLowerCase();
  return EXACT_HEADERS.has(norm);
}

function isCinOrLlpinLike(value) {
  const clean = String(value ?? '').trim().toUpperCase();
  return CIN_LIKE.test(clean) || LLPIN_LIKE.test(clean);
}

export function detectDelimiter(text, ext = '') {
  const candidates = [',', ';', '\t'];
  const sampleLines = [];
  let inQuotes = false;
  let current = '';

  for (let i = 0; i < text.length && sampleLines.length < 25; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (current.trim()) sampleLines.push(current);
      current = '';
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else if (!inQuotes) {
      current += ch;
    }
  }
  if (current.trim() && sampleLines.length < 25) sampleLines.push(current);

  if (!sampleLines.length) return ext === '.tsv' ? '\t' : ',';

  let bestDelim = ext === '.tsv' ? '\t' : ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let totalCount = 0;
    let linesWithDelim = 0;
    for (const line of sampleLines) {
      const count = line.split(delim).length - 1;
      if (count > 0) {
        totalCount += count;
        linesWithDelim++;
      }
    }
    // Prefer delimiter present on most lines, slightly favoring expected tab for .tsv
    const bonus = ext === '.tsv' && delim === '\t' && linesWithDelim > 0 ? 0.1 : 0;
    const score = linesWithDelim * 10 + totalCount + bonus;
    if (linesWithDelim > 0 && score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

export function parseDelimited(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Drop trailing completely blank rows
  while (rows.length && rows[rows.length - 1].every((c) => !String(c).trim())) {
    rows.pop();
  }

  return rows;
}

export function buildColumnOptions(rows) {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const firstRow = rows[0] || [];
  const options = [];
  for (let c = 0; c < maxCols; c++) {
    const sample = String(firstRow[c] ?? '').replace(/\s+/g, ' ').trim();
    const label = sample
      ? `Column ${c + 1}: ${sample.slice(0, 32)}${sample.length > 32 ? '…' : ''}`
      : `Column ${c + 1} (empty header)`;
    options.push({ index: c, label });
  }
  return options;
}

export function detectColumn(rows) {
  const columns = buildColumnOptions(rows);
  if (!columns.length) {
    return { status: 'ambiguous', reason: 'No columns found.', columns };
  }
  if (columns.length === 1) {
    return { status: 'selected', index: 0, columns };
  }

  const firstRow = rows[0] || [];
  const headerMatches = [];
  for (let c = 0; c < columns.length; c++) {
    if (isExactHeaderName(firstRow[c])) headerMatches.push(c);
  }

  if (headerMatches.length === 1) {
    return { status: 'selected', index: headerMatches[0], columns };
  }
  if (headerMatches.length > 1) {
    return {
      status: 'ambiguous',
      reason: 'Multiple CIN/LLPIN columns found. Choose which column to load.',
      columns
    };
  }

  const scores = new Array(columns.length).fill(0);
  for (const r of rows) {
    for (let c = 0; c < columns.length; c++) {
      if (isCinOrLlpinLike(r[c])) scores[c]++;
    }
  }

  const maxScore = Math.max(...scores);
  if (maxScore === 0) {
    return {
      status: 'ambiguous',
      reason: 'No column looks like a CIN or LLPIN. Choose a column to load.',
      columns
    };
  }

  const qualifiers = [];
  for (let c = 0; c < scores.length; c++) {
    if (scores[c] > 0 && scores[c] >= maxScore * 0.5) {
      qualifiers.push(c);
    }
  }

  if (qualifiers.length > 1) {
    return {
      status: 'ambiguous',
      reason: 'Several columns contain CIN/LLPIN-like values. Choose which column to load.',
      columns
    };
  }

  return { status: 'selected', index: qualifiers[0], columns };
}

export function extractColumnEntries(rows, colIndex) {
  if (!rows.length) {
    return { entries: [], skippedEmpty: 0, headerSkipped: false, delimiterWarningCount: 0 };
  }

  const headerSkipped = isExactHeaderName((rows[0] || [])[colIndex]);
  const start = headerSkipped ? 1 : 0;

  const entries = [];
  let skippedEmpty = 0;
  let delimiterWarningCount = 0;

  for (let i = start; i < rows.length; i++) {
    const rawCell = String((rows[i] || [])[colIndex] ?? '').trim();
    if (!rawCell) {
      skippedEmpty++;
      continue;
    }
    if (/[,;\t]/.test(rawCell)) {
      delimiterWarningCount++;
    }
    entries.push(rawCell);
  }

  return { entries, skippedEmpty, headerSkipped, delimiterWarningCount };
}

export function extractTxtEntries(text) {
  const normalized = text.replace(/\r\n$|\r$|\n$/, '');
  const lines = normalized.split(/\r\n|\r|\n/);
  const entries = [];
  let skippedEmpty = 0;
  let delimiterWarningCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      skippedEmpty++;
      continue;
    }
    if (/[,;\t]/.test(trimmed)) {
      delimiterWarningCount++;
    }
    entries.push(trimmed);
  }

  return { entries, skippedEmpty, delimiterWarningCount };
}

export function parseFileContent(filename, bytes) {
  const ext = getExtension(filename);
  if (EXCEL_EXTENSIONS.has(ext)) {
    return { ok: false, name: filename, reason: 'Save the sheet as CSV, or copy the column and paste it.' };
  }
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { ok: false, name: filename, reason: `Unsupported file type "${ext || 'none'}". Use .txt, .csv, .tsv, or .pdf.` };
  }

  if (ext === '.pdf') {
    return parsePdfContent(filename, bytes);
  }

  const decoded = decodeBytes(bytes);
  if (!decoded.ok) {
    return { ok: false, name: filename, reason: decoded.reason };
  }

  if (ext === '.txt') {
    const { entries, skippedEmpty, delimiterWarningCount } = extractTxtEntries(decoded.text);
    if (!entries.length) {
      return { ok: false, name: filename, reason: 'No non-empty lines found.' };
    }
    return {
      ok: true,
      name: filename,
      kind: 'txt',
      encoding: decoded.encoding,
      entries,
      skippedEmpty,
      delimiterWarningCount
    };
  }

  const delimiter = detectDelimiter(decoded.text, ext);
  const rows = parseDelimited(decoded.text, delimiter);
  const detection = detectColumn(rows);

  if (detection.status === 'ambiguous') {
    return {
      ok: true,
      needsColumn: true,
      name: filename,
      kind: 'table',
      encoding: decoded.encoding,
      delimiter,
      rows,
      columns: detection.columns,
      reason: detection.reason
    };
  }

  const extracted = extractColumnEntries(rows, detection.index);
  return {
    ok: true,
    needsColumn: false,
    name: filename,
    kind: 'table',
    encoding: decoded.encoding,
    delimiter,
    columnIndex: detection.index,
    ...extracted
  };
}

export function countNonEmptyLines(text = '') {
  return text
    .split(/\r\n|\r|\n/)
    .reduce((count, line) => (line.trim() ? count + 1 : count), 0);
}

export function mergeWithEntryLimit(existingText, newEntries, mode = 'replace') {
  const incoming = newEntries.filter((e) => String(e).trim());
  if (mode === 'append' && existingText.trim()) {
    const total = countNonEmptyLines(existingText) + incoming.length;
    if (total > MAX_ENTRIES) {
      return {
        ok: false,
        reason: `Combined list would have ${total.toLocaleString('en-IN')} entries (maximum is ${MAX_ENTRIES.toLocaleString('en-IN')}). Nothing was changed.`
      };
    }
    return {
      ok: true,
      total,
      nextText: `${existingText.replace(/\s+$/, '')}\n${incoming.join('\n')}`
    };
  }

  if (incoming.length > MAX_ENTRIES) {
    return {
      ok: false,
      reason: `List has ${incoming.length.toLocaleString('en-IN')} entries (maximum is ${MAX_ENTRIES.toLocaleString('en-IN')}). Nothing was loaded.`
    };
  }

  return {
    ok: true,
    total: incoming.length,
    nextText: incoming.join('\n')
  };
}
