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
//
// Second rework of the integration branch (2026-11-30, int2-d.md, D important 3 and minor 1):
//   - the ids the template derives from the anchors (qaItemIds(): the item's <section> and its heading's
//     `<anchor>-title`) and the ids of the Q&A block (QA_BLOCK_IDS) are unique on the page: "qa-review-btc" and
//     "qa-review-btc-title" in one file wrote two id="qa-review-btc-title";
//   - a question or an answer with no visible text once the unseen characters (C's UNSEEN: spaces, format and
//     default-ignorable characters, controls) are taken out fails, so it never reaches published.json's answers;
//   - raw HTML is C's rawHtmlIn() (src/lib/learn/html.ts), the one judgment of the schema and F's checker: an HTML
//     node of the Markdown tree Sätteri, the website's Markdown processor, parses, as in an article's body (shared
//     contract §5; integration round 3, C important 3, and its merge). So `<div title==value>` (an HTML block) is
//     HTML, while `x <y and y stays positive.`, `x <y ≤ z > w`, `Compare <日本語>.` and `<x-café>Note</x-café>` (a
//     tag name is ASCII in CommonMark) are text the page prints as written. (Round 2 had a pattern of its own here
//     with names of any letter; the merge of round 3 removed it, as C's schema had.)

import { getLocale, type LocaleCode } from "../../i18n/locales.ts";
import { rawHtmlIn, UNSEEN } from "../learn/html.ts";
import { splitTokens, tokensIn } from "../learn/markdown.ts";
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

/** The ids the Q&A block of a market page writes around its items (MarketQa.astro). */
export const QA_BLOCK_IDS: readonly string[] = ["questions", "questions-title"];

/** The ids MarketQa.astro derives from one item's anchor: its <section> and its heading. */
export function qaItemIds(anchor: string): { section: string; title: string } {
	return { section: anchor, title: `${anchor}-title` };
}

/** Whether a question or an answer shows anything: a value token, or a character that is not unseen. */
export function hasVisibleText(text: string): boolean {
	return splitTokens(text).some((part) => "id" in part || part.text.replace(UNSEEN, "") !== "");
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
		// Every id the Q&A block writes, the derived ones included, once on the page.
		const writers = new Map<string, string[]>(QA_BLOCK_IDS.map((id) => [id, ["the Q&A block"]]));
		for (const item of file.items) {
			const ids = qaItemIds(item.anchor);
			for (const [id, what] of [[ids.section, `the section of ${item.anchor}`], [ids.title, `the heading of ${item.anchor}`]] as const) {
				writers.set(id, [...(writers.get(id) ?? []), what]);
			}
		}
		for (const [id, by] of writers) {
			if (by.length > 1) problems.push(`${at}: id "${id}" would be written twice on the page (${by.join(", ")})`);
		}
		for (const item of file.items) {
			for (const [field, text] of [["question", item.q], ["answer", item.a]] as const) {
				if (!hasVisibleText(text)) problems.push(`${at}: the ${field} of ${item.anchor} has no visible text`);
				const tag = rawHtmlIn(text);
				if (tag !== null) problems.push(`${at}: the ${field} of ${item.anchor} holds HTML ("${tag.slice(0, 30)}"); Q&A text is plain text`);
			}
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
 * A question or an answer split for the template: text, with each value token (read by C's splitTokens(), the one
 * TOKEN of src/lib/learn/markdown.ts) replaced by its registered value in this language; numeric values
 * (NUMERIC_KINDS) are parameters, which MarketTextParts isolates left to right as C's articles do (`<bdi dir="ltr">`),
 * the others plain text.
 */
export function qaTextParts(text: string, locale: LocaleCode, values: ValueSource): TextPart[] {
	return splitTokens(text).map((part): TextPart => {
		if ("text" in part) return part;
		const value = formatValue(part.id, readValue(part.id, values), locale);
		return NUMERIC_KINDS.includes(getValueDefinition(part.id).kind) ? { param: "value", value } : { text: value };
	});
}

/** The plain text of parts, as a reader sees it. */
export function partsText(parts: readonly TextPart[]): string {
	return parts.map((part) => ("text" in part ? part.text : part.value)).join("");
}
