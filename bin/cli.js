#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CsvError } from '../src/csv.js';
import { ProductCsv } from '../src/product-csv.js';
import { validate } from '../src/validate.js';
import { updatePrices } from '../src/price.js';
import { computeStats } from '../src/stats.js';
import { parseSize, splitCsv } from '../src/split.js';
import { ROUNDING_MODES } from '../src/money.js';
import { FILTER_KEYS } from '../src/filter.js';

/** Exit codes, documented in the README. */
const EXIT = { OK: 0, INVALID: 1, USAGE: 2, FILE: 3, INTERNAL: 4 };

class UsageError extends Error {}

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = {
  main: `Usage: shopify-csv <command> <file> [options]

Commands:
  validate <file>   Check a product CSV for import problems
  price <file>      Bulk-update variant prices
  stats <file>      Summarise products, variants, vendors, stock and prices
  split <file>      Split a large CSV without separating a product's rows

Run "shopify-csv <command> --help" for the options of a command.

Exit codes: 0 ok, 1 validation failed, 2 invalid usage, 3 file could not be read/parsed/written,
            4 unexpected error.
`,
  validate: `Usage: shopify-csv validate <file> [options]

Options:
  --strict         Exit with code 1 on warnings too
  --limit <n>      Issues shown per section (default 50, 0 = all)
  --json           Print the full report as JSON
`,
  price: `Usage: shopify-csv price <file> (--increase X | --decrease X | --set X) [options]

  X is a percentage ("10%") or an amount ("150"); --set takes a price ("1999").

Options:
  --increase <x>       Raise prices
  --decrease <x>       Lower prices
  --set <price>        Set every matching variant to this price
  --round-to <mode>    ${ROUNDING_MODES.join(' | ')} (default none)
  --filter <k=v>       Only matching products; repeatable (AND). Keys: ${FILTER_KEYS.join(', ')}.
                       Use != to exclude, e.g. --filter "tag!=no-discount"
  --keep-compare       On price drops, set Compare At Price to the old price
  --scale-compare      Apply the same change to existing Compare At Prices
  -o, --out <file>     Output CSV (required unless --dry-run)
  -n, --dry-run        Show the changes, write nothing
  --limit <n>          Changes listed (default 20, 0 = all)
  --json               Print summary and changes as JSON
`,
  stats: `Usage: shopify-csv stats <file> [options]

Options:
  --json           Print the statistics as JSON
`,
  split: `Usage: shopify-csv split <file> (--rows <n> | --max-size <size>) [options]

Options:
  --rows <n>           Maximum data rows per file (header not counted)
  --max-size <size>    Maximum file size, e.g. 14MB or 900KB
  -d, --out-dir <dir>  Folder for the parts (default: next to the input)
  -n, --dry-run        Show the plan, write nothing
  --json               Print the plan as JSON
`,
};

const COMMAND_OPTIONS = {
  validate: { strict: { type: 'boolean' }, limit: { type: 'string' }, json: { type: 'boolean' } },
  price: {
    increase: { type: 'string' },
    decrease: { type: 'string' },
    set: { type: 'string' },
    'round-to': { type: 'string' },
    filter: { type: 'string', multiple: true },
    'keep-compare': { type: 'boolean' },
    'scale-compare': { type: 'boolean' },
    out: { type: 'string', short: 'o' },
    'dry-run': { type: 'boolean', short: 'n' },
    limit: { type: 'string' },
    json: { type: 'boolean' },
  },
  stats: { json: { type: 'boolean' } },
  split: {
    rows: { type: 'string' },
    'max-size': { type: 'string' },
    'out-dir': { type: 'string', short: 'd' },
    'dry-run': { type: 'boolean', short: 'n' },
    json: { type: 'boolean' },
  },
};

const out = (line = '') => process.stdout.write(`${line}\n`);

function parseLimit(value, fallback) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new UsageError(`--limit must be a whole number, got "${value}"`);
  return Number(value) === 0 ? Infinity : Number(value);
}

function table(rows, align = []) {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => String(r[c]).length)));
  return rows
    .map((r) => '  ' + r.map((cell, c) => (align[c] === 'right' ? String(cell).padStart(widths[c]) : String(cell).padEnd(widths[c]))).join('  ').trimEnd())
    .join('\n');
}

function plural(n, word, pluralWord = `${word}s`) {
  return `${n} ${n === 1 ? word : pluralWord}`;
}

// ---------------------------------------------------------------- validate

function printIssues(title, issues, limit) {
  if (issues.length === 0) return;
  out(`  ${title} (${issues.length})`);
  const shown = issues.slice(0, limit);
  out(
    table(
      shown.map((i) => [`row ${i.row}`, i.column ?? '', i.message + (i.handle ? `  [${i.handle}]` : '')]),
    ).replace(/^/gm, '  '),
  );
  if (issues.length > shown.length) out(`      ... and ${issues.length - shown.length} more (use --limit 0 or --json)`);
  out();
}

