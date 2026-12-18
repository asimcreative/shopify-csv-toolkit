import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseCsv } from '../src/csv.js';
import { fixture, tempDir } from './helpers.js';

const CLI = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const run = promisify(execFile);

async function cli(args) {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args]);
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

test('help, version and unknown commands', async () => {
  const help = await cli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Commands:/);
  assert.equal((await cli([])).code, 2);
  assert.match((await cli(['--version'])).stdout, /^\d+\.\d+\.\d+/);
  const unknown = await cli(['frobnicate', 'x.csv']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /Unknown command "frobnicate"/);
  const priceHelp = await cli(['price', '--help']);
  assert.match(priceHelp.stdout, /--round-to <mode>/);
});

test('validate: exit 0 on a clean file, 1 on errors, 1 on warnings with --strict', async (t) => {
  const ok = await cli(['validate', fixture('products.csv')]);
  assert.equal(ok.code, 0);
  assert.match(ok.stdout, /10 rows, 4 products, 9 variants/);
  assert.match(ok.stdout, /OK: 0 errors, 0 warnings/);

  const bad = await cli(['validate', fixture('invalid.csv')]);
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /Errors \(6\)/);
  assert.match(bad.stdout, /row 6 +Variant SKU +SKU "SHIRT-M" is also used on row 2 +\[lost-variant\]/);
  assert.match(bad.stdout, /FAILED: 6 errors, 10 warnings/);

  const dir = await tempDir(t);
  const warnOnly = path.join(dir, 'warn.csv');
  await writeFile(warnOnly, 'Handle,Title,Image Src,Image Alt Text\na,A,https://x.test/a.jpg,\n');
  assert.equal((await cli(['validate', warnOnly])).code, 0);
  assert.equal((await cli(['validate', warnOnly, '--strict'])).code, 1);
});

test('validate --json and --limit', async () => {
  const json = await cli(['validate', fixture('invalid.csv'), '--json']);
  const report = JSON.parse(json.stdout);
  assert.equal(report.ok, false);
  assert.equal(report.errors.length, 6);
  assert.equal(report.warnings[0].row, 2);

  const limited = await cli(['validate', fixture('invalid.csv'), '--limit', '2']);
  assert.match(limited.stdout, /\.\.\. and 4 more/);
  assert.match(limited.stdout, /\.\.\. and 8 more/);
});

test('price writes a new file and leaves the input alone', async (t) => {
  const dir = await tempDir(t);
  const out = path.join(dir, 'new.csv');
  const before = await readFile(fixture('products.csv'));
  const res = await cli(['price', fixture('products.csv'), '--increase', '10%', '--round-to', '99', '--filter', 'vendor=Asim Apparel', '--out', out]);
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /increase 10%, round to 99, filter vendor=Asim Apparel/);
  assert.match(res.stdout, /TEE-BLK-S +1999\.00 +-> +2199\.00/);
  assert.match(res.stdout, /Updated 6 variants/);
  assert.match(res.stdout, /3 filtered out/);
  assert.deepEqual(await readFile(fixture('products.csv')), before);

  const written = await readFile(out, 'utf8');
  assert.ok(written.startsWith('﻿'), 'BOM kept');
  const parsed = parseCsv(written);
  const priceCol = parsed.headers.indexOf('Variant Price');
  assert.deepEqual(
    parsed.rows.map((r) => r[priceCol]),
    ['2199.00', '2199.00', '2399.00', '', '3450', '899.50', '899.50', '1199.00', '2799.00', '5599.00'],
  );
});

test('price --dry-run writes nothing; --json is parseable', async (t) => {
  const dir = await tempDir(t);
  const res = await cli(['price', fixture('products.csv'), '--decrease', '5%', '--dry-run', '--json']);
  assert.equal(res.code, 0);
  const report = JSON.parse(res.stdout);
  assert.equal(report.dryRun, true);
  assert.equal(report.summary.variantsUpdated, 9);
  assert.equal(report.changes[0].newPrice, '1899.05');
  assert.deepEqual(await readdir(dir), []);
});

