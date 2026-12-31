# Shopify CSV Toolkit: validate, bulk-edit prices and split Shopify product CSV files

Shopify CSV Toolkit is a free, open-source Node.js command-line tool for Shopify store owners and developers that validates, reprices, summarises and splits Shopify product CSV exports. Catch import problems before Shopify does, and run a store-wide price change without opening a spreadsheet. Built by [Muhammad Asim Saleem](https://www.asimsaleem.dev).

```bash
npx @asimcreative/shopify-csv-toolkit validate products_export.csv
```

[![CI](https://github.com/asimcreative/shopify-csv-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/asimcreative/shopify-csv-toolkit/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@asimcreative/shopify-csv-toolkit.svg)](https://www.npmjs.com/package/@asimcreative/shopify-csv-toolkit) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) ![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white) ![Dependencies: 2](https://img.shields.io/badge/dependencies-2-informational)

Running several Shopify stores means the same CSV chores over and over: a supplier sends a sheet with `Rs 2,500` in the price column, an Eid sale needs 15% off one vendor's products with prices ending in 9, a 40 MB export has to go into another store in pieces. Spreadsheet apps are bad at all of this: they mangle multi-line `Body (HTML)` cells, strip leading zeros from barcodes and make it easy to sort variant rows away from their product.

## Features

This toolkit treats the CSV as data, not as a spreadsheet:

| Command    | What it does                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------- |
| `validate` | Finds missing handles, orphan variant rows, duplicate SKUs, bad prices, missing alt text, long SEO fields, with row numbers. |
| `price`    | Raises, lowers or sets variant prices by % or amount, with price-ending rounding, filters and compare-at handling. |
| `stats`    | Products, variants, vendors, types, status, out-of-stock variants, price range.                       |
| `split`    | Cuts a big file into parts by row count or file size, never separating a product's rows.             |

- **Round-trip safe**: RFC 4180 parsing and writing with [csv-parse](https://csv.js.org/parse/) / [csv-stringify](https://csv.js.org/stringify/). Multi-line HTML, quotes and commas survive; the UTF-8 BOM, line endings (CRLF or LF), column order and **unknown columns** (metafields, Google Shopping columns, app columns) are kept exactly. Re-writing an untouched file gives back the same data, and for minimally quoted files (like the fixtures here) the same bytes.
- **Everything stays text**: `00123` stays `00123`, barcodes are not turned into `1.23E+12`.
- **Money in integer cents**: no `2199.0000000002`.
- **Usable as a library** from Node.js.

---

## Contents

- [Features](#features)
- [Install](#install)
- [Shopify CSV basics this tool relies on](#shopify-csv-basics-this-tool-relies-on)
- [validate](#validate)
- [price](#price)
- [stats](#stats)
- [split](#split)
- [Options reference](#options-reference)
- [Exit codes](#exit-codes)
- [Recipes](#recipes)
- [Library use](#library-use)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [FAQ](#faq)
- [License](#license)

## Install

Requires Node.js 20 or newer.

```bash
# run without installing
npx @asimcreative/shopify-csv-toolkit validate products_export.csv

# or install the commands globally: shopify-csv-toolkit and the shorter shopify-csv
npm install -g @asimcreative/shopify-csv-toolkit
shopify-csv validate products_export.csv
```

Add a version to pin a release, for example `npm install -g @asimcreative/shopify-csv-toolkit@1.1.1`.

From a clone:

```bash
git clone https://github.com/asimcreative/shopify-csv-toolkit.git
cd shopify-csv-toolkit
npm install
node bin/cli.js stats products_export.csv
```

## Shopify CSV basics this tool relies on

In a Shopify product CSV, all rows with the same **Handle** belong to one product. The first row of a handle carries the product details (Title, Body (HTML), Vendor, Type, Tags, ...) and usually the first variant. Further rows with the same handle add more variants (Option values, Variant SKU, Variant Price, ...) or more images (only Image Src / Image Position / Image Alt Text filled in).

The toolkit reads these columns by their header name: `Handle`, `Title`, `Vendor`, `Type`, `Tags`, `Status`, `Published`, `Option1/2/3 Value`, `Variant SKU`, `Variant Price`, `Variant Compare At Price`, `Variant Inventory Tracker`, `Variant Inventory Qty`, `Variant Requires Shipping`, `Variant Taxable`, `Gift Card`, `Image Src`, `Image Alt Text`, `SEO Title`, `SEO Description`. Shopify has since renamed many of these (`URL handle`, `Published on online store`, `SKU`, `Price`, `Compare-at price`, `Inventory tracker`, `Inventory quantity`, `Requires shipping`, `Charge tax`, `Product image URL`); both sets of names work, and reports use the name found in your file. Only `Handle` is required; checks that need a missing column are skipped. Header matching ignores case and surrounding spaces. Every other column is passed through untouched.

**Row numbers** in all reports are spreadsheet rows: the header is row 1 and the first product is row 2, so they match what you see in Excel, Numbers or Google Sheets even when cells contain line breaks.

## validate

```bash
shopify-csv validate import.csv
```

```
import.csv
  7 rows, 3 products, 7 variants

  Errors (6)
    row 3  Variant Price             Price "Rs 2,500" is not a plain number (use 1999 or 19.99, no currency or commas)  [good-shirt]
    row 5  Handle                    Handle is empty  [good-shirt]
    row 6  Variant Price             Price -100 is negative  [lost-variant]
    row 6  Title                     No product row for "lost-variant": its first row has no Title, so these rows have no product to attach to  [lost-variant]
    row 6  Variant SKU               SKU "SHIRT-M" is also used on row 2  [lost-variant]
    row 7  Variant Compare At Price  Compare-at price "abc" is not a plain number  [cap]

  Warnings (10)
    row 2  Variant Compare At Price  Compare-at price 2000 is lower than price 2500  [good-shirt]
    row 2  Image Alt Text            Image has no alt text  [good-shirt]
    row 2  SEO Title                 SEO title is 73 characters (over 70)  [good-shirt]
    row 3  Variant Inventory Qty     Inventory quantity "lots" is not a whole number  [good-shirt]
    row 4  Option1 Value             Same option values as row 2 in "good-shirt"  [good-shirt]
    row 7  Image Src                 Image Src "cap.jpg" is not an http(s) URL  [cap]
    row 7  SEO Description           SEO description is 321 characters (over 320)  [cap]
    row 7  Published                 Published should be TRUE or FALSE, got "yes"  [cap]
    row 7  Status                    Status should be active, draft or archived, got "live"  [cap]
    row 8  Handle                    Rows for "good-shirt" are not together (previous row 4); keep each product's rows adjacent  [good-shirt]

  FAILED: 6 errors, 10 warnings
```

The handle in brackets is the product the row belongs to (for a row with an empty Handle, the product above it).

### Checks

| Check                                                          | Level   | Code                     |
| -------------------------------------------------------------- | ------- | ------------------------ |
| No `Handle` column (not a product CSV; stops further checks)    | error   | `missing-handle-column`  |
| Empty Handle on a row                                          | error   | `missing-handle`         |
| First row of a handle has no Title: variant/image rows without a product row (only when a `Title` column exists) | error | `orphan-rows` |
| SKU used more than once (case-insensitive), reported on the later rows | error | `duplicate-sku` |
| Variant Price not a plain number (`Rs 2,500`, `$19.99`, `1,999`) | error | `price-not-number`     |
| Variant Price negative                                         | error   | `price-negative`         |
| Compare At Price not a plain number / negative                 | error   | `compare-not-number`, `compare-negative` |
| Compare At Price lower than Variant Price                      | warning | `compare-below-price`    |
| Variant row (has option value or SKU) without a price          | warning | `price-missing`          |
| Image without alt text / images but no `Image Alt Text` column | warning | `image-alt-missing`, `missing-alt-column` |
| Image Src not an `http(s)://` URL                              | warning | `image-not-url`          |
| SEO Title over 70 characters                                   | warning | `seo-title-long`         |
| SEO Description over 320 characters                            | warning | `seo-description-long`   |
| Same option value combination twice in one product             | warning | `duplicate-variant`      |
| A product's rows are not adjacent                              | warning | `handle-not-contiguous`  |
| Variant Inventory Qty not a whole number                       | warning | `qty-not-integer`        |
| Published / Requires Shipping / Taxable / Gift Card not TRUE or FALSE | warning | `not-boolean`     |
| Status not `active`, `draft` or `archived`                     | warning | `status-unknown`         |
| Status column present but empty for a product                  | warning | `status-missing`         |
| Image alt text over 512 characters; more than 250 images or 250 tags on a product | warning | `image-alt-long`, `too-many-images`, `too-many-tags` |
| Duplicate or empty header; more cells than headers on a row    | warning | `duplicate-header`, `empty-header`, `extra-cells` |

SEO lengths are counted in characters, not bytes, so Urdu, Arabic and emoji are measured the way a person counts them.

`--json` prints `{ file, ok, errors[], warnings[], summary }`; every issue has `row`, `column`, `handle`, `code` and `message`, which makes it easy to feed into a script or a spreadsheet.

## price

```bash
shopify-csv price products_export.csv --decrease 15% --round-to 9 \
  --filter "tag=sale" --keep-compare --out products_sale.csv
```

```
  decrease 15%, round to 9, filter tag=sale

  row  handle       sku          price               compare-at
    2  classic-tee  TEE-BLK-S  1999.00  ->  1699.00  2499.00
    3  classic-tee  TEE-BLK-M  1999.00  ->  1699.00  2499.00
    4  classic-tee  TEE-BLK-L  2099.00  ->  1779.00  (empty) -> 2099.00

  Updated 3 variants
  (6 filtered out, 1 row without a price left as-is)
  Compare-at set to the old price on 1 variant
  Written: products_sale.csv
```

### What changes and what does not

- Only the `Variant Price` cell (and `Variant Compare At Price` with `--keep-compare` / `--scale-compare`) of **rows that already have a numeric price** is changed. Image-only rows and any other row with an empty price cell are written back exactly as they were.
- Every other cell, the header, column order, BOM and line endings are preserved. The input file is never modified: `--out` must be a different file.
- A price of `0` (free gift, sample) stays `0` for `--increase`/`--decrease`.
- A fixed `--decrease` larger than a price takes that price to `0` (never below), and the summary warns how many variants became free.
- A price that is not a plain number is skipped and listed; run `validate` first.
- The written price keeps the style of the original: `1999.00` stays two-decimal, `3450` stays whole unless cents appear.

### Adjustments

| Option             | Example         | Effect                              |
| ------------------ | --------------- | ----------------------------------- |
| `--increase <x>`   | `10%` or `150`  | Price + 10%, or price + 150         |
| `--decrease <x>`   | `5%` or `200`   | Price - 5%, or price - 200 (never below 0) |
| `--set <price>`    | `1999`          | Every matching variant becomes 1999 |

Exactly one of them is required.

### Rounding (`--round-to`)

| Mode    | Lands on                   | `--increase` (rounds up) | `--decrease` (rounds down) |
| ------- | -------------------------- | ------------------------ | -------------------------- |
| `none`  | the exact cent (default)   | 2198.90 -> 2198.90       | 1899.05 -> 1899.05         |
| `9`     | whole number ending in 9   | 2198.90 -> 2199          | 1899.05 -> 1899            |
| `99`    | whole number ending in 99  | 2308.90 -> 2399          | 1784.15 -> 1699            |
| `.99`   | x.99                       | 21.34 -> 21.99           | 18.05 -> 17.99             |
| `whole` | whole number               | 2198.10 -> 2199          | 1899.95 -> 1899            |

Rounding follows the direction of the change: **up** for `--increase` and `--set`, **down** for `--decrease`. So an increase is never smaller than you asked for and a discount is never smaller than you advertised. Prices already on the grid stay put (1999 with `--round-to 9` stays 1999).

### Filters (`--filter`)

| Key      | Matches                                      | Example                    |
| -------- | -------------------------------------------- | -------------------------- |
| `vendor` | Vendor of the product                         | `--filter "vendor=Clay Works"` |
| `type`   | Type of the product                           | `--filter type=T-Shirt`    |
| `tag`    | One whole tag in the product's Tags           | `--filter tag=sale`        |
| `status` | Status of the product                         | `--filter status=active`   |
| `handle` | Handle                                        | `--filter handle=classic-tee` |
| `sku`    | Variant SKU of the row                        | `--filter sku=TEE-BLK-M`   |

- Matching is exact and case-insensitive. `tag=gift` does not match a `gift card` tag.
- Use `!=` to exclude: `--filter "tag!=no-discount"`.
- Repeat `--filter` to combine conditions (all must match).
- Vendor, Type, Tags and Status normally appear only on a product's first row; variant rows inherit them, so `--filter vendor=X` reprices all of that product's variants.

### Compare-at price

- `--keep-compare`: on a price **drop**, Compare At Price becomes the old price, so the product shows as on sale. If the variant already had a higher compare-at price, that one is kept. Ignored for variants whose price did not go down.
- `--scale-compare`: applies the same change and rounding to existing compare-at prices (useful for store-wide increases). Empty compare-at cells stay empty.
- Without either option compare-at prices are left alone, and you get a warning if some end up at or below the new price.

## stats

```bash
shopify-csv stats products_export.csv
```

```
  File                          products_export.csv
  Rows                          10
  Products                      4
  Variants                      9
  Image rows                    5
  Products without images       1
  Variants without SKU          3
  Vendors                       3: Asim Apparel (2), Clay Works (1), Karachi Leather Co (1)
  Types                         4: Accessories (1), Gift Card (1), Kitchen (1), T-Shirt (1)
  Status                        active (3), draft (1)
  Out of stock                  2 of 6 tracked variants
  On sale (compare-at > price)  4
  Price range                   899.50 - 5000.00
  Average / median price        2205.11 / 1999.00
```

- **Products** are distinct handles; **variants** are rows with a price, SKU or Option1 value.
- **Out of stock** counts variants whose inventory is tracked (non-empty `Variant Inventory Tracker`) with `Variant Inventory Qty` of 0 or less. Untracked variants (gift cards, made-to-order) are not counted. If the file has no quantity column, it shows `n/a`.
- `--json` adds the full lists, including every out-of-stock variant with its row and SKU.

## split

```bash
shopify-csv split products_export.csv --rows 4 --out-dir parts
```

```
  file                              rows  products    size
  parts/products_export-part-1.csv     4         1  1.5 KB
  parts/products_export-part-2.csv     3         2  1.4 KB
  parts/products_export-part-3.csv     3         1   859 B

  Wrote 3 files from 10 rows
```

- `--rows <n>`: at most `n` data rows per file (the header is not counted).
- `--max-size <size>`: at most this many bytes per file, e.g. `14MB`, `900KB`. Can be combined with `--rows`.
- All rows of a product always end up in the same file. If a product's rows are scattered through the file, they are gathered together (in their original relative order) in the part where the product first appears.
- A single product larger than the limit gets a file of its own and a warning, because splitting it would break the import.
- Every part gets the full header, the BOM (if the input had one) and the same line endings. Parts are numbered `-part-1`, `-part-2`, ... (zero padded when there are 10 or more).
- Concatenating the parts' rows gives back the original rows (this is what the tests check).

## Options reference

| Command    | Option                 | Description                                                    |
| ---------- | ---------------------- | -------------------------------------------------------------- |
| all        | `-h, --help`           | Help for the command                                            |
| all        | `--json`               | Machine-readable output on stdout                               |
| `validate` | `--strict`             | Exit 1 on warnings as well as errors                            |
| `validate` | `--limit <n>`          | Issues shown per section (default 50, `0` = all)                |
| `price`    | `--increase <x>`       | `10%` or an amount                                              |
| `price`    | `--decrease <x>`       | `5%` or an amount                                               |
| `price`    | `--set <price>`        | Set price                                                       |
| `price`    | `--round-to <mode>`    | `none` (default), `9`, `99`, `.99`, `whole`                     |
| `price`    | `--filter <k=v>`       | `vendor`, `type`, `tag`, `status`, `handle`, `sku`; `!=` excludes; repeatable |
| `price`    | `--keep-compare`       | Compare At Price = old price on drops                           |
| `price`    | `--scale-compare`      | Same change applied to compare-at prices                        |
| `price`    | `-o, --out <file>`     | Output file (required unless `--dry-run`)                       |
| `price`    | `-n, --dry-run`        | Show changes, write nothing                                     |
| `price`    | `--limit <n>`          | Changes listed (default 20, `0` = all)                          |
| `split`    | `--rows <n>`           | Max data rows per part                                          |
| `split`    | `--max-size <size>`    | Max bytes per part (`B`, `KB`, `MB`, `GB`)                      |
| `split`    | `-d, --out-dir <dir>`  | Where to write parts (default: next to the input)               |
| `split`    | `-n, --dry-run`        | Show the plan, write nothing                                    |

## Exit codes

| Code | Meaning                                                                    |
| ---- | -------------------------------------------------------------------------- |
| `0`  | Success (`validate`: no errors; warnings allowed unless `--strict`)         |
| `1`  | `validate` found errors (or warnings with `--strict`)                       |
| `2`  | Invalid usage: unknown command or option, bad value, missing `--out`        |
| `3`  | File problem: not found, unreadable, UTF-16, malformed CSV, cannot write    |
| `4`  | Unexpected internal error                                                   |

## Recipes

**Check a supplier sheet before importing**, and stop a script on errors:

```bash
shopify-csv validate supplier.csv || exit 1
```

**Preview a sale, then write it:**

```bash
shopify-csv price products_export.csv --decrease 20% --round-to 99 --filter "vendor=Clay Works" --keep-compare --dry-run
shopify-csv price products_export.csv --decrease 20% --round-to 99 --filter "vendor=Clay Works" --keep-compare --out eid-sale.csv
```

**End the sale**: re-import the original export you kept. (Or set prices back with `--set` per product if you no longer have it.)

**Store-wide increase that keeps the sale badges consistent:**

```bash
shopify-csv price products_export.csv --increase 8% --round-to 9 --scale-compare --out new-prices.csv
```

**Everything except a protected tag:**

```bash
shopify-csv price products_export.csv --decrease 10% --filter "tag!=no-discount" --filter status=active --out sale.csv
```

**USD store with .99 endings:**

```bash
shopify-csv price products_export.csv --increase 5% --round-to .99 --out usd.csv
```

**Split a big export for a migration** into parts that stay under a size you choose (check Shopify's current import limit in its help centre):

```bash
shopify-csv split full_export.csv --max-size 10MB --out-dir import-parts
```

**Out-of-stock list for the warehouse team:**

```bash
shopify-csv stats products_export.csv --json | node -e "
  const s = JSON.parse(require('fs').readFileSync(0, 'utf8'));
  for (const v of s.inventory.outOfStockVariants) console.log(v.handle, v.sku);
"
```

**Issues as a CSV for a spreadsheet** (with [jq](https://jqlang.github.io/jq/)):

```bash
shopify-csv validate import.csv --json | jq -r '(.errors + .warnings)[] | [.row, .code, .column, .message] | @csv'
```

## Library use

Add it to a project with `npm install @asimcreative/shopify-csv-toolkit`, then:

```js
import { ProductCsv, validate, updatePrices, computeStats, splitCsv } from '@asimcreative/shopify-csv-toolkit';

const csv = await ProductCsv.fromFile('products_export.csv');

const report = validate(csv);
if (!report.ok) console.table(report.errors);

const { csv: repriced, changes } = updatePrices(csv, {
  increase: '10%',
  roundTo: '99',
  filters: ['vendor=Asim Apparel', 'tag!=gift card'],
  scaleCompare: true,
});
await repriced.toFile('products_new.csv');

console.log(computeStats(repriced).price);

const { chunks } = splitCsv(csv, { rows: 500 });
for (const [i, part] of chunks.entries()) await part.toFile(`part-${i + 1}.csv`);
```

Lower-level helpers are exported too: `parseCsv` / `stringifyCsv` (round-trip safe CSV), `toCents` / `formatCents` / `roundCents` (money), and `parseFilter` / `buildRowMatcher`. `ProductCsv#get(row, 'Column Name')` and `#set(...)` address cells by header name.

## Troubleshooting

**`Error: ... is UTF-16 encoded. Save it as "CSV UTF-8"`.** Excel's "Unicode Text" and some "CSV" save options produce UTF-16. In Excel choose *File > Save As > CSV UTF-8 (Comma delimited)*. Google Sheets downloads are already UTF-8.

**`Error: Invalid CSV: Quote Not Closed ... (near line N)`.** A cell starts with a quote that is never closed, usually from a hand edit of the HTML column. Open the file in a text editor at that line. Line numbers here are physical file lines, not spreadsheet rows.

**Prices like `Rs 2,500` or `$19.99` are reported as errors.** Shopify's CSV expects plain numbers. Remove currency symbols and thousands separators (a find-and-replace in the price column is enough).

**Barcodes or SKUs lost their leading zeros.** That happened in a spreadsheet app before the file got here. This toolkit never converts cells to numbers. Re-export from Shopify and use `price` instead of editing in Excel.

**`orphan-rows` error on rows that look fine.** The first row of each handle must carry the Title. This happens when rows were sorted by a column other than Handle, or when a filter in a spreadsheet hid the product row before copying. Re-sort by Handle (keeping the original order within each handle), or start again from the export.

**`price` says "N rows without a price left as-is".** Those are image-only rows (extra product images). They are supposed to have an empty price and are left alone on purpose.

**My filter matched nothing.** Filters compare whole values: `vendor=Clay` does not match `Clay Works`, and `tag=gift` does not match `gift card`. Run `stats` to see the exact vendor and type names.

## Development

```bash
npm install
npm test
```

Tests use the built-in `node --test` runner and fixture CSVs in `test/fixtures/` (a clean export with a BOM, CRLF line endings, multi-line HTML, variants and image rows, and a file with deliberate problems).

## FAQ

### Is Shopify CSV Toolkit free?

Yes. It is open source under the MIT licence and free for personal and commercial use.

### How do I check a Shopify product CSV for errors before importing it?

Run `shopify-csv validate products.csv`. It reports missing handles, orphan variant rows, duplicate SKUs, prices that are not plain numbers, missing image alt text and long SEO fields, each with the spreadsheet row number. Add `--json` for machine-readable output.

### Can I bulk change Shopify prices by a percentage without Excel?

Yes. `shopify-csv price export.csv --decrease 15% --round-to 9 --out sale.csv` changes variant prices in the CSV, with optional rounding (`9`, `99`, `.99`, `whole`), filters by vendor, type, tag, status, handle or SKU, and `--keep-compare` to show the old price as the compare-at price. Re-import the written file in Shopify.

### Will it break my HTML descriptions, barcodes or extra columns?

No. Cells stay text, so leading zeros in barcodes and SKUs are kept, multi-line `Body (HTML)` cells survive, and the BOM, line endings, column order and unknown columns (metafields, app columns) are written back unchanged.

### How do I split a large Shopify product CSV into smaller files?

Use `shopify-csv split export.csv --rows 500` or `--max-size 10MB`. All rows of one product always stay in the same part, and every part gets the full header.

### Does it connect to my Shopify store?

No. It only reads and writes CSV files on your computer; it does not use the Shopify API or need store credentials. You export and import the CSV in the Shopify admin as usual.

## License

[MIT](LICENSE) © 2026 Muhammad Asim Saleem. Built by [Muhammad Asim Saleem](https://www.asimsaleem.dev).
