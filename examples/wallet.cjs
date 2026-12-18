'use strict';
// Offline replay. All timestamps and market data come from the Testnet fixture.
const { replayPayment } = require('../src/wallet.cjs');
require('../src/limit.js');
const { analyze } = globalThis.ExitLimit;
const archive = require('../evidence/horizon.json');
const [pool] = archive.pools;
const sample = pool.samples.find(row => row.quantity === 100);
const intent = {
  network: 'testnet', code: 'FLUTTER',
  issuer: 'GBLB2C6NYMVEYGCAV2DKNNVPKPOEKP3E2KOSP4NII3LDUZB6WAILNEXI',
  sourceAmount: '100', minimumXlm: '80'
};
const observation = {
  network: archive.network, latestLedger: String(sample.source.ledger),
  ledger: archive.ledgerRecord, quote: sample.paths.find(row => row.path.length === 0)
};
const asOf = Date.parse(sample.source.date);

function show(label, data, time = asOf) {
  const result = replayPayment(intent, data, time);
  console.log(JSON.stringify({ label, ...result }));
}

show('Archived Testnet quote at capture time', observation);
for (const bp of [1902, 1903]) {
  const { output } = analyze(pool, intent.sourceAmount, intent.minimumXlm, bp);
  // Only these two examples replace the recorded payout with a modeled value.
  const quote = { ...observation.quote, destination_amount: output };
  show('Simulated withdrawal of ' + bp + ' bp', { ...observation, quote });
}
show('Archived quote 61 seconds after ledger close', observation, Date.parse(archive.closedAt) + 61_000);
