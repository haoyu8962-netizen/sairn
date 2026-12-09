// Runs one `astro build` of the website for the learn build tests, from the website root, with the caller's
// environment (WEBSITE_FIXTURES, WEBSITE_FIXTURE_CONTENT):
//
//   node tests/built/learn-build.mjs <outDir> <cacheDir> [--plan <file>]
//
// Each run has its own output and content cache, so the ordinary build's dist/ and cache are never touched. With
// --plan it builds the way scripts/publication-plan.mjs does (plan mode, the plan route injected) and writes the plan
// to <file>. Exit code 0 when the build succeeds, 1 when it fails (the error is on standard error).

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [outDir, cacheDir, flag, planFile] = process.argv.slice(2);
if (!outDir || !cacheDir || (flag !== undefined && (flag !== "--plan" || !planFile))) {
	console.error("usage: node tests/built/learn-build.mjs <outDir> <cacheDir> [--plan <file>]");
	process.exit(2);
}
process.env.ASTRO_TELEMETRY_DISABLED = "1";
if (planFile) process.env.WEBSITE_PUBLICATION_MODE = "plan";
const { build } = await import("astro");
try {
	if (planFile) {
		const { PLAN_ROUTE, publicationPlan } = await import("../../integrations/publication.mjs");
		await build({ root: process.cwd(), outDir, cacheDir, logLevel: "warn", integrations: [publicationPlan()] });
		writeFileSync(planFile, readFileSync(join(outDir, PLAN_ROUTE.slice(1)), "utf8"));
	} else {
		await build({ root: process.cwd(), outDir, cacheDir, logLevel: "warn" });
	}
} catch (error) {
	console.error(error?.stack ?? String(error));
	process.exitCode = 1;
}
process.exit(process.exitCode ?? 0);
