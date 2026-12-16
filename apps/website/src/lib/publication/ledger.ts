// Reading the publish ledger, src/data/publish-ledger.json (shared contract §6). Only the release script writes it;
// this module validates what it reads and never writes.

import { readFileSync } from "node:fs";
import { isLocaleCode, type LocaleCode } from "../../i18n/locales.ts";
import type { Ledger, LedgerPageType, LedgerRecord } from "./types.ts";

export interface LedgerOptions {
	/** Accept `provisional: true` records: only a preflight build in a temporary worktree sets this. */
	preflight?: boolean;
}

/** `true` only when WEBSITE_PREFLIGHT is exactly `1`; any other value, or none, is off (§3). */
export function preflightEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
	return env.WEBSITE_PREFLIGHT === "1";
}

const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const HEX = /^[0-9a-f]+$/;
const KEY_PATTERNS: Record<LedgerPageType, RegExp> = {
	learn: /^learn\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
	glossary: /^glossary\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
	market: /^markets\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
};
const FIELDS: Record<LedgerPageType, readonly string[]> = {
	learn: ["publishedAt", "revision", "revisionAt", "valuesHash", "modifiedAt", "withdrawn", "provisional"],
	glossary: ["publishedAt", "revision", "revisionAt", "valuesHash", "modifiedAt", "withdrawn", "provisional"],
	market: ["publishedAt", "factsHash", "modifiedAt", "withdrawn", "provisional"],
};

/** `markets/category` and `markets/deployers` are derived pages (§2), not market slugs. Mirrors RESERVED_MARKET_SLUGS. */
const RESERVED_MARKET_KEYS: readonly string[] = ["markets/category", "markets/deployers"];

/** The ledger type of a page key, or `null` when pages with this key have no ledger. */
export function ledgerTypeOfKey(key: string): LedgerPageType | null {
	if (RESERVED_MARKET_KEYS.includes(key)) return null;
	for (const [type, pattern] of Object.entries(KEY_PATTERNS) as [LedgerPageType, RegExp][]) {
		if (pattern.test(key)) return type;
	}
	return null;
}

/** Validates a parsed ledger and returns it typed; throws with every problem found. */
export function parseLedger(raw: unknown, options: LedgerOptions = {}): Ledger {
	const problems: string[] = [];
	if (!isPlainObject(raw)) throw new Error("publish ledger: the top level must be an object");
	for (const [key, locales] of Object.entries(raw)) {
		const type = ledgerTypeOfKey(key);
		if (!type) {
			problems.push(`${key}: not a learn/, glossary/ or markets/ page key`);
			continue;
		}
		if (!isPlainObject(locales) || Object.keys(locales).length === 0) {
			problems.push(`${key}: must map at least one locale to a record`);
			continue;
		}
		for (const [locale, record] of Object.entries(locales)) {
			if (!isLocaleCode(locale)) {
				problems.push(`${key}: unknown locale "${locale}"`);
				continue;
			}
			problems.push(...recordProblems(type, locale, record, options).map((problem) => `${key} ${locale}: ${problem}`));
		}
	}
	if (problems.length > 0) throw new Error(`publish ledger:\n  ${problems.join("\n  ")}`);
	return raw as Ledger;
}

/** Reads and validates a ledger file. */
export function readLedger(path: string, options: LedgerOptions = {}): Ledger {
	return parseLedger(JSON.parse(readFileSync(path, "utf8")), options);
}

/** The record of one page in one locale, or `null`. */
export function ledgerRecord(ledger: Ledger, key: string, locale: LocaleCode): LedgerRecord | null {
	return ledger[key]?.[locale] ?? null;
}

/** The union of two ledgers; throws when both have a record for the same page and locale. */
export function mergeLedgers(base: Ledger, extra: Ledger): Ledger {
	const merged: Record<string, Partial<Record<LocaleCode, LedgerRecord>>> = {};
	for (const [key, locales] of Object.entries(base)) merged[key] = { ...locales };
	for (const [key, locales] of Object.entries(extra)) {
		for (const [locale, record] of Object.entries(locales) as [LocaleCode, LedgerRecord][]) {
			if (merged[key]?.[locale]) throw new Error(`publish ledger: ${key} ${locale} appears in two ledgers`);
			merged[key] = { ...merged[key], [locale]: record };
		}
	}
	return merged;
}

function recordProblems(type: LedgerPageType, locale: LocaleCode, record: unknown, options: LedgerOptions): string[] {
	if (!isPlainObject(record)) return ["the record must be an object"];
	const problems: string[] = [];
	for (const field of Object.keys(record)) {
		if (!FIELDS[type].includes(field)) problems.push(`unknown field "${field}"`);
	}
	const { publishedAt, modifiedAt, withdrawn, revision, revisionAt, valuesHash, factsHash, provisional } = record;
	if (withdrawn !== undefined && !isTimestamp(withdrawn)) problems.push("withdrawn must be a UTC timestamp");
	if (publishedAt === undefined) {
		if (type !== "market" || withdrawn === undefined) {
			problems.push("publishedAt is missing (only a market page withdrawn before its first release has none)");
		} else if (Object.keys(record).some((field) => field !== "withdrawn")) {
			problems.push("a record without publishedAt holds only withdrawn");
		}
		return problems;
	}
	if (!isTimestamp(publishedAt)) problems.push("publishedAt must be a UTC timestamp of an existing date, like 2026-12-03T06:04:11Z");
	if (modifiedAt !== undefined && modifiedAt !== null && !isTimestamp(modifiedAt)) {
		problems.push("modifiedAt must be null or a UTC timestamp");
	}
	if (type === "market") {
		if (!isHex(factsHash)) problems.push("factsHash must be lowercase hex");
	} else {
		if (!Number.isInteger(revision) || (revision as number) < 1) problems.push("revision must be an integer from 1");
		if (!isHex(valuesHash)) problems.push("valuesHash must be lowercase hex");
		if (revisionAt !== undefined && (locale !== "en" || !isTimestamp(revisionAt))) {
			problems.push("revisionAt is a UTC timestamp on English records only");
		}
	}
	if (provisional !== undefined) {
		if (provisional !== true) problems.push("provisional can only be true");
		else if (!options.preflight) problems.push("provisional records are accepted only with WEBSITE_PREFLIGHT=1");
	}
	return problems;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A UTC timestamp of a date and time that exist: Date.parse rolls 2026-02-30 over into March, so round-trip it. */
function isTimestamp(value: unknown): boolean {
	if (typeof value !== "string" || !UTC_TIMESTAMP.test(value)) return false;
	const time = Date.parse(value);
	return !Number.isNaN(time) && new Date(time).toISOString() === `${value.slice(0, -1)}.000Z`;
}

function isHex(value: unknown): boolean {
	return typeof value === "string" && HEX.test(value);
}
