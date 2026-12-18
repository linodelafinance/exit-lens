# Exit Lens

**Could a wallet promise 99.30 XLM on a position that only quotes 71.19?**

In the [wallet test case](docs/USE-CASE.md), multiplying the quote for one token by 100 overstates one sale by 28.1085271 test XLM. A developer can reproduce that false pass here and see how much liquidity can disappear before a previously valid quote misses its minimum.

Two issuers use the same ticker, FLUTTER. Each pool starts at one XLM per token. Sell 100 tokens in the model and one returns 83.12 XLM while the other returns 71.19. Only the first meets an 80 XLM minimum. Remove 19.03% of its reserves and it falls below 80 XLM too.

Exit Lens gives wallet builders, traders and software agents a way to test this boundary on Stellar Testnet. The browser app runs in English or French. It never connects a wallet, signs or submits a transaction.

![Exit Lens comparing two Stellar Testnet pools](docs/demo.png)

**Stellar Testnet receipts** · [19.02% passes](https://horizon-testnet.stellar.org/transactions/1fc582082012310c735315d5a2425e302610441951111119c3f8765b50f0633a) · [19.03% fails](https://horizon-testnet.stellar.org/transactions/7ce5931c81c248cddfc4a3248cdfb0743df733b331ac2abcd503bc65031b299d) · [Full transaction IDs and verification steps](docs/PROOF.md)

Open **Reproduce the two boundary reports** to compare the reports with Horizon or verify their archived signatures offline. The project published their SHA-256 digests on 18 December 2026. All calculations run locally.

## How to run

From the repository root, with Python 3.9 or later, run

```sh
python3 serve.py
```

Open [127.0.0.1:8765](http://127.0.0.1:8765/). On Windows use `py -3 serve.py`. Alternatively, double-click [index.html](index.html) for the offline demo in a modern browser. No installation, API key or account is required.

## Try it in one minute

1. **Stress test.** Leave 100 tokens and a 20% maximum discount selected. The largest whole-token sales meeting that price floor are 123 on A and 61 on B. Toggle between 19.02% and 19.03% liquidity removed. Watch A cross the threshold. Scroll down to **What would a wallet show?** to see a false pass. Export the scenario as JSON.
2. **Live check.** Select Pool A and click **Check on Testnet**. Compare the cost of obtaining the tokens with a separate sale quote. Try **Use sample holder** and check again to see how trustline permissions and selling liabilities matter. This optional step sends the public addresses to [Horizon](https://horizon-testnet.stellar.org/) via GET. Use only public Testnet addresses. The app rejects mismatched ledgers and snapshots more than 60 seconds old. Set the device clock correctly.
3. **Trade replay.** Inspect an actual five-second round trip. Starting with 20 test XLM, the holder recovered 19.8813586 XLM before network fees. The model uses the previous pool effect to reproduce each output. Now choose the two simulated prior sales, 0.3998116 and 0.3998117 test USD. Only the first meets the original payment minimum. You can also [inspect other supported swaps](docs/INSPECT.md) by transaction hash.

## Evidence and limits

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
node tools/receipts.cjs
python3 tools/audit_reports.py --self-test
node --test
```

These commands never sign or submit transactions. The release has no signing or submission code. Use `python3 tools/audit_reports.py --online` or `node tools/verify.cjs` to check the published reports against Horizon. To compare archived receipts with Horizon, run `python3 tools/replay.py --online`. The optional [stdio MCP adapter](docs/AGENT.md) exposes the archived stress test to agents via `node tools/agent.cjs`.

## License and AI disclosure

The original code uses the [MIT License](LICENSE). OpenAI ChatGPT and Codex generated all project source code and writing under the entrant’s direction. Market observations and transaction records come from Stellar Testnet via Horizon.
