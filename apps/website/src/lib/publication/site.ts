// The registry as the Astro build sees it: providers discovered under ./providers/, the committed publish ledger,
// the fixture, preflight and plan-mode switches from the environment. Pages, endpoints and the plan endpoint import
// this; node scripts and tests call resolvePublication() from registry.ts, or createPublicationSource() from
// source.ts, with providers they load themselves.

import ledgerJson from "../../data/publish-ledger.json" with { type: "json" };
import { parseLedger, preflightEnabled } from "./ledger.ts";
import type { Publication } from "./registry.ts";
import { createPublicationSource } from "./source.ts";
import type { PageProvider, PublicationMode } from "./types.ts";

export { defaultMode, fixturesEnabled, planModeEnabled } from "./source.ts";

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

const source = createPublicationSource({
	providers: discoverProviders,
	ledger: () => parseLedger(ledgerJson, { preflight: preflightEnabled() }),
});

/**
 * The publication of this build. Without a mode it is `plan` inside the plan build (WEBSITE_PUBLICATION_MODE=plan)
 * and `build` otherwise, so routes that call getPublication() and the plan endpoint see one result. Computed once
 * per mode; every mode of one build uses the same `now`.
 */
export function getPublication(mode?: PublicationMode): Promise<Publication> {
	return source.getPublication(mode);
}
