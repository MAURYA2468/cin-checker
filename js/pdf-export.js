// Zero-dependency A4 Portrait PDF 1.4 generator with lossless embedded JSON payload.

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_L = 56.69; // 20 mm binding gutter
const MARGIN_R = 39.69; // 14 mm
const MARGIN_T = 45.35; // 16 mm
const MARGIN_B = 45.35; // 16 mm
const USABLE_W = PAGE_W - MARGIN_L - MARGIN_R; // 498.90 pt
const FOOTER_Y = MARGIN_B - 18;
const CONTENT_BOTTOM = MARGIN_B + 8;

const COLS = [
  { key: 'line', label: 'Line', x: MARGIN_L, w: 32.0 },
  { key: 'value', label: 'Identifier', x: MARGIN_L + 32.0, w: 142.0 },
  { key: 'kind', label: 'Kind', x: MARGIN_L + 174.0, w: 50.0 },
  { key: 'status', label: 'Status', x: MARGIN_L + 224.0, w: 52.0 },
  { key: 'state', label: 'State / ROC', x: MARGIN_L + 276.0, w: 112.0 },
  { key: 'type', label: 'Company Type', x: MARGIN_L + 388.0, w: 110.9 }
];

const PAYLOAD_MARKER = 'CIN_CHECKER_PAYLOAD_V1:';
const PAYLOAD_FILENAME = 'cin-checker-payload.json';

const CHAR_MAP = {
  '\u00B7': '|',
  '\u2013': '-',
  '\u2014': '-',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2015': '-',
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2026': '...',
  '\u2192': '->',
  '\u00A0': ' ',
  '\t': ' ',
  '\r': ' ',
  '\n': ' '
};

export function toWinAnsiSafe(input) {
  if (input == null) return '';
  let out = '';
  for (const ch of String(input)) {
    if (CHAR_MAP[ch] !== undefined) {
      out += CHAR_MAP[ch];
      continue;
    }
    const cp = ch.codePointAt(0);
    if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) {
      out += ch;
    } else if (cp < 0x20) {
      out += ' ';
    } else {
      out += `[U+${cp.toString(16).toUpperCase().padStart(4, '0')}]`;
    }
  }
  return out;
}

