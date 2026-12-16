import { stringifyCsv } from './csv.js';

/**
 * Splits a product CSV into chunks without separating a product's rows.
 *
 * Products are kept in order of first appearance. If a product's rows are
 * scattered through the file they are gathered together in its chunk.
 * A single product larger than the limit gets a chunk of its own (reported
 * in `oversized`) because splitting it would break the import.
 *
 * @param {import('./product-csv.js').ProductCsv} csv
 * @param {{ rows?: number, maxBytes?: number }} limits data rows per chunk
 *   (header excluded) and/or approximate bytes per chunk (header included)
 * @returns {{ chunks: import('./product-csv.js').ProductCsv[], oversized: Array<{ handle: string, rows: number, bytes: number }> }}
 */
export function splitCsv(csv, { rows: maxRows, maxBytes } = {}) {
  if (maxRows !== undefined && (!Number.isInteger(maxRows) || maxRows < 1)) throw new Error('--rows must be a positive whole number');
  if (maxBytes !== undefined && (!Number.isInteger(maxBytes) || maxBytes < 1)) throw new Error('--max-size must be a positive number of bytes');
  if (!maxRows && !maxBytes) throw new Error('Give a row limit (--rows) and/or a size limit (--max-size)');

  const format = { bom: false, eol: csv.eol };
  const headerBytes = Buffer.byteLength(stringifyCsv({ headers: csv.headers, rows: [] }, format)) + (csv.bom ? 3 : 0);
  const rowBytes = (rows) => Buffer.byteLength(stringifyCsv({ headers: [], rows }, format));

  const chunks = [];
  const oversized = [];
  let current = [];
  let currentBytes = headerBytes;

  const flush = () => {
    if (current.length) chunks.push(csv.withRows(current));
    current = [];
    currentBytes = headerBytes;
  };

  for (const group of csv.groups()) {
    const rows = group.rows.map((i) => csv.rows[i]);
    const bytes = rowBytes(rows.map((r) => (r.length >= csv.headers.length ? r : [...r, ...Array(csv.headers.length - r.length).fill('')])));
    const tooManyRows = maxRows && rows.length > maxRows;
    const tooBig = maxBytes && headerBytes + bytes > maxBytes;
    if (tooManyRows || tooBig) {
      oversized.push({ handle: group.handle, rows: rows.length, bytes: headerBytes + bytes });
      flush();
      current = rows;
      flush();
      continue;
    }
    const fitsRows = !maxRows || current.length + rows.length <= maxRows;
    const fitsBytes = !maxBytes || currentBytes + bytes <= maxBytes;
    if (!fitsRows || !fitsBytes) flush();
    current.push(...rows);
    currentBytes += bytes;
  }
  flush();
  return { chunks, oversized };
}

/** Parses "500KB", "14MB", "1.5mb" or a plain byte count. */
export function parseSize(value) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?\s*$/i.exec(String(value));
  if (!m) throw new Error(`Invalid size "${value}": use bytes or a unit such as 500KB or 14MB`);
  const mult = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[(m[2] ?? 'b').toLowerCase()];
  const bytes = Math.floor(Number(m[1]) * mult);
  if (bytes < 1) throw new Error(`Size must be positive, got "${value}"`);
  return bytes;
}
