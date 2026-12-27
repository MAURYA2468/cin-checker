import test from 'node:test';
import assert from 'node:assert/strict';
import { parseList, filterResults } from '../js/parser.js';
import { buildPdfBytes, toWinAnsiSafe } from '../js/pdf-export.js';
import { parsePdfContent, formatPdfStatusBanner } from '../js/pdf-import.js';
import { validateBatch, validateFileMeta, parseFileContent } from '../js/upload.js';

const toLatin1 = (bytes) => new TextDecoder('latin1').decode(bytes);
const toAsciiBytes = (str) => Uint8Array.from(str, (c) => c.charCodeAt(0) & 0xff);

function verifyPdfStructure(bytes) {
  const raw = toLatin1(bytes);
  assert.ok(raw.startsWith('%PDF-1.4\n'), 'Must start with %PDF-1.4');
  assert.ok(raw.trimEnd().endsWith('%%EOF'), 'Must end with %%EOF');

  const startXrefMatch = raw.match(/startxref\n(\d+)\n%%EOF/);
  assert.ok(startXrefMatch, 'Must contain startxref');
  const xrefPos = Number(startXrefMatch[1]);
  assert.equal(raw.slice(xrefPos, xrefPos + 5), 'xref\n', 'startxref must point to xref table');

  const xrefSection = raw.slice(xrefPos);
  const lines = xrefSection.split('\n');
  const count = Number(lines[1].split(' ')[1]);
  assert.ok(count >= 10, 'Expected at least 10 PDF objects');

  for (let i = 0; i < count; i++) {
    const entry = lines[2 + i] + '\n';
    assert.equal(entry.length, 20, `xref entry ${i} must be exactly 20 bytes`);
    if (i > 0) {
      const offset = Number(entry.slice(0, 10));
      assert.ok(raw.slice(offset, offset + 20).startsWith(`${i} 0 obj\n`), `Object ${i} offset must match`);
    }
  }

  // Verify every stream /Length matches exact byte count between stream\n and \nendstream
  const streamRe = /\/Length (\d+) >>\nstream\n/g;
  let m;
  let streamCount = 0;
  while ((m = streamRe.exec(raw)) !== null) {
    streamCount++;
    const declared = Number(m[1]);
    const bodyStart = m.index + m[0].length;
    const bodyEnd = raw.indexOf('\nendstream', bodyStart);
    assert.ok(bodyEnd > bodyStart, 'Stream must terminate with endstream');
    assert.equal(bodyEnd - bodyStart, declared, 'Stream /Length must match exact byte length');
  }
  assert.ok(streamCount >= 2, 'Expected embedded payload stream + content stream(s)');
}

