#!/usr/bin/env bash
# scripts/check.sh: says whether the working tree is ready to hand over.
#
# Runs from a fresh clone on Ubuntu (cloud sessions, CI) and on macOS. It needs no service: unit
# tests answer network requests locally (ADR 0056), so nothing is started here. The cloud Stop hook
# (.claude/hooks/on-stop.sh) runs it at every turn end and the `Check` job on every pull request.
# It stays fast: the full terminal Vitest run, the builds, the browser suites and the website tests
# stay in the path-filtered workflows (ADR 0069).
#
# The private chart library (ADR 0054) is not in a clone. Without it the steps that need it are
# skipped and listed at the end; CI installs it and sets CHECK_REQUIRE_CHART_LIBRARY=1, so there a
# missing library fails instead.
#
# Steps run in parallel with their output held back; the output of a failed step is printed last,
# because the hook hands only the end of the log to Claude.
#
# Exit status: 0 when every step that ran passed, 1 otherwise, running out of time included.
#
# Environment:
#   CHECK_BASE                   commit to compare with (default: merge base with origin/main)
#   CHECK_REQUIRE_CHART_LIBRARY  1 to fail, instead of skipping, when the chart library is missing
#   CHECK_TIME_LIMIT             seconds for the whole run (default 780). It must stay below the hook's
#                                own timeout: a hook that times out lets Claude stop as if all were well
#   CHECK_TEST_LIMIT             most related terminal test files to run, nearest first (default 150)
#   CHECK_JOBS                   steps at a time (default 4)
set -uo pipefail
export NO_COLOR=1

cd "$(dirname "$0")/.." || exit 1

TERMINAL=apps/terminal
TIME_LIMIT=${CHECK_TIME_LIMIT:-780}
JOBS=${CHECK_JOBS:-4}
# Vitest's 5 s per test and 10 s per hook are short for a busy machine, and a false failure sends the session back.
TIMEOUTS=(--testTimeout=20000 --hookTimeout=40000)
LOGS=$(mktemp -d "${TMPDIR:-/tmp}/sairn-check.XXXXXX") || exit 1

names=()
pids=()
begins=()
states=()
skipped=()

process_tree() {
	local child
	echo "$1"
	for child in $(pgrep -P "$1" 2>/dev/null); do process_tree "$child"; done
}

