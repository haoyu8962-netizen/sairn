// The two release manifests the build writes next to dist/ (shared contract §7), never into it:
//
//   .release/published.json  the generated, indexable pages with URL, file and SHA-256, the excluded pages with their
//                            reason codes and the migration notices; for the release script, the post-release check
//                            and the research repository's coverage script.
//   .release/objects.json    every file of dist/: path, bytes, MD5 and cache group. Written last; dist/ does not
//                            change after it.
//
// WEBSITE_RELEASE_DIR moves both (tests build into temporary directories); unset, they go to apps/website/.release/.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** The cache groups of the object manifest: content-hashed assets, HTML pages, every other fixed-name file. */
export const CACHE_GROUPS = ["hashed", "html", "static"];

/** Where the manifests go: WEBSITE_RELEASE_DIR when set, else `<websiteRoot>/.release`. */
export function releaseDirectory(websiteRoot, env = process.env) {
	return env.WEBSITE_RELEASE_DIR ? resolve(env.WEBSITE_RELEASE_DIR) : join(websiteRoot, ".release");
}

/** `path` with symbolic links resolved in the part that exists; the part that does not exist yet is kept as written. */
function physicalPath(path) {
	let existing = resolve(path);
	const missing = [];
	while (!existsSync(existing) && dirname(existing) !== existing) {
		missing.unshift(basename(existing));
		existing = dirname(existing);
	}
	return join(realpathSync(existing), ...missing);
}

/**
 * Throws when the release directory is dist/ or lies inside it: the manifests would become files of dist/ themselves,
 * published.json listed as an object to upload and objects.json, written after the scan, left out of its own list.
 * Compared after resolving symbolic links, so a release directory reached through a link into dist/ fails too.
 */
export function assertOutsideDist(releaseDir, distDir) {
	const inside = relative(physicalPath(distDir), physicalPath(releaseDir));
	const outside = inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside);
	if (!outside) {
		throw new Error(`publication: the release directory ${releaseDir} lies inside dist/ (${distDir}); set WEBSITE_RELEASE_DIR outside it`);
	}
}

/** Every file under `directory`, as sorted POSIX paths relative to it. */
export function listFiles(directory) {
	const walk = (current) =>
		readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
			const path = join(current, entry.name);
			if (entry.isDirectory()) return walk(path);
			if (!entry.isFile()) throw new Error(`object manifest: ${path} is neither a file nor a directory`);
			return [relative(directory, path).split(sep).join("/")];
		});
	return walk(directory).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** `hashed` for `_astro/` (Astro names every file there by its content hash), `html` for pages, else `static`. */
export function cacheGroup(path) {
	if (path.startsWith("_astro/")) return "hashed";
	if (path.endsWith(".html")) return "html";
	return "static";
}

/** `{ objects: [{ path, bytes, md5, cacheGroup }] }` for every file of dist/, sorted by path. */
export function objectManifest(distDir) {
	return {
		objects: listFiles(distDir).map((path) => {
			const bytes = readFileSync(join(distDir, path));
			return { path, bytes: bytes.length, md5: createHash("md5").update(bytes).digest("hex"), cacheGroup: cacheGroup(path) };
		}),
	};
}

function sha256(distDir, file, what) {
	const path = join(distDir, file);
	if (!existsSync(path)) throw new Error(`published manifest: ${what} ${file} is not in dist/`);
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * published.json from the registry data the build served (src/lib/publication/manifest.ts): adds the absolute URL
 * and the SHA-256 of each page's file. Throws when a listed page or notice has no file in dist/.
 */
export function publishedManifest(data, { distDir, siteUrl, commit, builtAt }) {
	const origin = new URL(siteUrl).origin;
	return {
		builtAt,
		commit,
		pages: data.pages.map((page) => ({
			key: page.key,
			type: page.type,
			locale: page.locale,
			url: `${origin}${page.path}`,
			file: page.file,
			sha256: sha256(distDir, page.file, `page ${page.key} ${page.locale}`),
			publishedAt: page.publishedAt,
			modifiedAt: page.modifiedAt,
			revision: page.revision,
			translatedFrom: page.translatedFrom,
			stale: page.stale,
			answers: page.answers,
			alternates: page.alternates,
		})),
		excluded: data.excluded,
		notices: data.notices.map((notice) => {
			sha256(distDir, notice.file, `notice ${notice.key} ${notice.locale}`);
			return { key: notice.key, locale: notice.locale, url: `${origin}${notice.path}`, file: notice.file, target: notice.target };
		}),
	};
}

export function writeJson(file, value) {
	mkdirSync(resolve(file, ".."), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, "\t")}\n`);
}

/** `git rev-parse HEAD` of the website's repository, or null outside git. */
export function currentCommit(cwd) {
	try {
		return execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return null;
	}
}

/** `2026-12-03T06:03:40Z`: the build time to the second, as the ledger writes times. */
export function buildTime(date = new Date()) {
	return `${date.toISOString().slice(0, 19)}Z`;
}
