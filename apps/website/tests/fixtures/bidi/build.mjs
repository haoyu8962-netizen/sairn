#!/usr/bin/env node
// Builds the website once with the Arabic mixed-direction test page injected, into the directory given as the only
// argument (work package F, deliverable 6). Used by tests/built/bidi-ar.test.mjs; never by the site's own build.
// The page exists only in this build: the route is injected here, and only with WEBSITE_FIXTURES=1.
//
//   WEBSITE_FIXTURES=1 WEBSITE_RELEASE_DIR=<dir> node tests/fixtures/bidi/build.mjs <outDir> [<cacheDir>]

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const BIDI_ROUTE = "/ar/fixtures/bidi/";
const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

if (process.env.WEBSITE_FIXTURES !== "1") {
	process.stderr.write("bidi fixture: set WEBSITE_FIXTURES=1; the test page is built only with fixtures on\n");
	process.exit(2);
}
const [outDir, cacheDir] = process.argv.slice(2);
if (!outDir) {
	process.stderr.write("usage: WEBSITE_FIXTURES=1 node tests/fixtures/bidi/build.mjs <outDir> [<cacheDir>]\n");
	process.exit(2);
}

process.chdir(WEBSITE_ROOT);
process.env.ASTRO_TELEMETRY_DISABLED = "1";
const { build } = await import("astro");

const bidiFixture = {
	name: "website-bidi-fixture",
	hooks: {
		"astro:config:setup": ({ injectRoute }) => {
			injectRoute({ pattern: BIDI_ROUTE, entrypoint: new URL("./ar-mixed.astro", import.meta.url), prerender: true });
		},
	},
};

try {
	await build({
		root: WEBSITE_ROOT,
		outDir: resolve(outDir),
		...(cacheDir ? { cacheDir: resolve(cacheDir) } : {}),
		logLevel: "warn",
		integrations: [bidiFixture],
	});
} catch (error) {
	process.stderr.write(`bidi fixture: ${error.stack ?? error}\n`);
	process.exitCode = 1;
}
// A failed build can leave the Fonts API's local server open; end with the result instead of waiting.
process.exit(process.exitCode ?? 0);
