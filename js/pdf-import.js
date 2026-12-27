// Zero-dependency PDF importer:
// Stage 1: lossless round-trip of tool-exported PDFs with CIN_CHECKER_PAYLOAD_V1:<base64-json>.
// Stage 2: best-effort scan for simple uncompressed external PDFs.

const PAYLOAD_MARKER = 'CIN_CHECKER_PAYLOAD_V1:';
const MAX_PDF_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_BASE64_LEN = 1.5 * 1024 * 1024;
const MAX_PAYLOAD_ENTRIES = 20000;

const COMPRESSED_FILTER_RE = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/;
const CIN_CANDIDATE_RE = /\b[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b/g;
const LLPIN_CANDIDATE_RE = /\b[A-Z]{3}-\d{4}\b/g;

function base64ToUtf8(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function validatePayloadObject(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: 'Embedded PDF payload is not a valid JSON object.' };
  }
  if (data.app !== 'cin-checker' || data.version !== 1) {
    return { ok: false, reason: 'Embedded PDF payload version is not supported.' };
  }
  if (!Array.isArray(data.entries)) {
    return { ok: false, reason: 'Embedded PDF payload is missing entries.' };
  }
  if (data.entries.length > MAX_PAYLOAD_ENTRIES) {
    return { ok: false, reason: `Embedded PDF payload exceeds ${MAX_PAYLOAD_ENTRIES.toLocaleString('en-IN')} entries.` };
  }

  const safeEntries = [];
  for (const item of data.entries) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, reason: 'Embedded PDF payload contains an invalid entry.' };
    }
    if (typeof item.raw !== 'string') {
      return { ok: false, reason: 'Embedded PDF payload contains a non-string entry.' };
    }
    const line = Number.isInteger(item.line) && item.line > 0 ? item.line : null;
    safeEntries.push({ line, raw: item.raw });
  }

  const exportedAt = typeof data.exportedAt === 'string' ? data.exportedAt : '';
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(exportedAt) ? exportedAt.slice(0, 10) : 'unknown date';
  const filtered = Boolean(data.filtered);
  const filterLabel = typeof data.filterLabel === 'string' ? data.filterLabel : 'Filtered';
  const totalRows = Number.isInteger(data.totalRows) && data.totalRows >= 0 ? data.totalRows : safeEntries.length;

  return {
    ok: true,
    payload: {
      exportedAt,
      datePart,
      filtered,
      filterLabel,
      totalRows,
      entries: safeEntries
    }
  };
}

function unescapePdfLiteral(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = str[++i];
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next === '(' || next === ')' || next === '\\') out += next;
    else if (next !== undefined) out += next;
  }
  return out;
}

function decodeHexString(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (!clean || clean.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(clean)) return '';
  let out = '';
  for (let i = 0; i < clean.length; i += 2) {
    out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
  }
  return out;
}

function extractTextFromContentStream(stream) {
  const chunks = [];

  // (...) Tj
  const litRe = /\(((?:\\.|[^\\)])*)\)\s*Tj/g;
  let m;
  while ((m = litRe.exec(stream)) !== null) {
    chunks.push(unescapePdfLiteral(m[1]));
  }

  // [...] TJ
  const arrRe = /\[((?:[^\]\\]|\\.)*)\]\s*TJ/g;
  while ((m = arrRe.exec(stream)) !== null) {
    const inner = m[1];
    const partRe = /\(((?:\\.|[^\\)])*)\)/g;
    let pm;
    let combined = '';
    while ((pm = partRe.exec(inner)) !== null) {
      combined += unescapePdfLiteral(pm[1]);
    }
    if (combined) chunks.push(combined);
  }

  // <...> Tj (ASCII hex strings)
  const hexRe = /<([0-9A-Fa-f\s]+)>\s*Tj/g;
  while ((m = hexRe.exec(stream)) !== null) {
    const decoded = decodeHexString(m[1]);
    if (decoded) chunks.push(decoded);
  }

  return chunks.join(' ');
}

export function formatPdfStatusBanner(meta, stage = 'staged') {
  const count = meta.count.toLocaleString('en-IN');
  const total = meta.totalRows.toLocaleString('en-IN');

  if (meta.source === 'external') {
    if (stage === 'cancelled') return 'Import cancelled — existing list unchanged.';
    if (stage === 'replaced') {
      return `Loaded ${count} candidate identifier${meta.count === 1 ? '' : 's'} from an external uncompressed PDF. Verify against the original document.`;
    }
    if (stage === 'appended') {
      return `Appended ${count} candidate identifier${meta.count === 1 ? '' : 's'} from an external uncompressed PDF. Verify against the original document.`;
    }
    return `Best-effort scan found ${count} candidate identifier${meta.count === 1 ? '' : 's'} in an external uncompressed PDF — ready to load and validate. Verify against the original document.`;
  }

  if (stage === 'cancelled') return 'Import cancelled — existing list unchanged.';

  const origin = meta.filtered
    ? `${count} of ${total} entries from a filtered PDF export (${meta.filterLabel}, exported ${meta.datePart})`
    : `${count} entries from exported PDF (exported ${meta.datePart})`;

  if (stage === 'staged') {
    const renote = meta.renumbered ? ' Line numbers will be renumbered from 1.' : '';
    return `Extracted ${origin} — ready to load and re-validate with current rules.${renote}`;
  }
  const renote = meta.renumbered ? ' Line numbers are renumbered from 1.' : '';
  if (stage === 'appended') {
    return `Appended ${origin}. Re-validated combined list with current rules.${renote}`;
  }
  return `Loaded ${origin}. Re-validated with current rules.${renote}`;
}

