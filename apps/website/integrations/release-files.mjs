// The release files the build writes next to dist/ (shared contract §7), never into it:
//
//   .release/published.json      the generated, indexable pages with URL, file and SHA-256, the excluded pages with
//                                their reason codes and the migration notices; for the release script, the
//                                post-release check and the research repository's coverage script.
//   .release/fixture-pages.json  the pages of every fixture provider (empty in an ordinary build).
//   .release/objects.json        every file of dist/: path, bytes, MD5 and cache group. Computed last; dist/ does not
//                                change after it.
//
// All three carry the same `generation`, a random identifier of the build that wrote them (newGeneration()). They are
// renamed into place one by one, so a build killed between two renames leaves files of two generations; every reader
// goes through readReleaseFiles(), which refuses such a directory (review of the integration branch, 2026-11-30, third
// rework, B blocker). WEBSITE_RELEASE_DIR moves them (tests build into temporary directories); unset, they go to
// apps/website/.release/.

import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/** The cache groups of the object manifest: content-hashed assets, HTML pages, every other fixed-name file. */
export const CACHE_GROUPS = ["hashed", "html", "static"];

/** Where the manifests go: WEBSITE_RELEASE_DIR when set, else `<websiteRoot>/.release`. */
export function releaseDirectory(websiteRoot, env = process.env) {
	return env.WEBSITE_RELEASE_DIR ? resolve(env.WEBSITE_RELEASE_DIR) : join(websiteRoot, ".release");
}

/** `dev:ino` of an existing path, symbolic links followed: what makes two names one directory. */
function identity(path) {
	const stat = statSync(path);
	return `${stat.dev}:${stat.ino}`;
}

/**
 * Throws when the release directory is dist/ or lies inside it: the manifests would become files of dist/ themselves,
 * published.json listed as an object to upload and objects.json, written after the scan, left out of its own list.
 */
export function assertOutsideDist(releaseDir, distDir) {
	if (insideDist(releaseDir, distDir)) {
		throw new Error(`publication: the release directory ${releaseDir} lies inside dist/ (${distDir}); set WEBSITE_RELEASE_DIR outside it`);
	}
}

/**
 * True when `path` is dist/ or lies inside it (review of 2026-11-29, third round, blocker): decided by device and
 * inode, never by comparing names, so every other name of dist/ counts as dist/: a symbolic link to it or to one of
 * its parents, and on a case-insensitive file system (APFS, NTFS by default) a spelling in other case, such as
 * `…/DIST` for `…/dist`. The nearest part of `path` that exists is resolved to its physical location; it and each of
 * its parents up to the root are compared with dist/. A part that does not exist yet cannot be dist/, which does.
 * dist/ must exist: the build has written it before the hook runs.
 */
function insideDist(path, distDir) {
	let dist;
	try {
		dist = identity(distDir);
	} catch (error) {
		if (error.code === "ENOENT") throw new Error(`publication: dist/ (${distDir}) does not exist`);
		throw error;
	}
	let existing = resolve(path);
	while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
	for (let current = realpathSync(existing); ; current = dirname(current)) {
		if (identity(current) === dist) return true;
		if (dirname(current) === current) return false;
	}
}

/**
 * True when `path` is `directory` or lies inside it, by device and inode as insideDist() decides it; false when
 * `directory` does not exist (nothing can lie inside it then). For scripts/publication-plan.mjs, which refuses to
 * run when apps/website/.release is dist/ by another name (review of the integration branch, 2026-11-30, B minor 2).
 */
export function liesInside(path, directory) {
	if (!existsSync(directory)) return false;
	return insideDist(path, directory);
}

/** The two manifests of the release directory, in the order the build writes them. */
export const RELEASE_FILES = ["published.json", "objects.json"];

/** The fixture inventory every build writes beside the two manifests: `{ generation, pages: [{ key, locale, path, provider }] }`. */
export const FIXTURE_PAGES_FILE = "fixture-pages.json";

/** The three files of one build, all with the same `generation`, in the order the build renames them into place. */
export const GENERATION_FILES = ["published.json", FIXTURE_PAGES_FILE, "objects.json"];

