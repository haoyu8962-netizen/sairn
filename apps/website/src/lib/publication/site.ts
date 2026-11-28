// The registry as the Astro build sees it: providers discovered under ./providers/, the committed publish ledger,
// the fixture and preflight switches from the environment. Pages, endpoints and the plan endpoint import this;
// node scripts and tests call resolvePublication() from registry.ts with providers they load themselves.

import ledgerJson from "../../data/publish-ledger.json" with { type: "json" };
import { parseLedger, preflightEnabled } from "./ledger.ts";
import { type Publication, resolvePublication } from "./registry.ts";
import type { PageProvider, PublicationMode } from "./types.ts";

/** `true` only when WEBSITE_FIXTURES is exactly `1`. */
export function fixturesEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
	return env.WEBSITE_FIXTURES === "1";
}

/** Every `provider` export of src/lib/publication/providers/*.ts, in file-name order. */
export function discoverProviders(): PageProvider[] {
	const modules = import.meta.glob<{ provider?: PageProvider }>("./providers/*.ts", { eager: true });
	return Object.keys(modules)
		.sort()
		.map((file) => {
			const provider = modules[file]?.provider;
			if (!provider) throw new Error(`${file} does not export a provider`);
			return provider;
		});
}

const cache = new Map<PublicationMode, Promise<Publication>>();

/** The publication of this build, computed once per mode. */
export function getPublication(mode: PublicationMode = "build"): Promise<Publication> {
	let publication = cache.get(mode);
	if (!publication) {
		publication = resolvePublication({
			providers: discoverProviders(),
			ledger: parseLedger(ledgerJson, { preflight: preflightEnabled() }),
			mode,
			fixtures: fixturesEnabled(),
		});
		cache.set(mode, publication);
	}
	return publication;
}
