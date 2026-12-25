# @sairn/remote-mcp

The remote MCP address of Sairn for Agents, stage 1: a thin Lambda function URL entry in front of the seven read-and-draft tools of `@sairn/agent` ([ADR 0068](../../docs/adr/0068-stateless-remote-mcp.md), plan §21.5). Deployment steps: [deploy/remote-mcp](../../deploy/remote-mcp/README.md).

## Read and draft contract

The [tool package](../../packages/sairn-agent/README.md) owns timestamp validation, partial equity, price bases and the confirmation link. These checks reuse the existing responses. A cold draft reads the two market snapshots, with no order book or account request. A default cold account read takes five requests, including the two shareable market snapshots. Open orders cost one more when explicitly requested. No per-account cache or server-side claim is added.

To verify a release, record the terminal build and remote version separately. Check `tools/list`, a rejected invalid timestamp, `summary.equityCoverage` on a controlled fixture and the conversion and valuation bases on a draft. A passing local SDK test does not qualify a named AI client. For each client, record the network and version, whether the exact link survives, and the outcome for spot market, spot limit, perp with TP/SL and reduce-only perp drafts. Distinguish page review, submission and observed fills. Live submission needs separate operator authorization.

## What the entry does

The checks run in one fixed order; the first that fails answers. The Lambda adapter (`lambda.ts`) runs them on the raw event, before any `Request` is built or any body decoded, and the entry (`entry.ts`) runs them again on the request:

| # | Check | Answer when it fails |
| --- | --- | --- |
| 1 | Configuration (`SAIRN_MCP_EDGE_SECRET` present, at least 32 visible ASCII characters; the other settings usable when present) | 503 to everything |
| 2 | `X-Sairn-Edge-Secret` present exactly once, a clean string, equal to the configured value | 403 on every path |
| 3 | The headers the function reads (`Origin`, `Content-Length`, `Content-Encoding`, `Content-Type`, `Accept`, `MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`): each at most once under any letter case, a string, visible ASCII, space or tab only | 400 |
| 4 | `Origin`, on every path (`/healthz` included): absent, or listed in `SAIRN_MCP_ALLOWED_ORIGINS` (empty by default) | 403 |
| 5 | The raw path, compared character for character with `/healthz`, `/v1/mainnet`, `/v1/testnet` (no normalisation: `//x/v1/mainnet`, `/v1/testnet/../mainnet`, `/v1/mainnet/`, `%6d`, a backslash are all unknown) | 404 |
| 6 | Method: `GET` on `/healthz`, `POST` on the MCP paths | 405 with `Allow` |
| 7 | `Content-Encoding` absent or `identity`; `Content-Length` absent or a number no larger than 64 KiB | 415, 400, 413 |
| 8 | The body: a string; base64 well-formed when flagged; its size, worked out from the encoded length before decoding and counted again after, no larger than 64 KiB | 400, 413 |
| 9 | The time left: 20 seconds, or the Lambda's remaining time less 1 second when shorter; nothing left means no handler starts | 504 |

Headers the function does not read are ignored whatever they hold; cookies and the query string are never read. A request that passed is handed to the MCP handler of its network at an internal URL built from the route, not from the client's path, with only `Accept`, `Content-Type`, `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name`. A handler error or 5xx becomes a generic 500 or 502; the message is never repeated. Every answer carries `Cache-Control: no-store`.

The deadline is one absolute time on the monotonic clock. A timer aborts the request's signal when it passes, and the clock is read again before the body is read, after it, before every upstream request, after the handler answers, after its answer is read and before the answer is returned, so a deadline that passed while the event loop was blocked still stops the next step. Reading the request or response body stops at once when the signal aborts: the reader is cancelled, and a body that finishes arriving later is never handed on.

The edge secret is compared through SHA-256 digests with `timingSafeEqual`.

## Requests do not share user data

The MCP handler is built once per network and instance (its 60-second market cache and five-second price cache are public data). What belongs to a request lives in an `AsyncLocalStorage` scope (`request-scope.ts`): its deadline signal, which every upstream `fetch` of that request is tied to, and, for the log line, the list of its tool calls and the number of requests it sent upstream. An upstream request made outside a scope, for example by work a handler left running after its answer, is refused.

