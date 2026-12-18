# Inspect a public Testnet swap

Use this Python 3.9+ command from the project root. Replace the sample hash with any public hash of a supported Stellar Testnet transaction. On Windows, use `py -3` instead of `python3`.

```sh
python3 tools/inspect_swap.py b74dc54c3cf4d4e31766604f96f8877c8e584d2b402942e423447591ed3478dc
```

For the sample [exit](https://horizon-testnet.stellar.org/transactions/b74dc54c3cf4d4e31766604f96f8877c8e584d2b402942e423447591ed3478dc), the abbreviated response looks like this:

```json
{
  "status": "verified",
  "network": "testnet",
  "trade": {
    "ledger": 6299161,
    "assetIn": "USD:GBGGCOWWKUDEUX5FJZZZFSMXTNOJVHFMXWV7YJMQ7C76EPMQH7MGZ3FD",
    "assetOut": "XLM",
    "amountIn": "1.9739682",
    "amountOut": "19.8813586",
    "modelOut": "19.8813586",
    "transactionFeeXlm": "0.0000100",
    "exact": true
  }
}
```

The result also includes the source URLs, full pool ID, previous and current effect identifiers, both reserve states, destination minimum and ledger hash. Amounts use seven-decimal strings. Keep the operation ID as a string because it exceeds JavaScript's safe integer range.

## What verified means

1. Horizon associates the supplied hash with a successful transaction containing exactly one direct strict-send payment. The sender, recipient and fee payer are the same account.
2. The operation has one credit, one debit and one constant-product pool trade. The amounts and full asset identities agree. The previous pool effect is another trade with a recorded reserve snapshot.
3. The [replay calculation](REPLAY.md) uses that previous snapshot and the exact input to predict the output after the 30-basis-point pool fee. The output must match to the smallest unit and meet the minimum. The new reserves must reconcile. The transaction fee is separate.

The tool returns JSON on standard output and exits with code 0 on verification. Treat code 1 and status `unverified` as inconclusive. Malformed command syntax returns code 2. Split routes, order-book trades, strict-receive, multi-operation or sponsored flows, a prior deposit or withdrawal, and missing history are outside this verifier's scope. An inconclusive result alone is no sign of misconduct.

The program issues up to five HTTPS GET requests to the public Stellar Testnet Horizon indexer. A lookup discloses the queried public hash to that service. It never uses credentials, signs anything, submits transactions or stores the response. No third-party Python packages are needed. This is a historical consistency check on one indexer's data. It cannot certify consensus, predict a future exit or establish the safety or value of a token. Testnet has no real monetary value and its history may disappear on reset.

## Offline check

```sh
python3 tools/inspect_swap.py --self-test
```

This runs one success case and seven deliberate mismatches against synthetic Horizon-shaped responses derived from the bundled evidence. It does not substitute these fixtures when a live request fails.
