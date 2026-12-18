# Test a wallet's minimum payout

A user has 100 tokens and wants the recipient to receive at least 80 XLM. A wallet that compares values rounded to two decimals can accept a payment whose modeled output falls short. Use this example to test your preview logic before release. It runs offline with Node.js 22+ from the repository root.

## Reproduce the rounding bug

```sh
node tools/check-payment.cjs A 100 80 1902
node tools/check-payment.cjs A 100 80 1903
```

The arguments select archived pool A or B, tokens available, minimum test XLM and liquidity removed in whole basis points. One basis point equals 0.01 percentage point. Use a decimal point and up to seven decimals for positive amounts. The withdrawal range is 0 through 10,000.

| Removed | Modeled output | Rounded display | Minimum met | Smallest input meeting 80 XLM |
|---|---:|---:|---|---:|
| 19.02% | 80.0010503 | 80.00 | Yes | 99.9983639 |
| 19.03% | 79.9990982 | 80.00 | No | 100.0014049 |

Both commands return one JSON object and exit with status 0. This means the calculation completed. Use `calculation.passes` for the decision. Amount strings preserve seven decimals. Compare integer atomic units in your wallet, before formatting values for display.

- `output` estimates the payout for the specified input. `baseline` uses the full starting reserves.
- `gap` is the absolute distance to the target in XLM. If `passes` is false, this is the shortfall.
- `breakpoint` is the largest withdrawal in basis points that still meets the target with the available tokens. Zero means no full basis point can leave. Null means the target already fails with the starting reserves.
- `requiredQuantity` is the smallest modeled input that reaches the target at the selected withdrawal. Null means no representable input can do so. This is a mathematical threshold, independent of balances or trading permissions.

## Check a browser export

1. Open [Exit Lens](../index.html) locally. Select **Payment check**, then **Load the 80 XLM example** and **19.03%**. Choose **Export payment test**.
2. From the project root, run the following command using the actual path to the saved file.

```sh
node tools/check-payment.cjs --verify exit-lens-payment.json
```

3. Expect `calculationsMatch: true`, `provenance: "matches-bundled-archive"` and `passes: [false, false]`. Repeat at 19.02% to get `[true, false]`. The results correspond to A then B. Different issuers mean the two assets cannot be combined.
4. In a copy of the 19.03% file, change the first output from `79.9990982` to `80.0000000`. Verification must exit with status 1. Keep the original file and its `fileSha256` separately to detect subsequent changes.

The verifier accepts the browser's UTF-8 `exit-lens/payment-v1` export up to 65,536 bytes. Use `--verify -` for standard input. The single-pool command above and the other browser tabs produce different data formats. Run `node --test test/payment.test.cjs test/limit.test.cjs` to check CLI behavior, malformed reports and exact numerical bounds.

## What verification establishes

The command recomputes every result and derives the XLM pool ID from the code, issuer and fee using Stellar XDR. For an archive it also checks both markets, reserves, ledger metadata and the pinned [bundled data](../evidence/horizon.json). A frozen sample from **Live check → Test a minimum payout** contains one pool. Its result always says `unverified-snapshot`. A changed snapshot with plausible metadata and recalculated outputs can still pass. The command cannot establish where the data came from, prove inclusion in a ledger or certify freshness.

The model removes the same proportion of both reserves, charges the 0.30% pool fee and rounds proceeds down to seven decimals. It excludes network fees, order books, alternative paths, changes between quote and execution, and account restrictions. The two project [Testnet receipts](PROOF.md) cover specific simulation reports. They do not authenticate new payment exports. No command here signs or submits a transaction. Testnet assets have no monetary value.