## Where mainnet is read

From Hyperliquid's public `/info`, unless `SAIRN_MCP_INFO_URL` (and `SAIRN_MCP_INFO_TOKEN`, sent as `x-token`) name a source of our own ([ADR 0071](../../docs/adr/0071-remote-mcp-capacity.md)). Both are secrets, set and taken out by `operate.mjs configure`. The source gets every mainnet request, the addresses users ask about included; testnet always uses the official interface. Nothing falls back by itself when it fails. `capacity.test.ts` runs the real entry and tools against a model of the limits, in virtual time, and fails when fewer people than the decision record states get through; it is no measurement of the address that is online.

## Logs

One start line per instance, `{"event":"mcp_start","config":"ok"}` or the name of the setting that is wrong (`edge-secret-too-short`, ...; never a value), and one JSON line per request (`log.ts`): route (`healthz`, `mainnet`, `testnet` or `unknown`), method (`GET`, `POST` or `other`), status, outcome, duration, the number of upstream requests (`upstreamRequests`: retries count, answers from the cache do not; a paid source bills by it) and, per tool call, the tool name, its duration and its error code. The alerts read these lines ([ADR 0072](../../docs/adr/0072-production-alerts-to-telegram.md)); a changed field needs a changed filter. A tool name or error code is kept only when it is one of `TOOL_NAMES` / `TOOL_ERROR_CODES`, the exact lists of `@sairn/agent` (a test compares them); anything else becomes `other` / `OTHER`, however it is shaped. Nothing else is written: no path of an unknown route, no query, header, body, argument, address, result or error message.

`index.ts` imports `silence-console.ts` before anything else, so every function of `console` (`log`, `error`, `dir`, `table`, `trace`, `group`, ...) is a no-op before `@sairn/agent` and its dependencies are evaluated; the two line types above go through `process.stdout` directly. Not covered: a dependency that writes to `process.stdout` or `process.stderr` itself, and what the Lambda runtime prints when the module fails to load (its own error report, outside this code).

## Package and scan

```bash
pnpm --filter @sairn/remote-mcp bundle            # dist/bundle/index.mjs, then dist/remote-mcp.zip
node --experimental-strip-types apps/remote-mcp/src/build/bundle-cli.ts --check <zip>
```

esbuild (already in the lockfile) bundles `src/index.ts` into one ES module without a source map, legal comments or a `require` shim. The archive is written only when the scan (`src/build/artifact-scan.ts`) finds nothing, then read back strictly and scanned again:

