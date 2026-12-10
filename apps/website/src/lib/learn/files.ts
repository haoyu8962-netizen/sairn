// Where the content collections read their files (no Astro imports, so node tests and scripts use it too). The real
// files are under src/content/<collection>/; with the fixture switch on (WEBSITE_FIXTURES=1) the loader also reads
// <fixture root>/<collection>/, where the fixture root is tests/fixtures/content or WEBSITE_FIXTURE_CONTENT (an
// absolute path; the build tests copy the fixtures there to break one on purpose).

import { isAbsolute } from "node:path";
import { fixturesEnabled } from "../publication/source.ts";

type Env = Readonly<Record<string, string | undefined>>;

export const CONTENT_ROOT = "src/content";
export const FIXTURE_CONTENT_ROOT = "tests/fixtures/content";

/** The fixture root in use, relative to the website root or absolute; `null` while the switch is off. */
export function fixtureRoot(env: Env = process.env): string | null {
	if (!fixturesEnabled(env)) return null;
	const root = env.WEBSITE_FIXTURE_CONTENT;
	if (root === undefined || root === "") return FIXTURE_CONTENT_ROOT;
	if (!isAbsolute(root)) throw new Error(`WEBSITE_FIXTURE_CONTENT must be an absolute path, not "${root}"`);
	return root;
}

/** The directories a collection reads, real one first. */
export function contentBases(directory: string, env: Env = process.env): string[] {
	const root = fixtureRoot(env);
	return root === null ? [`${CONTENT_ROOT}/${directory}`] : [`${CONTENT_ROOT}/${directory}`, `${root}/${directory}`];
}

/** Whether an entry's `filePath` (relative to the website root) is outside src/content/, i.e. a fixture. */
export function isFixtureFile(filePath: string | undefined): boolean {
	return !(filePath ?? "").startsWith(`${CONTENT_ROOT}/`);
}

/** `<a>/<b>.<ext>` → `<a>/<b>`; any other shape keeps its path, and pages.ts reports it. */
export function idWithoutExtension(entry: string): string {
	return entry.replace(/\.(?:md|json)$/, "");
}
