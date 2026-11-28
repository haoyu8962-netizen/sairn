// The value-token registry (shared contract §4.2, §4.4): every `{{value:<id>}}` a page may use, how its raw value is
// read, and whether it is volatile. Empty skeleton from work package B; work package C owns it from here on, with the
// checkedValues fingerprint function and scripts/values-fingerprint.mjs.

/** A raw, unformatted value: numbers as decimal strings, everything else as the original string. */
export type RawValue = string;

/** What a value is read from. C widens this when it adds definitions (snapshot, brand, fee config). */
export interface ValueSource {
	snapshot: unknown;
}

export interface ValueDefinition {
	/** Token id: lowercase segments separated by dots, e.g. `fee.taker.base`. */
	id: string;
	/** Volatile values (24h volume) are left out of `valuesHash` (§6). */
	volatile: boolean;
	read: (source: ValueSource) => RawValue;
}

export const VALUE_DEFINITIONS: readonly ValueDefinition[] = [];

const BY_ID = new Map(VALUE_DEFINITIONS.map((definition) => [definition.id, definition]));

export function hasValue(id: string): boolean {
	return BY_ID.has(id);
}

/** The definition of a token id; throws on an unknown id, so a build that uses one fails. */
export function getValueDefinition(id: string): ValueDefinition {
	const definition = BY_ID.get(id);
	if (!definition) throw new Error(`unknown value token "${id}"`);
	return definition;
}

/** The raw value of a token id; throws on an unknown id. */
export function readValue(id: string, source: ValueSource): RawValue {
	return getValueDefinition(id).read(source);
}

export function listValueIds(): string[] {
	return VALUE_DEFINITIONS.map((definition) => definition.id).sort();
}