async function cmdValidate(file, o) {
  const csv = await ProductCsv.fromFile(file);
  const report = validate(csv);
  const failed = !report.ok || (o.strict && report.warnings.length > 0);
  if (o.json) {
    out(JSON.stringify({ file, ...report, ok: !failed }, null, 2));
  } else {
    const s = report.summary;
    out(`${file}`);
    out(`  ${plural(s.rows, 'row')}, ${plural(s.products, 'product')}, ${plural(s.variants, 'variant')}`);
    out();
    const limit = parseLimit(o.limit, 50);
    printIssues('Errors', report.errors, limit);
    printIssues('Warnings', report.warnings, limit);
    const counts = `${plural(s.errors, 'error')}, ${plural(s.warnings, 'warning')}`;
    out(failed ? `  FAILED: ${counts}` : `  OK: ${counts}`);
  }
  return failed ? EXIT.INVALID : EXIT.OK;
}

// ------------------------------------------------------------------- price

async function cmdPrice(file, o) {
  if (!o.out && !o['dry-run']) throw new UsageError('price needs --out <file> (or --dry-run to preview)');
  if (o.out && path.resolve(o.out) === path.resolve(file)) {
    throw new UsageError('--out must be a different file from the input; keep the original as a backup');
  }
  const limit = parseLimit(o.limit, 20);
  const csv = await ProductCsv.fromFile(file);
  let result;
  try {
    result = updatePrices(csv, {
      increase: o.increase,
      decrease: o.decrease,
      set: o.set,
      roundTo: o['round-to'],
      filters: o.filter ?? [],
      keepCompare: o['keep-compare'],
      scaleCompare: o['scale-compare'],
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const { summary: s, changes, skipped } = result;
  if (o.out && !o['dry-run']) {
    try {
      await result.csv.toFile(o.out);
    } catch (err) {
      throw new CsvError(`Cannot write ${o.out}: ${err.message}`);
    }
  }

  if (o.json) {
    out(JSON.stringify({ file, out: o['dry-run'] ? null : o.out, dryRun: Boolean(o['dry-run']), summary: s, changes, skipped }, null, 2));
    return EXIT.OK;
  }

  const desc = [s.adjustment, s.roundTo !== 'none' ? `round to ${s.roundTo}` : null, ...s.filters.map((f) => `filter ${f}`)].filter(Boolean);
  out(`  ${desc.join(', ')}`);
  out();
  if (changes.length) {
    const rows = [['row', 'handle', 'sku', 'price', '', '', 'compare-at']];
    for (const c of changes.slice(0, limit)) {
      const compare = c.newCompareAt !== c.oldCompareAt ? `${c.oldCompareAt || '(empty)'} -> ${c.newCompareAt || '(empty)'}` : c.oldCompareAt;
      rows.push([c.row, c.handle ?? '', c.sku ?? '', c.oldPrice, '->', c.newPrice, compare]);
    }
    out(table(rows, ['right', '', '', 'right', '', 'right', '']));
    if (changes.length > limit) out(`  ... and ${changes.length - limit} more (use --limit 0 or --json)`);
    out();
  }
  out(`  ${o['dry-run'] ? 'Would update' : 'Updated'} ${plural(s.variantsUpdated, 'variant')}`);
  const notes = [];
  if (s.variantsUnchanged) notes.push(`${s.variantsUnchanged} already at the target price`);
  if (s.filteredOut) notes.push(`${s.filteredOut} filtered out`);
  if (s.skippedEmpty) notes.push(`${plural(s.skippedEmpty, 'row')} without a price left as-is`);
  if (s.skippedZero) notes.push(`${s.skippedZero} free (0) left at 0`);
  if (notes.length) out(`  (${notes.join(', ')})`);
  if (s.compareSet) out(`  Compare-at set to the old price on ${plural(s.compareSet, 'variant')}`);
  if (s.compareScaled) out(`  Compare-at adjusted on ${plural(s.compareScaled, 'variant')}`);
  if (s.compareNotSet) out(`  Note: --keep-compare ignored on ${plural(s.compareNotSet, 'variant')} whose price did not go down`);
  for (const k of skipped) out(`  Skipped row ${k.row} [${k.handle}]: price "${k.price}" is ${k.reason}`);
  if (s.compareBelowPrice) {
    out(`  Warning: ${plural(s.compareBelowPrice, 'variant')} now ${s.compareBelowPrice === 1 ? 'has' : 'have'} a compare-at price at or below the new price (see --scale-compare)`);
  }
  if (s.droppedToZero) {
    out(`  Warning: ${plural(s.droppedToZero, 'variant')} dropped to a price of 0 because the decrease was larger than the price`);
  }
  out(o['dry-run'] ? '  Dry run: nothing written' : `  Written: ${o.out}`);
  return EXIT.OK;
}

// ------------------------------------------------------------------- stats

async function cmdStats(file, o) {
  const csv = await ProductCsv.fromFile(file);
  const s = computeStats(csv);
  if (o.json) {
    out(JSON.stringify({ file, ...s }, null, 2));
    return EXIT.OK;
  }
  const top = (list, n = 5) =>
    list.length === 0 ? '-' : list.slice(0, n).map((v) => `${v.name} (${v.count})`).join(', ') + (list.length > n ? `, +${list.length - n} more` : '');
  const rows = [
    ['File', file],
    ['Rows', s.rows],
    ['Products', s.products],
    ['Variants', s.variants],
    ['Image rows', s.imageRows],
    ['Products without images', s.productsWithoutImages],
    ['Variants without SKU', s.variantsWithoutSku ?? 'n/a (no Variant SKU column)'],
    ['Vendors', `${s.vendors.length}: ${top(s.vendors)}`],
    ['Types', `${s.types.length}: ${top(s.types)}`],
  ];
  if (s.statuses) rows.push(['Status', top(s.statuses)]);
  rows.push([
    'Out of stock',
    s.inventory ? `${s.inventory.outOfStock} of ${s.inventory.tracked} tracked variants` : 'n/a (no Variant Inventory Qty column)',
  ]);
  rows.push(['On sale (compare-at > price)', s.onSale]);
  rows.push(['Price range', s.price.counted ? `${s.price.min} - ${s.price.max}` : '-']);
  if (s.price.counted) rows.push(['Average / median price', `${s.price.average} / ${s.price.median}`]);
  out(table(rows));
  return EXIT.OK;
}

// ------------------------------------------------------------------- split

async function cmdSplit(file, o) {
  let maxRows;
  if (o.rows !== undefined) {
    if (!/^\d+$/.test(o.rows) || Number(o.rows) < 1) throw new UsageError(`--rows must be a positive whole number, got "${o.rows}"`);
    maxRows = Number(o.rows);
  }
  let maxBytes;
  if (o['max-size'] !== undefined) {
    try {
      maxBytes = parseSize(o['max-size']);
    } catch (err) {
      throw new UsageError(err.message);
    }
  }
  if (!maxRows && !maxBytes) throw new UsageError('split needs --rows <n> and/or --max-size <size>');

  const csv = await ProductCsv.fromFile(file);
  const { chunks, oversized } = splitCsv(csv, { rows: maxRows, maxBytes });
  const dir = o['out-dir'] ?? path.dirname(file);
  const ext = path.extname(file) || '.csv';
  const base = path.basename(file, path.extname(file));
  const width = String(chunks.length).length;
  const parts = chunks.map((chunk, i) => {
    const text = chunk.toString();
    return {
      file: path.join(dir, `${base}-part-${String(i + 1).padStart(width, '0')}${ext}`),
      rows: chunk.rows.length,
      products: chunk.groups().length,
      bytes: Buffer.byteLength(text),
      text,
    };
  });

  if (!o['dry-run']) {
    try {
      await mkdir(dir, { recursive: true });
      for (const p of parts) await writeFile(p.file, p.text, 'utf8');
    } catch (err) {
      throw new CsvError(`Cannot write parts: ${err.message}`);
    }
  }

  if (o.json) {
    out(JSON.stringify({ file, dryRun: Boolean(o['dry-run']), parts: parts.map(({ text, ...p }) => p), oversized }, null, 2));
    return EXIT.OK;
  }
  const kb = (b) => (b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1024 ** 2).toFixed(2)} MB`);
  out(table([['file', 'rows', 'products', 'size'], ...parts.map((p) => [p.file, p.rows, p.products, kb(p.bytes)])], ['', 'right', 'right', 'right']));
  out();
  for (const big of oversized) {
    out(`  Warning: "${big.handle}" alone has ${plural(big.rows, 'row')} (${kb(big.bytes)}), over the limit; it was kept whole in its own file`);
  }
  out(`  ${o['dry-run'] ? 'Dry run: would write' : 'Wrote'} ${plural(parts.length, 'file')} from ${plural(csv.rows.length, 'row')}`);
  return EXIT.OK;
}

// -------------------------------------------------------------------- main

const COMMANDS = { validate: cmdValidate, price: cmdPrice, stats: cmdStats, split: cmdSplit };

async function main(argv) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(HELP.main);
    return command ? EXIT.OK : EXIT.USAGE;
  }
  if (command === '--version' || command === '-v') {
    out(pkg.version);
    return EXIT.OK;
  }
  if (!COMMANDS[command]) throw new UsageError(`Unknown command "${command}". Commands: ${Object.keys(COMMANDS).join(', ')}`);

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      options: { ...COMMAND_OPTIONS[command], help: { type: 'boolean', short: 'h' } },
      allowPositionals: true,
      strict: true,
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
  if (parsed.values.help) {
    process.stdout.write(HELP[command]);
    return EXIT.OK;
  }
  if (parsed.positionals.length !== 1) {
    throw new UsageError(`${command} expects exactly one CSV file, got ${parsed.positionals.length}`);
  }
  return COMMANDS[command](parsed.positionals[0], parsed.values);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    if (err instanceof UsageError) {
      process.stderr.write(`Error: ${err.message}\n`);
      process.exitCode = EXIT.USAGE;
    } else if (err instanceof CsvError) {
      process.stderr.write(`Error: ${err.message}${err.line ? ` (near line ${err.line})` : ''}\n`);
      process.exitCode = EXIT.FILE;
    } else {
      process.stderr.write(`Unexpected error: ${err?.stack ?? err}\n`);
      process.exitCode = EXIT.INTERNAL;
    }
  },
);
