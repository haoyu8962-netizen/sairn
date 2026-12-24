export interface AlertFilter {
	id: string;
	group: string;
	metric: string;
	pattern: string;
	value: string;
}
export const FILTERS: readonly AlertFilter[];
export const CRASH_KINDS: readonly string[];
export const GEO_OUTAGES: readonly string[];
export const WEB_LOG_GROUP: string;