function pdfEscape(winAnsiStr) {
  return winAnsiStr
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// Conservative character widths (em fraction) for standard Type1 Helvetica/Courier
function maxCharsForWidth(widthPt, fontSize, isMono = false) {
  const inner = Math.max(8, widthPt - 8); // 4 pt L/R padding
  const avgEm = isMono ? 0.6 : 0.50;
  return Math.max(4, Math.floor(inner / (fontSize * avgEm)));
}

function wrapText(text, maxChars) {
  const safe = toWinAnsiSafe(text).trim();
  if (!safe) return ['—'];
  const words = safe.split(/\s+/);
  const lines = [];
  let current = '';

  const pushHard = (word) => {
    for (let i = 0; i < word.length; i += maxChars) {
      lines.push(word.slice(i, i + maxChars));
    }
  };

  for (const word of words) {
    if (!current) {
      if (word.length > maxChars) pushHard(word);
      else current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      if (word.length > maxChars) {
        pushHard(word);
        current = '';
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : ['—'];
}

function displayField(result, field) {
  if (result.kind === 'LLP') return 'Not applicable (LLPIN)';
  const val = result[field];
  return val != null && val !== '' ? String(val) : '—';
}

function statusLabel(status) {
  if (status === 'valid') return 'Valid format';
  if (status === 'warning') return 'Warning';
  return 'Invalid';
}

function fmt(n) {
  return n.toFixed(2);
}

function textOp(fontKey, size, x, y, text, color = '0.12 0.14 0.16 rg') {
  const safe = pdfEscape(toWinAnsiSafe(text));
  return `${color}\nBT /${fontKey} ${fmt(size)} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm (${safe}) Tj ET`;
}

function lineOp(x1, y1, x2, y2, width = 0.5, color = '0.80 0.82 0.85 RG') {
  return `${color} ${fmt(width)} w ${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`;
}

function rectStrokeOp(x, y, w, h, width = 0.5, color = '0.60 0.63 0.67 RG') {
  return `${color} ${fmt(width)} w ${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re S`;
}

function measureAndFormatRow(r) {
  const lineLines = wrapText(String(r.line), maxCharsForWidth(COLS[0].w, 8));
  const idLines = wrapText(r.value || '', maxCharsForWidth(COLS[1].w, 8, true));
  const kindLines = wrapText(r.kind || 'Unknown', maxCharsForWidth(COLS[2].w, 8));
  const statusLines = wrapText(statusLabel(r.status), maxCharsForWidth(COLS[3].w, 7.5));
  const stateLines = wrapText(displayField(r, 'state'), maxCharsForWidth(COLS[4].w, 7.5));
  const typeLines = wrapText(r.type || '—', maxCharsForWidth(COLS[5].w, 7.5));

  const primaryLineCount = Math.max(
    lineLines.length,
    idLines.length,
    kindLines.length,
    statusLines.length,
    stateLines.length,
    typeLines.length
  );

  const dupText = r.duplicateOf ? `Line ${r.duplicateOf}` : '—';
  const metaText = `Listing: ${displayField(r, 'listing')}  |  NIC Code: ${displayField(r, 'industry')}  |  Year: ${displayField(r, 'year')}  |  Reg. No.: ${displayField(r, 'regNo')}  |  Duplicate Of: ${dupText}`;
  const metaW = USABLE_W - 32.0;
  const metaLines = wrapText(metaText, maxCharsForWidth(metaW, 7));

  const errLines = r.errors && r.errors.length
    ? wrapText(`Errors: ${r.errors.join(' | ')}`, maxCharsForWidth(metaW, 7.2))
    : [];
  const warnLines = r.warnings && r.warnings.length
    ? wrapText(`Warnings: ${r.warnings.join(' | ')}`, maxCharsForWidth(metaW, 7.2))
    : [];

  const primaryH = primaryLineCount * 10.0 + 3;
  const metaH = metaLines.length * 8.8 + 2;
  const errH = errLines.length ? errLines.length * 9.0 + 2 : 0;
  const warnH = warnLines.length ? warnLines.length * 9.0 + 2 : 0;
  const height = 5 + primaryH + metaH + errH + warnH + 5;

  return { lineLines, idLines, kindLines, statusLines, stateLines, typeLines, metaLines, errLines, warnLines, height };
}

function drawTableHeader(ops, y) {
  ops.push(lineOp(MARGIN_L, y, MARGIN_L + USABLE_W, y, 0.9, '0.659 0.294 0.169 RG'));
  const textY = y - 11;
  for (const col of COLS) {
    ops.push(textOp('F2', 7.2, col.x + 2, textY, col.label.toUpperCase(), '0.369 0.357 0.325 rg'));
  }
  const bottomY = y - 16;
  ops.push(lineOp(MARGIN_L, bottomY, MARGIN_L + USABLE_W, bottomY, 0.75, '0.659 0.294 0.169 RG'));
  return bottomY;
}

function drawPage1Header(ops, { exportedAt, totalCount, validCount, warningCount, invalidCount, isFiltered, exportedCount, filterLabel, searchQuery }) {
  let y = PAGE_H - MARGIN_T;
  ops.push(textOp('F2', 14, MARGIN_L, y - 12, 'CIN & LLPIN Checker — Validation Report'));
  y -= 24;
  ops.push(textOp('F1', 8, MARGIN_L, y, 'Format validation only — no live MCA lookup. Verify critical entities on mca.gov.in.', '0.42 0.45 0.48 rg'));
  y -= 12;
  ops.push(textOp('F1', 8, MARGIN_L, y, `Exported: ${exportedAt}`, '0.42 0.45 0.48 rg'));
  y -= 14;
  ops.push(textOp('F2', 8.5, MARGIN_L, y, `Total: ${totalCount}   |   Valid format: ${validCount}   |   Warning: ${warningCount}   |   Invalid: ${invalidCount}`));
  y -= 10;

  if (isFiltered) {
    const queryNote = searchQuery ? ` / search "${searchQuery}"` : '';
    const notice = `Filtered export: ${exportedCount} of ${totalCount} rows — ${filterLabel}${queryNote}`;
    const wrapped = wrapText(notice, maxCharsForWidth(USABLE_W - 12, 7.8));
    const boxH = wrapped.length * 10 + 8;
    const boxY = y - boxH;
    ops.push(rectStrokeOp(MARGIN_L, boxY, USABLE_W, boxH, 0.6, '0.42 0.45 0.48 RG'));
    let ny = y - 11;
    for (const line of wrapped) {
      ops.push(textOp('F2', 7.8, MARGIN_L + 6, ny, line, '0.12 0.14 0.16 rg'));
      ny -= 10;
    }
    y = boxY - 8;
  } else {
    y -= 4;
  }

  return drawTableHeader(ops, y);
}

function drawContinuationHeader(ops, { exportedAt, isFiltered, exportedCount, totalCount }) {
  let y = PAGE_H - MARGIN_T;
  const suffix = isFiltered ? `  [Filtered: ${exportedCount} of ${totalCount}]` : '';
  ops.push(textOp('F2', 9, MARGIN_L, y - 8, `CIN & LLPIN Checker — Validation Report${suffix}`));
  ops.push(textOp('F1', 7.5, MARGIN_L + USABLE_W - 135, y - 8, exportedAt.slice(0, 10), '0.42 0.45 0.48 rg'));
  y -= 16;
  return drawTableHeader(ops, y);
}

function drawRow(ops, row, topY) {
  let y = topY - 12;
  const drawCol = (colIdx, lines, fontKey, size, color) => {
    const col = COLS[colIdx];
    lines.forEach((line, idx) => {
      ops.push(textOp(fontKey, size, col.x + 2, y - idx * 10.0, line, color));
    });
  };

  drawCol(0, row.lineLines, 'F1', 7.8, '0.42 0.45 0.48 rg');
  drawCol(1, row.idLines, 'F3', 8.0, '0.12 0.14 0.16 rg');
  drawCol(2, row.kindLines, 'F1', 7.8, '0.12 0.14 0.16 rg');
  drawCol(3, row.statusLines, 'F2', 7.5, '0.12 0.14 0.16 rg');
  drawCol(4, row.stateLines, 'F1', 7.5, '0.12 0.14 0.16 rg');
  drawCol(5, row.typeLines, 'F1', 7.5, '0.12 0.14 0.16 rg');

  const primaryLineCount = Math.max(
    row.lineLines.length,
    row.idLines.length,
    row.kindLines.length,
    row.statusLines.length,
    row.stateLines.length,
    row.typeLines.length
  );

  y -= primaryLineCount * 10.0 + 2;
  const metaX = COLS[1].x + 2;

  for (const line of row.metaLines) {
    ops.push(textOp('F1', 7.0, metaX, y, line, '0.42 0.45 0.48 rg'));
    y -= 8.8;
  }
  if (row.errLines.length) {
    y -= 1.5;
    for (const line of row.errLines) {
      ops.push(textOp('F1', 7.2, metaX, y, line, '0.12 0.14 0.16 rg'));
      y -= 9.0;
    }
  }
  if (row.warnLines.length) {
    y -= 1.5;
    for (const line of row.warnLines) {
      ops.push(textOp('F1', 7.2, metaX, y, line, '0.42 0.45 0.48 rg'));
      y -= 9.0;
    }
  }

  const bottomY = topY - row.height;
  ops.push(lineOp(MARGIN_L, bottomY, MARGIN_L + USABLE_W, bottomY, 0.5, '0.867 0.851 0.800 RG'));
  return bottomY;
}

function drawFooter(ops, pageNum, totalPages) {
  ops.push(lineOp(MARGIN_L, FOOTER_Y + 12, MARGIN_L + USABLE_W, FOOTER_Y + 12, 0.5, '0.80 0.82 0.85 RG'));
  ops.push(textOp('F1', 7.2, MARGIN_L, FOOTER_Y, 'Format check only · Generated locally in browser', '0.42 0.45 0.48 rg'));
  const rightLabel = `Page ${pageNum} of ${totalPages}`;
  ops.push(textOp('F1', 7.2, MARGIN_L + USABLE_W - rightLabel.length * 4.0, FOOTER_Y, rightLabel, '0.42 0.45 0.48 rg'));
}

export function buildPdfPayload(allResults, filteredResults, { exportedAt, isFiltered, filterLabel, searchQuery }) {
  return {
    app: 'cin-checker',
    version: 1,
    exportedAt,
    filtered: Boolean(isFiltered),
    filterLabel: filterLabel || 'All',
    searchQuery: searchQuery || '',
    totalRows: allResults.length,
    exportedRows: filteredResults.length,
    entries: filteredResults.map((r) => ({
      line: r.line,
      raw: r.raw
    }))
  };
}

function asciiToBytes(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function buildPdfBytes(allResults, filteredResults, options = {}) {
  const exportedAt = options.exportedAt || new Date().toISOString();
  const isFiltered = Boolean(options.isFiltered);
  const filterLabel = options.filterLabel || 'All';
  const searchQuery = options.searchQuery || '';

  const validCount = filteredResults.filter((r) => r.status === 'valid').length;
  const warningCount = filteredResults.filter((r) => r.status === 'warning').length;
  const invalidCount = filteredResults.filter((r) => r.status === 'invalid').length;

  const headerCtx = {
    exportedAt,
    totalCount: allResults.length,
    exportedCount: filteredResults.length,
    validCount,
    warningCount,
    invalidCount,
    isFiltered,
    filterLabel,
    searchQuery
  };

  // Paginate rows
  const pages = [];
  let ops = [];
  let y = drawPage1Header(ops, headerCtx);

  for (const r of filteredResults) {
    const formatted = measureAndFormatRow(r);
    if (y - formatted.height < CONTENT_BOTTOM && y < PAGE_H - MARGIN_T - 90) {
      pages.push(ops);
      ops = [];
      y = drawContinuationHeader(ops, headerCtx);
    }
    y = drawRow(ops, formatted, y);
  }
  pages.push(ops);

  const totalPages = pages.length;
  pages.forEach((pageOps, idx) => {
    drawFooter(pageOps, idx + 1, totalPages);
  });

  // Build embedded JSON payload (uncompressed PDF 1.4 EmbeddedFile)
  const payload = buildPdfPayload(allResults, filteredResults, {
    exportedAt,
    isFiltered,
    filterLabel,
    searchQuery
  });
  const payloadBody = `${PAYLOAD_MARKER}${utf8ToBase64(JSON.stringify(payload))}`;

  // Assemble PDF objects with exact byte offsets
  const parts = [];
  const offsets = [0]; // index 0 unused (free entry)
  let byteCursor = 0;

  const pushStr = (s) => {
    const b = asciiToBytes(s);
    parts.push(b);
    byteCursor += b.length;
  };

  const addObj = (id, body) => {
    offsets[id] = byteCursor;
    pushStr(`${id} 0 obj\n${body}\nendobj\n`);
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Fixed object numbers:
  // 1: Catalog
  // 2: Pages
  // 3: Font F1 Helvetica
  // 4: Font F2 Helvetica-Bold
  // 5: Font F3 Courier
  // 6: EmbeddedFile stream
  // 7: Filespec
  // 8: Info
  // 9..: pairs of (Page obj, Content stream obj)
  const pageIds = [];
  let nextId = 9;
  for (let i = 0; i < totalPages; i++) {
    pageIds.push(nextId);
    nextId += 2;
  }

  addObj(1, `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(${PAYLOAD_FILENAME}) 7 0 R] >> >> >>`);
  addObj(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`);
  addObj(3, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`);
  addObj(4, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`);
  addObj(5, `<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>`);
  addObj(6, `<< /Type /EmbeddedFile /Subtype /application#2Fjson /Length ${payloadBody.length} >>\nstream\n${payloadBody}\nendstream`);
  addObj(7, `<< /Type /Filespec /F (${PAYLOAD_FILENAME}) /EF << /F 6 0 R >> >>`);
  addObj(8, `<< /Title (CIN & LLPIN Checker Validation Report) /Producer (CIN & LLPIN Checker) /CreationDate (D:${exportedAt.replace(/[-:TZ.]/g, '').slice(0, 14)}Z) >>`);

  for (let i = 0; i < totalPages; i++) {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const streamStr = pages[i].join('\n');
    const streamLen = streamStr.length;

    addObj(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(PAGE_W)} ${fmt(PAGE_H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    addObj(
      contentId,
      `<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream`
    );
  }

  const xrefOffset = byteCursor;
  const objCount = nextId;
  pushStr(`xref\n0 ${objCount}\n`);
  pushStr('0000000000 65535 f \n'); // exactly 20 bytes
  for (let id = 1; id < objCount; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`); // exactly 20 bytes
  }
  pushStr(`trailer\n<< /Size ${objCount} /Root 1 0 R /Info 8 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(byteCursor);
  let pos = 0;
  for (const b of parts) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

export function downloadPdf(allResults, filteredResults, options = {}) {
  const bytes = buildPdfBytes(allResults, filteredResults, options);
  const filename = options.isFiltered ? 'cin-check-results-filtered.pdf' : 'cin-check-results.pdf';
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
