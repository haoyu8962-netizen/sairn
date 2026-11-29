// The .astro sources the build hands template-ids.ts (collections.ts globs the same three directories), read from
// disk for the node tests, by path from the website root.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { templateIds } from "../src/lib/learn/template-ids.ts";

export const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function templateSources(root = WEBSITE_ROOT) {
	const sources = new Map();
	const walk = (directory) => {
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			const full = join(directory, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (entry.name.endsWith(".astro")) sources.set(relative(root, full).split("\\").join("/"), readFileSync(full, "utf8"));
		}
	};
	for (const directory of ["src/pages", "src/components", "src/layouts"]) walk(join(root, directory));
	return sources;
}

/** The ids of the article and term templates as the build reads them. */
export const TEMPLATE_IDS = templateIds(templateSources()).ids;