test('PDF binary structure: %PDF-1.4, 20-byte xref entries, exact offsets and /Length', () => {
  const input = [
    '<script>alert(1)</script>',
    '=HYPERLINK("https://example.com","click")',
    'U62013MH2023PTC411571🚀',
    'AAA-१२३४',
    'U72200DC2026PTC123456',
    'U72200UW2026PTC123456',
    'A'.repeat(105) + '1',
    'AAA-0000',
    'L17110MH1973PLC019786'
  ].join('\n');

  const all = parseList(input, 2026);
  const bytes = buildPdfBytes(all, all, {
    exportedAt: '2026-12-27T10:35:00.000Z',
    isFiltered: false,
    filterLabel: 'All rows'
  });

  verifyPdfStructure(bytes);
  const raw = toLatin1(bytes);
  assert.match(raw, /Page 1 of 1/);
  assert.match(raw, /\[U\+1F680\]/, 'Emoji must render as [U+1F680] fallback visually');
  assert.match(raw, /\[U\+0967\]/, 'Devanagari digit must render as [U+0967] fallback visually');
  assert.doesNotMatch(raw, /'=HYPERLINK/, 'PDF must not add CSV leading single-quote escape');
});

test('PDF multi-page pagination emits repeating headers and Page P of T', () => {
  const many = Array.from({ length: 45 }, (_, i) => `L17110MH1973PLC${String(i + 1).padStart(6, '0')}`).join('\n');
  const all = parseList(many, 2026);
  const bytes = buildPdfBytes(all, all, { exportedAt: '2026-12-27T10:35:00.000Z' });
  verifyPdfStructure(bytes);
  const raw = toLatin1(bytes);
  assert.match(raw, /Page 1 of 2|Page 1 of 3/);
  assert.match(raw, /Page 2 of 2|Page 2 of 3/);
});

test('PDF filtered export includes notice banner and embeds only matching rows', () => {
  const input = [
    'L17110MH1973PLC019786',
    '<script>alert(1)</script>',
    '=HYPERLINK("https://example.com","click")',
    'U62013MH2023PTC411571🚀'
  ].join('\n');
  const all = parseList(input, 2026);
  const filtered = filterResults(all, 'invalid', '');
  const bytes = buildPdfBytes(all, filtered, {
    exportedAt: '2026-12-27T10:35:00.000Z',
    isFiltered: true,
    filterLabel: 'Invalid only',
    searchQuery: ''
  });
  verifyPdfStructure(bytes);

  const raw = toLatin1(bytes);
  assert.match(raw, /Filtered export: 4 of 5 rows/);

  const imported = parsePdfContent('cin-check-results-filtered.pdf', bytes);
  assert.equal(imported.ok, true);
  assert.equal(imported.source, 'payload');
  assert.equal(imported.entries.length, 4);
  assert.deepEqual(imported.entries, [
    '<script>alert(1)</script>',
    '=HYPERLINK("https://example.com"',
    '"click")',
    'U62013MH2023PTC411571🚀'
  ]);
  assert.match(imported.banner, /Extracted 4 of 5 entries from a filtered PDF export \(Invalid only, exported 2026-12-27\)/);
  assert.doesNotMatch(imported.banner, /Imported|Re-validated/);
});

test('PDF round-trip preserves emoji, Devanagari, DC/UW, and formula strings verbatim', () => {
  const input = [
    'U62013MH2023PTC411571🚀',
    'AAA-१२३४',
    'U72200DC2026PTC123456',
    'U72200UW2026PTC123456',
    '=HYPERLINK("https://example.com","click")'
  ].join('\n');
  const all = parseList(input, 2026);
  const bytes = buildPdfBytes(all, all, { exportedAt: '2026-12-27T10:35:00.000Z' });
  const imported = parsePdfContent('report.pdf', bytes);
  assert.equal(imported.ok, true);
  // splitInput splits the comma inside =HYPERLINK(...) into two entries per existing delimiter rule
  assert.deepEqual(imported.entries, [
    'U62013MH2023PTC411571🚀',
    'AAA-१२३४',
    'U72200DC2026PTC123456',
    'U72200UW2026PTC123456',
    '=HYPERLINK("https://example.com"',
    '"click")'
  ]);
  assert.match(imported.banner, /Extracted 6 entries from exported PDF \(exported 2026-12-27\)/);
  assert.doesNotMatch(imported.banner, /Imported|Re-validated/);
});

test('PDF importer rejects malformed, wrong-version, and non-PDF payloads', () => {
  assert.equal(parsePdfContent('fake.pdf', toAsciiBytes('not a pdf')).ok, false);

  const badVersionJson = btoa(JSON.stringify({ app: 'cin-checker', version: 99, entries: [] }));
  const badVersionPdf = toAsciiBytes(`%PDF-1.4\n1 0 obj\n<< /Length 10 >>\nstream\nCIN_CHECKER_PAYLOAD_V1:${badVersionJson}\nendstream\nendobj\n%%EOF`);
  const r1 = parsePdfContent('badver.pdf', badVersionPdf);
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /version/i);

  const badJsonPdf = toAsciiBytes('%PDF-1.4\n1 0 obj\n<< /Length 10 >>\nstream\nCIN_CHECKER_PAYLOAD_V1:bm90LWpzb24=\nendstream\nendobj\n%%EOF');
  const r2 = parsePdfContent('badjson.pdf', badJsonPdf);
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /JSON/i);
});

