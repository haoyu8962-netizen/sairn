// The one algorithm for `checkedValues` (shared contract §4.4) and the page's `valuesHash` (§6). The bytes are fixed:
// ids deduplicated and sorted ascending by their UTF-8 bytes, one `id=value` line each, lines joined by a single
// "\n" with none after the last, the whole text encoded as UTF-8, SHA-256, lowercase hex. Numbers are canonical
// decimals (no grouping, no superfluous zeros, no exponent); other values are their original string.
// Fingerprints are stored in the facts tables, so this algorithm never changes once published: a different one
// needs a new field name. tests/values-fingerprint.test.mjs pins it with fixed vectors.

import { createHash } from "node:crypto";
import Big from "big.js";
import { getValueDefinition, hasValue, NUMERIC_KINDS, type RawValue, type ValueSource } from "./registry.ts";

/**
 * A number written in canonical form (what canonicalDecimal() returns): no grouping, no exponent, no leading or
 * trailing zeros, no "-0". The facts tables' `numbers` (contract §4.4) use it; the collection schema
 * (src/lib/learn/schema.ts) and the content checker (scripts/content-rules/checker.mjs) both read this one pattern.
 */
export const CANONICAL_NUMBER_PATTERN = /^(?!-0$)-?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?$/;

/** A canonical decimal: `"1.50"` → `"1.5"`, `"1e-7"` → `"0.0000001"`, `"-0"` → `"0"`. Throws on a non-number. */
export function canonicalDecimal(value: string): string {
	let number: Big;
	try {
		number = new Big(value.trim());
	} catch {
		throw new Error(`"${value}" is not a decimal number`);
	}
	const text = number.toFixed();
	return text === "-0" ? "0" : text;
}

/** The canonical form of a token's raw value: canonical decimals for numeric kinds, the string itself otherwise. */
export function canonicalValue(id: string, raw: RawValue): string {
	const definition = getValueDefinition(id);
	if (typeof raw !== "string") throw new Error(`value token "${id}" did not read a string`);
	if (raw.includes("\n")) throw new Error(`value token "${id}" reads a line break, which the fingerprint cannot hold`);
	return NUMERIC_KINDS.includes(definition.kind) ? canonicalDecimal(raw) : raw;
}

function compareUtf8(a: string, b: string): number {
	return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

/** Ids without repeats, in ascending UTF-8 byte order. */
export function sortIds(ids: readonly string[]): string[] {
	return [...new Set(ids)].sort(compareUtf8);
}

/** The exact text that is hashed: `id=value` lines in UTF-8 byte order of the ids, joined by "\n". */
export function canonicalText(values: Readonly<Record<string, string>>): string {
	return sortIds(Object.keys(values))
		.map((id) => `${id}=${values[id]}`)
		.join("\n");
}

export function sha256Hex(text: string): string {
	return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

/** The fingerprint of already canonical values; the fixed vectors of the tests run through this. */
export function fingerprintOfCanonical(values: Readonly<Record<string, string>>): string {
	return sha256Hex(canonicalText(values));
}

export interface ValuesFingerprint {
	fingerprint: string;
	/** Canonical value of each id, keys in the fingerprint's order. */
	values: Record<string, string>;
}

function canonicalValues(ids: readonly string[], source: ValueSource): Record<string, string> {
	const values: Record<string, string> = {};
	for (const id of sortIds(ids)) values[id] = canonicalValue(id, getValueDefinition(id).read(source));
	return values;
}

/**
 * `checkedValues` of a fact: the fingerprint of these ids' raw values in this source. Throws when `ids` is empty or
 * names an id the registry does not know, so nothing is written for a mistyped id.
 */
export function valuesFingerprint(ids: readonly string[], source: ValueSource): ValuesFingerprint {
	if (ids.length === 0) throw new Error("no value ids given");
	const unknown = sortIds(ids).filter((id) => !hasValue(id));
	if (unknown.length > 0) throw new Error(`unknown value token${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}`);
	const values = canonicalValues(ids, source);
	return { fingerprint: fingerprintOfCanonical(values), values };
}

/**
 * A page's `valuesHash` (§6) from raw values by id: the same bytes over the non-volatile ones. A page without such
 * values hashes the empty text, so every page has a fingerprint. Unknown ids throw.
 */
export function stableValuesHash(raw: Readonly<Record<string, RawValue>>): string {
	const values: Record<string, string> = {};
	for (const id of sortIds(Object.keys(raw))) {
		if (!getValueDefinition(id).volatile) values[id] = canonicalValue(id, raw[id] as RawValue);
	}
	return fingerprintOfCanonical(values);
}

/** valuesHash of the tokens a page uses, read from `source`. */
export function valuesHash(ids: readonly string[], source: ValueSource): string {
	const raw: Record<string, RawValue> = {};
	for (const id of sortIds(ids)) {
		const definition = getValueDefinition(id);
		if (!definition.volatile) raw[id] = definition.read(source);
	}
	return stableValuesHash(raw);
}
