// Contracts a deployer converted into a new contract (shared contract §2). The old market page's URL keeps a short
// notice that links to the new contract's page until the edge function can redirect it. Both coins stay in the
// market registry. Adding an entry is a reviewed development change; record the date of the conversion and the page
// that states it.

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
}

export const MARKET_MIGRATIONS: readonly MarketMigration[] = [];
