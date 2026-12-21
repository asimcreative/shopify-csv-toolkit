import { COLUMNS as C, ProductCsv, splitTags } from './product-csv.js';
import { isPlainNumber, toCents } from './money.js';

/** Limits from https://help.shopify.com/en/manual/products/import-export/using-csv */
export const LIMITS = Object.freeze({ seoTitle: 70, seoDescription: 320, imageAlt: 512, images: 250, tags: 250 });

const BOOLEAN_COLUMNS = [C.published, C.requiresShipping, C.taxable, C.giftCard];
const STATUS_VALUES = new Set(['active', 'draft', 'archived']);

/** Length in characters as a person counts them (emoji and Urdu count as one each). */
const charLength = (s) => [...s].length;

/**
 * Validates a Shopify product CSV.
 *
 * Errors are problems that will make an import fail or produce wrong data;
 * warnings are things worth a look. Row numbers are spreadsheet rows: the
 * header is row 1, the first product row is row 2.
 *
 * @param {ProductCsv} csv
 * @returns {{ ok: boolean, errors: Issue[], warnings: Issue[], summary: object }}
 *
 * @typedef {{ row: number, column: string|null, handle: string|null, code: string, message: string }} Issue
 */
export function validate(csv) {
  const errors = [];
  const warnings = [];
  const issue = (list, index, column, code, message, handle = null) =>
    list.push({ row: index === null ? 1 : ProductCsv.rowNumber(index), column: column === null ? null : csv.label(column), handle, code, message });
  const error = (...a) => issue(errors, ...a);
  const warn = (...a) => issue(warnings, ...a);

  // Header checks
  if (!csv.has(C.handle)) {
    error(null, C.handle, 'missing-handle-column', 'No "Handle" or "URL handle" column: this does not look like a Shopify product CSV');
    return finish(csv, errors, warnings);
  }
  const seen = new Map();
  csv.headers.forEach((h) => {
    const key = h.trim().toLowerCase();
    if (key === '') warn(null, null, 'empty-header', 'A column has an empty header');
    else if (seen.has(key)) warn(null, h, 'duplicate-header', `Column "${h}" appears more than once; only the first is read`);
    seen.set(key, true);
  });
  if (!csv.has(C.imageAlt) && csv.rows.some((r) => csv.get(r, C.imageSrc) !== '')) {
    warn(null, C.imageAlt, 'missing-alt-column', 'Images are present but there is no "Image Alt Text" column');
  }

  const skuRows = new Map();
  const lastRowOfHandle = new Map();
  const groupOfRow = new Map();
  const groups = csv.groups();
  for (const g of groups) for (const i of g.rows) groupOfRow.set(i, g);

  csv.rows.forEach((row, i) => {
    const handle = csv.get(row, C.handle);
    const ctx = handle || groupOfRow.get(i)?.handle || null;

    if (row.length > csv.headers.length && row.slice(csv.headers.length).some((c) => c.trim() !== '')) {
      warn(i, null, 'extra-cells', `Row has ${row.length} cells but the header has ${csv.headers.length}`, ctx);
    }

    if (handle === '') {
      error(i, C.handle, 'missing-handle', 'Handle is empty', ctx);
    } else {
      const last = lastRowOfHandle.get(handle);
      if (last !== undefined && last !== i - 1) {
        warn(i, C.handle, 'handle-not-contiguous', `Rows for "${handle}" are not together (previous row ${ProductCsv.rowNumber(last)}); keep each product's rows adjacent`, handle);
      }
      lastRowOfHandle.set(handle, i);
    }

    // Prices
    const priceRaw = csv.get(row, C.price);
    let priceCents = null;
    if (priceRaw !== '') {
      if (!isPlainNumber(priceRaw)) error(i, C.price, 'price-not-number', `Price "${priceRaw}" is not a plain number (use 1999 or 19.99, no currency or commas)`, ctx);
      else if ((priceCents = toCents(priceRaw)) < 0) error(i, C.price, 'price-negative', `Price ${priceRaw} is negative`, ctx);
    } else if (csv.has(C.price) && csv.isVariantRow(row)) {
      warn(i, C.price, 'price-missing', 'Variant has no price', ctx);
    }

    const compareRaw = csv.get(row, C.compareAtPrice);
    if (compareRaw !== '') {
      if (!isPlainNumber(compareRaw)) {
        error(i, C.compareAtPrice, 'compare-not-number', `Compare-at price "${compareRaw}" is not a plain number`, ctx);
      } else {
        const compareCents = toCents(compareRaw);
        if (compareCents < 0) error(i, C.compareAtPrice, 'compare-negative', `Compare-at price ${compareRaw} is negative`, ctx);
        else if (priceCents !== null && priceCents >= 0 && compareCents < priceCents) {
          warn(i, C.compareAtPrice, 'compare-below-price', `Compare-at price ${compareRaw} is lower than price ${priceRaw}`, ctx);
        }
      }
    }

    // SKUs
    const sku = csv.get(row, C.sku);
    if (sku !== '') {
      const key = sku.toLowerCase();
      if (!skuRows.has(key)) skuRows.set(key, []);
      skuRows.get(key).push(i);
    }

    // Inventory
    const qty = csv.get(row, C.inventoryQty);
    if (qty !== '' && !/^-?\d+$/.test(qty)) {
      warn(i, C.inventoryQty, 'qty-not-integer', `Inventory quantity "${qty}" is not a whole number`, ctx);
    }

    // Images
    const src = csv.get(row, C.imageSrc);
    if (src !== '') {
      if (!/^https?:\/\//i.test(src)) warn(i, C.imageSrc, 'image-not-url', `${csv.label(C.imageSrc)} "${src}" is not an http(s) URL`, ctx);
      if (csv.has(C.imageAlt) && csv.get(row, C.imageAlt) === '') {
        warn(i, C.imageAlt, 'image-alt-missing', 'Image has no alt text', ctx);
      }
      const altLength = charLength(csv.get(row, C.imageAlt));
      if (altLength > LIMITS.imageAlt) {
        warn(i, C.imageAlt, 'image-alt-long', `Image alt text is ${altLength} characters (over ${LIMITS.imageAlt})`, ctx);
      }
    }

    // SEO
    const seoTitle = csv.get(row, C.seoTitle);
    if (charLength(seoTitle) > LIMITS.seoTitle) {
      warn(i, C.seoTitle, 'seo-title-long', `SEO title is ${charLength(seoTitle)} characters (over ${LIMITS.seoTitle})`, ctx);
    }
    const seoDescription = csv.get(row, C.seoDescription);
    if (charLength(seoDescription) > LIMITS.seoDescription) {
      warn(i, C.seoDescription, 'seo-description-long', `SEO description is ${charLength(seoDescription)} characters (over ${LIMITS.seoDescription})`, ctx);
    }

    // Enumerations
    for (const col of BOOLEAN_COLUMNS) {
      const v = csv.get(row, col);
      if (v !== '' && !/^(true|false)$/i.test(v)) warn(i, col, 'not-boolean', `${csv.label(col)} should be TRUE or FALSE, got "${v}"`, ctx);
    }
    const status = csv.get(row, C.status);
    if (status !== '' && !STATUS_VALUES.has(status.toLowerCase())) {
      warn(i, C.status, 'status-unknown', `Status should be active, draft or archived, got "${status}"`, ctx);
    }
  });

  // Product-level checks
  const hasTitle = csv.has(C.title);
  for (const g of groups) {
    if (g.handle === '') continue;
    const first = g.rows[0];
    const orphan = hasTitle && csv.get(csv.rows[first], C.title) === '';
    if (orphan) {
      error(first, C.title, 'orphan-rows', `No product row for "${g.handle}": its first row has no Title, so these rows have no product to attach to`, g.handle);
    }

    if (!orphan && csv.has(C.status) && csv.productValue(g, C.status) === '') {
      warn(first, C.status, 'status-missing', 'Status is empty; when the column is present every product needs active, draft or archived', g.handle);
    }
    const tags = splitTags(csv.productValue(g, C.tags)).length;
    if (tags > LIMITS.tags) {
      warn(first, C.tags, 'too-many-tags', `Product has ${tags} tags; Shopify allows ${LIMITS.tags}`, g.handle);
    }
    const images = new Set(g.rows.map((i) => csv.get(csv.rows[i], C.imageSrc)).filter(Boolean)).size;
    if (images > LIMITS.images) {
      warn(first, C.imageSrc, 'too-many-images', `Product has ${images} images; Shopify allows ${LIMITS.images}`, g.handle);
    }

    const combos = new Map();
    for (const i of g.rows) {
      const row = csv.rows[i];
      if (!csv.isVariantRow(row)) continue;
      const values = [C.option1Value, C.option2Value, C.option3Value].map((c) => csv.get(row, c).toLowerCase());
      if (values.every((v) => v === '')) continue;
      const combo = values.join(' / ');
      if (combos.has(combo)) {
        warn(i, C.option1Value, 'duplicate-variant', `Same option values as row ${ProductCsv.rowNumber(combos.get(combo))} in "${g.handle}"`, g.handle);
      } else combos.set(combo, i);
    }
  }

  for (const rows of skuRows.values()) {
    if (rows.length < 2) continue;
    for (const i of rows.slice(1)) {
      const sku = csv.get(csv.rows[i], C.sku);
      error(i, C.sku, 'duplicate-sku', `SKU "${sku}" is also used on row ${ProductCsv.rowNumber(rows[0])}`, csv.get(csv.rows[i], C.handle) || null);
    }
  }

  return finish(csv, errors, warnings, groups);
}

function finish(csv, errors, warnings, groups = []) {
  const byRow = (a, b) => a.row - b.row;
  errors.sort(byRow);
  warnings.sort(byRow);
  const products = groups.filter((g) => g.handle !== '').length;
  const variants = csv.has(C.handle) ? csv.rows.filter((r) => csv.isVariantRow(r)).length : 0;
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: { rows: csv.rows.length, products, variants, errors: errors.length, warnings: warnings.length },
  };
}
