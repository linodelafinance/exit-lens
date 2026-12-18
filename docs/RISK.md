# What can this holder sell?

Exit Lens separates a market quote, an issuer's powers and the current state of one holder's trustline. A holder can be unable to transfer the asset even if a public route returns a quote. An issuer capable of revoking authorization has not necessarily done so.

## Read-only API

Load `src/risk.js` as a classic browser script or require it for its side effect in Node. It has no network access or signing functions.

```js
const { isAccountId, inspect } = globalThis.ExitRisk;
if (!isAccountId(asset.issuer)) throw new Error('Invalid public issuer ID');
const state = inspect(issuerAccount, holderAccount, {code: asset.code, issuer: asset.issuer});
```

Pass unmodified classic Horizon account objects. Pass `null` for the holder when no holder check was requested. A failed holder lookup can be represented by `{}` to obtain `unknown`. Before calling, compare the holder response's account ID with the public ID requested. Use one network, check freshness and compare the `Latest-Ledger` headers separately. The bodies alone cannot establish contemporaneous observations.

`isAccountId` checks the classic public account format, version and CRC16-XModem checksum. A valid checksum establishes neither ownership nor existence. Muxed accounts, contract addresses, native XLM, liquidity pool shares and arbitrary Soroban tokens fall outside the trustline calculation. Classic credit assets match on **case-sensitive code and issuer**.

| Holder state | Meaning for a proposed new sale |
|---|---|
| `unverified` | No holder supplied. No transferability conclusion. |
| `unknown` | Incomplete, malformed or ambiguous holder evidence. |
| `issuer` | The issuing account has different rules. No ordinary holder calculation. |
| `no_line` | The balances array has no matching trustline. No units are available on this line. |
| `frozen` | Neither full nor maintenance authorization. This includes a line awaiting initial approval. It does not prove a prior revocation. |
| `limited` | Maintaining existing liabilities is allowed. A new sale is blocked. |
| `authorized` | Full authorization is reported, even if Horizon also reports maintenance capability. Balance and liabilities still need checking. |

## Matching a pool to a quote

The browser's `ExitLive.query` derives a classic constant-product pool ID from the native asset, exact code, decoded issuer and 30 bp fee. It hashes the XDR parameters with SHA-256 and rejects a different ID. `ExitLive.combine` performs synchronous decoding only. Matching the pool ID does not authenticate the observed reserves. The holder check requires exactly one valid native balance in a complete account. A partial response cannot establish sufficient inventory.

## Interpreting the numbers

- `rights` contains nullable issuer booleans. `required` concerns approval, `revocable` allows revocation, `clawback` applies to newly created lines, and `immutable` prevents flag changes. Existing powers may persist even when immutable. `issuerStatus` is `known` only with a matching issuer, four explicit flags and no detected flag conflict.
- `clawbackEnabled` reflects only the individual line's explicit setting. An omitted or malformed setting is reported as `null`. It is never inferred from today's issuer defaults.
- `spendable` is a seven-decimal string in **issued-asset units**. For an authorized holder with known issuer flags, this is the line balance less its selling liabilities. Buying liabilities do not reserve units for sale. The calculation uses integer ten-millionths and rejects malformed, negative, excessive or missing amounts. A blocked or absent line returns zero. An unverified calculation returns `null`. Never coerce an unknown value to a positive amount or to a confirmed zero.
- This is an upper bound on the transferable inventory under the stated assumptions. It excludes transaction fees, network changes, signing authority, self-crossing offers, destination restrictions and venue liquidity. No result certifies a safe asset or a successful transaction.

Run the fixture tests from the project root with `node --test test/risk.test.cjs`. They use synthetic accounts and amounts with public Testnet identifiers. No funding, registration or API key is needed.

## Protocol references

- [Stellar asset controls and authorization](https://developers.stellar.org/docs/tokens/control-asset-access)
- [Horizon account fields, flags and liabilities](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/accounts/object)
- [Horizon response consistency](https://developers.stellar.org/docs/data/apis/horizon/api-reference/structure/consistency)
- [SEP-23 public account encoding](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0023.md)
