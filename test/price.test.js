import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProductCsv } from '../src/product-csv.js';
import { parseCsv } from '../src/csv.js';
import { updatePrices } from '../src/price.js';
import { csvText, fixture } from './helpers.js';

const load = () => ProductCsv.fromFile(fixture('products.csv'));
const priceOf = (csv, sku) => csv.get(csv.rows.find((r) => csv.get(r, 'Variant SKU') === sku), 'Variant Price');
const compareOf = (csv, sku) => csv.get(csv.rows.find((r) => csv.get(r, 'Variant SKU') === sku), 'Variant Compare At Price');
const pricesByRow = (csv) => csv.rows.map((r) => csv.get(r, 'Variant Price'));

test('increase by percentage with rounding to 99', async () => {
  const src = await load();
  const { csv, summary } = updatePrices(src, { increase: '10%', roundTo: '99' });
  assert.deepEqual(pricesByRow(csv), ['2199.00', '2199.00', '2399.00', '', '3799', '999.00', '999.00', '1199.00', '2799.00', '5599.00']);
  assert.equal(summary.variantsUpdated, 9);
  assert.equal(summary.skippedEmpty, 1);
});

test('decrease rounds down so the discount is at least what was asked', async () => {
  const { csv } = updatePrices(await load(), { decrease: '20%', roundTo: '9' });
  assert.equal(priceOf(csv, 'TEE-BLK-S'), '1599.00'); // 1599.20 -> 1599
  assert.equal(priceOf(csv, 'TEE-BLK-L'), '1679.00'); // 1679.20 -> 1679
  assert.equal(priceOf(csv, 'WAL-001'), '2759'); // 2760 -> 2759
});

test('no rounding keeps cents and the original decimal style', async () => {
  const { csv } = updatePrices(await load(), { increase: '7.5%' });
  assert.equal(priceOf(csv, 'MUG-WHT'), '966.96'); // 899.50 * 1.075 = 966.9625
  assert.equal(priceOf(csv, 'WAL-001'), '3708.75'); // 3450 * 1.075
  assert.equal(priceOf(csv, 'TEE-BLK-S'), '2148.93'); // 1999 * 1.075 = 2148.925 -> half up
});

test('fixed amount and set', async () => {
  const plus = updatePrices(await load(), { increase: '100' }).csv;
  assert.equal(priceOf(plus, 'TEE-BLK-S'), '2099.00');
  const set = updatePrices(await load(), { set: '1500', filters: ['type=Kitchen'] }).csv;
  assert.equal(priceOf(set, 'MUG-WHT'), '1500.00');
  assert.equal(priceOf(set, 'TEE-BLK-S'), '1999.00');
});

test('image-only rows and other empty price cells are never touched', async () => {
  const src = await load();
  const { csv } = updatePrices(src, { set: '10' });
  const imageRow = 3; // 4th data row: classic-tee image-only row
  assert.deepEqual(csv.rows[imageRow], src.rows[imageRow]);
  assert.equal(csv.get(csv.rows[imageRow], 'Variant Price'), '');
});

test('only price cells change; every other cell and unknown column is preserved', async () => {
  const src = await load();
  const { csv } = updatePrices(src, { increase: '10%' });
  const priceCol = src.col('Variant Price');
  src.rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (c !== priceCol) assert.equal(csv.rows[r][c], cell, `row ${r} col ${src.headers[c]}`);
    }),
  );
  assert.deepEqual(csv.headers, src.headers);
  assert.equal(csv.bom, true);
  assert.equal(csv.eol, '\r\n');
});

test('does not modify the source object', async () => {
  const src = await load();
  const before = JSON.stringify(src.rows);
  updatePrices(src, { increase: '50%' });
  assert.equal(JSON.stringify(src.rows), before);
});

test('filters: vendor, tag, type, sku, handle and negation (AND-ed, case-insensitive)', async () => {
  const src = await load();
  const changed = (filters) => updatePrices(src, { increase: '10%', filters }).changes.map((c) => c.sku ?? c.handle);

  assert.deepEqual(changed(['vendor=asim apparel']), ['TEE-BLK-S', 'TEE-BLK-M', 'TEE-BLK-L', 'gift-card', 'gift-card', 'gift-card']);
  assert.deepEqual(changed(['tag=gifts']), ['WAL-001', 'MUG-WHT', 'MUG-BLU']);
  assert.deepEqual(changed(['tag=gift']), [], 'tags match whole tags only');
  assert.deepEqual(changed(['type=kitchen']), ['MUG-WHT', 'MUG-BLU']);
  assert.deepEqual(changed(['sku=tee-blk-m']), ['TEE-BLK-M']);
  assert.deepEqual(changed(['handle=leather-wallet']), ['WAL-001']);
  assert.deepEqual(changed(['vendor=Asim Apparel', 'tag!=gift card']), ['TEE-BLK-S', 'TEE-BLK-M', 'TEE-BLK-L']);
  assert.deepEqual(changed(['status=draft']), ['MUG-WHT', 'MUG-BLU']);
});

