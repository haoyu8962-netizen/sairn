// Market Q&A by contract and locale (shared contract §5): one market-qa file per market and language. Pure, so the
// build (site-qa.ts) and node tests use the same lookup and the same checks.
//
// The collection's own schema (work package C, src/lib/learn/schema.ts marketQaSchema) checks each file alone. What
// needs the registry or another file is checked here, in buildMarketCatalog (review of the integration branch,
// 2026-11-29, D important 1 and C important 5): a file lies at market-qa/<market slug>/<locale file>.json, its
// directory the slug of its `market` and its name the file name of its `locale` (src/i18n/locales.ts); its market is
// in the market registry; a translation whose translatedFrom is the English file's current revision has exactly the
// English file's anchors (an older one keeps its own until it is retranslated, contract §5); every value token of a
// question or an answer is registered (src/lib/values/registry.ts). Each problem names the file.

import { getLocale, type LocaleCode } from "../../i18n/locales.ts";
import { tokensIn } from "../learn/markdown.ts";
import { marketSlug } from "../publication/paths.ts";
import { formatValue } from "../values/format.ts";
import { getValueDefinition, hasValue, NUMERIC_KINDS, readValue, type ValueSource } from "../values/registry.ts";
import type { MarketQaFile, MarketQaLookup } from "./catalog.ts";
import type { TextPart } from "./dictionary.ts";

/** The lookup over `files`; two files for one market in one language fail. */
export function marketQaLookup(files: readonly MarketQaFile[]): MarketQaLookup {
	const byMarket = new Map<string, MarketQaFile>();
	for (const file of files) {
		const id = `${file.market}|${file.locale}`;
		if (byMarket.has(id)) throw new Error(`two market-qa files answer ${file.market} in ${file.locale}${file.source ? ` (${file.source.filePath})` : ""}`);
		byMarket.set(id, file);
	}
	return (coin, locale) => byMarket.get(`${coin}|${locale}`) ?? null;
}

function where(file: MarketQaFile): string {
	return file.source?.filePath ?? `the market-qa file of ${file.market} in ${file.locale}`;
}

/** The value token ids of a file's questions and answers, in order, repeats included, and the malformed ones. */
export function qaTokens(file: MarketQaFile): { tokens: string[]; malformed: string[] } {
	const found = file.items.flatMap((item) => [tokensIn(item.q), tokensIn(item.a)]);
	return { tokens: found.flatMap((entry) => entry.tokens), malformed: found.flatMap((entry) => entry.malformed) };
}

/**
 * The problems of a build's market-qa files beyond the single-file schema, each naming its file (see the head of this
 * file). `registered` holds the coins of the market registry the build uses.
 */
export function marketQaProblems(files: readonly MarketQaFile[], registered: ReadonlySet<string>): string[] {
	const problems: string[] = [];
	for (const file of files) {
		const at = where(file);
		if (file.source) {
			const parts = file.source.id.split("/");
			if (parts.length !== 2) {
				problems.push(`${at}: must be market-qa/<market slug>/<locale file>.json`);
			} else {
				const [directory, name] = parts as [string, string];
				let slug: string | null = null;
				try {
					slug = marketSlug(file.market);
				} catch (error) {
					problems.push(`${at}: ${(error as Error).message}`);
				}
				if (slug !== null && directory !== slug) problems.push(`${at}: the Q&A of ${file.market} belongs in market-qa/${slug}/, not market-qa/${directory}/`);
				const expected = getLocale(file.locale).file;
				if (name !== expected) problems.push(`${at}: a ${file.locale} file is named ${expected}.json, not ${name}.json`);
			}
		}
		if (!registered.has(file.market)) problems.push(`${at}: market ${file.market} is not in the market registry (src/config/market-registry.ts)`);
		const { tokens, malformed } = qaTokens(file);
		for (const fragment of malformed) problems.push(`${at}: malformed value token "${fragment}"`);
		for (const id of new Set(tokens)) {
			if (!hasValue(id)) problems.push(`${at}: value token "${id}" is not registered in src/lib/values/registry.ts`);
		}
	}
	const english = new Map(files.filter((file) => file.locale === "en").map((file) => [file.market, file]));
	for (const file of files) {
		if (file.locale === "en") continue;
		const at = where(file);
		const source = english.get(file.market);
		if (!source) {
			problems.push(`${at}: a translation of ${file.market} without the English Q&A`);
			continue;
		}
		if (file.translatedFrom === undefined) continue; // the schema reports it
		if (file.translatedFrom > source.revision) {
			problems.push(`${at}: translatedFrom ${file.translatedFrom} is above the English Q&A's revision ${source.revision}`);
		} else if (file.translatedFrom === source.revision) {
			const own = [...new Set(file.items.map((item) => item.anchor))].sort();
			const theirs = [...new Set(source.items.map((item) => item.anchor))].sort();
			if (own.join("\n") !== theirs.join("\n")) {
				problems.push(`${at}: anchors [${own.join(", ")}] differ from the English Q&A's [${theirs.join(", ")}] (${where(source)}, revision ${source.revision})`);
			}
		}
	}
	return problems;
}

/**
 * A question or an answer split for the template: text, with each value token replaced by its registered value in
 * this language; numeric values (NUMERIC_KINDS) are parameters, which MarketTextParts isolates left to right as C's
 * articles do (`<bdi dir="ltr">`), the others plain text.
 */
export function qaTextParts(text: string, locale: LocaleCode, values: ValueSource): TextPart[] {
	const parts: TextPart[] = [];
	let last = 0;
	for (const match of text.matchAll(/\{\{value:([a-z0-9.-]+)\}\}/g)) {
		const id = match[1] as string;
		if (match.index > last) parts.push({ text: text.slice(last, match.index) });
		const value = formatValue(id, readValue(id, values), locale);
		parts.push(NUMERIC_KINDS.includes(getValueDefinition(id).kind) ? { param: "value", value } : { text: value });
		last = match.index + match[0].length;
	}
	if (last < text.length) parts.push({ text: text.slice(last) });
	return parts;
}

/** The plain text of parts, as a reader sees it. */
export function partsText(parts: readonly TextPart[]): string {
	return parts.map((part) => ("text" in part ? part.text : part.value)).join("");
}
