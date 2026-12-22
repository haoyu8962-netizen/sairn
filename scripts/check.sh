#!/usr/bin/env bash
# scripts/check.sh: says whether the working tree is ready to hand over.
#
# Runs from a fresh clone on Ubuntu (cloud sessions, CI) and on macOS. It needs no service: unit
# tests answer network requests locally and the browser suites start their own servers in CI
# (ADR 0056), so nothing is started here. It is the check the cloud Stop hook
# (.claude/hooks/on-stop.sh) runs at every turn end and the always-running `Check` job runs on
# every pull request, so it stays under about five minutes on a 4-core machine: the full terminal
# Vitest run, the production builds, the browser suites and the website tests stay in the
# path-filtered CI workflows.
#
# The private chart library (ADR 0054) is not in a clone. Without it the steps that need it are
# skipped and listed at the end; CI installs it and sets CHECK_REQUIRE_CHART_LIBRARY=1, so there a
# missing library fails instead.
#
# Exit status: 0 when every step that ran passed, 1 otherwise.
#
# Environment:
#   CHECK_BASE                   commit the change is compared with (default: merge base with origin/main)
#   CHECK_REQUIRE_CHART_LIBRARY  1 to fail, instead of skipping, when the chart library is missing
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1
ROOT=$(pwd)

failed=()
skipped=()
started=$SECONDS

step() {
	local name=$1
	shift
	local begin=$SECONDS
	printf '\n==> %s\n' "$name"
	if "$@"; then
		printf '<== %s: passed (%ss)\n' "$name" $((SECONDS - begin))
	else
		printf '<== %s: FAILED (%ss)\n' "$name" $((SECONDS - begin))
		failed+=("$name")
	fi
}

skip() {
	printf '\n==> %s: skipped, %s\n' "$1" "$2"
	skipped+=("$1 ($2)")
}

