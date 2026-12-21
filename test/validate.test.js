import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProductCsv } from '../src/product-csv.js';
import { parseCsv } from '../src/csv.js';
import { validate } from '../src/validate.js';
import { csvText, fixture } from './helpers.js';

const fromRows = (rows) => new ProductCsv(parseCsv(csvText(rows)));
const codes = (issues) => issues.map((i) => `${i.row}:${i.code}`);

test('a clean export passes with no issues', async () => {
  const report = validate(await ProductCsv.fromFile(fixture('products.csv')));
  assert.equal(report.ok, true);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(report.summary, { rows: 10, products: 4, variants: 9, errors: 0, warnings: 0 });
});

test('finds every planted problem with spreadsheet row numbers', async () => {
  const report = validate(await ProductCsv.fromFile(fixture('invalid.csv')));
  assert.equal(report.ok, false);
  assert.deepEqual(codes(report.errors), [
    '3:price-not-number',
    '5:missing-handle',
    '6:price-negative',
    '6:orphan-rows',
    '6:duplicate-sku',
    '7:compare-not-number',
  ]);
  assert.deepEqual(codes(report.warnings), [
    '2:compare-below-price',
    '2:image-alt-missing',
    '2:seo-title-long',
    '3:qty-not-integer',
    '4:duplicate-variant',
    '7:image-not-url',
    '7:seo-description-long',
    '7:not-boolean',
    '7:status-unknown',
    '8:handle-not-contiguous',
  ]);
  const dup = report.errors.find((e) => e.code === 'duplicate-sku');
  assert.match(dup.message, /SKU "SHIRT-M" is also used on row 2/);
  assert.equal(dup.handle, 'lost-variant');
});

test('missing Handle column is a single fatal error', () => {
  const report = validate(fromRows([['Title', 'Variant Price'], ['Shirt', '10']]));
  assert.deepEqual(codes(report.errors), ['1:missing-handle-column']);
  assert.equal(report.ok, false);
});

test("warns about Shopify's limits for alt text, tags, images and an empty Status", () => {
  const header = ['Handle', 'Title', 'Tags', 'Image Src', 'Image Alt Text', 'Status'];
  const list = (n) => Array.from({ length: n }, (_, i) => `t${i}`).join(', ');
  const images = (n) => Array.from({ length: n }, (_, i) => ['many', i ? '' : 'Many', '', `https://cdn.example.com/${i}.jpg`, 'x', i ? '' : 'active']);
  const report = validate(
    fromRows([
      header,
      ['ok', 'OK', list(250), 'https://cdn.example.com/a.jpg', 'x'.repeat(512), 'draft'],
      ['ok', '', '', '', '', ''], // Status belongs on the first row only
      ['bad', 'Bad', list(251), 'https://cdn.example.com/b.jpg', 'x'.repeat(513), ''],
      ...images(251),
    ]),
  );
  assert.deepEqual(report.errors, []);
  assert.deepEqual(codes(report.warnings), ['4:image-alt-long', '4:status-missing', '4:too-many-tags', '5:too-many-images']);
  assert.match(report.warnings.at(-1).message, /251 images; Shopify allows 250/);

  // Without the column Shopify imports products as active, so nothing is reported.
  assert.deepEqual(validate(fromRows([['Handle', 'Title'], ['a', 'A']])).warnings, []);
});

test('SEO limits are 70 and 320 characters, counted as characters not bytes', () => {
  const urdu = 'ق'.repeat(70); // 140 bytes in UTF-8, 70 characters
  const report = validate(
    fromRows([
      ['Handle', 'Title', 'SEO Title', 'SEO Description'],
      ['a', 'A', urdu, 'x'.repeat(320)],
      ['b', 'B', 'y'.repeat(71), 'z'.repeat(321)],
    ]),
  );
  assert.deepEqual(codes(report.warnings), ['3:seo-title-long', '3:seo-description-long']);
});

test('duplicate SKUs are matched case-insensitively and reported on later rows', () => {
  const report = validate(
    fromRows([
      ['Handle', 'Title', 'Variant SKU', 'Variant Price'],
      ['a', 'A', 'ABC-1', '10'],
      ['b', 'B', 'abc-1', '10'],
      ['c', 'C', 'ABC-1', '10'],
      ['d', 'D', '', '10'],
      ['e', 'E', '', '10'],
    ]),
  );
  assert.deepEqual(codes(report.errors), ['3:duplicate-sku', '4:duplicate-sku']);
});

test('compare-at equal to price is fine, lower is a warning', () => {
  const report = validate(
    fromRows([
      ['Handle', 'Title', 'Variant Price', 'Variant Compare At Price'],
      ['a', 'A', '10.00', '10'],
      ['b', 'B', '10.00', '9.99'],
      ['c', 'C', '10.00', ''],
    ]),
  );
  assert.deepEqual(codes(report.warnings), ['3:compare-below-price']);
});

test('images without an alt text column produce one header warning', () => {
  const report = validate(fromRows([['Handle', 'Title', 'Image Src'], ['a', 'A', 'https://x.test/a.jpg'], ['a', '', 'https://x.test/b.jpg']]));
  assert.deepEqual(codes(report.warnings), ['1:missing-alt-column']);
});

test('image-only rows are not treated as variants missing a price', () => {
  const report = validate(
    fromRows([
      ['Handle', 'Title', 'Option1 Value', 'Variant Price', 'Image Src', 'Image Alt Text'],
      ['a', 'A', 'S', '10', 'https://x.test/1.jpg', 'one'],
      ['a', '', '', '', 'https://x.test/2.jpg', 'two'],
      ['a', '', 'M', '', '', ''],
    ]),
  );
  assert.deepEqual(codes(report.warnings), ['4:price-missing']);
  assert.equal(report.summary.variants, 2);
});

test('files without a Title column (partial update exports) skip the orphan check', () => {
  const report = validate(fromRows([['Handle', 'Variant SKU', 'Variant Price'], ['a', 'A-1', '10'], ['a', 'A-2', '12']]));
  assert.equal(report.ok, true);
});

test('duplicate headers and ragged rows are warned about', () => {
  const report = validate(
    new ProductCsv(parseCsv('Handle,Title,Tags,tags\na,A,x,y\nb,B,,,surprise\n')),
  );
  assert.deepEqual(codes(report.warnings), ['1:duplicate-header', '3:extra-cells']);
});
