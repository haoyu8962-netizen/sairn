// A term's other names (`aliases` of a glossary file): one normalisation and one repeat check for work package C's
// schema (the build) and work package F's checker, so the two never disagree on a list (integration round 2, C
// important 5: `[marking price, "marking price "]` is one name twice). A name is compared, linked and printed as
// normalizeAlias() gives it: white space trimmed at both ends, Unicode NFC.

/** An alias as the page prints and the term links match it. */
export function normalizeAlias(alias: string): string {
	return alias.trim().normalize("NFC");
}

/** The problems of an alias list: an empty name, or a name given twice once normalised. */
export function aliasProblems(aliases: readonly string[]): string[] {
	const problems: string[] = [];
	const seen = new Set<string>();
	for (const [index, alias] of aliases.entries()) {
		const name = normalizeAlias(alias);
		if (name === "") problems.push(`empty alias (aliases[${index}])`);
		else if (seen.has(name)) problems.push(`repeated alias "${name}" (aliases[${index}])`);
		seen.add(name);
	}
	return problems;
}
