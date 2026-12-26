import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_FILES,
  MAX_TOTAL_BYTES,
  MAX_ENTRIES,
  validateBatch,
  validateFileMeta,
  decodeBytes,
  detectDelimiter,
  parseDelimited,
  detectColumn,
  extractColumnEntries,
  parseFileContent,
  mergeWithEntryLimit
} from '../js/upload.js';

const utf8 = (s) => new TextEncoder().encode(s);

function toUtf16LeWithBom(str) {
  const buf = new Uint8Array(2 + str.length * 2);
  buf[0] = 0xff;
  buf[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    buf[2 + i * 2] = code & 0xff;
    buf[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return buf;
}

function toUtf16BeWithBom(str) {
  const buf = new Uint8Array(2 + str.length * 2);
  buf[0] = 0xfe;
  buf[1] = 0xff;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    buf[2 + i * 2] = (code >> 8) & 0xff;
    buf[2 + i * 2 + 1] = code & 0xff;
  }
  return buf;
}

test('validateBatch enforces 5-file limit', () => {
  const five = Array.from({ length: MAX_FILES }, (_, i) => ({ name: `f${i}.txt`, size: 10 }));
  assert.equal(validateBatch(five).ok, true);
  const six = [...five, { name: 'f5.txt', size: 10 }];
  const res = validateBatch(six);
  assert.equal(res.ok, false);
  assert.match(res.reason, /Maximum is 5/);
});

test('validateBatch enforces 2 MB total limit', () => {
  const okFiles = [{ name: 'a.csv', size: MAX_TOTAL_BYTES }];
  assert.equal(validateBatch(okFiles).ok, true);
  const overFiles = [
    { name: 'a.csv', size: 1024 * 1024 },
    { name: 'b.csv', size: 1024 * 1024 + 1 }
  ];
  const res = validateBatch(overFiles);
  assert.equal(res.ok, false);
  assert.match(res.reason, /2 MB/);
});

test('validateFileMeta rejects Excel and unsupported types', () => {
  assert.match(validateFileMeta({ name: 'list.xlsx', size: 100 }).reason, /Save the sheet as CSV/);
  assert.match(validateFileMeta({ name: 'list.xls', size: 100 }).reason, /Save the sheet as CSV/);
  assert.equal(validateFileMeta({ name: 'photo.png', size: 100 }).ok, false);
  assert.match(validateFileMeta({ name: 'empty.txt', size: 0 }).reason, /empty/i);
});

test('decodeBytes handles UTF-8 BOM, UTF-16 LE/BE BOM, windows-1252, and binary NUL', () => {
  const bomUtf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('L17110MH1973PLC019786')]);
  const r1 = decodeBytes(bomUtf8);
  assert.equal(r1.ok, true);
  assert.equal(r1.text, 'L17110MH1973PLC019786');

  const r2 = decodeBytes(toUtf16LeWithBom('CIN\nL17110MH1973PLC019786'));
  assert.equal(r2.ok, true);
  assert.equal(r2.encoding, 'utf-16le');
  assert.match(r2.text, /L17110MH1973PLC019786/);

  const r3 = decodeBytes(toUtf16BeWithBom('CIN\nAAA-1234'));
  assert.equal(r3.ok, true);
  assert.equal(r3.encoding, 'utf-16be');
  assert.match(r3.text, /AAA-1234/);

  // 0x93 / 0x94 smart quotes in windows-1252 (invalid UTF-8)
  const win1252 = new Uint8Array([0x93, ...utf8('Acme'), 0x94]);
  const r4 = decodeBytes(win1252);
  assert.equal(r4.ok, true);
  assert.equal(r4.encoding, 'windows-1252');

  const bin = new Uint8Array([0x41, 0x00, 0x42]);
  const r5 = decodeBytes(bin);
  assert.equal(r5.ok, false);
  assert.match(r5.reason, /binary/i);
});

