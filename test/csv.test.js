import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { CsvError, detectEol, parseCsv, readCsvFile, stringifyCsv } from '../src/csv.js';
import { fixture, tempDir } from './helpers.js';

test('round-trips the fixture byte for byte (BOM, CRLF, multiline HTML)', async () => {
  const text = await readFile(fixture('products.csv'), 'utf8');
  const parsed = parseCsv(text);
  assert.equal(parsed.bom, true);
  assert.equal(parsed.eol, '\r\n');
  assert.equal(stringifyCsv(parsed, parsed), text);
});

test('keeps embedded newlines, quotes and commas inside Body (HTML)', async () => {
  const { headers, rows } = await readCsvFile(fixture('products.csv'));
  const body = rows[0][headers.indexOf('Body (HTML)')];
  assert.equal(
    body,
    '<p>Soft 100% cotton tee, pre-shrunk.</p>\n<ul>\n  <li>Fabric: 180 GSM, "combed" cotton</li>\n  <li>Fit: regular, true to size</li>\n</ul>',
  );
  const mug = rows.find((r) => r[0] === 'ceramic-mug');
  assert.equal(mug[headers.indexOf('Body (HTML)')], '<p>350 ml stoneware mug.\r\nDishwasher safe, microwave safe.</p>');
});

test('strips the BOM from the first header', () => {
  const { headers, bom } = parseCsv('﻿Handle,Title\nx,y\n');
  assert.equal(headers[0], 'Handle');
  assert.equal(bom, true);
  assert.equal(stringifyCsv({ headers, rows: [['x', 'y']] }, { bom: false }), 'Handle,Title\nx,y\n');
});

test('preserves column order, unknown columns and leading zeros', () => {
  const text = 'Custom Thing,Handle,Variant Barcode,Variant Price\n keep  spaces ,a,0012,10\n';
  const parsed = parseCsv(text);
  assert.deepEqual(parsed.headers, ['Custom Thing', 'Handle', 'Variant Barcode', 'Variant Price']);
  assert.deepEqual(parsed.rows[0], [' keep  spaces ', 'a', '0012', '10']);
  assert.equal(stringifyCsv(parsed, parsed), text);
});

test('quotes fields with a line break even when the record separator differs', () => {
  const out = stringifyCsv({ headers: ['a', 'b'], rows: [['x\ny', 'p\rq']] }, { eol: '\r\n' });
  assert.equal(out, 'a,b\r\n"x\ny","p\rq"\r\n');
  assert.deepEqual(parseCsv(out).rows, [['x\ny', 'p\rq']]);
});

test('pads short rows and keeps extra cells when writing', () => {
  const out = stringifyCsv({ headers: ['a', 'b', 'c'], rows: [['1'], ['1', '2', '3', '4']] });
  assert.equal(out, 'a,b,c\n1,,\n1,2,3,4\n');
});

test('skips blank lines', () => {
  assert.equal(parseCsv('a,b\n\n1,2\n\n\n').rows.length, 1);
});

test('detectEol ignores line breaks inside quotes', () => {
  assert.equal(detectEol('"a\nb",c\r\n1,2\r\n'), '\r\n');
  assert.equal(detectEol('a,b\n'), '\n');
  assert.equal(detectEol('a,b'), '\n');
});

test('reports unclosed quotes and empty files as CsvError', () => {
  assert.throws(() => parseCsv('a,b\n"open,1\n'), (err) => err instanceof CsvError && /Quote Not Closed/i.test(err.message));
  assert.throws(() => parseCsv(''), CsvError);
  assert.throws(() => parseCsv('﻿'), CsvError);
});

test('rejects UTF-16 files with a helpful message', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'utf16.csv');
  await writeFile(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Handle\r\n', 'utf16le')]));
  await assert.rejects(readCsvFile(file), /UTF-16.*CSV UTF-8/);
  await assert.rejects(readCsvFile(path.join(dir, 'missing.csv')), /File not found/);
});
