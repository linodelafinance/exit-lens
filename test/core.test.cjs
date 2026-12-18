'use strict';
// Offline. Use raw Horizon amounts and pool effects as independent expectations.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const horizon = require('../evidence/horizon.json');
const replay = require('../evidence/replay.json');
require('../src/core.js');
const { units, decimal, createPool, assess, assessAtBp, UNIT } = globalThis.ExitCore;
const MAX = (1n << 63n) - 1n;
const [A, B] = horizon.pools;
const synthetic = (reserveIn, reserveOut) => createPool({ reserveIn, reserveOut, feeBp: 30 });

test('core / amount conversions retain seven places through the signed 64-bit limit', () => {
  assert.equal(UNIT, 10_000_000n);
  assert.equal(units('0'), 0n);
  assert.equal(units('0.0000001'), 1n);
  assert.equal(units('0.1') + units('0.2'), units('0.3'));
  assert.equal(units('922337203685.4775807'), MAX);
  assert.equal(decimal(1n), '0.0000001');
  assert.equal(decimal(units('0.9')), '0.9000000');
  for (const n of [0n, 1n, UNIT - 1n, UNIT, UNIT + 1n, 2n ** 53n + 1n, MAX - 1n, MAX]) {
    assert.equal(units(decimal(n)), n);
  }
  assert.throws(() => units('922337203685.4775808'), /OVERFLOW/);
  for (const bad of [0, 1n, null, false, {}, '', '00', '01.2', '.2', '1.', '+1', '-1',
                     '1e-2', '3,1', '1.99999999', ' 3', '3\n', '1000000000000']) {
    assert.throws(() => units(bad), /DECIMAL/);
  }
  for (const bad of [0, -1n, '3', null]) assert.throws(() => decimal(bad), /UNITS/);
});

test('core / invalid reserves, fee schedules, quantities and scenarios are rejected', () => {
  for (const patch of [{ reserveIn: '0' }, { reserveOut: '0.0000000' }, { feeBp: '30' },
                        { feeBp: 0 }, { feeBp: 100 }, { reserveIn: 100 }, { reserveOut: '-1' }]) {
    assert.throws(() => createPool({ ...A, ...patch }));
  }
  const m = createPool(A);
  for (const bad of [0n, -1n, MAX + 1n, 1, null, '1']) {
    assert.throws(() => m.output(bad), /QUANTITY/);
    assert.throws(() => m.minimum(bad, 20), /QUANTITY/);
    assert.throws(() => m.breakpoint(bad, 20), /QUANTITY/);
  }
  for (const bad of [-1, 10001, 1.5, '50', NaN, Infinity, null]) {
    assert.throws(() => m.output(UNIT, bad), /RANGE/);
    assert.throws(() => m.wholeCap(bad, 20), /RANGE/);
  }
  for (const bad of [0, 91, 1.5, '20', NaN, Infinity]) {
    assert.throws(() => m.minimum(UNIT, bad), /RANGE/);
    assert.throws(() => m.breakpoint(UNIT, bad), /RANGE/);
    assert.throws(() => m.wholeCap(0, bad), /RANGE/);
  }
  for (const args of [[0, 0, 20], [201, 0, 20], [1.01, 1, 20], [10, 91, 20],
                      [10, -1, 20], [10, 0, 0], [10, 0, 91], [1, '0', 20]]) {
    assert.throws(() => assess(A, ...args), /RANGE/);
  }
});

test('core / the interface preserves one-basis-point changes around the demo cutoff', () => {
  const pass = assessAtBp(A, 100, 1902, 20);
  const fail = assessAtBp(A, 100, 1903, 20);
  assert.equal(pass.withdrawalPct, 19.02);
  assert.equal(fail.withdrawalPct, 19.03);
  assert.equal(pass.maxWholeTokens, 100);
  assert.equal(fail.maxWholeTokens, 99);
  assert.equal(pass.meetsFloor, true);
  assert.equal(fail.meetsFloor, false);
  for (const bp of [-1, 0.1, 9001, 10000, '50', undefined, NaN]) {
    assert.throws(() => assessAtBp(A, 100, bp, 20), /RANGE/);
  }
  for (const pct of [0, 1, 50, 90]) {
    assert.deepEqual(assessAtBp(B, 1, pct * 100, 5), assess(B, 1, pct, 5));
  }
});