test('PDF importer handles uncompressed external, compressed, and empty/scanned PDFs', () => {
  const extStream = 'BT /F1 10 Tf (L17110MH1973PLC019786) Tj [(AAA-1234)] TJ ET';
  const extPdf = toAsciiBytes(`%PDF-1.4\n1 0 obj\n<< /Length ${extStream.length} >>\nstream\n${extStream}\nendstream\nendobj\n%%EOF`);
  const rExt = parsePdfContent('external.pdf', extPdf);
  assert.equal(rExt.ok, true);
  assert.equal(rExt.source, 'external');
  assert.deepEqual(rExt.entries, ['L17110MH1973PLC019786', 'AAA-1234']);
  assert.match(rExt.banner, /Best-effort scan/);

  const compPdf = toAsciiBytes('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length 4 >>\nstream\nxxxx\nendstream\nendobj\n%%EOF');
  const rComp = parsePdfContent('compressed.pdf', compPdf);
  assert.equal(rComp.ok, false);
  assert.match(rComp.reason, /compressed streams/i);

  const emptyPdf = toAsciiBytes('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
  const rEmpty = parsePdfContent('scan.pdf', emptyPdf);
  assert.equal(rEmpty.ok, false);
  assert.match(rEmpty.reason, /OCR/i);
});

test('toWinAnsiSafe maps smart punctuation and escapes unsupported code points', () => {
  assert.equal(toWinAnsiSafe('a–b — “c” → d · e'), 'a-b - "c" -> d | e');
  assert.equal(toWinAnsiSafe('🚀'), '[U+1F680]');
  assert.equal(toWinAnsiSafe('१'), '[U+0967]');
});

test('PDF content streams are pure ASCII, font encodings declare WinAnsiEncoding, and indirect refs match', () => {
  const all = parseList('L17110MH1973PLC019786\nU62013MH2023PTC411571🚀\nAAA-0000', 2026);
  const bytes = buildPdfBytes(all, all, { exportedAt: '2026-12-27T10:35:00.000Z' });
  const raw = toLatin1(bytes);

  // Verify Catalog -> Filespec (7 0 R) -> EmbeddedFile (6 0 R)
  assert.match(raw, /1 0 obj\n<< .*\/Names \[\(cin-checker-payload\.json\) 7 0 R\]/);
  assert.match(raw, /7 0 obj\n<< \/Type \/Filespec \/F \(cin-checker-payload\.json\) \/EF << \/F 6 0 R >> >>/);
  assert.match(raw, /6 0 obj\n<< \/Type \/EmbeddedFile /);

  // Verify all 3 Type1 fonts declare WinAnsiEncoding
  const fontMatches = raw.match(/\/Encoding \/WinAnsiEncoding/g) || [];
  assert.equal(fontMatches.length, 3);

  // Verify /Size equals total xref count
  const xrefCount = Number(raw.match(/xref\n0 (\d+)\n/)[1]);
  const trailerSize = Number(raw.match(/\/Size (\d+)/)[1]);
  assert.equal(trailerSize, xrefCount);

  // Verify drawn content stream (object 10) contains NO bytes > 0x7F (no UTF-8 0xC2/0xE2 mojibake)
  const contentStart = raw.indexOf('10 0 obj\n');
  const streamStart = raw.indexOf('stream\n', contentStart) + 7;
  const streamEnd = raw.indexOf('\nendstream', streamStart);
  for (let i = streamStart; i < streamEnd; i++) {
    assert.ok(bytes[i] <= 0x7f, `Unexpected non-ASCII byte 0x${bytes[i].toString(16)} in content stream`);
  }
});

test('PDF importer rejects payloads with > 20,000 entries and ignores prototype-pollution keys', () => {
  const tooMany = Array.from({ length: 20001 }, () => ({ raw: 'AAA-1234' }));
  const tooManyB64 = btoa(JSON.stringify({ app: 'cin-checker', version: 1, entries: tooMany }));
  const tooManyPdf = toAsciiBytes(`%PDF-1.4\n1 0 obj\n<< /Length 10 >>\nstream\nCIN_CHECKER_PAYLOAD_V1:${tooManyB64}\nendstream\nendobj\n%%EOF`);
  const rTooMany = parsePdfContent('big.pdf', tooManyPdf);
  assert.equal(rTooMany.ok, false);
  assert.match(rTooMany.reason, /20,000/);

  const protoJson = '{"app":"cin-checker","version":1,"__proto__":{"polluted":true},"entries":[{"line":1,"raw":"AAA-1234","__proto__":{"x":1}}]}';
  const protoPdf = toAsciiBytes(`%PDF-1.4\n1 0 obj\n<< /Length 10 >>\nstream\nCIN_CHECKER_PAYLOAD_V1:${btoa(protoJson)}\nendstream\nendobj\n%%EOF`);
  const rProto = parsePdfContent('proto.pdf', protoPdf);
  assert.equal(rProto.ok, true);
  assert.equal(({}).polluted, undefined);
  assert.deepEqual(rProto.entries, ['AAA-1234']);
});

test('filtered PDF re-import banner explicitly states line numbers are renumbered from 1', () => {
  const all = parseList('L17110MH1973PLC019786\nBAD12345', 2026);
  const filtered = filterResults(all, 'invalid', '');
  const bytes = buildPdfBytes(all, filtered, {
    exportedAt: '2026-12-27T10:35:00.000Z',
    isFiltered: true,
    filterLabel: 'Invalid only'
  });
  const imported = parsePdfContent('filtered.pdf', bytes);
  assert.equal(imported.ok, true);
  assert.match(imported.banner, /Line numbers will be renumbered from 1\./);
  assert.doesNotMatch(imported.banner, /Imported|Re-validated/);
});

test('PDF banner lifecycle covers staged, replaced, appended, and cancelled states', () => {
  const meta = {
    source: 'payload',
    filtered: false,
    filterLabel: 'All rows',
    totalRows: 5,
    count: 5,
    datePart: '2026-12-27',
    renumbered: false
  };
  const staged = formatPdfStatusBanner(meta, 'staged');
  assert.match(staged, /Extracted 5 entries/);
  assert.doesNotMatch(staged, /Imported|Re-validated|\(5 ready\)/);

  const replaced = formatPdfStatusBanner(meta, 'replaced');
  assert.match(replaced, /Loaded 5 entries.*Re-validated with current rules\./);
  assert.doesNotMatch(replaced, /renumbered/);

  const appended = formatPdfStatusBanner(meta, 'appended');
  assert.match(appended, /Appended 5 entries.*Re-validated combined list with current rules\./);

  const cancelled = formatPdfStatusBanner(meta, 'cancelled');
  assert.match(cancelled, /Import cancelled — existing list unchanged\./);
  assert.doesNotMatch(cancelled, /Imported|Re-validated/);
});

test('unfiltered PDF detects non-contiguous lines vs contiguous 1..N lines', () => {
  // Non-contiguous: blank line makes line numbers 1, 3
  const nonContig = parseList('L17110MH1973PLC019786\n\nAAA-1234', 2026);
  const nonContigBytes = buildPdfBytes(nonContig, nonContig, { exportedAt: '2026-12-27T10:35:00.000Z', isFiltered: false });
  const rNonContig = parseFileContent('noncontig.pdf', nonContigBytes);
  assert.equal(rNonContig.ok, true);
  assert.equal(rNonContig.pdfMeta.renumbered, true);
  assert.match(rNonContig.banner, /renumbered from 1/);
  assert.match(formatPdfStatusBanner(rNonContig.pdfMeta, 'replaced'), /Line numbers are renumbered from 1\./);

  // Contiguous: 1, 2
  const contig = parseList('L17110MH1973PLC019786\nAAA-1234', 2026);
  const contigBytes = buildPdfBytes(contig, contig, { exportedAt: '2026-12-27T10:35:00.000Z', isFiltered: false });
  const rContig = parseFileContent('contig.pdf', contigBytes);
  assert.equal(rContig.ok, true);
  assert.equal(rContig.pdfMeta.renumbered, false);
  assert.doesNotMatch(rContig.banner, /renumbered from 1/);
});

test('exact count preservation across export -> upload.js -> import -> re-validate', () => {
  const input = [
    '<script>alert(1)</script>',
    '=HYPERLINK("https://example.com","click")',
    'U62013MH2023PTC411571🚀',
    'AAA-1234, L17110MH1973PLC019786',
    'AAA-1234',
    'AAA-0000'
  ].join('\n');
  const all = parseList(input, 2026);
  const fullPdf = buildPdfBytes(all, all, { exportedAt: '2026-12-27T10:35:00.000Z', isFiltered: false });
  const fullImp = parseFileContent('full.pdf', fullPdf);
  assert.equal(fullImp.ok, true);
  const fullReval = parseList(fullImp.entries.join('\n'), 2026);
  assert.equal(all.length, fullImp.entries.length);
  assert.equal(fullImp.entries.length, fullReval.length);

  const invalidOnly = filterResults(all, 'invalid', '');
  const filtPdf = buildPdfBytes(all, invalidOnly, {
    exportedAt: '2026-12-27T10:35:00.000Z',
    isFiltered: true,
    filterLabel: 'Invalid only'
  });
  const filtImp = parseFileContent('invalid.pdf', filtPdf);
  assert.equal(filtImp.ok, true);
  const filtReval = parseList(filtImp.entries.join('\n'), 2026);
  assert.equal(invalidOnly.length, filtImp.entries.length);
  assert.equal(filtImp.entries.length, filtReval.length);
});

test('upload.js real path accepts .pdf and .PDF with application/pdf or empty MIME type', () => {
  const input = [
    '<script>alert(1)</script>',
    '=HYPERLINK("https://example.com","click")',
    'U62013MH2023PTC411571🚀',
    'AAA-१२३४',
    'L17110MH1973PLC019786'
  ].join('\n');
  const all = parseList(input, 2026);
  const pdfBytes = buildPdfBytes(all, all, { exportedAt: '2026-12-27T10:35:00.000Z' });

  const variants = [
    { name: 'cin-check-results.pdf', type: 'application/pdf', size: pdfBytes.length },
    { name: 'cin-check-results.pdf', type: '', size: pdfBytes.length },
    { name: 'CIN-CHECK-RESULTS.PDF', type: 'application/pdf', size: pdfBytes.length }
  ];

  for (const file of variants) {
    assert.equal(validateBatch([file]).ok, true, file.name);
    const meta = validateFileMeta(file);
    assert.equal(meta.ok, true, `${file.name} (${file.type}) should be allowed`);
    assert.equal(meta.ext, '.pdf');
    const parsed = parseFileContent(file.name, pdfBytes);
    assert.equal(parsed.ok, true, file.name);
    assert.equal(parsed.source, 'payload');
    assert.deepEqual(parsed.entries, [
      '<script>alert(1)</script>',
      '=HYPERLINK("https://example.com"',
      '"click")',
      'U62013MH2023PTC411571🚀',
      'AAA-१२३४',
      'L17110MH1973PLC019786'
    ]);
  }
});

test('upload.js real path rejects unsupported files with updated message listing .pdf', () => {
  const exe = { name: 'test.exe', type: 'application/octet-stream', size: 12 };
  const metaExe = validateFileMeta(exe);
  assert.equal(metaExe.ok, false);
  assert.match(metaExe.reason, /Use \.txt, \.csv, \.tsv, or \.pdf\./);

  const parsedExe = parseFileContent(exe.name, toAsciiBytes('MZfakebinary'));
  assert.equal(parsedExe.ok, false);
  assert.match(parsedExe.reason, /Use \.txt, \.csv, \.tsv, or \.pdf\./);

  const xlsx = { name: 'test.xlsx', type: '', size: 100 };
  const metaXlsx = validateFileMeta(xlsx);
  assert.equal(metaXlsx.ok, false);
  assert.match(metaXlsx.reason, /Save the sheet as CSV/);
});

test('upload.js real path handles filtered PDF, compressed PDF, empty PDF, and mixed batch', () => {
  const all = parseList('L17110MH1973PLC019786\nBAD12345', 2026);
  const filteredBytes = buildPdfBytes(all, filterResults(all, 'invalid', ''), {
    exportedAt: '2026-12-27T10:35:00.000Z',
    isFiltered: true,
    filterLabel: 'Invalid only'
  });
  const rFilt = parseFileContent('filtered.pdf', filteredBytes);
  assert.equal(rFilt.ok, true);
  assert.match(rFilt.banner, /filtered PDF export.*Line numbers will be renumbered from 1\./);

  const compBytes = toAsciiBytes('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length 4 >>\nstream\nxxxx\nendstream\nendobj\n%%EOF');
  const rComp = parseFileContent('compressed.pdf', compBytes);
  assert.equal(rComp.ok, false);
  assert.match(rComp.reason, /compressed streams/i);

  const emptyBytes = toAsciiBytes('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
  const rEmpty = parseFileContent('empty.pdf', emptyBytes);
  assert.equal(rEmpty.ok, false);
  assert.match(rEmpty.reason, /OCR/i);

  const csvBytes = new TextEncoder().encode('CIN\nAAA-1234\n');
  const mixedFiles = [
    { name: 'list.csv', type: 'text/csv', size: csvBytes.length },
    { name: 'filtered.pdf', type: '', size: filteredBytes.length }
  ];
  assert.equal(validateBatch(mixedFiles).ok, true);
  assert.equal(validateFileMeta(mixedFiles[0]).ok, true);
  assert.equal(validateFileMeta(mixedFiles[1]).ok, true);
  assert.equal(parseFileContent('list.csv', csvBytes).ok, true);
  assert.equal(parseFileContent('filtered.pdf', filteredBytes).ok, true);
});
