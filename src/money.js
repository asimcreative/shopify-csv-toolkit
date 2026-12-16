/**
 * Prices are handled as integer cents to avoid floating point drift
 * (0.1 + 0.2 problems would otherwise show up as 1999.0000000002).
 */

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/** True if the string is a plain decimal number such as "1999", "19.99" or "-5". */
export function isPlainNumber(value) {
  return PLAIN_NUMBER.test(String(value).trim());
}

/**
 * Parses a plain decimal price into integer cents. Returns null for anything
 * else ("Rs 1,999", "", "abc"). More than two decimals are rounded half up.
 */
export function toCents(value) {
  const str = String(value).trim();
  if (!PLAIN_NUMBER.test(str)) return null;
  const negative = str.startsWith('-');
  const [whole, frac = ''] = str.replace('-', '').split('.');
  let cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (frac.length > 2 && Number(frac[2]) >= 5) cents += 1;
  return negative ? -cents : cents;
}

/**
 * Formats cents as a price string. When `like` (the original cell) had a
 * decimal point, two decimals are always written ("1999.00"); otherwise
 * whole amounts are written without decimals ("1999").
 */
export function formatCents(cents, like = '') {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const withDecimals = String(like).includes('.') || frac !== 0;
  const text = withDecimals ? `${whole}.${String(frac).padStart(2, '0')}` : String(whole);
  return negative ? `-${text}` : text;
}

/**
 * Rounding modes for --round-to. Each is a price "grid" in cents: prices
 * land on step * k + offset.
 */
export const ROUNDING = Object.freeze({
  none: null,
  whole: { step: 100, offset: 0 }, // 1234.56 -> 1235
  9: { step: 1000, offset: 900 }, // 1234 -> 1239
  99: { step: 10000, offset: 9900 }, // 1234 -> 1299
  '.99': { step: 100, offset: 99 }, // 12.34 -> 12.99
});

export const ROUNDING_MODES = Object.keys(ROUNDING);

/**
 * Snaps cents onto the rounding grid.
 *
 * @param {number} cents
 * @param {string} mode one of ROUNDING_MODES
 * @param {'up'|'down'} direction "up" never lowers the price, "down" never
 *   raises it. Rounding down below zero falls back to rounding up.
 */
export function roundCents(cents, mode, direction = 'up') {
  const grid = ROUNDING[mode];
  if (grid === undefined) throw new Error(`Unknown rounding mode "${mode}"`);
  if (grid === null) return cents;
  const { step, offset } = grid;
  const up = Math.ceil((cents - offset) / step) * step + offset;
  if (direction === 'up') return up;
  const down = Math.floor((cents - offset) / step) * step + offset;
  return down < 0 ? up : down;
}

/**
 * Parses a price adjustment.
 *   "10%"  -> percentage, "150" -> fixed amount (in the store currency).
 *
 * @param {'increase'|'decrease'|'set'} kind
 * @param {string} value
 * @returns {{ kind: string, percent?: number, cents?: number, label: string }}
 */
export function parseAdjustment(kind, value) {
  const str = String(value).trim();
  const pct = /^(\d+(?:\.\d+)?)%$/.exec(str);
  if (pct && kind !== 'set') {
    const percent = Number(pct[1]);
    if (kind === 'decrease' && percent >= 100) throw new Error(`--decrease must be below 100%, got ${str}`);
    return { kind, percent, label: `${kind} ${percent}%` };
  }
  const cents = toCents(str);
  if (cents === null || cents < 0) {
    throw new Error(
      kind === 'set'
        ? `--set expects a plain price such as 1999 or 19.99, got "${value}"`
        : `--${kind} expects a percentage (10%) or an amount (150), got "${value}"`,
    );
  }
  return { kind, cents, label: `${kind} ${str}` };
}

/** Applies an adjustment to a price in cents (result rounded to the cent). */
export function applyAdjustment(cents, adj) {
  switch (adj.kind) {
    case 'set':
      return adj.cents;
    case 'increase':
      return adj.percent !== undefined ? Math.round((cents * (100 + adj.percent)) / 100) : cents + adj.cents;
    case 'decrease': {
      const next = adj.percent !== undefined ? Math.round((cents * (100 - adj.percent)) / 100) : cents - adj.cents;
      return Math.max(0, next);
    }
    default:
      throw new Error(`Unknown adjustment ${adj.kind}`);
  }
}
