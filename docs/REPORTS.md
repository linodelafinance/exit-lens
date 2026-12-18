# How to reproduce a wallet report

The wallet team can preserve an exact decision even if the market moves after a quote. A future reviewer can recompute the inputs and compare them with a stored digest.

1. Open **Stress test → Reproduce the two boundary reports**. The report buttons export two fixed JSON documents as UTF-8 text with one LF. They always select asset A, 100 tokens and a minimum of 80 test XLM at archived ledger 6,315,592.
2. Run `node tools/receipts.cjs`. It reruns the preview engine against the archive and compares the serialized bytes with [the first report](../public/EL-pass.txt) and [the second report](../public/EL-fail.txt). Never reformat those files.
3. Open [project references](PROOF.md) to see the transaction IDs. Choose **Verify both on Testnet**, or run `node tools/verify.cjs`. The client checks two distinct successful transactions from the recorded account. Each has a single [Manage Data](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/manage-data) operation with the expected name and value. The CLI additionally inspects the Testnet passphrase and transaction headers.
4. A mismatch or a missing record is unverified. Network resets may erase history. A matching digest binds the report bytes, not the truth of the market inputs or a future trade. Neither scenario executes a swap.

| Report | Withdrawal | Pool output, test XLM | SHA-256 in hexadecimal |
|---|---:|---:|---|
| ExitLens:v1:pass | 19.02% | 80.0010503 | a2ceb4e1f784fa9388592fd074a17f738351b315a00c549f2d7f54a920026dea |
| ExitLens:v1:fail | 19.03% | 79.9990982 | cad1dd2360f557b1aa00055cbb9fa30ba25f3d4999dcae94d28b4819e0734af7 |

## Independent checks

- `python3 tools/audit_reports.py --self-test` repeats the math using rational numbers. It enumerates all 10,001 withdrawal levels, checks the 100- and 99-token limits for the two scenarios, reconstructs the report bytes and tests seven inconsistent receipts.
- `python3 tools/audit_reports.py --online` also fetches the network identity and checks the transaction headers and single operations from Horizon.
- `node --test test/offline.test.cjs` verifies both archived signatures and rejects altered copies. The browser's **Check signatures offline** option runs the same check. It requires Web Crypto with Ed25519 support. An offline match establishes what was signed. Only an external record can confirm ledger inclusion.
- These checks never ask for keys. The release includes the public transaction envelopes and excludes all signing and publishing utilities.
