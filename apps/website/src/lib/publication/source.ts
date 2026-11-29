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

/**
 * The providers a fixture build runs: `null` (all of them) unless WEBSITE_FIXTURE_PROVIDERS lists provider ids,
 * comma-separated. Work package B's acceptance build lists B's own four (`existing,language-home,fixtures,fixtures-site`)
 * so that its checks of "a language with no page" hold whatever C and D add; another build with every provider keeps
 * the site-wide checks. Read only with the fixture switch on: a build without WEBSITE_FIXTURES=1 (the release script,
 * CI) runs every provider and ignores the variable, whatever its value.
 */
export function fixtureProviderIds(env: Env = process.env): string[] | null {
	if (!fixturesEnabled(env)) return null;
	const raw = env.WEBSITE_FIXTURE_PROVIDERS;
	if (raw === undefined || raw === "") return null;
	const ids = raw.split(",").map((id) => id.trim());
	if (ids.some((id) => id === "")) throw new Error(`WEBSITE_FIXTURE_PROVIDERS="${raw}" has an empty provider id`);
	return ids;
}

/** `providers` without the ones WEBSITE_FIXTURE_PROVIDERS leaves out (fixture builds only); an unknown id throws. */
export function selectProviders(providers: readonly PageProvider[], env: Env = process.env): PageProvider[] {
	const ids = fixtureProviderIds(env);
	if (ids === null) return [...providers];
	const known = providers.map((provider) => provider.id);
	const unknown = ids.filter((id) => !known.includes(id));
	if (unknown.length > 0) {
		throw new Error(`WEBSITE_FIXTURE_PROVIDERS names ${unknown.join(", ")}, which is no provider (${known.join(", ")})`);
	}
	return providers.filter((provider) => ids.includes(provider.id));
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
					providers: selectProviders(input.providers(), env),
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