test('price warns when a decrease drops variants to 0', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'in.csv');
  await writeFile(file, 'Handle,Title,Variant Price\npin,Pin,120\ncap,Cap,900\n');
  const res = await cli(['price', file, '--decrease', '150', '--dry-run']);
  assert.equal(res.code, 0);
  assert.match(res.stdout, /Warning: 1 variant dropped to a price of 0 because the decrease was larger than the price/);
});

test('price usage errors exit 2', async () => {
  const file = fixture('products.csv');
  for (const args of [
    ['price', file, '--increase', '10%'],
    ['price', file, '--increase', '10%', '--set', '5', '-n'],
    ['price', file, '--increase', 'lots', '-n'],
    ['price', file, '--increase', '10%', '--round-to', '5', '-n'],
    ['price', file, '--increase', '10%', '--filter', 'size=XL', '-n'],
    ['price', file, '--increase', '10%', '--out', file],
    ['price', file, '--bogus'],
  ]) {
    const res = await cli(args);
    assert.equal(res.code, 2, args.join(' '));
    assert.match(res.stderr, /^Error: /);
  }
});

test('stats prints a table and JSON', async () => {
  const res = await cli(['stats', fixture('products.csv')]);
  assert.equal(res.code, 0);
  assert.match(res.stdout, /Products +4/);
  assert.match(res.stdout, /Variants +9/);
  assert.match(res.stdout, /Vendors +3: Asim Apparel \(2\), Clay Works \(1\), Karachi Leather Co \(1\)/);
  assert.match(res.stdout, /Out of stock +2 of 6 tracked variants/);
  assert.match(res.stdout, /Price range +899\.50 - 5000\.00/);
  const json = JSON.parse((await cli(['stats', fixture('products.csv'), '--json'])).stdout);
  assert.equal(json.inventory.outOfStock, 2);
});

test('split writes numbered parts that re-assemble to the original', async (t) => {
  const dir = await tempDir(t);
  const res = await cli(['split', fixture('products.csv'), '--rows', '4', '--out-dir', dir]);
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /Wrote 3 files from 10 rows/);
  const files = (await readdir(dir)).sort();
  assert.deepEqual(files, ['products-part-1.csv', 'products-part-2.csv', 'products-part-3.csv']);

  const original = parseCsv(await readFile(fixture('products.csv'), 'utf8'));
  const rows = [];
  for (const f of files) {
    const part = parseCsv(await readFile(path.join(dir, f), 'utf8'));
    assert.deepEqual(part.headers, original.headers);
    rows.push(...part.rows);
  }
  assert.deepEqual(rows, original.rows);
});

test('split warns about oversized products and validates limits', async (t) => {
  const dir = await tempDir(t);
  const res = await cli(['split', fixture('products.csv'), '--rows', '2', '--out-dir', dir, '--dry-run']);
  assert.equal(res.code, 0);
  assert.match(res.stdout, /"classic-tee" alone has 4 rows/);
  assert.deepEqual(await readdir(dir), [], 'dry run wrote nothing');
  assert.equal((await cli(['split', fixture('products.csv')])).code, 2);
  assert.equal((await cli(['split', fixture('products.csv'), '--rows', '0'])).code, 2);
  assert.equal((await cli(['split', fixture('products.csv'), '--max-size', 'huge'])).code, 2);
});

test('unreadable or malformed files exit 3', async (t) => {
  const dir = await tempDir(t);
  const missing = await cli(['stats', path.join(dir, 'nope.csv')]);
  assert.equal(missing.code, 3);
  assert.match(missing.stderr, /File not found/);

  const broken = path.join(dir, 'broken.csv');
  await writeFile(broken, 'Handle,Title\n"unterminated,Shirt\n');
  const res = await cli(['validate', broken]);
  assert.equal(res.code, 3);
  assert.match(res.stderr, /Invalid CSV/);
});
