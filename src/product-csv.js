import { readCsvFile, stringifyCsv, writeCsvFile } from './csv.js';

/**
 * Column headers from Shopify's product CSV format that this toolkit reads.
 * Any other column is carried through untouched.
 */
export const COLUMNS = Object.freeze({
  handle: 'Handle',
  title: 'Title',
  body: 'Body (HTML)',
  vendor: 'Vendor',
  productCategory: 'Product Category',
  type: 'Type',
  tags: 'Tags',
  published: 'Published',
  option1Name: 'Option1 Name',
  option1Value: 'Option1 Value',
  option2Name: 'Option2 Name',
  option2Value: 'Option2 Value',
  option3Name: 'Option3 Name',
  option3Value: 'Option3 Value',
  sku: 'Variant SKU',
  grams: 'Variant Grams',
  inventoryTracker: 'Variant Inventory Tracker',
  inventoryQty: 'Variant Inventory Qty',
  inventoryPolicy: 'Variant Inventory Policy',
  fulfillmentService: 'Variant Fulfillment Service',
  price: 'Variant Price',
  compareAtPrice: 'Variant Compare At Price',
  requiresShipping: 'Variant Requires Shipping',
  taxable: 'Variant Taxable',
  barcode: 'Variant Barcode',
  imageSrc: 'Image Src',
  imagePosition: 'Image Position',
  imageAlt: 'Image Alt Text',
  giftCard: 'Gift Card',
  seoTitle: 'SEO Title',
  seoDescription: 'SEO Description',
  variantImage: 'Variant Image',
  weightUnit: 'Variant Weight Unit',
  status: 'Status',
});

const normalize = (name) => String(name).trim().toLowerCase();

/**
 * A Shopify product CSV held in memory: the raw header and rows plus helpers
 * to address cells by column name. Rows are arrays of strings in file order.
 */
export class ProductCsv {
  /**
   * @param {{ headers: string[], rows: string[][], bom?: boolean, eol?: string }} table
   */
  constructor({ headers, rows, bom = false, eol = '\n' }) {
    this.headers = headers;
    this.rows = rows;
    this.bom = bom;
    this.eol = eol;
    this._index = new Map();
    headers.forEach((h, i) => {
      const key = normalize(h);
      if (!this._index.has(key)) this._index.set(key, i);
    });
  }

  static async fromFile(file) {
    return new ProductCsv(await readCsvFile(file));
  }

  /** Column index for a header name (case and surrounding spaces ignored), or -1. */
  col(name) {
    return this._index.get(normalize(name)) ?? -1;
  }

  has(name) {
    return this.col(name) !== -1;
  }

  /** Trimmed cell value; "" when the column or cell does not exist. */
  get(row, name) {
    const i = this.col(name);
    if (i === -1) return '';
    return (row[i] ?? '').trim();
  }

  /** Untrimmed cell value. */
  raw(row, name) {
    const i = this.col(name);
    return i === -1 ? '' : (row[i] ?? '');
  }

  /** Sets a cell; throws if the column does not exist. */
  set(row, name, value) {
    const i = this.col(name);
    if (i === -1) throw new Error(`Column "${name}" not found`);
    while (row.length <= i) row.push('');
    row[i] = value;
  }

  /** 1-based spreadsheet row number (the header is row 1). */
  static rowNumber(index) {
    return index + 2;
  }

  /**
   * True for rows that describe a variant (the first row of a product also
   * carries its first variant). Image-only rows return false.
   */
  isVariantRow(row) {
    return (
      this.get(row, COLUMNS.price) !== '' ||
      this.get(row, COLUMNS.sku) !== '' ||
      this.get(row, COLUMNS.option1Value) !== ''
    );
  }

  /**
   * Groups row indexes by Handle in order of first appearance. Rows with an
   * empty Handle are attached to the preceding product (key "" if none).
   *
   * @returns {Array<{ handle: string, rows: number[] }>}
   */
  groups() {
    const map = new Map();
    let current = '';
    this.rows.forEach((row, i) => {
      const handle = this.get(row, COLUMNS.handle);
      const key = handle === '' ? current : handle;
      if (handle !== '') current = handle;
      if (!map.has(key)) map.set(key, { handle: key, rows: [] });
      map.get(key).rows.push(i);
    });
    return [...map.values()];
  }

  /**
   * Product-level value for a group: the first non-empty value of `name`
   * among the group's rows (normally the product's first row).
   */
  productValue(group, name) {
    for (const i of group.rows) {
      const v = this.get(this.rows[i], name);
      if (v !== '') return v;
    }
    return '';
  }

  /** Deep copy, so a transform can leave the original untouched. */
  clone() {
    return new ProductCsv({
      headers: [...this.headers],
      rows: this.rows.map((r) => [...r]),
      bom: this.bom,
      eol: this.eol,
    });
  }

  /** New ProductCsv with the same header and format and the given rows. */
  withRows(rows) {
    return new ProductCsv({ headers: this.headers, rows, bom: this.bom, eol: this.eol });
  }

  toString() {
    return stringifyCsv(this, { bom: this.bom, eol: this.eol });
  }

  async toFile(file) {
    await writeCsvFile(file, this, { bom: this.bom, eol: this.eol });
  }
}

/** Splits Shopify's comma-separated Tags cell. */
export function splitTags(value) {
  return value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}
