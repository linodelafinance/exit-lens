'use strict';
// Direct strict-send previews only. No transport, account or signing capability.
require('./core.js');
require('./risk.js');
const { units, decimal } = globalThis.ExitCore;
const { isAccountId } = globalThis.ExitRisk;
const MAX_AGE_MS = 60_000;
const reject = reason => ({ passes: false, reason, tradeAuthorized: false });

function evaluate(intent, observation, now) {
  let invalid = 'INVALID_INTENT';
  try {
    const { network, code, issuer, sourceAmount, minimumXlm } = intent;
    if (network !== 'testnet' || observation?.network !== network) return reject('NETWORK');
    if (typeof code !== 'string' || !/^[A-Za-z0-9]{1,12}$/.test(code) || !isAccountId(issuer))
      return reject(invalid);
    const amount = units(sourceAmount), minimum = units(minimumXlm);
    if (!amount || !minimum) return reject(invalid);

    invalid = 'INVALID_LEDGER';
    const { latestLedger, ledger, quote } = observation;
    const { sequence, hash, closed_at: closedAt } = ledger;
    if (!Number.isSafeInteger(sequence) || sequence < 1 || sequence > 0xffffffff ||
        typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash) || hash === '0'.repeat(64) ||
        typeof closedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(closedAt))
      return reject(invalid);
    // Compare the unmodified latest-ledger response header, never a body field.
    if (latestLedger !== String(sequence)) return reject('LEDGER_MISMATCH');
    const closed = Date.parse(closedAt);
    if (!Number.isFinite(closed) || new Date(closed).toISOString().slice(0, 19) !== closedAt.slice(0, 19))
      return reject(invalid);
    if (!Number.isSafeInteger(now) || now < closed || now - closed > MAX_AGE_MS)
      return reject('OUTSIDE_WINDOW');

    invalid = 'INVALID_QUOTE';
    if (!quote || typeof quote !== 'object' || Array.isArray(quote)) return reject(invalid);
    if (quote.source_asset_code !== code || quote.source_asset_issuer !== issuer ||
        quote.source_asset_type !== (code.length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12'))
      return reject('ASSET_MISMATCH');
    if (quote.destination_asset_type !== 'native' || quote.destination_asset_code != null ||
        quote.destination_asset_issuer != null || !Array.isArray(quote.path) || quote.path.length)
      return reject('UNSUPPORTED_ROUTE');
    // Reject display strings such as "80.00" at the data boundary.
    const { source_amount: sent, destination_amount: received } = quote;
    const full = value => typeof value === 'string' && /\.\d{7}$/.test(value);
    if (!full(sent) || !full(received)) return reject(invalid);
    if (units(sent) !== amount) return reject('SOURCE_MISMATCH');
    const output = units(received);
    if (!output) return reject(invalid);

    const passes = output >= minimum;
    return {
      passes, reason: passes ? 'MEETS_MINIMUM' : 'BELOW_MINIMUM', tradeAuthorized: false,
      sourceAmount: decimal(amount), outputXlm: decimal(output), minimumXlm: decimal(minimum),
      shortfallXlm: decimal(passes ? 0n : minimum - output),
      ledger: sequence, validThrough: new Date(closed + MAX_AGE_MS).toISOString()
    };
  } catch {
    return reject(invalid);
  }
}

function checkPayment(intent, observation) {
  return evaluate(intent, observation, Date.now());
}

// Historical results deliberately lack the live preview's "passes" field.
function replayPayment(intent, observation, asOfMs) {
  const { passes, ...details } = evaluate(intent, observation, asOfMs);
  return { replay: true, wouldPass: passes, ...details };
}

module.exports = Object.freeze({ checkPayment, replayPayment });
