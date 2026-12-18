# Compare strict-send routes

For **1 test ARS** and a hypothetical minimum of **0.0700000 test XLM**, only one of four quotes reached the target. A preview limited to the direct path would have missed it.

| Route | Quoted test XLM | Reaches 0.0700000 |
|---|---:|:---:|
| ARS → EXT → XLM | 0.0731902 | Yes |
| ARS → EUR → XLM | 0.0693380 | No |
| ARS → USDy → XLM | 0.0690582 | No |
| ARS → XLM | 0.0666969 | No |

The best quote exceeded the direct quote by **0.0064933 XLM** and the next highest quote by **0.0038522 XLM**. All four issued assets in the table used the same Testnet issuer, `GDMVY5CPSEY6IDQBEX7KMJSOVFNHMOMT5QY4MTOCSDFORV24AOFYDDGS`. XLM was native.

## Reproduce the result

The [archived response](../evidence/routes.json) contains every record returned by one Horizon strict-send GET. Its `Latest-Ledger` header identified [Testnet ledger 6,318,303](https://horizon-testnet.stellar.org/ledgers/6318303), which closed on 18 December 2026 at 17:32:50 UTC. A separate GET for that sequence supplied the hash and close time. The ledger hash alone cannot authenticate a quote.

Run `node --test test/routes.test.cjs` from the repository root with Node.js 22+ to verify the recorded values offline. To inspect the comparison in the Node REPL, run the following from the same directory.

```js
require('./src/core.js')
require('./src/risk.js')
require('./src/live.js')
const r = require('./evidence/routes.json')
const data = { _embedded: { records: r.records } }
const sales = ExitLive.paths(data, r, ExitCore.units(r.quantity), true)
console.table(sales)
console.log(ExitLive.compareSales(sales))
```

For a fresh comparison, use **Live check** with the ARS code, issuer above and quantity 1. The archived URL also returns current quotes. Liquidity changes and Testnet resets can alter or remove every route.

## Reading the comparison

The [Horizon strict-send endpoint](https://developers.stellar.org/docs/data/apis/horizon/api-reference/list-strict-send-payment-paths) fixes the source amount. Exit Lens checks the exact source code, issuer, quantity and native destination for each result. It checks every intermediate asset's code, type and issuer checksum. It rejects cycles, paths longer than five intermediates and conflicting quotes for the same ordered path. Identical quotes for the same path count once.

`ExitLive.query` returns the complete ranked list in `sellPaths`. Each entry contains an exact seven-decimal `xlm` amount and an ordered `via` list of full `code:issuer` identifiers. Equal payouts rank by fewer intermediates, then by identifier sequence. The comparison in `sellRoutes` uses integer ten-millionths of XLM.

| Field | Meaning |
|---|---|
| `best` | Highest payout among the returned routes |
| `direct` | Quote with no intermediates |
| `alternative` | Highest payout with at least one intermediate |
| `gainOverDirectXlm` | Best minus direct, when both direct and indirect routes exist |
| `gapToSecondXlm` | Best minus second highest, when at least two distinct routes exist |

Missing routes and unavailable comparisons are `null`. A zero gap means the two payouts tied. A direct quote can use order books or liquidity pools. Pool simulations remain separate. The quotes describe independent possibilities before network fees. Paths can share liquidity, so adding their payouts would double-count the input. No payment was submitted, and the quotes cannot guarantee execution or establish a holder's ability to sell.
