# Verify the two FLUTTER markets

[Bundled observations](../evidence/horizon.json) · [Testnet ledger 6,315,592](https://horizon-testnet.stellar.org/ledgers/6315592) · 18 December 2026, 13:46:55 UTC

Two separate issuers use the same ticker. The initial reserve ratios were both one XLM per FLUTTER. The smaller pool held only 249 XLM against 500 XLM in the larger one. At 100 tokens the direct quotes were 71.1938629 and 83.1248957 XLM respectively. All amounts are on Stellar Testnet and have no monetary value.

## Reproduce the comparison

Run from the repository root with Python 3.9 or later. On Windows, replace `python3` with `py -3` if needed.

```sh
python3 tools/capture.py
```

This command works offline. It recomputes all ten quotes and checks the pool and issuer identities, the common ledger across fourteen responses, and the ledger header's SHA-256, sequence, protocol version and UTC close time. The bundled fixture should yield ten exact matches.

To take another snapshot, choose a **new filename**. Only this first command accesses the network.

```sh
python3 tools/capture.py --capture fresh.json
python3 tools/capture.py --check fresh.json
```

The public GET requests go to `horizon-testnet.stellar.org`. No keys or installation are needed. The script does not overwrite existing files. A fresh capture does not change the app's embedded snapshot. If a batch spans several ledgers, it keeps only responses from the newest ledger and retries the lagging requests, for up to three rounds total. If no common ledger is obtained, or a request fails, no snapshot is saved. Testnet resets can remove these assets or their history.

Exit codes are 0 for exact matches, 1 for inconsistent input or retrieval failure, and 2 for a well-formed snapshot with at least one missing or differing direct quote. The latter is saved for investigation.

## Evidence and limits

- Each pool contains selected raw reserve, issuer and fee fields, the source URLs and HTTP dates, plus the `Latest-Ledger` header for every observation. Each sample stores every path Horizon returned for that size. The observed sets each contained one direct path and no intermediates. Horizon may return other paths on a fresh capture.
- All inputs are integers in units of 10⁻⁷. Given input reserve X, output reserve Y, exact input q and fee f in basis points, the model returns `floor(Y × q × (10000 − f) / (X × 10000 + q × (10000 − f)))`. Both pools charge 30 basis points. The comparison excludes network fees.
- `bestDirect` is the highest quote with no intermediate asset. `bestReturned` can include intermediate assets. `directMinusPoolUnits` compares the former to the pool estimate in units of 10⁻⁷ XLM. Direct paths may use the order book, a pool or both. Equal numbers alone do not identify the execution venue.
- Hashing the ledger header verifies internal consistency. Horizon supplies the account, pool and path data separately. These records do not include cryptographic inclusion proofs. Quote availability does not establish that a specific account could sell. No order was submitted.
- Source links for pool, issuer and path queries return **current** state. Use the archived JSON for this comparison. Each amount is an independent hypothetical sale against the original reserves.

## Protocol references

[Horizon consistency](https://developers.stellar.org/docs/data/apis/horizon/api-reference/structure/consistency) · [Path payments](https://developers.stellar.org/docs/build/guides/transactions/path-payments) · [Liquidity and fees](https://developers.stellar.org/docs/learn/fundamentals/liquidity-on-stellar-sdex-liquidity-pools) · [Ledger XDR](https://github.com/stellar/stellar-xdr/blob/master/Stellar-ledger.x)
