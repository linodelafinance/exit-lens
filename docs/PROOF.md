# Two reports, one decision boundary

On 18 December 2026 the project recorded two simulation reports on Stellar Testnet. Each transaction has one [Manage Data](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/manage-data) operation. Its value is the 32-byte SHA-256 digest of the corresponding file.

| Pool A withdrawal | XLM returned in the model | Minimum of 80 | Report | Horizon transaction | Ledger / UTC |
|---|---:|---|---|---|---|
| 19.02% | 80.0010503 | Met | [EL-pass.txt](../public/EL-pass.txt) | [ExitLens:v1:pass](https://horizon-testnet.stellar.org/transactions/1fc582082012310c735315d5a2425e302610441951111119c3f8765b50f0633a) | 6,316,138 · 14:32:25 |
| 19.03% | 79.9990982 | Missed | [EL-fail.txt](../public/EL-fail.txt) | [ExitLens:v1:fail](https://horizon-testnet.stellar.org/transactions/7ce5931c81c248cddfc4a3248cdfb0743df733b331ac2abcd503bc65031b299d) | 6,316,142 · 14:32:45 |

Both figures round to 80.00. Comparing the full units changes the decision. A wallet that checked the rounded amount would incorrectly pass the second case.

**Public source account** · [GABDPVLHIMT5SCX3FHR4TOEBYHRZIMMU4JUGDRVMI4PKJD4RGWBESZRW](https://horizon-testnet.stellar.org/accounts/GABDPVLHIMT5SCX3FHR4TOEBYHRZIMMU4JUGDRVMI4PKJD4RGWBESZRW)

**Transaction hashes**

- [1fc582082012310c735315d5a2425e302610441951111119c3f8765b50f0633a](https://horizon-testnet.stellar.org/transactions/1fc582082012310c735315d5a2425e302610441951111119c3f8765b50f0633a)
- [7ce5931c81c248cddfc4a3248cdfb0743df733b331ac2abcd503bc65031b299d](https://horizon-testnet.stellar.org/transactions/7ce5931c81c248cddfc4a3248cdfb0743df733b331ac2abcd503bc65031b299d)

## How to verify

1. Open **Stress test → Reproduce the two boundary reports**. Select **Verify both on Testnet**. The app regenerates each report and compares its digest, account, name and transaction hash with the matching successful operation in Horizon. For the raw data, open the [first operation](https://horizon-testnet.stellar.org/transactions/1fc582082012310c735315d5a2425e302610441951111119c3f8765b50f0633a/operations?limit=2) and the [second operation](https://horizon-testnet.stellar.org/transactions/7ce5931c81c248cddfc4a3248cdfb0743df733b331ac2abcd503bc65031b299d/operations?limit=2). Horizon returns the bytes as base64.
2. Select **Check signatures offline** to verify the two Ed25519 signatures of the archived Stellar envelopes directly in a modern browser. This confirms the signed contents. Checking their inclusion on Testnet still requires a network record.
3. [Recalculate the amounts independently](REPORTS.md) using the saved inputs. All links and source data are included in [the manifest](../evidence/attestations.json) and [the public transaction excerpts](../evidence/published.json).

The project used one disposable account and paid 100 stroops per record in test units. No assets were exchanged. The price calculations run locally. A transaction authenticates the report digest but cannot guarantee the original market quote or a future sale. Historical replay swaps were made by third parties. Stellar Testnet can reset, so live links may expire.
