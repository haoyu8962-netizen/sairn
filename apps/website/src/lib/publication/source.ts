// What site.ts does with the providers and the ledger, without import.meta.glob, so node tests can run it: the
// switches read from the environment, the default mode, one clock per build and one publication per mode.

import { type Publication, resolvePublication } from "./registry.ts";
import type { Ledger, PageProvider, PublicationMode } from "./types.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** `true` only when WEBSITE_FIXTURES is exactly `1`. */
export function fixturesEnabled(env: Env = process.env): boolean {
	return env.WEBSITE_FIXTURES === "1";
}

/**
 * `true` only while scripts/publication-plan.mjs builds (it sets WEBSITE_PUBLICATION_MODE=plan). The same test as
 * planModeEnabled() in integrations/publication.mjs, which skips the build steps then.
 */
export function planModeEnabled(env: Env = process.env): boolean {
	return env.WEBSITE_PUBLICATION_MODE === "plan";
}

/** The mode getPublication() resolves when called without one: `plan` inside the plan build, else `build`. */
export function defaultMode(env: Env = process.env): PublicationMode {
	return planModeEnabled(env) ? "plan" : "build";
}

export interface PublicationSourceInput {
	providers: () => readonly PageProvider[];
	ledger: () => Ledger;
	/** Defaults to process.env. */
	env?: Env;
	/** Defaults to `new Date()`; called once per source. */
	clock?: () => Date;
}

export interface PublicationSource {
	/** The mode used when getPublication() gets none. */
	readonly defaultMode: PublicationMode;
	/** Computed once per mode; every mode of one source uses the same `now`. */
	getPublication(mode?: PublicationMode): Promise<Publication>;
}

export function createPublicationSource(input: PublicationSourceInput): PublicationSource {
	const env = input.env ?? process.env;
	const fallback = defaultMode(env);
	const cache = new Map<PublicationMode, Promise<Publication>>();
	let now: Date | undefined;
	return {
		defaultMode: fallback,
		getPublication(mode = fallback) {
			let publication = cache.get(mode);
			if (!publication) {
				now ??= (input.clock ?? (() => new Date()))();
				publication = resolvePublication({
					providers: input.providers(),
					ledger: input.ledger(),
					mode,
					now,
					fixtures: fixturesEnabled(env),
				});
				cache.set(mode, publication);
			}
			return publication;
		},
	};
}
