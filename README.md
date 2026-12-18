# Exit Lens

**Both payouts display as 80.00 XLM. Only one meets a payment minimum of 80 XLM.**

Exit Lens helps Stellar wallet developers test what happens between quoting a token balance and showing a user how much they can actually receive. Payment teams can reproduce a bad preview, set a target in test XLM and save the exact case for a regression test. The browser app runs in English or French. It never connects a wallet, signs or submits a transaction.

[Try the payment example](https://linodelafinance.github.io/exit-lens/#en-payment) · [Compare four paths](https://linodelafinance.github.io/exit-lens/#en-routes) · [Wallet integration](docs/WALLET.md)

## How to run

From the repository root with Python 3.9 or later, run

```sh
python3 serve.py
```

Open [127.0.0.1:8765](http://127.0.0.1:8765/). On Windows use `py -3 serve.py`. For the offline demo, you can also open the downloaded [index.html](index.html) directly in a modern browser. No packages, environment variables, API keys, funds or accounts are required.

## Try it in one minute

Select **Payment check**. Keep the 100 FLUTTER balance and the 80 XLM target. Compare **19.02%** and **19.03%** removed from the same pool. The interface preserves seven decimals at the decision boundary.

| Pool A · simulated liquidity removed | Estimated test XLM | Two decimals | Meets 80 XLM | Minimum FLUTTER needed |
|---|---:|---:|---|---:|
| 19.02% | 80.0010503 | 80.00 | Yes | 99.9983639 |
| 19.03% | 79.9990982 | 80.00 | No | 100.0014049 |

At 19.03%, a comparison on the rounded number would let a shortfall of 0.0009018 XLM slip through. The withdrawal is hypothetical. The starting reserves were recorded on Stellar Testnet.

![Exit Lens showing a minimum payout test on two Stellar Testnet pools](docs/demo.png)

**Prove the result.** Select **Stress test → Reproduce the two boundary reports**. Choose **Verify both on Testnet** to read the two project operations from Horizon, or **Check signatures offline** to check the archived signed envelopes. Only the online check can confirm the ledger records. The project anchored the two fixed report digests on 18 December 2026. A new payment test export is a separate, unsigned calculation.

**Stellar Testnet receipts** · [19.02% passes](https://horizon-testnet.stellar.org/transactions/1fc582082012310c735315d5a2425e302610441951111119c3f8765b50f0633a) · [19.03% fails](https://horizon-testnet.stellar.org/transactions/7ce5931c81c248cddfc4a3248cdfb0743df733b331ac2abcd503bc65031b299d) · [Full transaction IDs and verification steps](docs/PROOF.md)

**Make it a regression test.** Download **Export payment test** from Payment check, put the JSON in the repository root, and use Node.js 22+ to [recompute the export](docs/PAYMENT.md).

```sh
node tools/check-payment.cjs --verify exit-lens-payment.json
```

At 19.03% the verifier should report `calculationsMatch: true` and `passes: [false, false]`. The first value describes the consistency of the file. The two booleans describe whether pools A and B individually reach the minimum. Editing the first payout to `80.0000000` without changing the inputs makes the command fail.

## Would the next path work?

Open **Live check**. Before making a network request you can inspect [four archived paths](docs/ROUTES.md) for 1 test ARS from ledger 6,318,303. At a floor of 0.0700000 XLM, only the path through EXT clears. Click **Remove best path**. The next best quote is 0.0693380 XLM, a shortfall of **0.0006620 XLM**. Lower the target to 0.0693380 and it clears exactly. The comparison leaves other quotes fixed. Paths can share liquidity.

Click **Check on Testnet** to repeat the lookup with current data. Live results can differ. The app compares each returned strict-send path with the same target, including intermediate assets identified by issuer. No order is placed.

## Integrate a wallet preview

Run `node examples/wallet.cjs` to see the [direct-quote guard](docs/WALLET.md) check the archived quote, both simulated withdrawals and a stale observation. It validates the issuer, amount, ledger and age before comparing seven-decimal amounts. Offline replays return `wouldPass`. No decision authorizes a trade.

## Other checks for a wallet team

- **Stress test.** Compare two distinct issuers with the same ticker and starting reserve ratio. On B, multiplying the single-token quote by 100 implies 99.3023900 test XLM. Quoting 100 in one go returns 71.1938629. The [wallet example](docs/USE-CASE.md) quantifies the difference and describes the user need. No commercial wallet was tested.
- **Live check.** Select Pool A and choose **Check on Testnet**. Compare two independent market quotes, add **Use sample holder** and check again to see the trustline and available inventory. For a supported pool, choose **Test a minimum payout** to freeze its reserves and try a custom target. This local calculation excludes holder details. It remains a historical scenario when the quote expires.
- **Trade replay.** Inspect an archived five-second round trip. Starting with 20 test XLM, the holder recovered 19.8813586 XLM before network fees. Switch between the two hypothetical prior sales of 0.3998116 and 0.3998117 test USD. Only the first meets the original minimum. You can also [inspect other supported swaps](docs/INSPECT.md) by transaction hash.

## Data boundaries

Only explicit network checks send public Testnet identifiers to [Horizon](https://horizon-testnet.stellar.org/) via GET. Exit Lens requires a consistent ledger, a current device clock and a snapshot no older than 60 seconds. Live pool ID checks need Web Crypto SHA-256. Offline signature verification also needs Ed25519 support. The demo remains available during outages.

[Ten direct quotes](docs/CAPTURE.md) from ledger 6,315,592 match the integer model to seven decimals. Withdrawal scenarios proportionally reduce both reserves and include the 0.30% pool fee. They exclude network fees and competing routes. A direct quote can also draw on order books. Independent buy and sell quotes cannot predict the state after buying.

[Three replayed operations](docs/REPLAY.md) come from existing third-party Testnet transactions. Exit Lens read the receipts. Test assets have no monetary value.

The two [project reports](docs/PROOF.md) have their own transaction hashes. They record simulation results. No swap was submitted by Exit Lens.

Horizon is a single indexer. Network resets, pruning and outages may prevent live checks. Bundled records preserve the demo. [Issuer rights and holder checks](docs/RISK.md) cover classic Stellar assets. No estimate guarantees execution or detects every fraud.

## Rebuild and verify

Run offline with Python 3.9+ and Node.js 22+. The build regenerates `index.html` from [source](src/) and [evidence](evidence/).

```sh
python3 tools/build.py
python3 tools/capture.py
python3 tools/replay.py --self-test
python3 tools/inspect_swap.py --self-test
node examples/wallet.cjs
node tools/receipts.cjs
python3 tools/audit_reports.py --self-test
node --test
```

These commands never sign or submit transactions. The release has no signing or submission code. Use `python3 tools/audit_reports.py --online` or `node tools/verify.cjs` to check the published reports against Horizon. To compare archived receipts with Horizon, run `python3 tools/replay.py --online`. The optional [stdio MCP adapter](docs/AGENT.md) exposes the archived stress test to agents via `node tools/agent.cjs`.

### Optional browser test

With the Python Playwright package and Chromium installed, run `python3 tools/browser_test.py`. Set `EXIT_LENS_CHROMIUM` to use an existing Chromium executable. The check runs offline, including mock responses for the live form. The browser test is optional and separate from the application.

## License and data

The code is available under the [MIT License](LICENSE). Market observations and transaction records come from Stellar Testnet via Horizon.
