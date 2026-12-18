'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const replay = require('../evidence/replay.json');
require('../src/core.js');
require('../src/margin.js');
const { units, decimal } = globalThis.ExitCore;
const { run } = globalThis.ExitMargin;

test('margin / zero intervening sale reproduces the observed return, not the pre-buy quote', () => {
  const snapshot = structuredClone(replay);
  assert.deepEqual(run(replay, '0.0000000'), {
    outputXlm: '19.8813586', minimumXlm: '19.8018331', firstFailTokens: '0.3998117',
    lastPassTokens: '0.3998116', naiveXlm: '19.4921579', meetsFloor: true, priorSale: '0.0000000'
  });
  assert.equal(run(replay, '1').outputXlm, '19.6833439');
  assert.deepEqual(replay, snapshot);
});

test('margin / equality passes, one more atomic token unit fails by one stroop', () => {
  const baseline = run(replay, '0');
  const pass = run(replay, baseline.lastPassTokens);
  const fail = run(replay, baseline.firstFailTokens);
  assert.equal(units(fail.priorSale) - units(pass.priorSale), 1n);
  assert.equal(pass.outputXlm, pass.minimumXlm);
  assert.equal(pass.meetsFloor, true);
  assert.equal(units(fail.minimumXlm) - units(fail.outputXlm), 1n);
  assert.equal(fail.meetsFloor, false);
});

test('margin / the retained pool fee and each leg’s rounding agree with a reserve-based oracle', () => {
  // Compute the XLM left behind, rounding up. The full sale enters the input reserve.
  const remaining = (x, y, input) => {
    const denominator = 1000n * x + 997n * input;
    return (1000n * x * y + denominator - 1n) / denominator;
  };
  const leg = replay.trades[1];
  const x = units(leg.before.in), y = units(leg.before.out), q = units(leg.amountIn);
  let previous = y;
  for (const n of [0n, 1n, 2n, 3n, 100000n, 3998115n, 3998116n, 3998117n,
                   3998118n, 10000000n, 500000000n, 10000000000n]) {
    const reserve = remaining(x, y, n);
    const out = reserve - remaining(x + n, reserve, q);
    const result = run(replay, decimal(n));
    assert.equal(units(result.outputXlm), out);
    assert.ok(out <= previous);
    assert.equal(result.meetsFloor, out >= units(leg.destinationMin));
    previous = out;
  }
});

test('margin / an alternate floor can require searching beyond the recorded quantity', () => {
  const example = structuredClone(replay);
  example.trades[1].destinationMin = '1.0000000';
  const { lastPassTokens, firstFailTokens } = run(example, '0');
  assert.ok(units(lastPassTokens) > units(example.trades[1].amountIn));
  assert.equal(units(firstFailTokens) - units(lastPassTokens), 1n);
  assert.equal(run(example, lastPassTokens).meetsFloor, true);
  assert.equal(run(example, firstFailTokens).meetsFloor, false);
});

test('margin / invalid amounts, wrong markets and inconsistent effects fail closed', () => {
  for (const bad of [false, 0, '1e-2', '-1', '.2', '1.00000001', '922337203685.4775807']) {
    assert.throws(() => run(replay, bad));
  }
  for (const patch of [
    d => { d.network = 'mainnet'; },
    d => { d.trades.pop(); d.trades.pop(); },
    d => { d.trades[1].pool = d.trades[2].pool; },
    d => { d.trades[1].assetIn = 'USD'; },
    d => { d.trades[1].ledger = d.trades[0].ledger; },
    d => { d.trades[1].previousEffect = '0000-1'; },
    d => { d.trades[0].after.out = '198.0260319'; },
    d => { d.trades[1].before.out = '2020.3559241'; },
    d => { d.trades[1].destinationMin = '19.8813587'; },
    d => { d.trades[1].destinationMin = '0'; },
    d => { d.trades[1].route = 'indirect'; },
    d => { d.trades[0].feeBps = 0; }
  ]) {
    const bad = structuredClone(replay);
    patch(bad);
    assert.throws(() => run(bad, '0'));
  }
});
