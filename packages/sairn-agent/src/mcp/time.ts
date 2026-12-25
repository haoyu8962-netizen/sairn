import { invalidArgument } from "./errors.ts";

// Keep the caller's calendar date separate: an offset can move a valid instant across midnight,
// and Date.parse silently carries some impossible dates (such as February 30) into the next month.
const ZONED_TIME =
	/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/i;

export function readTimeArgument(name: string, value: unknown): number | undefined {
	if (value === undefined) return undefined;
	if (typeof value === "string") {
		const date = ZONED_TIME.exec(value)?.[1];
		if (date) {
			const time = Date.parse(value);
			if (Number.isFinite(time) && time >= 0 && new Date(date).toISOString().slice(0, 10) === date) return time;
		}
	}
	throw invalidArgument(
		`"${name}" must be a valid ISO 8601 date and time with a time zone, such as "2026-12-17T08:00:00Z".`,
	);
}

// This allowance is for clock skew on exchange snapshots, never candle close times or order expiry.
const MAX_CLOCK_LEAD_MS = 5_000;

export function isCurrentSnapshot(time: number, now: number, maxAgeMs: number): boolean {
	const age = now - time;
	return age >= -MAX_CLOCK_LEAD_MS && age <= maxAgeMs;
}
