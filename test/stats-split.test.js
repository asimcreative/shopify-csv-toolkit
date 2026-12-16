import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProductCsv } from '../src/product-csv.js';
import { parseCsv } from '../src/csv.js';
import { computeStats } from '../src/stats.js';
import { parseSize, splitCsv } from '../src/split.js';
import { csvText, fixture } from './helpers.js';

const load = () => ProductCsv.fromFile(fixture('products.csv'));

test('stats on the fixture', async () => {
  const s = computeStats(await load());
  assert.equal(s.rows, 10);
  assert.equal(s.products, 4);
  assert.equal(s.variants, 9);
  assert.equal(s.imageRows, 5);
  assert.equal(s.productsWithoutImages, 1);
  assert.equal(s.variantsWithoutSku, 3);
  assert.deepEqual(s.vendors, [
    { name: 'Asim Apparel', count: 2 },
    { name: 'Clay Works', count: 1 },
    { name: 'Karachi Leather Co', count: 1 },
  ]);
  assert.equal(s.types.length, 4);
  assert.deepEqual(s.statuses, [
    { name: 'active', count: 3 },
    { name: 'draft', count: 1 },
  ]);
  assert.equal(s.onSale, 4);
  assert.deepEqual(s.price, { min: '899.50', max: '5000.00', average: '2205.11', median: '1999.00', counted: 9 });
});

test('out of stock counts tracked variants at 0 or below only', async () => {
  const s = computeStats(await load());
  assert.equal(s.inventory.tracked, 6, 'gift cards are not tracked');
  assert.equal(s.inventory.outOfStock, 2);
  assert.deepEqual(
    s.inventory.outOfStockVariants.map((v) => v.sku),
    ['WAL-001', 'MUG-BLU'],
  );
});

test('stats degrade gracefully when columns are missing', () => {
  const s = computeStats(new ProductCsv(parseCsv('Handle,Title\na,A\nb,B\n')));
  assert.equal(s.products, 2);
  assert.equal(s.variants, 0);
  assert.equal(s.inventory, null);
  assert.equal(s.statuses, null);
  assert.equal(s.variantsWithoutSku, null);
  assert.deepEqual(s.price, { min: null, max: null, average: null, median: null, counted: 0 });
});

test('split keeps every product whole and in order', async () => {
  const csv = await load();
  const { chunks, oversized } = splitCsv(csv, { rows: 4 });
  assert.deepEqual(chunks.map((c) => c.rows.length), [4, 3, 3]);
  assert.deepEqual(chunks.map((c) => c.groups().map((g) => g.handle)), [
    ['classic-tee'],
    ['leather-wallet', 'ceramic-mug'],
    ['gift-card'],
  ]);
  assert.deepEqual(oversized, []);

  // Integrity: concatenating the chunks gives back the original rows.
  assert.deepEqual(chunks.flatMap((c) => c.rows), csv.rows);
  // Each chunk keeps the header, BOM and line endings.
  for (const c of chunks) {
    const text = c.toString();
    assert.ok(text.startsWith('﻿Handle,Title,Body (HTML),'));
    assert.ok(text.includes('\r\n'));
    assert.deepEqual(parseCsv(text).headers, csv.headers);
  }
});

test('no handle appears in more than one chunk', async () => {
  const csv = await load();
  for (const rows of [1, 2, 3, 5, 7, 100]) {
    const { chunks } = splitCsv(csv, { rows });
    const seen = new Set();
    for (const c of chunks) {
      for (const g of c.groups()) {
        assert.ok(!seen.has(g.handle), `rows=${rows}: ${g.handle} split across files`);
        seen.add(g.handle);
      }
    }
    assert.equal(chunks.reduce((n, c) => n + c.rows.length, 0), csv.rows.length);
  }
});

test('a product bigger than the limit gets its own file and is reported', async () => {
  const { chunks, oversized } = splitCsv(await load(), { rows: 3 });
  assert.deepEqual(chunks.map((c) => c.rows.length), [4, 3, 3]);
  assert.deepEqual(oversized.map((o) => [o.handle, o.rows]), [['classic-tee', 4]]);
});

test('scattered rows of one product are gathered into the same chunk', () => {
  const csv = new ProductCsv(
    parseCsv(
      csvText([
        ['Handle', 'Title', 'Variant SKU'],
        ['a', 'A', 'A1'],
        ['b', 'B', 'B1'],
        ['a', '', 'A2'],
        ['c', 'C', 'C1'],
      ]),
    ),
  );
  const { chunks } = splitCsv(csv, { rows: 2 });
  assert.deepEqual(chunks.map((c) => c.rows.map((r) => r[2])), [['A1', 'A2'], ['B1', 'C1']]);
});

test('split by size keeps every file under the limit when possible', async () => {
  const csv = await load();
  const maxBytes = 1600;
  const { chunks, oversized } = splitCsv(csv, { maxBytes });
  assert.deepEqual(oversized, []);
  for (const c of chunks) assert.ok(Buffer.byteLength(c.toString()) <= maxBytes, `${Buffer.byteLength(c.toString())} > ${maxBytes}`);
  assert.deepEqual(chunks.flatMap((c) => c.rows), csv.rows);
});

test('split needs a limit; parseSize understands units', async () => {
  const csv = await load();
  assert.throws(() => splitCsv(csv, {}), /--rows/);
  assert.throws(() => splitCsv(csv, { rows: 0 }), /positive/);
  assert.equal(parseSize('500'), 500);
  assert.equal(parseSize('2KB'), 2048);
  assert.equal(parseSize('1.5mb'), 1572864);
  assert.throws(() => parseSize('big'), /Invalid size/);
});
