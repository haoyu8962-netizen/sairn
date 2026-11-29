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
	 * `preipo`, ...: CATEGORY_CARD_ORDER of src/lib/markets/rules.ts), or null when it had none. The notice carries
	 * the statements the old contract's class requires (not shares, not an IPO allocation) and the old contract
	 * usually leaves the snapshot, so its category is recorded here; while it is still listed the snapshot's category
	 * is used. May be left out while the old contract is listed (records written before the field existed); the build
	 * fails once a contract without it has left the snapshot.
	 */
	fromCategory?: string | null;
}

export const MARKET_MIGRATIONS: readonly MarketMigration[] = [];
