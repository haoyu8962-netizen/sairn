// Contracts a deployer converted into a new contract (shared contract §2). The old market page's URL keeps a short
// notice that links to the new contract's page until the edge function can redirect it. Both coins stay in the
// market registry. Adding an entry is a reviewed development change; record the date of the conversion, the page that states
// it and, for an old contract that may leave the snapshot, the old contract's category.

export interface MarketMigration {
	/** The old contract's coin. */
	from: string;
	/** The new contract's coin. */
	to: string;
	/** `YYYY-MM-DD` (UTC) of the conversion. */
	on: string;
	sourceUrl: string;
	/** `YYYY-MM-DD` (UTC) on which the source was read. */
	readOn: string;
	/**
	 * The old contract's category as the snapshot listed it at the conversion, as a code of the snapshot (`stocks`,
	 * `preipo`, ...: CATEGORY_CARD_ORDER of src/lib/markets/rules.ts). The notice carries the statements the old
	 * contract's class requires (not shares, not an IPO allocation) and the old contract usually leaves the snapshot,
	 * so its category is recorded here; while it is still listed the snapshot's category is used and the field may be
	 * left out or null (records written before the field existed). Once the old contract has left the snapshot, a
	 * missing or null fromCategory fails the build (shared contract §2, 2026-11-30). The old contract's deployer must
	 * be in DEPLOYER_NAMES of src/config/deployers.ts whether or not the snapshot lists it: the notice names it from
	 * there only.
	 */
	fromCategory?: string | null;
}

export const MARKET_MIGRATIONS: readonly MarketMigration[] = [];