# Ends every running step with its children, the ones that ignore TERM included.
stop_running() {
	local i tree=""
	for ((i = 0; i < ${#names[@]}; i++)); do
		[ "${states[$i]}" = running ] && tree="$tree $(process_tree "${pids[$i]}")"
	done
	[ -n "$tree" ] || return 0
	kill $tree 2>/dev/null
	sleep 1
	kill -KILL $tree 2>/dev/null
}

cleanup() {
	stop_running
	rm -rf "${LOGS:?}"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

skip() {
	skipped+=("$1 ($2)")
}

# Waits until at most $1 steps are running, and reports the ones that finished.
drain() {
	local i running
	while true; do
		running=0
		for ((i = 0; i < ${#names[@]}; i++)); do
			[ "${states[$i]}" = running ] || continue
			if kill -0 "${pids[$i]}" 2>/dev/null; then
				running=$((running + 1))
			elif wait "${pids[$i]}"; then
				states[$i]=passed
				printf 'passed  %4ss  %s\n' $((SECONDS - begins[i])) "${names[$i]}"
			else
				states[$i]=failed
				printf 'FAILED  %4ss  %s\n' $((SECONDS - begins[i])) "${names[$i]}"
			fi
		done
		[ "$running" -le "$1" ] && return 0
		if [ "$SECONDS" -ge "$TIME_LIMIT" ]; then
			stop_running
			for ((i = 0; i < ${#names[@]}; i++)); do
				[ "${states[$i]}" = running ] || continue
				states[$i]=failed
				echo "Stopped: the whole run may take ${TIME_LIMIT}s (CHECK_TIME_LIMIT) and this step had not finished." >>"$LOGS/$i"
			done
			summary
		fi
		sleep 0.2
	done
}

# start <name> <command...>: runs the command in the background, at most $JOBS at a time.
start() {
	drain $((JOBS - 1))
	local i=${#names[@]}
	names[$i]=$1
	begins[$i]=$SECONDS
	states[$i]=running
	shift
	"$@" >"$LOGS/$i" 2>&1 </dev/null &
	pids[$i]=$!
}

failures() {
	local i count=0
	for ((i = 0; i < ${#names[@]}; i++)); do [ "${states[$i]}" = failed ] && count=$((count + 1)); done
	echo "$count"
}

summary() {
	local i item lines count
	count=$(failures)
	if [ "$count" -gt 0 ]; then
		lines=$((60 / count))
		[ "$lines" -ge 12 ] || lines=12
		[ -z "${CI:-}" ] || lines=400
		for ((i = 0; i < ${#names[@]}; i++)); do
			[ "${states[$i]}" = failed ] || continue
			printf '\n---- %s: the last %s lines\n' "${names[$i]}" "$lines"
			tail -n "$lines" "$LOGS/$i"
		done
	fi
	printf '\n==== scripts/check.sh finished in %ss\n' "$SECONDS"
	for item in ${skipped[@]+"${skipped[@]}"}; do printf 'SKIPPED %s\n' "$item"; done
	if [ "$count" -gt 0 ]; then
		for ((i = 0; i < ${#names[@]}; i++)); do
			[ "${states[$i]}" = failed ] && printf 'FAILED  %s\n' "${names[$i]}"
		done
		exit 1
	fi
	echo "Every step that ran passed."
	exit 0
}

# Later steps mean nothing when one of these fails.
must_pass() {
	drain 0
	[ "$(failures)" -eq 0 ] || summary
}

# --- Toolchain, dependencies and the commit to compare with ----------------------------------

toolchain() {
	node -e '
		const [major, minor] = process.versions.node.split(".").map(Number);
		if (major > 22 || (major === 22 && minor >= 15)) process.exit(0);
		console.log(`Node ${process.versions.node} is older than the required 22.15.0`);
		process.exit(1);
	' || return 1
	command -v pnpm || {
		echo "pnpm is not installed (package.json pins the version)"
		return 1
	}
}
start "Toolchain" toolchain
must_pass

start "Install dependencies (frozen lockfile)" pnpm install --frozen-lockfile --prefer-offline

# Without a base the related tests cannot be chosen, and an empty choice would look like a pass.
find_base() {
	if [ -n "${CHECK_BASE:-}" ]; then
		git rev-parse --verify "${CHECK_BASE}^{commit}" >"$LOGS/base"
		return
	fi
	git rev-parse --verify --quiet refs/remotes/origin/main >/dev/null ||
		git fetch --quiet origin main:refs/remotes/origin/main || return 1
	if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
		git fetch --quiet --unshallow origin || return 1
	fi
	git merge-base HEAD refs/remotes/origin/main >"$LOGS/base"
}
start "Find the commit to compare with" find_base
must_pass
BASE=$(cat "$LOGS/base")

CHART=0
if node scripts/fetch-chart-library.mjs --check >/dev/null 2>&1; then
	CHART=1
elif [ "${CHECK_REQUIRE_CHART_LIBRARY:-0}" = 1 ]; then
	start "Chart library" node scripts/fetch-chart-library.mjs --check
fi

# --- Static, script and record checks --------------------------------------------------------

if [ "$CHART" = 1 ]; then
	start "Type check: terminal" env NODE_OPTIONS=--max-old-space-size=4096 pnpm --filter @sairn/terminal typecheck
else
	skip "Type check: terminal" "needs the chart library; CI runs it"
fi

# The catalogs are put back when they were stale, so that a second run fails like the first one
# until somebody extracts and keeps the result.
catalogs() {
	local dir=$TERMINAL/src/locales file status=0
	cp -R "$dir" "$LOGS/locales" || return 1
	pnpm i18n:extract || status=1
	while read -r file; do
		cmp -s "$dir/$file" "$LOGS/locales/$file" && continue
		status=1
		[ -f "$LOGS/locales/$file" ] || continue
		diff -uN "$LOGS/locales/$file" "$dir/$file" | head -n 12
		mkdir -p "$(dirname "$dir/$file")" && cp "$LOGS/locales/$file" "$dir/$file"
	done < <((cd "$dir" && find . -name '*.po'; cd "$LOGS/locales" && find . -name '*.po') | sort -u)
	# A catalog of a new language stays where it is; it fails every run until Git knows it.
	while read -r file; do
		status=1
		echo "$file is not in Git: keep it and commit it"
	done < <(git ls-files --others -- "$dir/*.po")
	[ "$status" = 0 ] || echo "The translation catalogs are out of date: run pnpm i18n:extract and commit the .po files."
	return "$status"
}
start "Translation catalogs" catalogs
start "Biome" pnpm check
start "Type check: hl-core, agent, auto, remote-mcp" \
	pnpm --filter @sairn/hl-core --filter @sairn/agent --filter @sairn/auto --filter @sairn/remote-mcp typecheck
start "Type check: hl-react, ui" pnpm --filter @sairn/hl-react --filter @sairn/ui typecheck
start "Work-memory records" pnpm memory:check
start "Work-memory tooling" pnpm memory:test
start "Brand sources" pnpm brand:check
start "CloudFront and remote MCP release tooling" pnpm test:cloudfront
start "Build, release and workflow validators" node --test \
	scripts/check-client-bundle-budget.test.mjs \
	scripts/ci-workflows.test.mjs \
	scripts/collect-inline-script-hashes.test.mjs \
	scripts/fetch-chart-library.test.mjs \
	scripts/inject-shell-preloads.test.mjs \
	scripts/related-tests.test.mjs \
	scripts/serve-spa-static.test.mjs \
	deploy/resolve-client-asset.test.mjs
start "Package tests: hl-core, agent, auto, remote-mcp" \
	pnpm --workspace-concurrency=1 --filter @sairn/hl-core --filter @sairn/agent --filter @sairn/auto \
	--filter @sairn/remote-mcp test "${TIMEOUTS[@]}"
drain 0

# --- Terminal Vitest: every contract test, and the tests nearest to the change ---------------

# One run at a time, on an otherwise idle machine: some tests wait for a second of real time.
chart_excludes=()
if [ "$CHART" != 1 ]; then
	for file in build-meta chart-build-assets chart-library-loader-handshake chart-library-loader-handshake-contract; do
		chart_excludes+=(--exclude "src/lib/tests/$file.test.ts")
	done
	skip "4 terminal test files" "they read the chart library; CI runs them"
fi
terminal_vitest() {
	(cd "$TERMINAL" && pnpm exec vitest run --maxWorkers=4 "${TIMEOUTS[@]}" --reporter=dot "$@")
}

start "Terminal tests: every contract" \
	terminal_vitest ${chart_excludes[@]+"${chart_excludes[@]}"} contract
drain 0

nearest_tests() {
	local tests=() file
	{
		git -c core.quotePath=false diff --name-only --no-renames "$BASE" &&
			git -c core.quotePath=false ls-files --others --exclude-standard
	} >"$LOGS/changed" || return 1
	node scripts/related-tests.mjs --limit "${CHECK_TEST_LIMIT:-150}" <"$LOGS/changed" >"$LOGS/related" || return 1
	while read -r file; do
		# The contracts ran above, and a deleted test has nothing to run.
		case $file in *contract*) continue ;; esac
		[ -f "$TERMINAL/$file" ] && tests+=("$file")
	done <"$LOGS/related"
	echo "$(grep -c . "$LOGS/changed") changed files against $BASE, ${#tests[@]} test files besides the contracts"
	[ ${#tests[@]} -gt 0 ] || return 0
	terminal_vitest --passWithNoTests ${chart_excludes[@]+"${chart_excludes[@]}"} "${tests[@]}"
}
start "Terminal tests: nearest to the change" nearest_tests
drain 0

# --- Acceptance tests of the task at hand ----------------------------------------------------

# A task branch can carry tests that fail until the task is done. They are named *.acceptance.ts(x)
# so that the ordinary Vitest run does not collect them.
if [ -n "$(find "$TERMINAL/tests/acceptance" -name '*.acceptance.ts*' 2>/dev/null)" ]; then
	start "Acceptance tests" terminal_vitest --config vitest.acceptance.config.ts
else
	skip "Acceptance tests" "this branch carries none"
fi
drain 0
summary
