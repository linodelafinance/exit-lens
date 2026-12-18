# Check a strict-send preview before rounding

[checkPayment](../src/wallet.cjs) compares one direct Stellar Testnet quote against the user's minimum in integer units of 0.0000001 XLM. It uses Node.js 22+ and the local [amount parser](../src/core.js) and [issuer validator](../src/risk.js). No package installation, network requests or keys are needed.

## Run the offline example

From the repository root, run

```sh
node examples/wallet.cjs
node --test test/wallet.test.cjs
```

The [example](../examples/wallet.cjs) replays 100 FLUTTER for a minimum of 80 test XLM at [archived ledger 6,315,592](../evidence/horizon.json). Only the first row is an observed quote at the recorded capture time. The next two substitute outputs from the [pool model](../src/limit.js). The last advances the clock.

| Case | Exact XLM | Would meet minimum | Reason |
|---|---:|---|---|
| Archived direct quote | 83.1248957 | Yes | `MEETS_MINIMUM` |
| Simulated 19.02% withdrawal | 80.0010503 | Yes | `MEETS_MINIMUM` |
| Simulated 19.03% withdrawal | 79.9990982 | No | `BELOW_MINIMUM` |
| Archived quote 61 seconds after ledger close | — | No | `OUTSIDE_WINDOW` |

Both simulated amounts display as 80.00. The second leaves a shortfall of **0.0009018 XLM**. Historical checks use `replayPayment(intent, observation, asOfMs)` with a Unix timestamp in milliseconds. They return `wouldPass` and omit `passes` so they cannot enable the preview below.

## Connect an existing wallet preview

Keep the user's selected asset, amount and payout target separate from the quote. Pass one unmodified record from the wallet's Testnet Horizon strict-send response. Use that response's `latest-ledger` header and the corresponding Horizon ledger record. The example expects a CommonJS caller in the repository root.

```js
const { checkPayment } = require('./src/wallet.cjs');

const intent = {
  network: 'testnet',
  code: 'FLUTTER',
  issuer: 'GBLB2C6NYMVEYGCAV2DKNNVPKPOEKP3E2KOSP4NII3LDUZB6WAILNEXI',
  sourceAmount: '100',
  minimumXlm: '80'
};

function preview(intent, clientNetwork, response, selectedRecord, ledgerRecord) {
  if (!response?.ok) return { meetsMinimum: false, reason: 'REQUEST_FAILED' };
  const result = checkPayment(intent, {
    network: clientNetwork,
    latestLedger: response.headers.get('latest-ledger'),
    ledger: ledgerRecord,
    quote: selectedRecord
  });

  if (result.passes !== true) {
    return { meetsMinimum: false, reason: result.reason, shortfallXlm: result.shortfallXlm };
  }
  return { meetsMinimum: true, exactXlm: result.outputXlm, validThrough: result.validThrough };
}
```

- Supply positive decimal strings with up to seven decimals for the two user amounts. Keep both Horizon amount fields at their original seven decimals. A display string such as `"80.00"` is rejected as a quote. Padding a rounded value with zeros cannot recover the lost precision.
- Use the network from the wallet's configured client. Only `testnet` is supported. The source must match the exact asset code, issuer, type and amount. The destination must be native XLM with an empty `path`.
- Check again when inputs change and before using an earlier result. The ledger must match the response header, have a valid sequence and hash format, and have closed 0 through 60 seconds ago by the device clock. Clear a previous success on expiry, request failure or missing data.
- Display `shortfallXlm` for `BELOW_MINIMUM`. All other failures lack a usable payout. Keep the preview blocked until the input or quote is corrected. Format the exact result for display only after the check.

The caller supplies the records and network label. The helper cannot authenticate their origin, prove ledger inclusion or detect a forged quote. It does not check balances, trustlines, network fees or future execution. Every result has `tradeAuthorized: false`. There is no signing or submission step.