test('parseDelimited handles quoted commas, escaped quotes, and embedded newlines', () => {
  const csv = 'Name,CIN,Notes\n"Acme, Pvt ""Ltd""",L17110MH1973PLC019786,"Line 1\nLine 2"\nBeta,AAA-1234,ok\n';
  const rows = parseDelimited(csv, ',');
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'Acme, Pvt "Ltd"');
  assert.equal(rows[1][2], 'Line 1\nLine 2');
  assert.equal(rows[2][1], 'AAA-1234');
});

test('detectDelimiter handles semicolon and tab files', () => {
  assert.equal(detectDelimiter('Name;CIN\nAcme;L17110MH1973PLC019786', '.csv'), ';');
  assert.equal(detectDelimiter('Name\tCIN\nAcme\tAAA-1234', '.tsv'), '\t');
});

test('detectColumn picks exact header, detects two CIN columns, and flags no matches', () => {
  const single = detectColumn([
    ['Company', 'CIN'],
    ['Acme', 'BADVALUE']
  ]);
  assert.equal(single.status, 'selected');
  assert.equal(single.index, 1);

  const two = detectColumn([
    ['Old CIN', 'New CIN', 'CIN', 'LLPIN'],
    ['L17110MH1973PLC019786', 'U72200KA2015PTC123456', 'L17110MH1973PLC019786', 'AAA-1234']
  ]);
  assert.equal(two.status, 'ambiguous');

  const none = detectColumn([
    ['Name', 'City'],
    ['Acme', 'Mumbai']
  ]);
  assert.equal(none.status, 'ambiguous');
});

test('extractColumnEntries never skips wrong first row and keeps invalid values', () => {
  const rows = [
    ['U72200KA2015ABC123456'],
    [''],
    ['L17110MH1973PLC019786'],
    ['   ']
  ];
  const res = extractColumnEntries(rows, 0);
  assert.equal(res.headerSkipped, false);
  assert.deepEqual(res.entries, ['U72200KA2015ABC123456', 'L17110MH1973PLC019786']);
  assert.equal(res.skippedEmpty, 2);
});

test('extractColumnEntries warns when cells contain commas, semicolons, or tabs', () => {
  const rows = [
    ['CIN'],
    ['L17110MH1973PLC019786, U72200KA2015PTC123456'],
    ['AAA-1234;AAB-1234']
  ];
  const res = extractColumnEntries(rows, 0);
  assert.equal(res.headerSkipped, true);
  assert.equal(res.delimiterWarningCount, 2);
});

test('parseFileContent keeps non-blank lines from TXT', () => {
  const res = parseFileContent('list.txt', utf8('AAA-1234\n\n  BADVALUE  \n'));
  assert.equal(res.ok, true);
  assert.deepEqual(res.entries, ['AAA-1234', 'BADVALUE']);
  assert.equal(res.skippedEmpty, 1);
});

test('mergeWithEntryLimit enforces 10,000 limit across final textarea content', () => {
  const many = Array.from({ length: MAX_ENTRIES }, () => 'AAA-1234');
  assert.equal(mergeWithEntryLimit('', many, 'replace').ok, true);
  assert.equal(mergeWithEntryLimit('AAB-1234', many, 'append').ok, false);
  assert.equal(mergeWithEntryLimit('', [...many, 'AAB-1234'], 'replace').ok, false);
});
test('treats "CIN Numbers" and "CIN/LLPIN Number" as exact headers', () => {
  const r1 = detectColumn([['Company', 'CIN Numbers'], ['Acme', 'BAD123']]);
  assert.equal(r1.status, 'selected');
  assert.equal(r1.index, 1);
  assert.equal(extractColumnEntries([['CIN Numbers'], ['BAD123']], 0).headerSkipped, true);

  const r2 = detectColumn([['Company', 'CIN/LLPIN Number'], ['Acme', 'AAA-1234']]);
  assert.equal(r2.status, 'selected');
  assert.equal(r2.index, 1);
  assert.equal(extractColumnEntries([['CIN/LLPIN Number'], ['AAA-1234']], 0).headerSkipped, true);
});
