import { COLUMNS as C } from './product-csv.js';
import { formatCents, toCents } from './money.js';

const countBy = (values) => {
  const map = new Map();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }));
};

/**
 * Summarises a product CSV.
 *
 * Out-of-stock counts only variants whose inventory is tracked (a non-empty
 * Variant Inventory Tracker) and whose quantity is 0 or less. If the file has
 * no Variant Inventory Qty column the count is null (unknown).
 *
 * @param {import('./product-csv.js').ProductCsv} csv
 */
export function computeStats(csv) {
  const groups = csv.groups().filter((g) => g.handle !== '');
  const variantRows = csv.rows.filter((r) => csv.isVariantRow(r));
  const imageRows = csv.rows.filter((r) => csv.get(r, C.imageSrc) !== '');

  const prices = variantRows.map((r) => toCents(csv.get(r, C.price))).filter((c) => c !== null && c >= 0);
  const min = prices.length ? Math.min(...prices) : null;
  const max = prices.length ? Math.max(...prices) : null;
  const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : null;
  const sorted = [...prices].sort((a, b) => a - b);
  const median = sorted.length
    ? sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : Math.round((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
    : null;

  const hasQty = csv.has(C.inventoryQty);
  const hasTracker = csv.has(C.inventoryTracker);
  let tracked = 0;
  let outOfStock = 0;
  const outOfStockList = [];
  if (hasQty) {
    for (const [idx, row] of csv.rows.entries()) {
      if (!csv.isVariantRow(row)) continue;
      const isTracked = hasTracker ? csv.get(row, C.inventoryTracker) !== '' : true;
      if (!isTracked) continue;
      tracked += 1;
      const qty = Number(csv.get(row, C.inventoryQty) || '0');
      if (Number.isFinite(qty) && qty <= 0) {
        outOfStock += 1;
        outOfStockList.push({ row: idx + 2, handle: csv.get(row, C.handle), sku: csv.get(row, C.sku) || null, qty });
      }
    }
  }

  const productField = (col) => groups.map((g) => csv.productValue(g, col)).filter(Boolean);
  const onSale = variantRows.filter((r) => {
    const p = toCents(csv.get(r, C.price));
    const c = toCents(csv.get(r, C.compareAtPrice));
    return p !== null && c !== null && c > p;
  }).length;

  const fmt = (c) => (c === null ? null : formatCents(c, '.'));
  return {
    rows: csv.rows.length,
    products: groups.length,
    variants: variantRows.length,
    imageRows: imageRows.length,
    productsWithoutImages: groups.filter((g) => !g.rows.some((i) => csv.get(csv.rows[i], C.imageSrc) !== '')).length,
    variantsWithoutSku: csv.has(C.sku) ? variantRows.filter((r) => csv.get(r, C.sku) === '').length : null,
    vendors: countBy(productField(C.vendor)),
    types: countBy(productField(C.type)),
    statuses: csv.has(C.status) ? countBy(productField(C.status).map((s) => s.toLowerCase())) : null,
    inventory: hasQty ? { tracked, outOfStock, outOfStockVariants: outOfStockList } : null,
    onSale,
    price: { min: fmt(min), max: fmt(max), average: fmt(avg), median: fmt(median), counted: prices.length },
  };
}
