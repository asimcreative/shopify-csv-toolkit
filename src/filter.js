import { COLUMNS as C, splitTags } from './product-csv.js';

/**
 * Filter keys. Product-level keys are read from the product's rows (Vendor,
 * Type, Tags and Status only appear on a product's first row in Shopify
 * exports), variant-level keys from the row itself.
 */
const KEYS = {
  vendor: { column: C.vendor, level: 'product' },
  type: { column: C.type, level: 'product' },
  tag: { column: C.tags, level: 'product', list: true },
  status: { column: C.status, level: 'product' },
  handle: { column: C.handle, level: 'product' },
  sku: { column: C.sku, level: 'variant' },
};

export const FILTER_KEYS = Object.keys(KEYS);

/**
 * Parses "vendor=Acme", "tag=sale" or "tag!=no-discount".
 * Matching is case-insensitive and exact (whole value, or whole tag).
 */
export function parseFilter(expr) {
  const m = /^\s*([a-z]+)\s*(!=|=)\s*(.*?)\s*$/i.exec(expr);
  if (!m) throw new Error(`Invalid filter "${expr}": use key=value or key!=value`);
  const key = m[1].toLowerCase();
  if (!KEYS[key]) throw new Error(`Unknown filter key "${m[1]}": use one of ${FILTER_KEYS.join(', ')}`);
  if (m[3] === '') throw new Error(`Filter "${expr}" has no value`);
  return { key, negate: m[2] === '!=', value: m[3].toLowerCase(), expr: expr.trim() };
}

/**
 * Builds a predicate (rowIndex) => boolean for the given filters (AND-ed).
 * @param {import('./product-csv.js').ProductCsv} csv
 * @param {Array<ReturnType<typeof parseFilter>>} filters
 */
export function buildRowMatcher(csv, filters) {
  if (filters.length === 0) return () => true;
  const groupOf = new Map();
  for (const g of csv.groups()) for (const i of g.rows) groupOf.set(i, g);

  return (i) =>
    filters.every((f) => {
      const spec = KEYS[f.key];
      const raw = spec.level === 'product' ? csv.productValue(groupOf.get(i), spec.column) : csv.get(csv.rows[i], spec.column);
      const values = spec.list ? splitTags(raw).map((t) => t.toLowerCase()) : [raw.toLowerCase()];
      const hit = values.includes(f.value);
      return f.negate ? !hit : hit;
    });
}
