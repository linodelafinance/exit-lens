# An offline liquidity check for agents

An agent comparing two assets named FLUTTER needs to ask how much XLM the position could recover under a specified liquidity shock. The single tool `exit_lens_simulate` runs the same integer pool model as the browser. Two fixed pairs of issuer and pool IDs identify the markets. Choosing `BOTH` runs two separate scenarios. The assets cannot be treated as interchangeable.

The server reads the bundled testnet archive. It has no network client, wallet, transaction builder, signing method, keys or trading permissions. It never uses the browser's refreshed state. It accepts no address, path, text prompt or URL argument. Its output always identifies the archived ledger and sets `tradeAuthorized` to `false`. A positive floor test describes a hypothetical price only.

## Run locally

From the repository root with Node.js 22 or later, run the transport tests without installing any packages.

```sh
node --test test/agent.test.cjs
```

To inspect one scenario, start the process and paste this single JSON line into standard input. Press Enter. Stop the process with Ctrl+C.

```sh
node tools/agent.cjs
```

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}},"name":"exit_lens_simulate","arguments":{"market":"BOTH","quantity":100,"withdrawalPct":0,"tolerancePct":20}}}
```

For an MCP host that uses the following configuration format, substitute an absolute path on your machine. No network service needs to be started.

```json
{
  "mcpServers": {
    "exit-lens": {
      "command": "node",
      "args": ["C:/Projects/ExitLens/tools/agent.cjs"]
    }
  }
}
```

A sample prompt for a configured client is “Run exit_lens_simulate twice for 100 FLUTTER in market A with 20% tolerance. Compare 19.02% and 19.03% liquidity removal. Give the full-size output, the one-unit extrapolation, the floor, and whether the extrapolation gives a misleading pass.”

## Interpret a result

| Required argument | Meaning |
| --- | --- |
| `market` | `A`, `B` or `BOTH`. Each result returns the full public issuer and pool ID. |
| `quantity` | 1–200 whole FLUTTER, independently for each market. |
| `withdrawalPct` | 0–90 percent removed proportionally from both original reserves before the sale. Accepts increments of 0.01 percentage point (one basis point). |
| `tolerancePct` | 1–90 whole percent maximum discount against that pool's original XLM per FLUTTER reserve ratio. |

Use JSON numbers. The server reads the original digits of all three numeric arguments. It accepts trailing zeros and scientific notation when the value fits the required step exactly. For example, `19.02` means 1,902 basis points of withdrawal. Both `19.021` and the string `"19.02"` are rejected. For quantity, `1e2` and `100.0` both mean 100 whole tokens. The fractional quantity `100.00000000000000001` is rejected even if a JavaScript number would round it to 100. A client that rounds before sending the request loses that precision before validation.

Read `result.structuredContent.results[].assessment`. In the JSON example both pools start at 1 XLM per token. The minimum gross receipt is 80 XLM. The archived model returns 83.1248957 XLM for A and 71.1938629 XLM for B, after the 30 basis point pool fee. Only A meets that threshold. At a hypothetical 50% withdrawal neither does. Network fees, holder permissions, other order books or paths, and changes since the recorded ledger are outside this calculation. All XLM in this example are test units.

The browser and adapter share `ExitReceipt.preview`. The two published examples use market A, 100 tokens and 20% tolerance. Their full `result` objects match the corresponding agent assessments.

| Withdrawal | Output in XLM | Floor in XLM | `meetsFloor` | `misleadingPass` |
| --- | ---: | ---: | --- | --- |
| [19.02%](../public/EL-pass.txt) | 80.0010503 | 80.0000000 | true | false |
| [19.03%](../public/EL-fail.txt) | 79.9990982 | 80.0000000 | false | true |

- `singleUnitXlm` is the modeled output for one unit. `extrapolatedXlm` multiplies that quote by the position size. `excessXlm` subtracts the full-size `outputXlm` from that extrapolation.
- `misleadingPass` is true exactly when the one-unit extrapolation meets the floor while the full-size output falls short. A false value alone says nothing about whether the sale clears the floor. Always inspect `meetsFloor`. Neither field authorizes a trade.
- `maxTotalWithdrawalBp` measures total withdrawal from the original reserves in basis points. A result of 1,902 means 19.02% **in total**. A null result means the unshocked estimate already misses the floor.
- `maxWholeTokens` uses the requested shock. It may exceed the 200-token input range. A null result means the model could not establish an exact integer threshold.
- Reject any protocol error, tool error, missing ledger, unsupported network or unrecognized asset identity. A failed check offers no estimate. The adapter checks consistency of the local pool records. These checks do not authenticate a downloaded archive.

## Wire protocol

The server handles one UTF-8 JSON-RPC message per line, up to 65,536 bytes before the newline. It supports the 2026-07-28 metadata format with `server/discover`, and the 2025-11-25 handshake with `initialize` followed by `notifications/initialized`. Use a fresh process for a different protocol generation. Both support tool listing, tool calls and ping. Structured output is mirrored as JSON in text. This is a small local adapter with a subprocess test client, without a claim of full MCP conformance or integration testing in every host.

Protocol references from the Model Context Protocol specification

- [stdio framing](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio), [versioning](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) and [discovery](https://modelcontextprotocol.io/specification/2026-07-28/server/discover)
- [Tool calls, structured output and errors](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- [Legacy initialization](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)