test('variant rows inherit product-level filter fields from the first row', async () => {
  const src = await load();
  const { changes, summary } = updatePrices(src, { decrease: '10%', filters: ['tag=sale'] });
  assert.deepEqual(changes.map((c) => c.row), [2, 3, 4]);
  assert.equal(summary.filteredOut, 6);
});

test('--keep-compare sets compare-at to the old price on drops, keeping a higher existing one', async () => {
  const { csv, summary } = updatePrices(await load(), { decrease: '10%', keepCompare: true });
  assert.equal(compareOf(csv, 'TEE-BLK-S'), '2499.00', 'existing higher compare-at kept');
  assert.equal(compareOf(csv, 'TEE-BLK-L'), '2099.00', 'empty compare-at becomes old price');
  assert.equal(compareOf(csv, 'MUG-WHT'), '999.00', 'existing 999 > old 899.50 kept');
  assert.equal(compareOf(csv, 'WAL-001'), '3450');
  assert.equal(summary.compareSet, 5); // TEE-BLK-L, WAL-001 and the three gift cards
});

test('--keep-compare does nothing on increases', async () => {
  const { csv, summary } = updatePrices(await load(), { increase: '10%', keepCompare: true });
  assert.equal(compareOf(csv, 'TEE-BLK-L'), '');
  assert.equal(summary.compareNotSet, 9);
});

test('--scale-compare applies the same change and rounding to compare-at', async () => {
  const { csv, summary } = updatePrices(await load(), { increase: '10%', roundTo: '99', scaleCompare: true });
  assert.equal(priceOf(csv, 'TEE-BLK-S'), '2199.00');
  assert.equal(compareOf(csv, 'TEE-BLK-S'), '2799.00'); // 2748.90 -> 2799
  assert.equal(compareOf(csv, 'TEE-BLK-L'), '', 'empty compare-at stays empty');
  assert.equal(summary.compareScaled, 4);
  assert.equal(summary.compareBelowPrice, 0);
});

test('reports compare-at prices that end up at or below the new price', async () => {
  const { summary } = updatePrices(await load(), { increase: '10%', roundTo: '99' });
  assert.equal(summary.compareBelowPrice, 2); // mugs: 999.00 compare-at vs 999.00 price
});

test('zero prices stay zero and invalid prices are skipped and listed', () => {
  const csv = new ProductCsv(
    parseCsv(csvText([['Handle', 'Title', 'Variant Price'], ['free', 'Free sticker', '0.00'], ['bad', 'Bad', 'Rs 50'], ['ok', 'Ok', '100']])),
  );
  const { csv: out, summary, skipped } = updatePrices(csv, { increase: '10%', roundTo: '9' });
  assert.deepEqual(pricesByRow(out), ['0.00', 'Rs 50', '119']);
  assert.equal(summary.skippedZero, 1);
  assert.equal(summary.skippedInvalid, 1);
  assert.deepEqual(skipped, [{ row: 3, handle: 'bad', price: 'Rs 50', reason: 'not a valid price' }]);
});

test('a fixed decrease larger than the price clamps to 0 and is counted', () => {
  const csv = new ProductCsv(
    parseCsv(csvText([['Handle', 'Title', 'Variant Price'], ['pin', 'Pin', '120'], ['cap', 'Cap', '900'], ['free', 'Free', '0']])),
  );
  const { csv: out, summary } = updatePrices(csv, { decrease: '150' });
  assert.deepEqual(pricesByRow(out), ['0', '750', '0']);
  assert.equal(summary.droppedToZero, 1, 'only the pin; the free item was already 0');
  assert.equal(updatePrices(csv, { set: '0' }).summary.droppedToZero, 0, '--set 0 is deliberate');
});

test('rejects invalid option combinations', async () => {
  const src = await load();
  assert.throws(() => updatePrices(src, {}), /exactly one/);
  assert.throws(() => updatePrices(src, { increase: '1%', set: '5' }), /exactly one/);
  assert.throws(() => updatePrices(src, { increase: '1%', roundTo: '95' }), /--round-to/);
  assert.throws(() => updatePrices(src, { increase: '1%', keepCompare: true, scaleCompare: true }), /either/);
  assert.throws(() => updatePrices(src, { set: '5', scaleCompare: true }), /--scale-compare/);
  assert.throws(() => updatePrices(src, { increase: '1%', filters: ['colour=red'] }), /Unknown filter key/);
  assert.throws(() => updatePrices(src, { increase: '1%', filters: ['vendor'] }), /Invalid filter/);
  const noPrice = new ProductCsv(parseCsv('Handle,Title\na,A\n'));
  assert.throws(() => updatePrices(noPrice, { increase: '1%' }), /No "Variant Price" or "Price" column/);
});
