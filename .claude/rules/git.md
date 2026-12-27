## Commits

Format: `type(scope): subject` (max 72 chars, lowercase, no period; commitlint rejects an empty scope)

Types: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert

No body unless requested. Trailer lines are not a body: keep the attribution trailer the agent harness asks for (`Co-Authored-By: …`; a cloud session also adds `Claude-Session: …`).

## Branches & Pull Requests

Owner: `docs/adr/0055-single-main-branch-and-release-tags.md` (it replaces the branch flow and the promotion tier of ADR 0016).

- There is one long-lived branch, `main`. Work branches start from `origin/main` and open pull requests into `main`; there is no `dev` branch and no promotion pull request.
- Pull requests are merged with a merge commit, never squashed or rebased, because task records and ADRs cite commit hashes from the branch.
- `main` is not what is live. A release is the commit carrying the newest `cloudfront-<date>-p<N>` tag (for example `cloudfront-2026-11-12-p41`); tag the commit a release was built from as part of the release.
- Urgent fix to what is live: branch from the release tag, release from that branch, tag it, then open a pull request that merges the branch into `main`.
- Every pull request runs the two jobs of `Check` (`.github/workflows/check.yml`, [ADR 0069](../../docs/adr/0069-unattended-cloud-sessions.md)), whatever it changes: `Check (scripts/check.sh)` with the chart library installed, and `Other workflows passed`, which waits for the other workflows of the same commit and fails when one of them did. `main` requires both by these job names, plus an up-to-date branch and resolved conversations, for admins too (set 2026-12-22); renaming a job blocks every merge until the branch protection is changed with it. GitHub leaves a required check from a skipped workflow pending, so a path-filtered workflow cannot be required itself. After re-running a failed workflow, re-run `Other workflows passed`. The other workflows are path-filtered and run when their inputs change: `Static Checks`, `Terminal Tests` in two shards, the browser regressions in four shards, with the market selector and connection dialog suites in a second job of the same workflow and the account control stability suite in a third, two shards each (not started when only `*.test.ts(x)` files under `apps/terminal/src` change), and `Production Builds` with the mobile pairing switch off and on; a documentation-only pull request runs `Check` alone. `v[0-9]*` and `cloudfront-[0-9]*` tags (never `archive/**`) and a manual run build the same two states. No workflow reads the branch names of a pull request or filters on `branches`. `scripts/ci-workflows.test.mjs` pins this structure.
- The checks that need the chart library check out the private `gatu-chart-library` repository with the `CHART_LIBRARY_TOKEN` secret (ADR 0054); a pull request from a fork has no secrets and cannot run them.
