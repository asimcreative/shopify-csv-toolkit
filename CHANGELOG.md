# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## 1.1.1 - 2026-12-31

Published from GitHub Actions with npm provenance, so npm shows where and how this version was built.

## 1.1.0 - 2026-12-21

Published to npm as `@asimcreative/shopify-csv-toolkit`.

### Added

- `price` now warns when a fixed `--decrease` is larger than a variant's price and takes it to 0, and reports the count as `droppedToZero` in the `--json` summary. Before, those variants became free without any notice.
- The column names of Shopify's current product CSV (`URL handle`, `SKU`, `Price`, `Compare-at price`, `Inventory quantity`, `Product image URL` and others) work in every command, next to the older ones. Before, `validate` rejected such a file with "No Handle column" and `price` stopped with "No Variant Price column". The header is written back as it was, and issues name the column as it appears in the file.
- `validate` warns about more of [Shopify's documented rules](https://help.shopify.com/en/manual/products/import-export/using-csv): an empty Status when the column is present, image alt text over 512 characters, and more than 250 images or 250 tags on one product.

## 1.0.2 - 2026-12-17

### Fixed

- `npm test` failed on Node.js 20 with "Could not find test/*.test.js": the glob was quoted, and `node --test` only expands globs itself from Node.js 21. The pattern is now left to the shell, so the tests run on every supported Node.js version.
- The README install pin now points to `v1.0.2`.

### Added

- GitHub Actions CI running `npm test` on Node.js 20, 22 and 24, with a CI badge in the README.

## 1.0.1 - 2026-12-16

### Fixed

- README install commands used `npx shopify-csv-toolkit` and `npm install -g shopify-csv-toolkit`, which fail because the package is not on npm. They now install from GitHub (`npx github:asimcreative/shopify-csv-toolkit`, `npm install -g github:asimcreative/shopify-csv-toolkit`), and the library section shows `npm install github:asimcreative/shopify-csv-toolkit`.

### Changed

- Replaced the static "tests" badge with a plain line on how to run the tests.

## 1.0.0 - 2026-12-16

First public release.

### Added

- `validate` command: missing handles, orphan variant/image rows, duplicate SKUs, non-numeric or negative prices, compare-at below price, missing image alt text, SEO title over 70 and description over 320 characters, duplicate option combinations, non-adjacent product rows, TRUE/FALSE and Status values. Spreadsheet row numbers, `--strict`, `--limit` and `--json`.
- `price` command: `--increase` / `--decrease` by percentage or amount, `--set`, `--round-to none|9|99|.99|whole` (rounding follows the direction of the change), `--filter` on vendor, type, tag, status, handle and SKU with `!=` exclusion, `--keep-compare`, `--scale-compare`, `--dry-run`, `--json`. Rows without a price (image rows) are never touched; free items stay free.
- `stats` command: products, variants, image rows, vendors, types, status, tracked and out-of-stock variants, items on sale, price range, average and median.
- `split` command: by `--rows` and/or `--max-size`, never separating a product's rows, with oversize warnings and `--dry-run`.
- Round-trip safe CSV reading and writing on top of csv-parse and csv-stringify: BOM, CRLF/LF, multi-line quoted cells, column order and unknown columns preserved; UTF-16 files rejected with a clear message.
- Library API: `ProductCsv`, `validate`, `updatePrices`, `computeStats`, `splitCsv` and the CSV and money helpers.
- Documented exit codes (0-4).