/** A new build's generation: 128 random bits as 32 lowercase hexadecimal digits. */
export function newGeneration() {
	return randomBytes(16).toString("hex");
}

/** The names of the temporary files replaceReleaseFiles() writes: `.<name>.<pid>-<12 hex digits>.tmp`. */
const TEMPORARY = /^\.(?:published|objects|fixture-pages)\.json\.\d+-[0-9a-f]{12}\.tmp$/;

/**
 * Removes the temporary files an earlier build left in the release directory when it was killed between writing them
 * and renaming the last one (shared contract §7: the next build starts by clearing them). Only names of the form
 * replaceReleaseFiles() writes, and only plain files or links (a link itself is removed, never followed); returns the
 * names removed. A missing directory has none.
 */
export function removeStaleTemporaries(releaseDir) {
	let entries;
	try {
		entries = readdirSync(releaseDir, { withFileTypes: true });
	} catch (error) {
		if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
		throw error;
	}
	const removed = [];
	for (const entry of entries) {
		if (!TEMPORARY.test(entry.name) || !(entry.isFile() || entry.isSymbolicLink())) continue;
		rmSync(join(releaseDir, entry.name), { force: true });
		removed.push(entry.name);
	}
	return removed.sort();
}

/** The error readReleaseFiles() throws for a release directory that is not one build's (`code` RELEASE_MIXED_GENERATION). */
function mixed(releaseDir, detail) {
	const error = new Error(
		`release files: ${releaseDir} does not hold one build's files (${detail}); a build was interrupted between its renames. Nothing may use these files: run the build again`,
	);
	error.code = "RELEASE_MIXED_GENERATION";
	return error;
}

/**
 * The three release files of one build, `{ generation, published, objects, fixtures }`, or null when the release
 * directory holds none of them (no build has written it). Throws (code RELEASE_MIXED_GENERATION) when only some of the
 * three are there, when one has no generation, or when their generations differ: the directory then mixes two builds
 * and no file of it may be used, whichever reader (shared contract §7: the built-site tests, the plan, the release
 * script). The next build replaces all three.
 */
export function readReleaseFiles(releaseDir) {
	const present = GENERATION_FILES.filter((name) => existsSync(join(releaseDir, name)));
	if (present.length === 0) return null;
	const missing = GENERATION_FILES.filter((name) => !present.includes(name));
	if (missing.length > 0) throw mixed(releaseDir, `${missing.join(", ")} missing beside ${present.join(", ")}`);
	const files = Object.fromEntries(GENERATION_FILES.map((name) => [name, JSON.parse(readFileSync(join(releaseDir, name), "utf8"))]));
	const generations = GENERATION_FILES.map((name) => files[name]?.generation);
	const without = GENERATION_FILES.filter((_, index) => typeof generations[index] !== "string" || generations[index] === "");
	if (without.length > 0) throw mixed(releaseDir, `no generation in ${without.join(", ")}`);
	if (new Set(generations).size !== 1) {
		throw mixed(releaseDir, `generations ${GENERATION_FILES.map((name, index) => `${name} ${generations[index]}`).join(", ")}`);
	}
	return { generation: generations[0], published: files["published.json"], objects: files["objects.json"], fixtures: files[FIXTURE_PAGES_FILE] };
}

/**
 * Throws unless `file` may be written as a release manifest (review of 2026-11-29, second rework, item 1): a symbolic
 * link there would be followed by an ordinary write, wherever it points, a file of dist/ included, so a link fails the
 * build whatever its target; so does anything else that is not a plain file, and a path whose physical location lies
 * inside dist/ (by device and inode, as assertOutsideDist()). The build checks both manifests before it writes either,
 * and writeReleaseFile() checks again.
 */
export function assertReleaseTarget(file, distDir) {
	let stat;
	try {
		stat = lstatSync(file);
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
	}
	if (stat?.isSymbolicLink()) {
		throw new Error(`publication: ${file} is a symbolic link; the release manifests are never written through a link, remove it`);
	}
	if (stat && !stat.isFile()) throw new Error(`publication: ${file} exists and is not a file`);
	if (insideDist(file, distDir)) {
		throw new Error(`publication: the release file ${file} lies inside dist/ (${distDir}); set WEBSITE_RELEASE_DIR outside it`);
	}
}