test('core / exact equality passes with zero withdrawal margin, distinct from initial failure', () => {
  const edge = { reserveIn: '4.0487310', reserveOut: '4.0487310', feeBp: 30 };
  const atFloor = assessAtBp(edge, 1, 0, 20);
  assert.equal(atFloor.outputXlm, '0.8000000');
  assert.equal(atFloor.minimumXlm, atFloor.outputXlm);
  assert.equal(atFloor.meetsFloor, true);
  assert.equal(atFloor.maxTotalWithdrawalBp, 0);
  assert.equal(atFloor.maxWholeTokens, 1);
  const below = assessAtBp(edge, 1, 1, 20);
  assert.equal(below.outputXlm, '0.7999841');
  assert.equal(below.meetsFloor, false);
  assert.equal(below.maxWholeTokens, 0);
  assert.equal(below.maxTotalWithdrawalBp, 0);
  assert.equal(assessAtBp(edge, 1, 0, 19).maxTotalWithdrawalBp, null);
});

test('core / extreme reserve ratios cannot turn an unachievable floor into a pass', () => {
  const dust = synthetic(decimal(MAX - 1n), '0.0000001');
  assert.equal(dust.output(1n), 0n);
  assert.equal(dust.minimum(1n, 90), 1n);
  assert.equal(dust.breakpoint(1n, 90), null);
  const thin = synthetic('0.0000001', decimal(MAX));
  assert.ok(thin.minimum(UNIT, 20) > MAX);
  assert.ok(thin.output(UNIT) < MAX);
  assert.equal(thin.breakpoint(UNIT, 20), null);
});

test('core / both reserves and deposit must fit, including the last atomic unit', () => {
  const x = units(A.reserveIn);
  const a = createPool(A);
  assert.ok(a.output(MAX - x) < units(A.reserveOut));
  assert.throws(() => a.output(MAX - x + 1n), /OVERFLOW/);
  // Odd reserve: after a 50% shock, round its capacity requirement up, not down.
  const odd = synthetic('0.0000003', '1');
  assert.doesNotThrow(() => odd.output(MAX - 2n, 5000));
  assert.throws(() => odd.output(MAX - 1n, 5000), /OVERFLOW/);
  const tight = synthetic(decimal(MAX - UNIT), decimal(MAX - UNIT));
  assert.equal(tight.wholeCap(0, 20), 1);
  assert.ok(tight.output(UNIT) >= tight.minimum(UNIT, 20));
  assert.throws(() => tight.output(UNIT + 1n), /OVERFLOW/);
  assert.equal(synthetic(decimal(MAX), decimal(MAX)).wholeCap(0, 20), 0);
});

test('core / ten Testnet direct quotes match the model to the last atomic unit', () => {
  assert.equal(horizon.network, 'testnet');
  assert.equal(A.code, B.code);
  assert.notEqual(A.issuer, B.issuer);
  assert.notEqual(A.id, B.id);
  let count = 0;
  for (const pool of [A, B]) {
    const m = createPool(pool);
    assert.equal(pool.poolSource.ledger, horizon.ledger);
    assert.equal(pool.issuerSource.ledger, horizon.ledger);
    assert.deepEqual(pool.samples.map(s => s.quantity), [1, 10, 50, 100, 200]);
    for (const { quantity, paths, source } of pool.samples) {
      assert.equal(source.ledger, horizon.ledger);
      const direct = paths.filter(p => p.path.length === 0);
      assert.equal(direct.length, 1);
      const [p] = direct;
      assert.equal(p.source_asset_code, pool.code);
      assert.equal(p.source_asset_issuer, pool.issuer);
      assert.equal(p.destination_asset_type, 'native');
      assert.equal(units(p.source_amount), BigInt(quantity) * UNIT);
      assert.equal(decimal(m.output(units(p.source_amount))), p.destination_amount);
      assert.equal(assess(pool, quantity, 0, 20).outputXlm, p.destination_amount);
      count++;
    }
  }
  assert.equal(count, 10);
});

