'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const cli = require.resolve('../tools/check-payment.cjs');
const archive = require('../evidence/horizon.json');
require('../src/core.js');
require('../src/limit.js');

function command(args, input, expected = 0) {
  const result = spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, expected, result.stderr || result.stdout);
  if (expected !== 0) {
    assert.equal(result.stdout, '');
    assert.ok(JSON.parse(result.stderr).error);
    return;
  }
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}
const verify = (data, status) => command(['--verify', '-'], data, status);
const json = value => JSON.stringify(value, null, 2);
function row({ code, issuer, id, feeBp, reserveIn, reserveOut }, q = '100') {
  const pool = { code, issuer, id, feeBp, reserveIn, reserveOut };
  return { pool, calculation: ExitLimit.analyze(pool, q, '80', 1903) };
}
function report() {
  const { network, ledger, hash, closedAt, pools } = archive;
  return {
    schema: 'exit-lens/payment-v1', network, source: 'archive', ledger, hash, closedAt,
    tradeAuthorized: false, results: pools.map(p => row(p))
  };
}
function snapshot() {
  // Synthetic short-code pool with a valid XDR pool ID. No claim of observation.
  return {
    ...report(), source: 'snapshot', ledger: 12345, hash: 'b'.repeat(64), closedAt: '2026-03-01T10:08:00Z',
    results: [row({ ...archive.pools[0], code: 'USD', reserveIn: '123.4567890',
      id: 'f0a6ebe323f5888bb81a5e56a3dd8d1454491966105c91403d0b1b99c23bec26' })]
  };
}

test('payment CLI / valid calculations include below-target payouts with status zero', () => {
  const passed = command(['A', '100', '80', '1902']);
  const missed = command(['A', '100', '80', '1903']);
  assert.equal(passed.tradeAuthorized, false);
  assert.equal(passed.calculation.passes, true);
  assert.equal(passed.calculation.output, '80.0010503');
  assert.equal(missed.calculation.passes, false);
  assert.equal(missed.calculation.output, '79.9990982');
  assert.equal(missed.calculation.requiredQuantity, '100.0014049');
  assert.equal(command(['B', '100.5', '80', '10000']).calculation.requiredQuantity, null);
});

test('payment CLI / explicit archive and snapshot scopes, with a byte-level digest', () => {
  const raw = json(report());
  const checked = verify(raw);
  assert.equal(checked.calculationsMatch, true);
  assert.deepEqual(checked.passes, [false, false]);
  assert.equal(checked.provenance, 'matches-bundled-archive');
  assert.equal(checked.fileSha256, createHash('sha256').update(raw).digest('hex'));
  const replay = verify(json(snapshot()));
  assert.equal(replay.calculationsMatch, true);
  assert.equal(replay.provenance, 'unverified-snapshot');
  assert.equal(replay.tradeAuthorized, false);
  const empty = { ...report(), source: 'snapshot', results: [row(archive.pools[1])] };
  assert.equal(verify(json(empty)).provenance, 'unverified-snapshot');
});

test('payment CLI / changed outputs, identities, provenance and mismatched archive inputs fail', () => {
  for (const change of [
    r => r.network = 'mainnet', r => r.schema = 'exit-lens/1', r => r.tradeAuthorized = true,
    r => delete r.tradeAuthorized, r => r.source = 'live', r => r.hash = '1'.repeat(64),
    r => r.ledger++, r => r.closedAt = '2025-03-01T00:00:00Z', r => r.hidden = true,
    r => r.results.reverse(), r => r.results.pop(), r => r.results[0].pool.extra = 1,
    r => r.results[0].extra = false, r => r.results[0].calculation.extra = 'hello',
    r => r.results[1] = row(archive.pools[1], '95'),
    r => r.results[0] = row({ ...archive.pools[0], reserveOut: '1000.0000000' }),
    r => r.results[0].calculation.output = '79.9990983',
    r => r.results[0].calculation.passes = true, r => r.results[1].calculation.breakpoint = 0,
    r => r.results[0].calculation.requiredQuantity = null
  ]) {
    const r = report();
    change(r);
    verify(json(r), 1);
  }
});

test('payment CLI / snapshot identity, UTC fields, quantities and exact JSON numbers are checked', () => {
  for (const change of [
    r => r.closedAt = '2026-02-31T08:13:59Z', r => r.ledger = 4294967296, r => r.hash = 'invalid',
    r => r.results.push(r.results[0]), r => r.results[0].pool.issuer = archive.pools[1].issuer,
    r => r.results[0].pool.id = '0'.repeat(64), r => r.results[0].pool.code = 'EUR',
    r => r.results[0].pool.feeBp = 31, r => r.results[0].pool.reserveOut = '0',
    r => r.results[0].calculation.quantity = 100
  ]) {
    const r = snapshot();
    change(r);
    verify(json(r), 1);
  }
  const raw = json(report());
  verify(raw.replace('1903', '1903.0000000000000001'), 1);
  verify(raw.replace('{', '{"network":"mainnet",'), 1);
});

test('payment CLI / malformed, oversized and out-of-range inputs fail closed', () => {
  for (const args of [
    ['C', '100', '80', '1902'], ['A', '0', '80', '1902'], ['A', '1', '80', '19.02'],
    ['B', '1', '80', '10001'], ['A', '1', '80', '1e2'], ['A', '1', '80'],
    ['--verify', __dirname], ['--verify', __filename]
  ]) command(args, undefined, 1);
  verify(Buffer.from([0xff, 0x7b, 0x7d]), 1);
  verify(json(report()).padEnd(65537, ' '), 1);
});
