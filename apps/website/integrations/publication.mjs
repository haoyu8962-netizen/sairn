// Astro integrations of the page registry (apps/website/docs/publication-interface.md).
//
// publication(): injects the route that serves the registry's manifest data inside the build (and, with the fixture
// switch on, the route that renders the fixture pages). After the build it reads and deletes that data file, runs
// every module in apps/website/build-steps/ in file-name order (the steps of other work packages that write files
// into dist/, such as work package E's version marker), computes .release/published.json and, last, the object
// manifest .release/objects.json (nothing may change dist/ after it), and replaces them together with the fixture
// inventory (finishBuild()). The plan build does none of this.
//
// publicationPlan(): only for scripts/publication-plan.mjs. Injects the route that serves the plan, so the plan is
// computed inside the Astro build, where providers can use content collections.

import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
	assertOutsideDist,
	assertReleaseTarget,
	buildTime,
	currentCommit,
	objectManifest,
	publishedManifest,
	releaseDirectory,
	replaceReleaseFiles,
} from "./release-files.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BUILD_STEPS_DIR = join(WEBSITE_ROOT, "build-steps");
export const PLAN_ROUTE = "/publication-plan.json";
/** Served inside the build only; the build-done hook deletes it from dist/. */
export const MANIFEST_ROUTE = "/publication-manifest.json";
/** Rest route of the fixture pages, injected only while the fixture switch is on. */
export const FIXTURE_ROUTE = "/[...fixture]";
/** What a fixture build writes next to the two release manifests: `{ pages: [{ key, locale, path, provider }] }`. */
export const FIXTURE_INVENTORY_FILE = "fixture-pages.json";
/** Every file of the release directory the build replaces: the two release manifests and the fixture inventory. */
export const BUILD_RELEASE_FILES = ["published.json", "objects.json", FIXTURE_INVENTORY_FILE];

/**
 * The routes outside the registry whose pages the build writes without listing them in `pages`: the existing noindex
 * pages of src/lib/publication/providers/existing.ts (404, /blog/) and the route of the blog's posts below /blog/,
 * by Astro's route pattern, with the existing page each belongs to. Their HTML files go into published.json's
 * `staticPages` as Astro reports it generated them (`astro:build:done`'s `assets`), so the built-site tests read the
 * blog's posts from what the content collection actually gave, never from the files' front matter (review of the
 * integration branch, 2026-11-30, B important 2: `slug: "nested-review" # stable address` and the first real post).
 */
export const STATIC_ROUTES = new Map([
	["/404", "404"],
	["/blog", "blog"],
	["/blog/[...slug]", "blog"],
]);

/**
 * `[{ key, route, file }]` of the HTML files the static routes generated, sorted by file: from `assets`, Astro's map
 * of each route pattern to the URLs of the files it wrote. `file` is relative to dist/ (POSIX). Any other route's
 * files are not static pages, whatever their path.
 */