- **Module graph** (esbuild's metafile): every input under `apps/remote-mcp/src` (not tests or build code), `packages/sairn-agent/src/mcp` and `packages/hl-core/src` (not tests), `brand/brand.json` or a pnpm package; no signing, wallet or exchange package (`@nktkas/*`, `viem`, `ox`, `ethers`, `@noble/curves`, `@privy-io/*`, `hl-react`, the terminal, `dotenv`, `@aws-sdk/*`, …); nothing left external except the allowed Node built-ins, and those only through a static `import` (a `require` call or a dynamic `import()` of a built-in is a finding).
- **Node built-ins, member by member** (the bundle's syntax tree, read with the TypeScript parser): only `node:crypto` `createHash` and `timingSafeEqual` (the edge secret's comparison) and `node:async_hooks` `AsyncLocalStorage` (the request scope), only as named imports. Any other module or member (`sign`, `createSign`, `createPrivateKey`, `webcrypto`, `node:fs`, `node:module`, ...), a namespace, default or side-effect import, a re-export, a `require` / `__require` call or a dynamic `import()` is a finding. The list was calibrated on 2026-12-17 against a bundle with the real `@sairn/agent` (the MCP server SDK takes its random identifiers from the global `crypto.getRandomValues` / `randomUUID`, which need no import); `artifact-scan.test.ts` repeats that calibration.
- **Capability globals, by scope** (the same syntax tree, with the TypeScript binder deciding what is global: a parameter, variable, `catch` binding or import of the same name is local, and an assignment such as `process.foo = 1` does not make the name local): every use of `process`, `globalThis` / `global` / `self` / `window`, `Function`, `eval`, `require`, `module`, `exports`, `WebAssembly`, the global `crypto`, `fetch`, `WebSocket`, `EventSource` or `XMLHttpRequest` is written as a shape (member chain plus how it is used) and must be one of `ALLOWED_GLOBAL_USES`, no more often than listed: `process.env` and `process.stdout.write()` once, `fetch()` twice (both scoped upstreams), `crypto.randomUUID()`, `globalThis.crypto` and `globalThis.crypto.getRandomValues()` once (MCP SDK identifiers), zod's `const F = Function` twice and its global registry, ajv's `new Function()` once, the SDK's `Function.prototype[Symbol.hasInstance].call()` once, and OpenTelemetry's probe of the global object once per name. An alias (`const p = process`), a destructuring, an argument (`Reflect.get(process, …)`), a computed member (`globalThis[key]`), a member not listed (`process.binding`, `crypto.subtle`) or one occurrence too many is a finding; `typeof name` is free. The calibration test requires every allowance to be used exactly as often as listed in the bundle with the real `@sairn/agent`.
- **Files and text**: only `index.mjs`, exactly once, valid UTF-8; after undoing `\u`, `\x` and `%` escapes, `"a" + "b"` splits and case: no `/exchange`, no Hyperliquid host followed by anything but `/info`, no signing names (`signTypedData`, `privateKey`, `secp256k1`, `phantomAgent`, …), no other way to reach a built-in (`createRequire`, `getBuiltinModule`, `process.binding`, `_linkedBinding`, `dlopen`, `mainModule`), no WebCrypto `subtle`, no `.env` or `dotenv`, no source map reference, no local absolute path, no computed `require` or `import`.
- **Archive**: one end record without a comment, no data outside the listed entries, each name once, and for every entry a local header that repeats the central one field for field (version, flags, method, time, date, checksum, sizes, name) with no extra field; data whose size and checksum match.

Known limits: the scan guards against a dependency or a mistaken edit bringing signing capability into the function, not against an author who means to get around it. A name assembled at run time from pieces that never appear together, code built at run time (zod's and the SDK validator's `Function`, or any function's `constructor`) and a global object a dependency keeps in a variable (OpenTelemetry's `_global`, the temporary esbuild writes for zod's registry) can reach anything the global scope offers. `@sairn/agent`'s own boundary test and review cover those; the boundary that holds is the deployment: the function's role can only write its own log group and holds no key, its environment holds no private key, and its only upstream is the public `/info` endpoint or the read-only source configured in its place.

## Checks

```bash
pnpm --filter @sairn/remote-mcp typecheck
pnpm --filter @sairn/remote-mcp test
pnpm --filter @sairn/remote-mcp bundle
```

The first shard of `terminal-tests.yml` runs the last two; `pnpm typecheck` in `static-checks.yml` includes the first. Two guard tests in `official-client.test.ts` fail when the dependency on `@sairn/agent` or the CI bundle step is removed.

Tests open loopback connections only (ADR 0056). They drive the entry with a local fake handler and upstream; `official-client.test.ts` runs the official MCP client over local HTTP against the real `@sairn/agent` handler, records every request's JSON-RPC method and protocol headers, and asserts each era separately: legacy mode asks for and settles on `2025-11-25` in `initialize`, and every later request (the `initialized` notification, `tools/list`, `tools/call`) carries exactly that `MCP-Protocol-Version`; a missing or different header, another requested version or a server that settles on `2025-06-18` fails that assertion; auto mode goes through `server/discover` and sends `MCP-Protocol-Version: 2026-07-28` and the matching envelope on its calls. A server that answers `server/discover` with "method not found" makes the auto client fall back to `initialize`, and the suite checks that the modern-era assertion then fails. On both network routes, the two modes check account valuation coverage, invalid calendar dates, and the structured result and confirmation fragment for spot market, spot limit, perp limit with TP/SL and reduce-only perp market drafts. This exercises the SDK on loopback with simulated data. Each end-user client still needs a [separate link and confirmation check](../../docs/confirmation-surfaces.md#逐笔确认的客户端验收表). `REMOTE_MCP_AGENT_PACKAGE_DIR` points these suites at a package directory elsewhere for a one-off run.
