'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const [A, B] = require('../evidence/horizon.json').pools;
require('../src/core.js');
require('../src/limit.js');
const { analyze } = globalThis.ExitLimit;
const { units, decimal } = globalThis.ExitCore;
const MAX = (1n << 63n) - 1n;
const pool = (reserveIn, reserveOut) => ({ reserveIn, reserveOut, feeBp: 30 });

test('limit / exact outputs and minimum input on both sides of the 80 XLM boundary', () => {
  const expected = {
    quantity: '100.0000000', minimum: '80.0000000', removedBp: 1902, output: '80.0010503',
    passes: true, gap: '0.0010503', breakpoint: 1902, requiredQuantity: '99.9983639',
    baseline: '83.1248957'
  };
  const above = analyze(A, '100', '80.0', 1902);
  assert.deepEqual(above, expected);
  assert.deepEqual(JSON.parse(JSON.stringify(above)), above);
  assert.deepEqual(analyze(A, '100', '80', 1903), {
    ...expected, removedBp: 1903, output: '79.9990982', passes: false, gap: '0.0009018',
    requiredQuantity: '100.0014049'
  });
  const other = analyze(B, '100', '80', 0);
  assert.equal(other.breakpoint, null);
  assert.equal(other.requiredQuantity, '118.2244960');
});

test('limit / exact division, one atomic unit short, and zero remaining margin', () => {
  const p = pool('997', '2');
  const exact = analyze(p, '1000', '1', 0);
  assert.equal(exact.requiredQuantity, '1000.0000000');
  assert.equal(exact.gap, '0.0000000');
  assert.equal(exact.passes, true);
  assert.equal(exact.breakpoint, 0);
  const short = analyze(p, '999.9999999', '1', 0);
  assert.equal(short.gap, '0.0000001');
  assert.equal(short.passes, false);
  assert.equal(short.breakpoint, null);
  assert.equal(analyze(p, '1000', '1', 1).passes, false);
});

test('limit / closed pool, unreachable reserve, zero output and signed capacity limits', () => {
  const closed = analyze(A, '100', '80', 10000);
  assert.equal(closed.output, '0.0000000');
  assert.equal(closed.passes, false);
  assert.equal(closed.requiredQuantity, null);
  assert.equal(closed.breakpoint, 1902);
  for (const goal of ['250', '250.0000001']) {
    assert.equal(analyze(A, '100', goal, 5000).requiredQuantity, null);
  }
  const dust = analyze(pool('100', '1'), '0.0000001', '0.0000001', 0);
  assert.equal(dust.output, '0.0000000');
  assert.equal(dust.requiredQuantity, '0.0000101');
  assert.equal(dust.breakpoint, null);
  const tight = pool(decimal(MAX - 100n), decimal(MAX));
  assert.equal(analyze(tight, decimal(100n), decimal(99n), 0).requiredQuantity, decimal(100n));
  assert.equal(analyze(tight, decimal(100n), decimal(100n), 0).requiredQuantity, null);
  assert.throws(() => analyze(tight, decimal(101n), '1', 5000), /OVERFLOW/);
});

test('limit / rejects incoherent amounts, fee schedules and withdrawal units', () => {
  for (const value of ['0', '0.0', '-1', '1.00000001', '1e-1', ' 1', '.1', 1, null,
                       decimal(MAX + 1n), undefined, NaN]) {
    assert.throws(() => analyze(A, value, '1', 0));
    assert.throws(() => analyze(A, '1', value, 0));
  }
  for (const bp of ['1', -1, 1.01, 10001, undefined, null, NaN, Infinity]) {
    assert.throws(() => analyze(A, '1', '1', bp), /RANGE/);
  }
  for (const p of [pool('1', '0'), pool('0', '1'), pool('1', decimal(MAX + 1n)),
                   { ...A, feeBp: 25 }, { ...B, feeBp: '30' }]) {
    assert.throws(() => analyze(p, '1', '1', 0));
  }
});

// Independent oracle: check the constant-product invariant directly. Neither
// the quote function nor the inversion formula participates in this check.
function allows(x, y, q, paid, bp) {
  const k = BigInt(10000 - bp), a = x * k, b = y * k;
  return q > 0n && a + q * 10000n <= MAX * 10000n &&
    (a + q * 9970n) * (b - paid * 10000n) >= a * b;
}

test('limit / each inverse is minimal and each bound maximal under an independent invariant', () => {
  for (const [x, y, q, payout] of [
    [1n, MAX, 1n, MAX / 10n],
    [MAX - 100n, MAX, 100n, 100n],
    [3n, 100000n, 1001n, 27n],
    [998n, 11n, 1n, 1n],
    [1111111111n, 2222222222n, 333333333n, 411234567n],
    [990000000000000001n, 230000000000000003n, 9007199254740993n, 100000000000003n]
  ]) {
    const p = pool(decimal(x), decimal(y));
    let last = null;
    for (let bp = 0; bp <= 10000; bp++) {
      if (allows(x, y, q, payout, bp)) last = bp;
    }
    for (const bp of [0, 1, 100, 1777, 5000, 6012, 9999, 10000]) {
      const result = analyze(p, decimal(q), decimal(payout), bp);
      assert.equal(result.breakpoint, last);
      assert.equal(result.passes, allows(x, y, q, payout, bp));
      const paid = units(result.output);
      assert.ok(allows(x, y, q, paid, bp));
      assert.ok(!allows(x, y, q, paid + 1n, bp));
      if (result.requiredQuantity === null) {
        const capacity = (MAX * 10000n - x * BigInt(10000 - bp)) / 10000n;
        assert.ok(!allows(x, y, capacity, payout, bp));
      } else {
        const need = units(result.requiredQuantity);
        assert.ok(allows(x, y, need, payout, bp));
        assert.ok(!allows(x, y, need - 1n, payout, bp));
        assert.equal(q >= need, result.passes);
      }
    }
  }
});