/**
 * Writes a release manifest as a new file: checked by assertReleaseTarget(), the old file removed (a hard link to a
 * file of dist/ is unlinked, not written through), then created with O_CREAT | O_EXCL, which fails on any path that
 * exists again by then, a symbolic link included, instead of following it.
 */
export function writeReleaseFile(file, value, distDir) {
	assertReleaseTarget(file, distDir);
	mkdirSync(dirname(file), { recursive: true });
	rmSync(file, { force: true });
	writeFileSync(file, `${JSON.stringify(value, null, "\t")}\n`, { flag: "wx" });
}

/**
 * Replaces the release files of one build (shared contract §7; review of the integration branch, 2026-11-30, third
 * rework, B blocker): `files` (`[{ name, value }]`, in the order of the renames) each carry `generation`. Every name of
 * `checked` and of `files` is checked with assertReleaseTarget(); each value is written as JSON to a new temporary file
 * in `releaseDir` (O_EXCL, never through a link); each temporary file is read back and must parse with the same
 * generation; the targets are checked once more; only then are the temporary files renamed onto their targets, one by
 * one. Anything that fails before the first rename removes the temporary files and leaves every target as it was. A
 * rename replaces the directory entry itself, so a target that became a link after the check is replaced, not
 * followed. The renames cannot be made one step: a process killed between two of them leaves files of two
 * generations (and the temporary files not yet renamed), which readReleaseFiles() refuses and the next build's
 * removeStaleTemporaries() and renames clear. `afterRename(name)` runs after each rename, for the tests that stop the
 * replacement there as a kill would.
 */
export function replaceReleaseFiles(releaseDir, files, { distDir, checked = [], generation, afterRename = () => {} }) {
	if (typeof generation !== "string" || generation === "") throw new Error("publication: the release files need a generation");
	for (const { name, value } of files) {
		if (value?.generation !== generation) throw new Error(`publication: ${name} does not carry this build's generation ${generation}`);
	}
	const names = [...new Set([...checked, ...files.map((file) => file.name)])];
	for (const name of names) assertReleaseTarget(join(releaseDir, name), distDir);
	mkdirSync(releaseDir, { recursive: true });
	const staged = [];
	try {
		for (const { name, value } of files) {
			const temporary = join(releaseDir, `.${name}.${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
			writeFileSync(temporary, `${JSON.stringify(value, null, "\t")}\n`, { flag: "wx" });
			staged.push({ name, temporary });
		}
		// Read back what is on disk: each temporary file a plain file that parses, with this build's generation.
		for (const { name, temporary } of staged) {
			if (!lstatSync(temporary).isFile()) throw new Error(`publication: the temporary file of ${name} is not a plain file`);
			const written = JSON.parse(readFileSync(temporary, "utf8"));
			if (written?.generation !== generation) throw new Error(`publication: the temporary file of ${name} does not read back with generation ${generation}`);
		}
		// Once more right before the renames: a target that turned into a directory or a link since fails here.
		for (const name of names) assertReleaseTarget(join(releaseDir, name), distDir);
	} catch (error) {
		for (const { temporary } of staged) rmSync(temporary, { force: true });
		throw error;
	}
	for (const { name, temporary } of staged) {
		renameSync(temporary, join(releaseDir, name));
		afterRename(name);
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
 * published.json from the registry data the build served (src/lib/publication/manifest.ts): the build's generation
 * first, then the absolute URL and the SHA-256 of each page's file, and the static pages (`data.staticPages`,
 * `[{ key, route, file }]`) with theirs. Throws when a listed page, notice or static page has no file in dist/.
 */
export function publishedManifest(data, { distDir, siteUrl, commit, builtAt, generation }) {
	const origin = new URL(siteUrl).origin;
	return {
		generation,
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
		// The noindex HTML files the build writes outside the registry's pages: the existing 404 and /blog/ pages and
		// the blog's posts, as Astro generated them (integrations/publication.mjs staticPagesOf()).
		staticPages: (data.staticPages ?? []).map((page) => ({
			key: page.key,
			route: page.route,
			file: page.file,
			sha256: sha256(distDir, page.file, `static page ${page.file}`),
		})),
	};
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
