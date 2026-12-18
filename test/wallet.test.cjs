'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { checkPayment, replayPayment } = require('../src/wallet.cjs');
const archive = require('../evidence/horizon.json');
const [a, b] = archive.pools;
const sample = a.samples.find(s => s.quantity === 100);
const intent = { network: 'testnet', code: a.code, issuer: a.issuer, sourceAmount: '100', minimumXlm: '80' };
const observation = {
  network: archive.network, latestLedger: String(sample.source.ledger),
  ledger: archive.ledgerRecord, quote: sample.paths[0]
};
const closed = Date.parse(archive.closedAt);
const withQuote = edits => ({ ...observation, quote: { ...observation.quote, ...edits } });
const withLedger = edits => ({ ...observation, ledger: { ...observation.ledger, ...edits } });

function denied(result, reason) {
  assert.deepEqual(result, { passes: false, tradeAuthorized: false, reason });
}

test('wallet / direct quote, equality and one atomic unit below the target', t => {
  t.mock.method(Date, 'now', () => closed);
  const reported = checkPayment(intent, observation);
  assert.equal(reported.passes, true);
  assert.equal(reported.outputXlm, '83.1248957');
  assert.equal(reported.tradeAuthorized, false);
  assert.equal(Date.parse(reported.validThrough), closed + 60000);
  for (const [amount, passes, shortfall] of [
    ['80.0000000', true, '0.0000000'], ['79.9999999', false, '0.0000001'],
    ['79.9990982', false, '0.0009018'], ['80.0010503', true, '0.0000000']
  ]) {
    const result = checkPayment(intent, withQuote({ destination_amount: amount }));
    assert.equal(result.passes, passes);
    assert.equal(result.shortfallXlm, shortfall);
    assert.equal(result.outputXlm, amount);
    assert.equal(result.tradeAuthorized, false);
  }
  const exact = checkPayment({ ...intent, minimumXlm: '922337203685.4775807' },
    withQuote({ destination_amount: '922337203685.4775806' }));
  assert.equal(exact.passes, false);
  assert.equal(exact.shortfallXlm, '0.0000001');
});

test('wallet / checks the clock again on each call and excludes replay from live decisions', t => {
  let now = closed;
  t.mock.method(Date, 'now', () => now);
  for (const age of [0, 60000]) {
    now = closed + age;
    assert.equal(checkPayment(intent, observation).passes, true);
  }
  for (const age of [-1, 60001]) {
    now = closed + age;
    denied(checkPayment(intent, observation, closed), 'OUTSIDE_WINDOW');
  }
  const replay = replayPayment(intent, observation, closed);
  assert.equal(replay.replay, true);
  assert.equal(replay.wouldPass, true);
  assert.equal('passes' in replay, false);
  assert.equal(replay.tradeAuthorized, false);
  assert.equal(replayPayment(intent, observation).wouldPass, false);
});

test('wallet / fail closed on mismatched quote and ledger data', t => {
  t.mock.method(Date, 'now', () => closed);
  for (const [change, reason] of [
    [{ source_asset_code: 'flutter' }, 'ASSET_MISMATCH'],
    [{ source_asset_issuer: b.issuer }, 'ASSET_MISMATCH'],
    [{ source_asset_type: 'credit_alphanum4' }, 'ASSET_MISMATCH'],
    [{ source_amount: '100.0000001' }, 'SOURCE_MISMATCH'],
    [{ destination_asset_type: 'credit_alphanum4' }, 'UNSUPPORTED_ROUTE'],
    [{ destination_asset_issuer: a.issuer }, 'UNSUPPORTED_ROUTE'],
    [{ destination_asset_code: 'XLM' }, 'UNSUPPORTED_ROUTE'],
    [{ path: [{}] }, 'UNSUPPORTED_ROUTE'], [{ path: undefined }, 'UNSUPPORTED_ROUTE']
  ]) denied(checkPayment(intent, withQuote(change)), reason);
  for (const latestLedger of [undefined, '0' + archive.ledger, String(archive.ledger + 1)])
    denied(checkPayment(intent, { ...observation, latestLedger }), 'LEDGER_MISMATCH');
  for (const change of [{ sequence: 0 }, { hash: '0'.repeat(64) }, { hash: null },
    { closed_at: '2026-02-31T12:00:00Z' }, { closed_at: archive.closedAt.slice(0, -1) }])
    denied(checkPayment(intent, withLedger(change)), 'INVALID_LEDGER');
  denied(checkPayment(intent, { ...observation, network: 'public' }), 'NETWORK');
  denied(checkPayment({ ...intent, network: 'public' }, observation), 'NETWORK');
});

test('wallet / malformed inputs and rounded display fields never pass', t => {
  t.mock.method(Date, 'now', () => closed);
  for (const value of ['0', '1e2', '1.00000001', '922337203685.4775808', 100, null, ' 100']) {
    for (const key of ['sourceAmount', 'minimumXlm'])
      denied(checkPayment({ ...intent, [key]: value }, observation), 'INVALID_INTENT');
  }
  for (const value of ['80.00', '80', 80, '0.0000000', '1.00000001', '922337203685.4775808', null])
    denied(checkPayment(intent, withQuote({ destination_amount: value })), 'INVALID_QUOTE');
  denied(checkPayment({ ...intent, issuer: a.issuer.slice(0, -1) + 'A' }, observation), 'INVALID_INTENT');
  denied(checkPayment(intent, { ...observation, quote: null }), 'INVALID_QUOTE');
  assert.equal(checkPayment().passes, false);
});

test('wallet / offline example distinguishes observations from modeled payouts', () => {
  const output = execFileSync(process.execPath, [require.resolve('../examples/wallet.cjs')], { encoding: 'utf8' });
  const results = output.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(results.map(r => r.wouldPass), [true, true, false, false]);
  assert.deepEqual(results.map(r => r.outputXlm), ['83.1248957', '80.0010503', '79.9990982', undefined]);
  assert.ok(results.every(r => r.replay && !('passes' in r) && r.tradeAuthorized === false));
});
