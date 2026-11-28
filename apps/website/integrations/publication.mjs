// Astro integrations of the page registry (apps/website/docs/publication-interface.md).
//
// publication(): runs, after the build, every module in apps/website/build-steps/ in file-name order. Those are the
// steps of other work packages that write files into dist/ (work package E's version marker). They run before the
// object manifest, which is written last, once that exists (work package B, step 2); nothing may change dist/ after it.
//
// publicationPlan(): only for scripts/publication-plan.mjs. Injects the route that serves the plan, so the plan is
// computed inside the Astro build, where providers can use content collections.

import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BUILD_STEPS_DIR = join(WEBSITE_ROOT, "build-steps");
export const PLAN_ROUTE = "/publication-plan.json";

/**
 * True while scripts/publication-plan.mjs builds: build steps do not run for a throwaway output. The same test as
 * planModeEnabled() in src/lib/publication/source.ts, which makes getPublication() default to the plan mode then.
 */
export function planModeEnabled(env = process.env) {
	return env.WEBSITE_PUBLICATION_MODE === "plan";
}

/** The `*.mjs` files of a build-steps directory, sorted by name. */
export function listBuildSteps(directory = BUILD_STEPS_DIR) {
	let entries;
	try {
		entries = readdirSync(directory, { withFileTypes: true });
	} catch (error) {
		if (error.code === "ENOENT") return [];
		throw error;
	}
	return entries
		.filter((entry) => entry.isFile() && entry.name.endsWith(".mjs") && !entry.name.endsWith(".test.mjs"))
		.map((entry) => entry.name)
		.sort()
		.map((name) => join(directory, name));
}

/**
 * Runs every build step in order: each module's default export is called with `{ distDir, websiteRoot, logger }`
 * and awaited. A step that throws fails the build.
 */
export async function runBuildSteps(distDir, { directory = BUILD_STEPS_DIR, logger } = {}) {
	const ran = [];
	for (const file of listBuildSteps(directory)) {
		const module = await import(pathToFileURL(file).href);
		if (typeof module.default !== "function") throw new Error(`build step ${file} has no default export function`);
		await module.default({ distDir, websiteRoot: WEBSITE_ROOT, logger });
		ran.push(file);
	}
	return ran;
}

/** `directory` and `env` are for tests; astro.config.mjs calls publication() without them. */
export function publication({ directory = BUILD_STEPS_DIR, env = process.env } = {}) {
	return {
		name: "website-publication",
		hooks: {
			"astro:build:done": async ({ dir, logger }) => {
				if (planModeEnabled(env)) return;
				const ran = await runBuildSteps(fileURLToPath(dir), { directory, logger });
				if (ran.length > 0) logger.info(`ran ${ran.length} build step(s)`);
			},
		},
	};
}

export function publicationPlan() {
	return {
		name: "website-publication-plan",
		hooks: {
			"astro:config:setup": ({ injectRoute }) => {
				injectRoute({
					pattern: PLAN_ROUTE,
					entrypoint: new URL("../src/lib/publication/plan-endpoint.ts", import.meta.url),
					prerender: true,
				});
			},
		},
	};
}