test('core / 100-token demo distinguishes no margin from withdrawal-sensitive liquidity', () => {
  const [a, b] = [A, B].map(p => assess(p, 100, 0, 20));
  assert.equal(a.minimumXlm, '80.0000000');
  assert.equal(b.minimumXlm, a.minimumXlm);
  assert.equal(a.outputXlm, '83.1248957');
  assert.equal(b.outputXlm, '71.1938629');
  assert.equal(a.meetsFloor, true);
  assert.equal(b.meetsFloor, false);
  assert.equal(a.maxWholeTokens, 123);
  assert.equal(b.maxWholeTokens, 61);
  assert.equal(a.maxTotalWithdrawalBp, 1902);
  assert.equal(b.maxTotalWithdrawalBp, null); // already fails before a withdrawal
  const model = createPool(A);
  assert.equal(decimal(model.output(100n * UNIT, 1902)), '80.0010503');
  assert.equal(decimal(model.output(100n * UNIT, 1903)), '79.9990982');
  const [stressedA, stressedB] = [A, B].map(p => assess(p, 100, 50, 20));
  assert.equal(stressedA.outputXlm, '71.2753788');
  assert.equal(stressedB.outputXlm, '55.3641837');
  assert.equal(stressedA.maxWholeTokens, 61);
  assert.equal(stressedB.maxWholeTokens, 30);
  assert.equal(stressedA.meetsFloor || stressedB.meetsFloor, false);
  assert.equal(stressedA.maxTotalWithdrawalBp, a.maxTotalWithdrawalBp);
  assert.equal(stressedA.minimumXlm, a.minimumXlm);
});

test('core / every whole-token cap passes and its successor fails across all demo settings', () => {
  for (const pool of [A, B]) {
    const m = createPool(pool);
    // Both archived spot ratios are 1:1, so a whole-token floor is exact.
    for (let loss = 0; loss <= 90; loss++) {
      let lastCap = 0;
      for (let discount = 1; discount <= 90; discount++) {
        const cap = m.wholeCap(loss * 100, discount);
        assert.ok(Number.isSafeInteger(cap) && cap >= lastCap);
        const priceFloor = BigInt(100 - discount) * 100000n;
        const passes = n => m.output(BigInt(n) * UNIT, loss * 100) >= priceFloor * BigInt(n);
        if (cap > 0) assert.ok(passes(cap));
        assert.equal(passes(cap + 1), false);
        lastCap = cap;
      }
    }
    assert.equal(m.wholeCap(10000, 20), 0);
    assert.equal(m.output(UNIT, 10000), 0n);
  }
});

test('core / all 36,000 demo breakpoints agree with an independent closed-form bound', () => {
  for (const pool of [A, B]) {
    const m = createPool(pool);
    const x = units(pool.reserveIn), y = units(pool.reserveOut);
    for (let n = 1n; n <= 200n; n++) {
      const q = n * UNIT;
      let previous = -1;
      for (let discount = 1; discount <= 90; discount++) {
        const floor = n * BigInt(100 - discount) * 100000n;
        const bp = m.breakpoint(q, discount);
        // Solve for the minimum retained basis points k directly, rather than
        // calling output() to establish the expected binary-search result.
        // k * (y * q * 9970 - floor * x * 10000) >= 10000 * floor * q * 9970.
        const slope = y * q * 9970n - floor * x * 10000n;
        const required = 10000n * floor * q * 9970n;
        const kept = slope > 0n ? (required + slope - 1n) / slope : 10001n;
        assert.equal(bp, kept > 10000n ? null : Number(10000n - kept));
        assert.ok((bp ?? -1) >= previous);
        if (bp === null) {
          assert.ok(m.output(q) < floor);
        } else {
          assert.ok(Number.isInteger(bp) && bp >= 0 && bp < 10000);
          assert.ok(m.output(q, bp) >= floor);
          assert.ok(m.output(q, bp + 1) < floor);
        }
        previous = bp ?? -1;
      }
    }
  }
});

