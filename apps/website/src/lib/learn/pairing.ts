// The pairing rule of shared contract §3 for articles and terms: each language file under learn/ or glossary/ has one
// ledger record, and each learn or glossary ledger record has its file, withdrawn ones included. Pure, so the pairing
// test runs it over the repository, the fixtures, and broken copies of both.

import { localeFromFile } from "../../i18n/locales.ts";
import type { Ledger } from "../publication/types.ts";

export interface ContentFile {
	/** `learn/<slug>/<locale file>.md` or `glossary/<term>/<locale file>.md`, relative to the content root. */
	path: string;
}

/** Every problem with the pairing of these files and this ledger; empty when they pair exactly. */
export function pairingProblems(files: readonly ContentFile[], ledger: Ledger): string[] {
	const problems: string[] = [];
	const fromFiles = new Set<string>();
	for (const { path } of files) {
		const match = /^(learn|glossary)\/([a-z0-9-]+)\/([a-z-]+)\.md$/.exec(path);
		const locale = match ? localeFromFile(match[3] as string) : undefined;
		if (!match || !locale) {
			problems.push(`${path}: not <learn|glossary>/<slug>/<locale file>.md`);
			continue;
		}
		const pair = `${match[1]}/${match[2]}|${locale.code}`;
		fromFiles.add(pair);
		const record = ledger[`${match[1]}/${match[2]}`]?.[locale.code];
		if (!record) problems.push(`${path}: no ledger record for ${match[1]}/${match[2]} (${locale.code})`);
	}
	for (const [key, locales] of Object.entries(ledger)) {
		if (!/^(?:learn|glossary)\//.test(key)) continue;
		for (const locale of Object.keys(locales)) {
			if (!fromFiles.has(`${key}|${locale}`)) problems.push(`ledger ${key} (${locale}): no file`);
		}
	}
	return problems;
}
