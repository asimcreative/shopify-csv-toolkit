import { COLUMNS as C, ProductCsv } from './product-csv.js';
import { buildRowMatcher, parseFilter } from './filter.js';
import { applyAdjustment, formatCents, parseAdjustment, roundCents, ROUNDING_MODES, toCents } from './money.js';

/**
 * Bulk price update.
 *
 * Only rows with a numeric Variant Price are touched; image-only rows and
 * other rows with an empty price cell are left exactly as they were.
 *
 * Rounding (--round-to) follows the direction of the change: up for
 * increase and set, down for decrease, so a discount is never smaller than
 * asked for and an increase never smaller either.
 *
 * @param {ProductCsv} csv source (not modified)
 * @param {object} opts
 * @param {string} [opts.increase] "10%" or an amount
 * @param {string} [opts.decrease] "5%" or an amount
 * @param {string} [opts.set] new price
 * @param {string} [opts.roundTo='none'] one of ROUNDING_MODES
 * @param {string[]} [opts.filters] e.g. ["vendor=Acme", "tag!=clearance"]
 * @param {boolean} [opts.keepCompare] set Compare At Price to the old price on price drops
 * @param {boolean} [opts.scaleCompare] apply the same change to existing Compare At Prices
 * @returns {{ csv: ProductCsv, changes: object[], summary: object }}
 */
export function updatePrices(csv, opts) {
  const modes = ['increase', 'decrease', 'set'].filter((k) => opts[k] !== undefined && opts[k] !== null);
  if (modes.length !== 1) throw new Error('Use exactly one of --increase, --decrease or --set');
  const kind = modes[0];
  const adj = parseAdjustment(kind, opts[kind]);

  const roundTo = String(opts.roundTo ?? 'none');
  if (!ROUNDING_MODES.includes(roundTo)) {
    throw new Error(`--round-to must be one of ${ROUNDING_MODES.join(', ')} (got "${opts.roundTo}")`);
  }
  if (opts.keepCompare && opts.scaleCompare) throw new Error('Use either --keep-compare or --scale-compare, not both');
  if (opts.scaleCompare && kind === 'set') throw new Error('--scale-compare cannot be used with --set');
  if (!csv.has(C.price)) throw new Error('No "Variant Price" or "Price" column in this file');
  if ((opts.keepCompare || opts.scaleCompare) && !csv.has(C.compareAtPrice)) {
    throw new Error('No "Variant Compare At Price" or "Compare-at price" column in this file');
  }

  const filters = (opts.filters ?? []).map(parseFilter);
  const matches = buildRowMatcher(csv, filters);
  const direction = kind === 'decrease' ? 'down' : 'up';
  const adjust = (cents) => roundCents(applyAdjustment(cents, adj), roundTo, direction);

  const out = csv.clone();
  const changes = [];
  const summary = {
    adjustment: adj.label,
    roundTo,
    filters: filters.map((f) => f.expr),
    rows: csv.rows.length,
    variantsUpdated: 0,
    variantsUnchanged: 0,
    filteredOut: 0,
    skippedEmpty: 0,
    skippedInvalid: 0,
    skippedZero: 0,
    compareSet: 0,
    compareScaled: 0,
    compareNotSet: 0,
    compareBelowPrice: 0,
    droppedToZero: 0,
  };
  const skipped = [];

  out.rows.forEach((row, i) => {
    const oldRaw = out.get(row, C.price);
    if (oldRaw === '') {
      summary.skippedEmpty += 1;
      return;
    }
    if (!matches(i)) {
      summary.filteredOut += 1;
      return;
    }
    const oldCents = toCents(oldRaw);
    if (oldCents === null || oldCents < 0) {
      summary.skippedInvalid += 1;
      skipped.push({ row: ProductCsv.rowNumber(i), handle: out.get(row, C.handle), price: oldRaw, reason: 'not a valid price' });
      return;
    }
    if (oldCents === 0 && kind !== 'set') {
      summary.skippedZero += 1; // free items stay free; rounding would otherwise make them 9 or 99
      return;
    }

    const newCents = adjust(oldCents);
    // A fixed --decrease larger than the price clamps it to 0: the variant becomes free.
    if (newCents === 0 && kind !== 'set') summary.droppedToZero += 1;
    const newRaw = formatCents(newCents, oldRaw);
    const compareRaw = out.get(row, C.compareAtPrice);
    let newCompare = compareRaw;

    if (opts.keepCompare) {
      if (newCents < oldCents) {
        const existing = toCents(compareRaw);
        // Keep an existing, higher "was" price rather than lowering it.
        newCompare = existing !== null && existing > oldCents ? compareRaw : oldRaw;
        if (newCompare !== compareRaw) summary.compareSet += 1;
      } else {
        summary.compareNotSet += 1;
      }
    } else if (opts.scaleCompare && compareRaw !== '') {
      const c = toCents(compareRaw);
      if (c !== null && c > 0) {
        newCompare = formatCents(adjust(c), compareRaw);
        if (newCompare !== compareRaw) summary.compareScaled += 1;
      }
    }

    const compareAfter = toCents(newCompare);
    if (compareAfter !== null && compareAfter <= newCents) summary.compareBelowPrice += 1;

    if (newRaw === out.raw(row, C.price).trim() && newCompare === compareRaw) {
      summary.variantsUnchanged += 1;
      return;
    }
    out.set(row, C.price, newRaw);
    if (newCompare !== compareRaw) out.set(row, C.compareAtPrice, newCompare);
    summary.variantsUpdated += 1;
    changes.push({
      row: ProductCsv.rowNumber(i),
      handle: out.get(row, C.handle) || null,
      sku: out.get(row, C.sku) || null,
      oldPrice: oldRaw,
      newPrice: newRaw,
      oldCompareAt: compareRaw,
      newCompareAt: newCompare,
    });
  });

  return { csv: out, changes, skipped, summary };
}
