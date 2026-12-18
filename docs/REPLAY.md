# Replay a five-second round trip

On 17 December 2026, an existing Stellar Testnet account exchanged 20 XLM for 1.9739682 units of an asset coded USD, then exchanged the entire amount back five seconds later. The same pool handled both legs. It returned 19.8813586 XLM before network fees. Including two 0.0000100 XLM network fees, the shortfall was **0.1186614 test XLM**, or **0.593307%** of the initial 20 XLM.

These transactions were already public. Exit Lens only read their records. All assets here, including the asset named USD, have no monetary value on Testnet. These are separate examples from the FLUTTER quotes.

| UTC | Ledger | Input | Recorded output | Model output | Receipt |
| --- | ---: | ---: | ---: | ---: | --- |
| 17 Dec 14:57:34 | 6299160 | 20.0000000 XLM | 1.9739682 USD | 1.9739682 USD | [Entry](https://horizon-testnet.stellar.org/transactions/d6a543e6572e7d9258ed2c492fdb80dd7f0be72fb6c35a01b8082e730b30cea1) |
| 17 Dec 14:57:39 | 6299161 | 1.9739682 USD | 19.8813586 XLM | 19.8813586 XLM | [Exit](https://horizon-testnet.stellar.org/transactions/b74dc54c3cf4d4e31766604f96f8877c8e584d2b402942e423447591ed3478dc) |
| 18 Dec 13:33:30 | 6315431 | 5.0000000 XLM | 19722.8150232 SCOPE | 19722.8150232 SCOPE | [Separate example](https://horizon-testnet.stellar.org/transactions/e79c8df808be0f835125b7c7e43c044d7590a9f332bdd82baf771e15ec291ad9) |

## Run the verification

From the repository root, with Python 3.9+ and no dependencies or API keys, run either command. On Windows, use `py -3` in place of `python3`.

```sh
python3 tools/replay.py --self-test
python3 tools/replay.py --online
```

The first command verifies the saved arithmetic and rejects eight deliberately altered copies of the input, including a one-unit change to the recorded output at seven-decimal precision. The second also requests 12 public Horizon resources over HTTPS, using only GET. It exits with an error on an unavailable record or a mismatch. Neither command modifies the evidence.

## How to audit an example

Open [replay.json](../evidence/replay.json). Each example provides a transaction hash, ledger hash, pool ID, full asset identifiers, operation ID and public source URLs. Treat operation IDs as strings.

1. Check the operation, joined transaction and ledger. Each selected [strict-send path payment](https://developers.stellar.org/docs/build/guides/transactions/path-payments) succeeded and had no intermediate asset. Its effects show one pool trade, one debit and one credit. The pool bought the user's input and sold the user's output.
2. Follow `priorEffectsUrl`. The first pool effect **before** the operation supplies the reserves used for the calculation. The model reads these reserves directly, without reconstructing them from the observed output. For example, the [pre-exit effect](https://horizon-testnet.stellar.org/liquidity_pools/e43ad412e5b2cdaac9fc110e3273617b11494f60907c0ad6c94a29a87ddee10d/effects?order=desc&cursor=27054690487279617-1&limit=10) records 198.0260318 USD and 2020.3559240 XLM. This is the immediately preceding entry's post-state.
3. Convert amounts to integer units of 0.0000001. For input `q`, input reserve `x` and output reserve `y`, compute `floor(y × q × 9970 / (x × 10000 + q × 9970))`. The pool fee of 30 basis points is already included. Compare the result against the operation amount and its minimum.
4. Verify that the [post-exit reserves](https://horizon-testnet.stellar.org/operations/27054690487279617/effects?limit=200) equal the previous reserves plus the full input and minus the recorded output. For the round trip, check pool continuity, reversed asset identity, the same source and destination account, and the two network fees charged. The third example is a single pool operation within a two-operation transaction. Its fee is transaction-wide and excluded from the round trip.

## Evidence limits

This checks three selected executions across two pools. It does not measure future execution quality, routing alternatives, fraud, transaction latency or profitability. All evidence comes from one Horizon indexer. The offline checks validate arithmetic and internal consistency only. The online checks compare to the indexer's records and do not independently verify consensus. [Testnet resets](https://developers.stellar.org/docs/networks) or history pruning can make older records unavailable. A live pool URL reflects the current state and must never substitute for the recorded pre-trade state.

## What if another holder sold first?

A pre-buy quote would estimate 19.4921579 XLM on the pre-entry reserves. Reusing the updated pool after the first leg gives the observed 19.8813586 XLM. Those observations let us ask a second, hypothetical question.

Insert one sale of the Testnet USD asset on the same pool before the exit. Add the entire input, subtract the pool's fee-adjusted rounded output, then recalculate the original exit. The original destination minimum was 19.8018331 XLM. Binary search finds the first failing amount at seven decimals. At 0.3998116 USD the exit still quotes the exact minimum. At 0.3998117 it quotes 19.8018330 XLM, one stroop short. This last number is an estimate, not a payment that would be delivered. The model excludes alternative routes, other activity and network fees. No intervening sale was observed.

The [tests](../test/margin.test.cjs) verify the two states using an independent form of the reserve calculation.
