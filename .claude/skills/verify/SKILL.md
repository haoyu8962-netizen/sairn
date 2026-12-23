---
name: verify
description: Run the Sairn terminal for real and look at a change in a browser, without a wallet or the private chart library. Use after changing a UI surface, before saying it works. scripts/check.sh is the automated gate; this is the hands-on look it cannot give.
---

# Run the terminal and see the change

`scripts/check.sh` decides whether a change passes. This skill is for looking at the running app,
which no unit test does. Keep it short: start one server, look at the surface you changed, stop the server.

## 1. Pick the cheapest real surface

| Changed | Start | Open |
|---|---|---|
| Order entry, positions, account tables, order book | the fixture of the Playwright config that covers it, under `apps/terminal/tests/browser/*.playwright.config.ts` (its `webServer.command` is the exact command) | the `url` that config names, e.g. `http://127.0.0.1:4183/mobile-trade-all-orders.html` |
| Funds dialogs (Deposit, Withdraw, Transfer) | `pnpm --dir apps/terminal exec vite --config tests/browser/account-actions.vite.config.ts --host 127.0.0.1 --port 4187 --strictPort` | `http://127.0.0.1:4187/account-actions.html?surface=funds` |
| Anything else (dashboard pages, header, settings, language and theme) | `pnpm --filter @sairn/terminal exec vite dev --port 3005 --strictPort` | `http://localhost:3005/trade/BTC`, `/portfolio`, `/docs` |

Fixtures render the real components with recorded data and need no network. The dev server
reads live market data from Hyperliquid, so in a cloud session it only works when the
environment's network allowlist has `api.hyperliquid.xyz` and `api.hyperliquid-testnet.xyz`;
if it does not, use a fixture and say the live page was not seen.

## 2. Look, at the widths that matter

- Desktop 1440px, the md layout at 1100px, phone 390px and 320px; both themes; English and
  Arabic (right to left) when the change has text or direction.
- Run the matching Playwright spec instead of clicking by hand when one exists:
  `pnpm --dir apps/terminal exec playwright test -c tests/browser/<config> <spec>`.
  Outside CI the configs launch the system Chrome (`channel: "chrome"`); if it is missing,
  set `CI=1` after `pnpm --dir apps/terminal exec playwright install chromium`.

## 3. What not to do

- No wallet sign-in, no real account, no deposits or orders: the email-wallet deposit can start
  without a click (ADR 0040). Fixtures are the way to see connected states.
- Without the chart library (`pnpm chart:fetch` needs access to the private repository) the
  chart area stays empty; that is expected, not a bug in the change.
- Stop every server you started before you finish. Most browser configs fail when their port is
  taken, and `playwright.config.ts` reuses the server it finds outside CI, which may be serving
  another worktree's code.

## 4. Report

Say which surface, widths, themes and languages you looked at, how (fixture, dev server,
Playwright spec) and what you did not see. Script-driven input is not a person's hand
(`docs/slider-interactions.md`), so a gesture change still needs a person to try it.
