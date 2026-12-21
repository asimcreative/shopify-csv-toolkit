import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv, stringifyCsv } from '../src/csv.js';
import { updatePrices } from '../src/price.js';
import { COLUMNS, NEW_NAMES, ProductCsv } from '../src/product-csv.js';
import { splitCsv } from '../src/split.js';
import { computeStats } from '../src/stats.js';
import { validate } from '../src/validate.js';
import { csvText, fixture } from './helpers.js';

/** A fixture with every renamed header replaced by the name Shopify uses now. */
async function withNewNames(name) {
  const csv = await ProductCsv.fromFile(fixture(name));
  const headers = csv.headers.map((h) => NEW_NAMES[h] ?? h);
  assert.notDeepEqual(headers, csv.headers);
  return new ProductCsv({ ...csv, headers });
}

test('files with the current Shopify column names give the same results as the older ones', async () => {
  const older = await ProductCsv.fromFile(fixture('products.csv'));
  const current = await withNewNames('products.csv');

  assert.equal(current.headers[0], 'URL handle');
  assert.deepEqual(validate(current), validate(older));
  assert.deepEqual(computeStats(current), computeStats(older));

  const opts = { decrease: '15%', roundTo: '9', filters: ['tag=sale', 'sku!=TEE-BLK-S'], keepCompare: true };
  const repriced = updatePrices(current, opts);
  assert.ok(repriced.changes.length > 0);
  assert.deepEqual(repriced.changes, updatePrices(older, opts).changes);
  // The header is written back as it was, not translated.
  assert.equal(stringifyCsv(repriced.csv).split(',')[0], 'URL handle');

  const rowsPerPart = (csv) => splitCsv(csv, { rows: 4 }).chunks.map((c) => c.rows.length);
  assert.deepEqual(rowsPerPart(current), rowsPerPart(older));
});

test('issues name the column as it is written in the file', async () => {
  const codes = (list) => list.map((i) => `${i.row}:${i.code}`);
  const older = validate(await ProductCsv.fromFile(fixture('invalid.csv')));
  const current = validate(await withNewNames('invalid.csv'));

  assert.deepEqual(codes(current.errors), codes(older.errors));
  assert.deepEqual(codes(current.warnings), codes(older.warnings));
  assert.equal(older.errors[0].column, 'Variant Price');
  assert.equal(current.errors[0].column, 'Price');
  assert.match(current.warnings.find((w) => w.code === 'not-boolean').message, /^Published on online store should be/);
});

test('when a file has both names, the older one is read', () => {
  const csv = new ProductCsv(parseCsv(csvText([['Handle', 'Title', 'Price', 'Variant Price'], ['a', 'A', '5', '10']])));
  assert.equal(csv.get(csv.rows[0], COLUMNS.price), '10');
  assert.equal(csv.label(COLUMNS.price), 'Variant Price');
});
