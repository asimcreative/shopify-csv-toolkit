import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAdjustment, formatCents, isPlainNumber, parseAdjustment, roundCents, toCents } from '../src/money.js';

test('toCents parses plain decimals only', () => {
  assert.equal(toCents('1999'), 199900);
  assert.equal(toCents('19.99'), 1999);
  assert.equal(toCents('19.9'), 1990);
  assert.equal(toCents(' 0.05 '), 5);
  assert.equal(toCents('1.005'), 101, 'third decimal rounds half up');
  assert.equal(toCents('-5'), -500);
  for (const bad of ['', 'abc', 'Rs 1999', '1,999', '$19.99', '19.', '.5', '1e3']) assert.equal(toCents(bad), null, bad);
  assert.equal(isPlainNumber('12.50'), true);
  assert.equal(isPlainNumber('12,50'), false);
});

test('formatCents follows the style of the original cell', () => {
  assert.equal(formatCents(219900, '1999.00'), '2199.00');
  assert.equal(formatCents(219900, '1999'), '2199');
  assert.equal(formatCents(219950, '1999'), '2199.50', 'cents force decimals');
  assert.equal(formatCents(5, '1.00'), '0.05');
  assert.equal(formatCents(-150, ''), '-1.50');
});

test('round to 9: whole prices ending in 9', () => {
  assert.equal(roundCents(123400, '9', 'up'), 123900);
  assert.equal(roundCents(123900, '9', 'up'), 123900, 'already on the grid');
  assert.equal(roundCents(123950, '9', 'up'), 124900);
  assert.equal(roundCents(123400, '9', 'down'), 122900);
  assert.equal(roundCents(123900, '9', 'down'), 123900);
  assert.equal(roundCents(500, '9', 'down'), 900, 'falls back to up instead of going negative');
});

test('round to 99: whole prices ending in 99', () => {
  assert.equal(roundCents(123400, '99', 'up'), 129900);
  assert.equal(roundCents(205000, '99', 'up'), 209900);
  assert.equal(roundCents(219890, '99', 'up'), 219900);
  assert.equal(roundCents(123400, '99', 'down'), 119900);
  assert.equal(roundCents(199900, '99', 'down'), 199900);
});

test('round to .99, whole and none', () => {
  assert.equal(roundCents(1234, '.99', 'up'), 1299);
  assert.equal(roundCents(1299, '.99', 'up'), 1299);
  assert.equal(roundCents(1234, '.99', 'down'), 1199);
  assert.equal(roundCents(123456, 'whole', 'up'), 123500);
  assert.equal(roundCents(123456, 'whole', 'down'), 123400);
  assert.equal(roundCents(123456, 'none', 'up'), 123456);
  assert.throws(() => roundCents(1, '5'), /Unknown rounding mode/);
});

test('parseAdjustment accepts percentages and amounts', () => {
  assert.deepEqual(parseAdjustment('increase', '10%'), { kind: 'increase', percent: 10, label: 'increase 10%' });
  assert.deepEqual(parseAdjustment('decrease', '7.5%'), { kind: 'decrease', percent: 7.5, label: 'decrease 7.5%' });
  assert.deepEqual(parseAdjustment('increase', '150'), { kind: 'increase', cents: 15000, label: 'increase 150' });
  assert.deepEqual(parseAdjustment('set', '1999'), { kind: 'set', cents: 199900, label: 'set 1999' });
  assert.throws(() => parseAdjustment('decrease', '100%'), /below 100%/);
  assert.throws(() => parseAdjustment('set', '10%'), /--set expects a plain price/);
  assert.throws(() => parseAdjustment('increase', 'ten'), /percentage/);
  assert.throws(() => parseAdjustment('increase', '-5'), /percentage/);
});

test('applyAdjustment computes in cents without float drift', () => {
  assert.equal(applyAdjustment(199900, { kind: 'increase', percent: 10 }), 219890);
  assert.equal(applyAdjustment(1999, { kind: 'increase', percent: 10 }), 2199);
  assert.equal(applyAdjustment(1999, { kind: 'decrease', percent: 5 }), 1899);
  assert.equal(applyAdjustment(1000, { kind: 'increase', cents: 250 }), 1250);
  assert.equal(applyAdjustment(1000, { kind: 'decrease', cents: 2500 }), 0, 'never below zero');
  assert.equal(applyAdjustment(1000, { kind: 'set', cents: 777 }), 777);
});