export function staticPagesOf(assets, distDir) {
	const pages = [];
	for (const [route, urls] of assets ?? []) {
		if (!STATIC_ROUTES.has(route)) continue;
		for (const url of urls) {
			const file = relative(distDir, fileURLToPath(url)).split(sep).join("/");
			if (file.startsWith("..") || !file.endsWith(".html")) continue;
			pages.push({ key: STATIC_ROUTES.get(route), route, file });
		}
	}
	return pages.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/**
 * True while scripts/publication-plan.mjs builds: build steps do not run for a throwaway output. The same test as
 * planModeEnabled() in src/lib/publication/source.ts, which makes getPublication() default to the plan mode then.
 */
export function planModeEnabled(env = process.env) {
	return env.WEBSITE_PUBLICATION_MODE === "plan";
}

/** `true` only when WEBSITE_FIXTURES is exactly `1`; the same test as fixturesEnabled() in src/lib/publication/source.ts. */
export function fixturesEnabled(env = process.env) {
	return env.WEBSITE_FIXTURES === "1";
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

/**
 * Reads and deletes the manifest data the build served, runs the build steps, then replaces published.json,
 * objects.json and (a fixture build) fixture-pages.json together. Exported for tests; the build calls it through
 * publication(), with `assets` from Astro (staticPagesOf()).
 *
 * All or nothing (review of the integration branch, 2026-11-30, B important 4): every target is checked first (a
 * link, a directory or anything else that is not a plain file fails, and so does a path inside dist/), the fixture
 * inventory of an ordinary build must be empty, and every manifest is computed in full, before any file of the
 * release directory changes. Then each is written to a new temporary file in the release directory, the targets are
 * checked once more, and the temporary files are renamed onto them, objects.json last; a failure before the renames
 * removes the temporary files and leaves the previous build's manifests as they were.
 */
export async function finishBuild(
	distDir,
	{ directory = BUILD_STEPS_DIR, env = process.env, logger, siteUrl, now = new Date(), assets } = {},
) {
	const releaseDir = releaseDirectory(WEBSITE_ROOT, env);
	assertOutsideDist(releaseDir, distDir);
	// Before anything is read, written or removed: every file the build replaces, the fixture inventory included.
	for (const name of BUILD_RELEASE_FILES) assertReleaseTarget(join(releaseDir, name), distDir);
	const dataFile = join(distDir, MANIFEST_ROUTE.slice(1));
	if (!existsSync(dataFile)) throw new Error(`publication: the build did not serve ${MANIFEST_ROUTE}`);
	const data = JSON.parse(readFileSync(dataFile, "utf8"));
	rmSync(dataFile);
	if (data.mode !== "build") throw new Error(`publication: the build resolved the registry in ${data.mode} mode`);
	// A fixture build also writes every fixture provider's pages (manifest.ts `fixtures`), for the tests that hold an
	// ordinary build's manifests to them by the providers' flag, not by the word "fixture" in a key or a path.
	const fixturePages = data.fixtures ?? [];
	const fixtureBuild = fixturesEnabled(env);
	if (!Array.isArray(fixturePages)) throw new Error("publication: the manifest data's fixtures is not a list");
	if (!fixtureBuild && fixturePages.length > 0) {
		throw new Error(`publication: ${fixturePages.length} fixture page(s) in a build without the fixture switch`);
	}
	const ran = await runBuildSteps(distDir, { directory, logger });
	if (ran.length > 0) logger?.info(`ran ${ran.length} build step(s)`);
	const published = publishedManifest(
		{ ...data, staticPages: staticPagesOf(assets, distDir) },
		{ distDir, siteUrl, commit: currentCommit(WEBSITE_ROOT), builtAt: buildTime(now) },
	);
	// Last: every file is on disk now, the sitemaps and the build steps' files included.
	const objects = objectManifest(distDir);
	replaceReleaseFiles(
		releaseDir,
		[
			{ name: "published.json", value: published },
			...(fixtureBuild ? [{ name: FIXTURE_INVENTORY_FILE, value: { pages: fixturePages } }] : []),
			{ name: "objects.json", value: objects },
		],
		{ distDir, checked: BUILD_RELEASE_FILES, remove: fixtureBuild ? [] : [FIXTURE_INVENTORY_FILE] },
	);
	logger?.info(`${published.pages.length} indexable page(s) in published.json, ${objects.objects.length} file(s) in objects.json`);
	return { published, objects };
}

/** `directory` and `env` are for tests; astro.config.mjs calls publication() without them. */
export function publication({ directory = BUILD_STEPS_DIR, env = process.env } = {}) {
	let siteUrl;
	return {
		name: "website-publication",
		hooks: {
			"astro:config:setup": ({ injectRoute }) => {
				if (!planModeEnabled(env)) {
					injectRoute({
						pattern: MANIFEST_ROUTE,
						entrypoint: new URL("../src/lib/publication/manifest-endpoint.ts", import.meta.url),
						prerender: true,
					});
				}
				if (fixturesEnabled(env)) {
					injectRoute({
						pattern: FIXTURE_ROUTE,
						entrypoint: new URL("../src/lib/publication/fixture-page.astro", import.meta.url),
						prerender: true,
					});
				}
			},
			"astro:config:done": ({ config }) => {
				siteUrl = config.site;
			},
			"astro:build:done": async ({ dir, logger, assets }) => {
				if (planModeEnabled(env)) return;
				if (!siteUrl) throw new Error("publication: astro.config.mjs sets no site");
				await finishBuild(fileURLToPath(dir), { directory, env, logger, siteUrl, assets });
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
