# Can I sell 100 tokens for at least 80 XLM?

A wallet engineer is testing the **Sell all** preview. The holder has 100 units. A one-unit price near 1 XLM looks reassuring. The engineer needs to know whether the full balance could return at least 80 XLM, how much liquidity could disappear before that changes, and whether this particular holder can sell.

## Why ask this?

- **12 April 2024.** A [LOBSTR user on r/Stellar](https://www.reddit.com/r/Stellar/comments/1c23mof/) reported seeing a $24 claimable balance and a zero swap value. This is a user report. The cause was never independently verified here.
- **11 November 2021.** A [Stellar developer monitoring yETH/XLM](https://stellar.stackexchange.com/questions/5885/how-to-see-order-book-of-a-liquidity-pool) saw pool trades inside a wide order-book spread and asked how to see the missing depth. Stellar's [path payment guide](https://developers.stellar.org/docs/build/guides/transactions/path-payments) explains how one payment can use both sources.

These reports motivate a wallet test case. They do not measure demand or establish adoption.

## A reproducible test for a misleading preview

At [Stellar Testnet ledger 6,315,592](CAPTURE.md) on 18 December 2026, two distinct issuers used the code FLUTTER. Each pool had an initial reserve ratio of 1 XLM per token.

| Archived direct Horizon quotes | Pool A | Pool B |
|---|---:|---:|
| Sell 1 token, in test XLM | 0.9950159 | 0.9930239 |
| Multiply that quote by 100 | 99.5015900 | 99.3023900 |
| Quote all 100 together | 83.1248957 | 71.1938629 |
| Meets the 80 XLM floor? | Yes | No |

Multiplying a small quote by the balance would pass both assets. **It overstates B's proceeds by 28.1085271 test XLM.** In A, removing 19.02% of both reserves still clears the floor at 80.0010503 XLM. At 19.03% the model returns 79.9990982 XLM. Those withdrawals are hypothetical. Pool fees are included, network fees excluded.

## Where this fits

| Existing workflow | What Exit Lens helps an engineer test |
|---|---|
| [Varial](https://help.varialwallet.com/article/sjq03ac0jz-swap-tokens) estimates proceeds for a chosen amount and shows fees. | Find the largest whole-token position that meets a chosen price floor after a liquidity shock. |
| [LOBSTR](https://lobstr.freshdesk.com/support/solutions/articles/151000001165) compares routes and can split qualifying swaps. | Isolate one classic pool's sensitivity. Other routes may improve a real quote. |
| [Horizon](https://developers.stellar.org/docs/data/apis/horizon/api-reference/list-strict-send-payment-paths) finds paths for an exact amount. | Check [holder permissions and committed inventory](RISK.md) separately, even when a path exists. |

**Acceptance test.** Reproduce the table with `python3 tools/capture.py`, then change the withdrawal in the offline demo. An engineer should be able to explain why B fails and identify the first failing withdrawal for A without signing anything. A passing estimate never authorizes a trade.

Sources reviewed 18 December 2026. The comparison covers documented workflows only.
