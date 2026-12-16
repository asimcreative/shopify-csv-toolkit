import { readFile, writeFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

/** Raised when a file cannot be decoded or parsed as CSV. */
export class CsvError extends Error {
  constructor(message, { line } = {}) {
    super(message);
    this.name = 'CsvError';
    if (line !== undefined) this.line = line;
  }
}

/**
 * Detects the record separator from the first line break that is not inside
 * a quoted field. Defaults to "\n".
 */
export function detectEol(text) {
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      return ch === '\r' && text[i + 1] === '\n' ? '\r\n' : ch;
    }
  }
  return '\n';
}

/**
 * Parses RFC 4180 CSV text.
 *
 * - A UTF-8 byte order mark is removed and remembered in `bom`.
 * - Quoted fields may contain commas, doubled quotes and line breaks
 *   (Shopify's Body (HTML) column often does).
 * - Every cell stays a string; nothing is coerced, so SKUs like "00123" and
 *   barcodes are preserved exactly.
 * - Blank lines are skipped. Rows may be shorter or longer than the header.
 *
 * @param {string} text
 * @returns {{ headers: string[], rows: string[][], bom: boolean, eol: string }}
 */
export function parseCsv(text) {
  const bom = text.charCodeAt(0) === 0xfeff;
  const body = bom ? text.slice(1) : text;
  let records;
  try {
    records = parse(body, {
      bom: false,
      skip_empty_lines: true,
      relax_column_count: true,
    });
  } catch (err) {
    throw new CsvError(`Invalid CSV: ${err.message}`, { line: err.lines });
  }
  if (records.length === 0) throw new CsvError('The CSV file is empty');
  const [headers, ...rows] = records;
  return { headers, rows, bom, eol: detectEol(body) };
}

/**
 * Serialises headers and rows back to CSV.
 *
 * Fields are quoted only when needed: when they contain the delimiter, a
 * quote, or a line break (including a bare "\r" or "\n" in a file that uses
 * "\r\n" between records). Rows shorter than the header are padded with
 * empty cells; extra cells are kept.
 *
 * @param {{ headers: string[], rows: string[][] }} table
 * @param {{ bom?: boolean, eol?: string }} [format]
 */
export function stringifyCsv({ headers, rows }, { bom = false, eol = '\n' } = {}) {
  const width = headers.length;
  const padded = rows.map((row) => (row.length >= width ? row : [...row, ...Array(width - row.length).fill('')]));
  const text = stringify([headers, ...padded], {
    record_delimiter: eol,
    quoted_match: /[\r\n]/,
    eof: true,
  });
  return (bom ? '﻿' : '') + text;
}

/** Reads and parses a CSV file. Rejects UTF-16 files with a helpful message. */
export async function readCsvFile(file) {
  let buf;
  try {
    buf = await readFile(file);
  } catch (err) {
    throw new CsvError(err.code === 'ENOENT' ? `File not found: ${file}` : `Cannot read ${file}: ${err.message}`);
  }
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)) {
    throw new CsvError(`${file} is UTF-16 encoded. Save it as "CSV UTF-8" and try again.`);
  }
  return parseCsv(buf.toString('utf8'));
}

/** Writes a table with the given BOM / line ending settings. */
export async function writeCsvFile(file, table, format) {
  await writeFile(file, stringifyCsv(table, format), 'utf8');
}