export function parsePdfContent(filename, input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length) {
    return { ok: false, name: filename, reason: 'File is empty.' };
  }
  if (bytes.length > MAX_PDF_BYTES) {
    return { ok: false, name: filename, reason: 'PDF exceeds the 2 MB file size limit.' };
  }

  const rawText = new TextDecoder('latin1').decode(bytes);
  if (!rawText.startsWith('%PDF-')) {
    return { ok: false, name: filename, reason: 'File does not appear to be a valid PDF (%PDF- header missing).' };
  }

  // Stage 1: tool-exported lossless payload
  const markerIdx = rawText.indexOf(PAYLOAD_MARKER);
  if (markerIdx !== -1) {
    const afterMarker = rawText.slice(markerIdx + PAYLOAD_MARKER.length);
    const b64Match = afterMarker.match(/^([A-Za-z0-9+/=]+)/);
    if (!b64Match) {
      return { ok: false, name: filename, reason: 'Embedded PDF payload is corrupted or unreadable.' };
    }
    const b64 = b64Match[1];
    if (b64.length > MAX_BASE64_LEN) {
      return { ok: false, name: filename, reason: 'Embedded PDF payload is too large to import safely.' };
    }

    let jsonText;
    try {
      jsonText = base64ToUtf8(b64);
    } catch {
      return { ok: false, name: filename, reason: 'Embedded PDF payload could not be decoded.' };
    }

    let parsedJson;
    try {
      parsedJson = JSON.parse(jsonText);
    } catch {
      return { ok: false, name: filename, reason: 'Embedded PDF payload contains invalid JSON.' };
    }

    const validated = validatePayloadObject(parsedJson);
    if (!validated.ok) {
      return { ok: false, name: filename, reason: validated.reason };
    }

    const p = validated.payload;
    const entries = p.entries.map((e) => e.raw);
    const hasNonContiguousLines = p.entries.some((e, i) => e.line !== i + 1);
    const renumbered = p.filtered || hasNonContiguousLines;
    const pdfMeta = {
      source: 'payload',
      filtered: p.filtered,
      filterLabel: p.filterLabel,
      totalRows: p.totalRows,
      count: entries.length,
      datePart: p.datePart,
      renumbered
    };
    const banner = formatPdfStatusBanner(pdfMeta, 'staged');

    return {
      ok: true,
      name: filename,
      source: 'payload',
      entries,
      skippedEmpty: 0,
      delimiterWarningCount: 0,
      pdfMeta,
      banner
    };
  }

  // Stage 2: best-effort scan for simple uncompressed external PDFs
  let hasCompressed = false;
  let extractedText = '';
  let searchPos = 0;

  while (searchPos < rawText.length) {
    const streamKeyword = rawText.indexOf('stream', searchPos);
    if (streamKeyword === -1) break;

    const dictStart = rawText.lastIndexOf('<<', streamKeyword);
    const dict = dictStart !== -1 ? rawText.slice(dictStart, streamKeyword) : '';

    const afterKeyword = rawText.slice(streamKeyword + 6, streamKeyword + 8);
    const bodyStart = afterKeyword.startsWith('\r\n')
      ? streamKeyword + 8
      : afterKeyword.startsWith('\n') || afterKeyword.startsWith('\r')
        ? streamKeyword + 7
        : -1;

    if (bodyStart === -1) {
      searchPos = streamKeyword + 6;
      continue;
    }

    const endStream = rawText.indexOf('endstream', bodyStart);
    if (endStream === -1) break;

    if (COMPRESSED_FILTER_RE.test(dict)) {
      hasCompressed = true;
    } else {
      const body = rawText.slice(bodyStart, endStream);
      extractedText += ' ' + extractTextFromContentStream(body);
    }

    searchPos = endStream + 9;
  }

  const upper = extractedText.toUpperCase();
  const seen = new Set();
  const candidates = [];

  for (const match of upper.matchAll(CIN_CANDIDATE_RE)) {
    const val = match[0];
    if (!seen.has(val)) {
      seen.add(val);
      candidates.push(val);
    }
  }
  for (const match of upper.matchAll(LLPIN_CANDIDATE_RE)) {
    const val = match[0];
    if (!seen.has(val)) {
      seen.add(val);
      candidates.push(val);
    }
  }

  if (candidates.length > 0) {
    const pdfMeta = {
      source: 'external',
      filtered: false,
      filterLabel: 'All rows',
      totalRows: candidates.length,
      count: candidates.length,
      datePart: '',
      renumbered: false
    };
    return {
      ok: true,
      name: filename,
      source: 'external',
      entries: candidates,
      skippedEmpty: 0,
      delimiterWarningCount: 0,
      pdfMeta,
      banner: formatPdfStatusBanner(pdfMeta, 'staged')
    };
  }

  if (hasCompressed) {
    return {
      ok: false,
      name: filename,
      reason: 'This PDF uses compressed streams and cannot be read directly in offline browser-only mode. Paste the identifiers or upload a .csv/.txt file (or a PDF exported by this checker).'
    };
  }

  return {
    ok: false,
    name: filename,
    reason: 'No readable CIN or LLPIN text found in this PDF. Scanned image PDFs require OCR — please paste the identifiers or upload a .csv/.txt file.'
  };
}
