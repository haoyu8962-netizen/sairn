// Feature claims (plan R14, shared contract §10): the numbered product statements that pages cite in `claims` and the
// release checks against the live terminal. Empty skeleton from work package B; work package E owns it from here on.
// Check results are not kept here: they go to src/data/release-state.json.

export interface FeatureClaim {
	/** Claim number cited by `claims: [...]` in front matter and Q&A files. */
	id: string;
	/** Version of the wording; a new wording gets a new version, so earlier checks stop counting. */
	version: number;
	/** The English wording the claim allows. */
	text: string;
	/** How the release verifies it against the live terminal. */
	check: string;
}

export const FEATURE_CLAIMS: readonly FeatureClaim[] = [];

const BY_ID = new Map(FEATURE_CLAIMS.map((claim) => [claim.id, claim]));

export function hasFeatureClaim(id: string): boolean {
	return BY_ID.has(id);
}

/** The claim with this id; throws on an unknown id. */
export function getFeatureClaim(id: string): FeatureClaim {
	const claim = BY_ID.get(id);
	if (!claim) throw new Error(`unknown feature claim "${id}"`);
	return claim;
}

export function listFeatureClaims(): readonly FeatureClaim[] {
	return FEATURE_CLAIMS;
}
