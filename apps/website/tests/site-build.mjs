#!/usr/bin/env node
// Builds the website into another directory, for the tests that need a fixture build next to the normal dist/:
//
//   node tests/site-build.mjs <outDir> <cacheDir>
//
// The switches come from the environment (WEBSITE_FIXTURES, WEBSITE_RELEASE_DIR, WEBSITE_FIXTURE_SITEMAP_FAULT,
// WEBSITE_FIXTURE_SCALE, WEBSITE_FIXTURE_CASE, WEBSITE_FIXTURE_PROVIDERS). <outDir> must lie inside apps/website/ (Astro otherwise stages its server bundle in the
// shared ./.astro/), and its own <cacheDir> keeps parallel test builds from sharing node_modules/.astro. Telemetry is
// off. Exit code 0 when the build succeeds, 1 when it fails.

import { resolve } from "node:path";

const [outDir, cacheDir] = process.argv.slice(2);
if (!outDir || !cacheDir) {
	console.error("usage: node tests/site-build.mjs <outDir> <cacheDir>");
	process.exit(2);
}
const WEBSITE_ROOT = resolve(import.meta.dirname, "..");
process.chdir(WEBSITE_ROOT);
process.env.ASTRO_TELEMETRY_DISABLED = "1";
const { build } = await import("astro");
try {
	await build({ root: WEBSITE_ROOT, outDir: resolve(outDir), cacheDir: resolve(cacheDir), logLevel: "warn" });
} catch (error) {
	console.error(`site-build: ${error.stack ?? error}`);
	process.exitCode = 1;
}
// A failed build can leave the Fonts API's local server open; end the process with the result.
process.exit(process.exitCode ?? 0);
