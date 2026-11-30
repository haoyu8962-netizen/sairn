#!/usr/bin/env node
// Writes the publication plan (shared contract §7) without touching dist/:
//
//   node apps/website/scripts/publication-plan.mjs [--out <file>] [--fixtures]
//   pnpm --filter @sairn/website publication:plan [--out <file>] [--fixtures]
//
// (pnpm 10 passes a `--` through to the script, where it ends the options; write the options without it.)
//
// Runs `astro build` into a temporary directory with the plan route injected, reads the plan the registry computed
// in plan mode, adds the commit (`git rev-parse HEAD` of the website's repository, or null outside git) and writes it
// to --out (default apps/website/.release/plan.json). The temporary build is deleted. Each run has a directory of its
// own under the Git-ignored apps/website/.release/, with its output and its own Astro cache in it: Astro stages the
// prerender bundle under the output directory only when that lies inside the website (else in the shared
// ./.astro/.prerender/), and the content cache defaults to the shared node_modules/.astro, so two plans run at once
// (an ordinary and a --fixtures one) used to delete each other's chunks (review of the integration branch,
// 2026-11-29). --fixtures turns the fixture
// providers on (WEBSITE_FIXTURES=1). WEBSITE_PREFLIGHT=1 in the environment accepts provisional ledger records.
// Astro's telemetry is off for this build (ASTRO_TELEMETRY_DISABLED=1).
// The run's own directory is removed when the run ends, and also when it is interrupted (SIGINT, SIGTERM, SIGHUP:
// exit code 128 + the signal's number), so interrupted runs do not pile up under .release/. It refuses to run when
// apps/website/.release is dist/ or lies inside it by another name (a symbolic link to dist/, say): the run's
// directory would land in dist/ (review of the integration branch, 2026-11-30, B minor 2).
// Exit code 0 on success, 1 when the build or the registry fails or .release lies in dist/, 2 on a usage error.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

let args;
try {
	args = parseArgs({
		options: { out: { type: "string" }, fixtures: { type: "boolean", default: false } },
		allowPositionals: false,
	}).values;
} catch (error) {
	console.error(`publication-plan: ${error.message}`);
	process.exit(2);
}

const outFile = resolve(process.cwd(), args.out ?? join(WEBSITE_ROOT, ".release/plan.json"));
// Astro keeps its prerender bundle under the working directory's .astro/ and resolves the bundle's packages from
// there, so the build runs from the website package whatever directory the command was started in.
process.chdir(WEBSITE_ROOT);
process.env.WEBSITE_PUBLICATION_MODE = "plan";
if (args.fixtures) process.env.WEBSITE_FIXTURES = "1";
// Astro 7.4.2 records a telemetry event for every build() unless this is set (@astrojs/telemetry reads it from
// process.env when it sends); the plan build sends nothing anywhere.
process.env.ASTRO_TELEMETRY_DISABLED = "1";

const { build } = await import("astro");
const { PLAN_ROUTE, publicationPlan } = await import("../integrations/publication.mjs");
const { liesInside } = await import("../integrations/release-files.mjs");

const RELEASE_ROOT = join(WEBSITE_ROOT, ".release");
if (liesInside(RELEASE_ROOT, join(WEBSITE_ROOT, "dist"))) {
	console.error(`publication-plan: ${RELEASE_ROOT} is dist/ or lies inside it; the plan's build directory would land in dist/. Make .release a directory of its own.`);
	process.exit(1);
}
mkdirSync(RELEASE_ROOT, { recursive: true });
const workDir = mkdtempSync(join(RELEASE_ROOT, "plan-build-"));
const outDir = join(workDir, "dist");
const cacheDir = join(workDir, "cache");
console.log(`publication-plan: building in ${workDir}`);
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
for (const [signal, number] of Object.entries(SIGNALS)) {
	process.once(signal, () => {
		rmSync(workDir, { recursive: true, force: true });
		console.error(`publication-plan: ${signal}, removed ${workDir}`);
		process.exit(128 + number);
	});
}
try {
	await build({ root: WEBSITE_ROOT, outDir, cacheDir, logLevel: "warn", integrations: [publicationPlan()] });
	const plan = JSON.parse(readFileSync(join(outDir, PLAN_ROUTE.slice(1)), "utf8"));
	plan.commit = currentCommit();
	mkdirSync(dirname(outFile), { recursive: true });
	writeFileSync(outFile, `${JSON.stringify(plan, null, "\t")}\n`);
	console.log(`publication-plan: ${plan.pages.length} page entries → ${outFile}`);
} catch (error) {
	console.error(`publication-plan: ${error.stack ?? error}`);
	process.exitCode = 1;
} finally {
	rmSync(workDir, { recursive: true, force: true });
}
// A failed build can leave the Fonts API's local server open; end the process with the result instead of waiting.
process.exit(process.exitCode ?? 0);

function currentCommit() {
	try {
		return execFileSync("git", ["rev-parse", "HEAD"], { cwd: WEBSITE_ROOT, encoding: "utf8" }).trim();
	} catch {
		return null;
	}
}