test('core / small, asymmetric pools round output down and the user floor up', () => {
  const equal = synthetic('10', '10');
  assert.equal(equal.output(1n), 0n);
  assert.equal(equal.minimum(1n, 20), 1n);
  assert.equal(equal.breakpoint(1n, 20), null);
  assert.equal(equal.output(2n), equal.minimum(2n, 50));
  assert.equal(equal.breakpoint(2n, 50), 9999);
  const m = synthetic('3', '1');
  assert.equal(m.minimum(UNIT, 20), 2666667n);
  assert.equal(m.wholeCap(0, 20), null); // per-token floor is not exactly representable
  assert.equal(m.wholeCap(0, 10), 0); // floor = 0.3 XLM, but even one token fails
  assert.equal(synthetic('500', '1000').wholeCap(0, 20), 123);
});

test('core / rational withdrawal leaves maximal output consistent with the pool invariant', () => {
  const x = 3400123901n, y = 1456700987n;
  const pool = synthetic(decimal(x), decimal(y));
  for (const q of [1n, UNIT, 37500011n, 120n * UNIT, 10n ** 18n]) {
    let last = y;
    for (const bp of [0, 1, 49, 90, 1903, 5001, 9999, 10000]) {
      const result = pool.output(q, bp);
      assert.ok(result >= 0n && result <= last);
      last = result;
      // Preserve exact post-shock reserves in 1/10000ths of an atomic unit.
      const k = BigInt(10000 - bp), x0 = x * k, y0 = y * k;
      const after = out => (x0 + 9970n * q) * (y0 - 10000n * out);
      assert.ok(after(result) >= x0 * y0);
      assert.ok(after(result + 1n) < x0 * y0);
    }
  }
});

test('core / historical direct swaps reproduce independent before and after pool effects', () => {
  assert.equal(replay.network, 'testnet');
  assert.equal(replay.trades.length, 3);
  for (const trade of replay.trades) {
    assert.equal(trade.route, 'direct');
    const m = createPool({
      reserveIn: trade.before.in, reserveOut: trade.before.out, feeBp: trade.feeBps
    });
    const q = units(trade.amountIn);
    const out = m.output(q);
    assert.equal(decimal(out), trade.amountOut);
    assert.ok(out >= units(trade.destinationMin));
    assert.equal(units(trade.before.in) + q, units(trade.after.in));
    assert.equal(units(trade.before.out) - out, units(trade.after.out));
    assert.ok(units(trade.before.in) * units(trade.before.out) <=
              units(trade.after.in) * units(trade.after.out));
  }
});

test('core / observed round trip counts each transaction fee exactly once', () => {
  const [buy, sell] = replay.trades;
  const report = replay.roundTrip;
  assert.equal(sell.pool, buy.pool);
  assert.equal(sell.previousEffect, buy.currentEffect);
  assert.equal(sell.assetIn, buy.assetOut);
  assert.equal(sell.amountIn, buy.amountOut);
  assert.equal(buy.assetIn, 'XLM');
  assert.equal(sell.assetOut, 'XLM');
  assert.equal(sell.before.in, buy.after.out);
  assert.equal(sell.before.out, buy.after.in);
  assert.notEqual(buy.hash, sell.hash);
  assert.equal((Date.parse(sell.closedAt) - Date.parse(buy.closedAt)) / 1000, report.elapsedSeconds);
  const fees = units(buy.transactionFeeXlm) + units(sell.transactionFeeXlm);
  const net = units(sell.amountOut) - fees;
  assert.equal(decimal(fees), report.networkFeesXlm);
  assert.equal(decimal(net), report.netReturnXlm);
  assert.equal(decimal(units(buy.amountIn) - net), report.shortfallXlm);
});
