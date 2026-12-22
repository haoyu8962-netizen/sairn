# Review guide

For any reviewer of a pull request in this repository: Claude (`/code-review`, the Claude
review workflow), Codex, or a person. AGENTS.md holds the product contracts; this file says what
a finding must be.

## What failure means here

Sairn is a trading terminal that signs orders and moves real funds. Rank findings by what a user
could lose:

1. **Critical**: a signature, order, cancel, transfer or deposit that the user did not ask for,
   goes to the wrong account, network or size, or escapes a guard (the wallet signing,
   onboarding, confirmation and funds contracts in AGENTS.md). Also a leaked key or secret.
2. **Major**: a user sees a wrong number, a wrong state (empty, connected, filled) or loses a
   draft; a check that decides what passes (CI workflow, `scripts/check.sh`, a contract test,
   `.claude/settings.json`, `.claude/hooks/`) is weakened or skipped.
3. **Minor**: everything else that is wrong and reachable.

## Evidence

- Every finding names a file and line (`path:line`) and the input or state that triggers it.
  No file and line, no finding.
- Say what you ran. A finding you reasoned out but did not run is labelled "not run".
- Read the current code, not an old record: task records and audits describe the past.

## Skip

- What CI already checks: formatting and lint (Biome), types, the translation catalogs, the
  contract tests, the test suites and the bundle budget. Report a gap in those checks instead.
- Style preferences that no rule in AGENTS.md or `.claude/rules/` states.

## Nits

At most five, after all other findings, each one line.
