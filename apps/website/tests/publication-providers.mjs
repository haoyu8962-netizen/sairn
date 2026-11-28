// Loads the page providers the way site.ts discovers them in the Astro build (every providers/*.ts, in file-name
// order), for node tests and scripts. Providers that import astro:* modules can only run inside the build.

import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PROVIDERS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src/lib/publication/providers");

export function providerFiles() {
	return readdirSync(PROVIDERS_DIR)
		.filter((name) => name.endsWith(".ts"))
		.sort()
		.map((name) => join(PROVIDERS_DIR, name));
}

export async function loadProviders() {
	const providers = [];
	for (const file of providerFiles()) {
		const module = await import(pathToFileURL(file).href);
		if (!module.provider) throw new Error(`${file} does not export a provider`);
		providers.push(module.provider);
	}
	return providers;
}
