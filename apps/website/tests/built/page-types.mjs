// The page type of every built HTML file, from the registry's own records (work package F, 2026-11-29: the built-page
// rules take the page type from the published manifest, shared contract §7, not from markers on the page). Markers
// such as D's `data-market-page` only find blocks inside a page.
//
// Sources, in this order:
//   1. .release/published.json (or $WEBSITE_RELEASE_DIR/published.json): `pages` (generated and indexable, with
//      their `type`, `key`, `locale` and `file`) and `notices` (migration notice pages);
//   2. the existing pages' table of the registry (src/lib/publication/providers/existing.ts): the pages that are
//      generated but not indexable (404, /blog/ and every route below it) are not in `pages`, and before work
//      package B step 2 the build writes no manifest at all, so the English home and the legal pages come from here.
// A built page that neither lists is reported: its type is never guessed from its path or its markup.

import { dirname, join, resolve } from "node:path";
import { readReleaseFiles } from "../../integrations/release-files.mjs";

/** The release manifest's path: $WEBSITE_RELEASE_DIR/published.json, else <websiteRoot>/.release/published.json. */
export function publishedPath(websiteRoot, env = process.env) {
	return join(env.WEBSITE_RELEASE_DIR ? resolve(env.WEBSITE_RELEASE_DIR) : join(websiteRoot, ".release"), "published.json");
}

/**
 * The parsed published.json, or null when the build wrote no release files. Read with the other two release files
 * (readReleaseFiles(), integrations/release-files.mjs): when the release directory mixes two builds' generations it
 * throws, so no check goes on with any of them (shared contract §7, 2026-11-30).
 */
export function readPublished(websiteRoot, env = process.env) {
	return readReleaseFiles(dirname(publishedPath(websiteRoot, env)))?.published ?? null;
}

/** The dist file of a site path: `/` → index.html, `/terms/` → terms/index.html, `/404.html` → 404.html. */
export function fileOfPath(path) {
	if (path.endsWith(".html")) return path.replace(/^\//, "");
	return `${path.replace(/^\//, "")}index.html`;
}

/**
 * Every HTML file of `htmlFiles` with { key, type, locale, from }, and the problems: a page no source lists, or a
 * manifest entry whose file is not built. `existingPages` is the registry's EXISTING_PAGES.
 */
export function pageTypes({ published, htmlFiles, existingPages }) {
	const types = new Map();
	const problems = [];
	const built = new Set(htmlFiles);
	for (const page of published?.pages ?? []) {
		if (!built.has(page.file)) problems.push(`published.json lists ${page.file} (${page.key}, ${page.locale}), which is not in dist/`);
		types.set(page.file, { key: page.key, type: page.type, locale: page.locale, from: "published.json" });
	}
	for (const notice of published?.notices ?? []) {
		if (!built.has(notice.file)) problems.push(`published.json lists the notice ${notice.file}, which is not in dist/`);
		types.set(notice.file, { key: notice.key, type: "notice", locale: notice.locale, from: "published.json notices" });
	}
	for (const page of existingPages) {
		const file = fileOfPath(page.path);
		if (!types.has(file)) types.set(file, { key: page.key, type: "existing", locale: "en", from: "registry" });
		if (page.subtree) {
			const directory = file.replace(/index\.html$/, "");
			for (const candidate of htmlFiles) {
				if (candidate.startsWith(directory) && !types.has(candidate)) types.set(candidate, { key: page.key, type: "existing", locale: "en", from: "registry subtree" });
			}
		}
	}
	for (const file of htmlFiles) {
		if (!types.has(file)) problems.push(`${file}: neither published.json nor the registry's existing pages list it, so its page type is unknown`);
	}
	return { types, problems };
}

/** The legal pages render legal/*.md with their own terminal links and risk wording (plan R6): the existing exception. */
export const LEGAL_KEYS = new Set(["terms", "privacy", "risk", "support"]);

/**
 * Pages whose R6 group is page-level (work package F deliverable 4: the market directory and the market pages, with
 * work package D's category and deployer listings): a `market` page, or one of these derived pages.
 */
export const PAGE_LEVEL_DERIVED = /^markets(?:\/category\/[a-z0-9-]+|\/deployers\/[a-z0-9-]+)?$/;

/** How R6 checks a page of this type: the legal exception, the page-level group, the English home's section rule. */
export function riskMode(entry) {
	return {
		legal: entry.type === "existing" && LEGAL_KEYS.has(entry.key),
		marketPage: entry.type === "market" || (entry.type === "derived" && PAGE_LEVEL_DERIVED.test(entry.key)),
		sectionGroups: entry.type === "existing" && entry.key === "home",
	};
}
