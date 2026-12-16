// Whether a stale translation can still be checked against the current fact table (shared contract §4.4, as decided
// on 2026-11-30 for the integration branch's round 3): one function for work package C's build (pages.ts, which
// suppresses such a translation with the reason `stale-unverifiable`) and work package F's content checker
// (scripts/content-rules/checker.mjs, which reports it as `stale-unverifiable`), so the two never disagree.
//
// The contract's words: a stale translation (`translatedFrom` below the English draft's `revision`) that has any
// section anchor that is not in the current English draft, or that does not have a section a critical fact anchors
// (with or without `numbers`; 2026-11-30, round 3 check, F important 3), cannot be checked against the current table
// and cannot stay online. Every other stale translation
// stays online under the old rule (it is marked stale). A section anchor is an H2 anchor (structure.ts `anchors`).

/** What the decision reads of a fact of the validity table. */
export interface StaleCheckFact {
	id?: string;
	critical: boolean;
	anchors?: readonly string[];
	numbers?: readonly string[];
}

export interface StaleCheckInput {
	/** The translation's `translatedFrom`. */
	translatedFrom: number;
	/** The current English draft's `revision`. */
	englishRevision: number;
	/** The translation's H2 anchors. */
	translationAnchors: readonly string[];
	/** The current English draft's H2 anchors; null when they are not known (the checker without --against). */
	englishAnchors: readonly string[] | null;
	/** The facts of the current validity table. */
	facts: readonly StaleCheckFact[];
}

/**
 * Why a translation cannot be checked against the current table: one reason per section anchor it has that the current
 * English draft does not, and one per anchor of a critical fact that it does not have (`numbers: []` included). Empty when the
 * translation is not stale (`translatedFrom` not below the English revision) or when it can stay online.
 */
export function staleUnverifiableReasons(input: StaleCheckInput): string[] {
	if (!(input.translatedFrom < input.englishRevision)) return [];
	const reasons: string[] = [];
	if (input.englishAnchors !== null) {
		for (const anchor of input.translationAnchors) {
			if (!input.englishAnchors.includes(anchor)) reasons.push(`its section #${anchor} is not a section of the current English draft`);
		}
	}
	for (const fact of input.facts) {
		if (!fact.critical) continue;
		for (const anchor of fact.anchors ?? []) {
			if (!input.translationAnchors.includes(anchor)) {
				reasons.push(`critical fact ${fact.id ?? "?"} anchors #${anchor}, a section it does not have`);
			}
		}
	}
	return reasons;
}