summary() {
	printf '\n==== scripts/check.sh finished in %ss\n' $((SECONDS - started))
	for item in "${skipped[@]+"${skipped[@]}"}"; do printf 'SKIPPED %s\n' "$item"; done
	if [ ${#failed[@]} -gt 0 ]; then
		for item in "${failed[@]}"; do printf 'FAILED  %s\n' "$item"; done
		exit 1
	fi
	printf 'All steps that ran passed.\n'
	exit 0
}

# --- Toolchain -------------------------------------------------------------------------------

node_ok() {
	local version
	version=$(node --version 2>/dev/null) || {
		echo "node is not installed"
		return 1
	}
	node -e '
		const [major, minor] = process.versions.node.split(".").map(Number);
		process.exit(major > 22 || (major === 22 && minor >= 15) ? 0 : 1);
	' || {
		echo "Node $version is older than the required 22.15.0"
		return 1
	}
	command -v pnpm >/dev/null || {
		echo "pnpm is not installed (the repository pins pnpm 10.21.0 in package.json)"
		return 1
	}
	echo "node $version, pnpm $(pnpm --version)"
}

step "Toolchain" node_ok
[ ${#failed[@]} -eq 0 ] || summary

# A lockfile that no longer matches a package.json fails here, as it does in CI.
step "Install dependencies (frozen lockfile)" pnpm install --frozen-lockfile --prefer-offline --reporter=silent
[ ${#failed[@]} -eq 0 ] || summary

# --- Chart library ---------------------------------------------------------------------------

CHART=0
if node scripts/fetch-chart-library.mjs --check >/dev/null 2>&1; then
	CHART=1
	echo "Chart library: installed and matches its manifest"
elif [ "${CHECK_REQUIRE_CHART_LIBRARY:-0}" = "1" ]; then
	step "Chart library" node scripts/fetch-chart-library.mjs --check
else
	echo "Chart library: not installed; the steps that need it are skipped (CI runs them)"
fi

# --- Static checks ---------------------------------------------------------------------------

step "Biome (whole repository)" pnpm check

step "Type check: @sairn/hl-core" pnpm --filter @sairn/hl-core typecheck
step "Type check: @sairn/agent" pnpm --filter @sairn/agent typecheck
step "Type check: @sairn/remote-mcp" pnpm --filter @sairn/remote-mcp typecheck
step "Type check: @sairn/hl-react" pnpm --filter @sairn/hl-react typecheck
step "Type check: @sairn/ui" pnpm --filter @sairn/ui typecheck
if [ "$CHART" = 1 ]; then
	step "Type check: @sairn/terminal" env NODE_OPTIONS=--max-old-space-size=4096 pnpm --filter @sairn/terminal typecheck
else
	skip "Type check: @sairn/terminal" "needs the chart library's type declarations"
fi

catalogs_current() {
	local before after
	before=$(git diff -- 'apps/terminal/src/locales' | git hash-object --stdin)
	pnpm i18n:extract >/dev/null || return 1
	after=$(git diff -- 'apps/terminal/src/locales' | git hash-object --stdin)
	if [ "$before" != "$after" ]; then
		echo "pnpm i18n:extract changed the translation catalogs: they were out of date."
		echo "The extracted catalogs are now in the working tree; review and commit them:"
		git diff --stat -- 'apps/terminal/src/locales'
		return 1
	fi
}
step "Translation catalogs are current" catalogs_current

# --- Script, release and record checks -------------------------------------------------------

step "Build and release validators (node --test)" node --test \
	scripts/check-client-bundle-budget.test.mjs \
	scripts/ci-workflows.test.mjs \
	scripts/fetch-chart-library.test.mjs \
	scripts/inject-shell-preloads.test.mjs \
	scripts/collect-inline-script-hashes.test.mjs \
	scripts/serve-spa-static.test.mjs \
	deploy/resolve-client-asset.test.mjs
step "CloudFront and remote MCP release tooling" pnpm test:cloudfront
step "Brand source consistency" pnpm brand:check

memory_check() {
	# Records cite commits; a shallow clone lacks them (docs/work-memory/README.md).
	if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
		echo "Shallow clone: fetching the full history so cited commits can be verified"
		git fetch --quiet --unshallow origin || {
			echo "Cannot fetch the history (git fetch --unshallow origin failed)."
			return 1
		}
	fi
	pnpm memory:check && pnpm memory:test
}
step "Work-memory records" memory_check

# --- Package tests ---------------------------------------------------------------------------

step "Tests: @sairn/hl-core" pnpm --filter @sairn/hl-core test
step "Tests: @sairn/agent" pnpm --filter @sairn/agent test
step "Tests: @sairn/remote-mcp" pnpm --filter @sairn/remote-mcp test

# --- Terminal Vitest: what the change touches, plus every contract test ----------------------

TERMINAL=apps/terminal
CHART_TESTS=(
	"src/lib/tests/build-meta.test.ts"
	"src/lib/tests/chart-build-assets.test.ts"
	"src/lib/tests/chart-library-loader-handshake-contract.test.ts"
	"src/lib/tests/chart-library-loader-handshake.test.ts"
)
vitest_excludes=()
if [ "$CHART" != 1 ]; then
	for file in "${CHART_TESTS[@]}"; do vitest_excludes+=(--exclude "**/$file"); done
	skip "Chart library Vitest files" "${#CHART_TESTS[@]} files read the chart library at run time"
fi

base=${CHECK_BASE:-}
if [ -z "$base" ] && git rev-parse --verify --quiet origin/main >/dev/null; then
	base=$(git merge-base HEAD origin/main)
fi

changed_files() {
	{
		[ -n "$base" ] && git diff --name-only "$base" HEAD
		git diff --name-only HEAD
		git ls-files --others --exclude-standard
	} | sort -u | while read -r file; do
		case $file in
		apps/terminal/* | packages/hl-react/* | packages/ui/* | packages/hl-core/*) [ -f "$file" ] && echo "$ROOT/$file" ;;
		esac
	done
}

related_tests() {
	local files=()
	while read -r file; do files+=("$file"); done < <(changed_files)
	if [ ${#files[@]} -eq 0 ]; then
		echo "No terminal or shared-package file changed against ${base:-HEAD}"
		return 0
	fi
	echo "${#files[@]} changed terminal or shared-package files against ${base:-HEAD}"
	(cd "$TERMINAL" && pnpm exec vitest related --run --passWithNoTests --maxWorkers=4 \
		"${vitest_excludes[@]+"${vitest_excludes[@]}"}" "${files[@]}")
}
if [ -z "$base" ]; then
	skip "Terminal Vitest: tests related to the change" "no origin/main to compare with; set CHECK_BASE"
else
	step "Terminal Vitest: tests related to the change" related_tests
fi

# Contract tests read source text across the app, so `related` cannot see what they depend on.
step "Terminal Vitest: every contract test" \
	bash -c 'cd "$1" && shift && pnpm exec vitest run --maxWorkers=4 "$@" contract' _ "$TERMINAL" \
	"${vitest_excludes[@]+"${vitest_excludes[@]}"}"

# --- Acceptance tests of the task at hand ----------------------------------------------------

# A task branch may carry acceptance tests (apps/terminal/tests/acceptance/*.acceptance.ts(x),
# outside the default Vitest include). They fail until the task is done.
if compgen -G "$TERMINAL/tests/acceptance/*.acceptance.ts*" >/dev/null; then
	step "Acceptance tests (apps/terminal/tests/acceptance)" \
		bash -c 'cd "$1" && pnpm exec vitest run -c vitest.acceptance.config.ts --maxWorkers=4' _ "$TERMINAL"
fi

summary
