// What the learn and glossary provider reports (shared contract §3, §4): every article and term file in every
// language, with its eligibility, its valuesHash and the answers it renders. Pure: it takes the collection entries,
// the value source and the build's clock, never the ledger, and node tests run it directly. Every check that spans
// files is here and fails the build with the file and the reason: an English source for each translation, matching
// anchors and tokens while a translation is current, answers that point to filled sections, a facts table per article
// and term that follows the English revision, one risk sentence for every language of a page.

import { DEFAULT_LOCALE, getLocale, localePath, type LocaleCode } from "../../i18n/locales.ts";
import type { IneligibleReason, PageAnswer, ProvidedPage, Publication } from "../publication/types.ts";
import { valuesFingerprint, valuesHash } from "../values/fingerprint.ts";
import { formatValue } from "../values/format.ts";
import { getValueDefinition, hasValue, NUMERIC_KINDS, readValue, type ValueSource } from "../values/registry.ts";
import { isFixtureFile } from "./files.ts";
import { imageQualityProblems, type ImageSize, readBodyImages } from "./images.ts";
import {
	analyzeMarkdown,
	checkFinalIds,
	checkRenderedHtml,
	encodedTokenProblem,
	encodedTokens,
	escapeHtml,
	type MarkdownAnalysis,
	replaceTokens,
	type TokenOutput,
	tokensIn,
	transformHtml,
} from "./markdown.ts";
import { riskSentenceOf } from "./risk-sentence.ts";
import { staleUnverifiableReasons } from "./stale.ts";
import { answerProblems } from "./structure.ts";
import type { FactsData, GlossaryData, GlossaryPointerData, LearnData } from "./schema.ts";

export type ContentType = "learn" | "glossary";

/** A collection entry as Astro returns it, reduced to what this module reads. */
export interface ContentEntry<Data> {
	id: string;
	filePath?: string;
	data: Data;
	body?: string;
	/** The body as Astro rendered it; the build always passes it (collections.ts), node tests may leave it out. */
	rendered?: { html: string };
}

export type DocumentData = LearnData | GlossaryData;

export interface ContentInput {
	learn: readonly ContentEntry<LearnData>[];
	glossary: readonly ContentEntry<GlossaryData>[];
	facts: readonly ContentEntry<FactsData>[];
	pointers: readonly ContentEntry<GlossaryPointerData>[];
	values: ValueSource;
	now: Date;
	/** Which files to report: the real ones under src/content/, or the fixtures. Checks always see both. */
	scope: "real" | "fixture";
	/** Every id the article and term templates write (template-ids.ts); a rendered body may not use one. */
	templateIds: readonly string[];
	/** False when `now` is not the build's clock: a `dataAsOf` after it is then no mistake. */
	checkDataDays?: boolean;
	/**
	 * The absolute directories body images are read from, public/ first (images.ts); the build always gives them
	 * (collections.ts: public/, and the fixture root's public/ while the fixture switch is on). Without them (node
	 * tests) body images are not read: no size, no check.
	 */
	imageRoots?: readonly string[];
}

/** One file, checked. */
export interface ContentDocument {
	type: ContentType;
	key: string;
	slug: string;
	locale: LocaleCode;
	filePath: string;
	fixture: boolean;
	data: DocumentData;
	body: string;
	analysis: MarkdownAnalysis;
	/** Token ids of title, description, key points, aliases and body. */
	tokens: string[];
	/** The pixel size of every body image, by `src` (images.ts); empty when the images were not read. */
	images: ReadonlyMap<string, ImageSize>;
	/** Body images the build shows but would not publish as they are (imageQualityProblems()); a build warning. */
	imageWarnings: string[];
}

export interface ContentReport {
	pages: ProvidedPage[];
	documents: ContentDocument[];
	warnings: string[];
	/**
	 * Called by the provider in its onResolved hook (work package B's registry): sets the fingerprint of each of its
	 * resolved pages (`provider` is its id) to the valuesHash of what the page finally shows, the titles of only those
	 * related pages that are generated in its language (integration round 2, C important 1). Before resolution the
	 * report cannot know which related pages will be generated, so `pages` counts every related title.
	 */
	settleFingerprints(publication: Publication, provider: string): void;
}

export const FIXTURE_PREFIX = "fixture-";
export const EDITORIAL_POLICY_SLUG = "editorial-policy";
/** With the fixture switch on, the fixture site's editorial policy stands in for the real one. */
export const FIXTURE_EDITORIAL_POLICY_SLUG = "fixture-c-editorial-policy";
const DAY = 24 * 60 * 60 * 1000;

export class ContentError extends Error {
	constructor(problems: readonly string[]) {
		super(`learn and glossary content has ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n- ${problems.join("\n- ")}`);
		this.name = "ContentError";
	}
}

function frontMatterTexts(data: DocumentData): string[] {
	const texts = [data.title, data.description, ...(data.keyPoints ?? [])];
	if ("aliases" in data) texts.push(...data.aliases);
	return texts;
}

/** A token's output in this language: the formatted value, numbers isolated left to right in running text. */
export function tokenOutput(locale: string, values: ValueSource): (id: string) => TokenOutput {
	return (id) => {
		const text = formatValue(id, readValue(id, values), locale);
		const html = NUMERIC_KINDS.includes(getValueDefinition(id).kind) ? `<bdi dir="ltr">${escapeHtml(text)}</bdi>` : escapeHtml(text);
		return { text, html };
	};
}

function readDocument(
	type: ContentType,
	entry: ContentEntry<DocumentData>,
	input: Pick<ContentInput, "templateIds" | "values" | "imageRoots">,
	problems: string[],
): ContentDocument | null {
	const { templateIds, values } = input;
	const filePath = entry.filePath ?? `(${type} ${entry.id})`;
	const where = (message: string) => problems.push(`${filePath}: ${message}`);
	const firstProblem = problems.length;
	const parts = entry.id.split("/");
	if (parts.length !== 2) {
		where(`must be src/content/${type}/<${type === "learn" ? "slug" : "term"}>/<locale file>.md`);
		return null;
	}
	const [slug, file] = parts as [string, string];
	const { data } = entry;
	if (data.id !== slug) where(`id "${data.id}" differs from its directory "${slug}"`);
	const expectedFile = getLocale(data.locale).file;
	if (file !== expectedFile) where(`a ${data.locale} file is named ${expectedFile}.md, not ${file}.md`);
	const fixture = isFixtureFile(entry.filePath);
	if (fixture !== slug.startsWith(FIXTURE_PREFIX)) {
		where(fixture ? `fixture slugs start with "${FIXTURE_PREFIX}"` : `"${FIXTURE_PREFIX}" slugs are for test fixtures only`);
	}
	const body = entry.body ?? "";
	const source = analyzeMarkdown(body);
	// The rendered body decides the structure (structure.ts, shared with work package F's checker); the source reading
	// stands in only when no rendered HTML is given (node tests). The build always gives it (collections.ts).
	const rendered = entry.rendered === undefined ? null : checkRenderedHtml(entry.rendered.html, source);
	const analysis: MarkdownAnalysis =
		rendered === null ? source : { ...source, anchors: rendered.anchors, filledSections: rendered.filledSections, problems: source.tokenProblems };
	for (const problem of analysis.problems) where(problem);
	const fromFrontMatter = frontMatterTexts(data).map((text) => tokensIn(text));
	for (const { malformed } of fromFrontMatter) {
		for (const fragment of malformed) where(`malformed value token "${fragment}" in the front matter`);
	}
	for (const text of frontMatterTexts(data)) {
		for (const fragment of encodedTokens(text, false)) where(`${encodedTokenProblem(fragment)} (front matter)`);
	}
	for (const problem of rendered?.problems ?? []) where(problem);
	const tokens = [...fromFrontMatter.flatMap(({ tokens: found }) => found), ...analysis.tokens];
	for (const id of new Set(tokens)) {
		if (!hasValue(id)) where(`value token "${id}" is not registered in src/lib/values/registry.ts`);
	}
	// Repeated ids are looked for in the final HTML, as the page shows it in this language: tokens have their values.
	if (entry.rendered !== undefined) {
		let final: string | null = null;
		try {
			const body = transformHtml(entry.rendered.html, tokenOutput(data.locale, values));
			final = `<p>${body.lead}</p>${body.rest}`;
		} catch (error) {
			// An unknown token or a missing first paragraph is reported above; anything else is reported here.
			if (problems.length === firstProblem) where(`rendering the body: ${(error as Error).message}`);
		}
		if (final !== null) for (const problem of checkFinalIds(final, templateIds)) where(problem);
	}
	// Body images: a missing, unreadable or non-local one fails the build; a flat or narrow one is a warning here and a
	// problem of the content checker (images.ts).
	let images = new Map<string, ImageSize>();
	const imageWarnings: string[] = [];
	if (entry.rendered !== undefined && input.imageRoots !== undefined) {
		const read = readBodyImages(entry.rendered.html, input.imageRoots);
		for (const problem of read.problems) where(problem.message);
		images = read.sizes;
		for (const [src, size] of images) imageWarnings.push(...imageQualityProblems(src, size).map((problem) => `${filePath}: ${problem}`));
	}
	for (const problem of answerProblems(data.answers, analysis)) where(problem);
	return {
		type,
		key: `${type}/${slug}`,
		slug,
		locale: data.locale,
		filePath,
		fixture,
		data,
		body,
		analysis,
		tokens,
		images,
		imageWarnings,
	};
}

function sameMembers(a: readonly string[], b: readonly string[]): boolean {
	const left = [...a].sort();
	const right = [...b].sort();
	return left.length === right.length && left.every((value, index) => value === right[index]);
}

function factExpired(validUntil: string, now: Date): boolean {
	return now.getTime() >= Date.parse(`${validUntil}T00:00:00Z`) + DAY;
}

interface FactsState {
	reason: IneligibleReason | null;
	warnings: string[];
}

function evaluateFacts(table: FactsData, values: ValueSource, now: Date, filePath: string): FactsState {
	let expired = false;
	let changed = false;
	const warnings: string[] = [];
	for (const fact of table.facts) {
		const isExpired = factExpired(fact.validUntil, now);
		const isChanged =
			fact.dependsOn.length > 0 && valuesFingerprint(fact.dependsOn, values).fingerprint !== fact.checkedValues;
		if (fact.critical) {
			expired ||= isExpired;
			changed ||= isChanged;
		} else {
			if (isExpired) warnings.push(`${filePath}: fact ${fact.id} expired on ${fact.validUntil}; review it`);
			if (isChanged) warnings.push(`${filePath}: fact ${fact.id} depends on values that changed; review it`);
		}
	}
	if (expired) return { reason: "critical-fact-expired", warnings };
	if (changed) return { reason: "value-changed", warnings };
	return { reason: null, warnings };
}

/** The text of a front matter field with tokens swapped for their values in this language. */
export function formatText(text: string, locale: string, values: ValueSource): string {
	return replaceTokens(text, (id) => ({ text: formatValue(id, readValue(id, values), locale), html: "" }), false);
}

/** The language of a file's original: its `sourceLocale`, English when it has none. "English" below is that original. */
export function sourceLocaleOf(data: DocumentData): LocaleCode {
	return data.sourceLocale ?? DEFAULT_LOCALE;
}

/** The original among the files of one page, when it is there. */
function sourceOf(locales: ReadonlyMap<string, ContentDocument> | undefined): ContentDocument | undefined {
	return [...(locales?.values() ?? [])].find((document) => document.locale === sourceLocaleOf(document.data));
}

/** Checks every article and term and reports the files in `scope`. Throws a ContentError listing every problem. */
export function buildContentReport(input: ContentInput): ContentReport {
	const problems: string[] = [];
	const warnings: string[] = [];
	const documents = [
		...input.learn.map((entry) => readDocument("learn", entry, input, problems)),
		...input.glossary.map((entry) => readDocument("glossary", entry, input, problems)),
	].filter((document): document is ContentDocument => document !== null);
	for (const document of documents) if (document.fixture === (input.scope === "fixture")) warnings.push(...document.imageWarnings);

	const byKey = new Map<string, Map<string, ContentDocument>>();
	for (const document of documents) {
		const locales = byKey.get(document.key) ?? new Map<string, ContentDocument>();
		locales.set(document.locale, document);
		byKey.set(document.key, locales);
	}

	const facts = new Map<string, { table: FactsData; filePath: string }>();
	for (const entry of input.facts) {
		const filePath = entry.filePath ?? `(facts ${entry.id})`;
		if (entry.data.key !== entry.id) {
			problems.push(`${filePath}: key "${entry.data.key}" must be "${entry.id}" (facts/learn/<slug>.json, facts/glossary/<term>.json)`);
			continue;
		}
		if (!byKey.has(entry.id)) problems.push(`${filePath}: no ${entry.id} article or term to go with this facts table`);
		facts.set(entry.id, { table: entry.data, filePath });
	}

	const glossaryKeys = new Set(documents.filter((document) => document.type === "glossary").map((document) => document.key));
	for (const pointer of input.pointers) {
		const filePath = pointer.filePath ?? `(glossary pointer ${pointer.id})`;
		if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pointer.id)) problems.push(`${filePath}: name the file <term>.json`);
		if (isFixtureFile(pointer.filePath) !== pointer.id.startsWith(FIXTURE_PREFIX)) {
			problems.push(`${filePath}: fixture pointers, and only they, start with "${FIXTURE_PREFIX}"`);
		}
		if (glossaryKeys.has(`glossary/${pointer.id}`)) {
			problems.push(`${filePath}: "${pointer.id}" has a term page; a pointer is only for a term without one`);
		}
		const target = sourceOf(byKey.get(pointer.data.target));
		if (target && !target.analysis.anchors.includes(pointer.data.anchor)) {
			problems.push(`${filePath}: ${pointer.data.target} has no section "${pointer.data.anchor}"`);
		}
	}

	const pages: ProvidedPage[] = [];
	for (const [key, locales] of byKey) {
		const sources = new Set([...locales.values()].map((document) => sourceLocaleOf(document.data)));
		if (sources.size > 1) {
			for (const document of locales.values()) {
				problems.push(`${document.filePath}: sourceLocale ${sourceLocaleOf(document.data)} differs from another ${key} file's; every file of a page names the same original`);
			}
			continue;
		}
		// The page's type, not its language, decides its risk sentence: a translation that printed the other one would
		// tell its readers about a different product (risk-sentence.ts).
		const risks = new Set([...locales.values()].map((document) => riskSentenceOf(document.data)));
		if (risks.size > 1) {
			for (const document of locales.values()) {
				problems.push(`${document.filePath}: riskSentence ${riskSentenceOf(document.data)} differs from another ${key} file's; every file of a page prints the same risk sentence`);
			}
		}
		const english = sourceOf(locales);
		if (!english) {
			const language = [...sources][0] === DEFAULT_LOCALE ? "an English" : `the ${[...sources][0]}`;
			for (const document of locales.values()) problems.push(`${document.filePath}: translation without ${language} ${key} file`);
			continue;
		}
		for (const document of locales.values()) {
			const day = "dataAsOf" in document.data ? document.data.dataAsOf : undefined;
			// A day can begin up to 14 hours before it does in UTC.
			if (input.checkDataDays !== false && day !== undefined && Date.parse(`${day}T00:00:00Z`) > input.now.getTime() + 14 * 60 * 60 * 1000) problems.push(`${document.filePath}: dataAsOf ${day} is in the future`);
		}
		const factsEntry = facts.get(key);
		if (!factsEntry) {
			problems.push(`${english.filePath}: no facts table; add src/content/facts/${key}.json`);
			continue;
		}
		if (factsEntry.table.revision !== english.data.revision) {
			problems.push(
				`${factsEntry.filePath}: revision ${factsEntry.table.revision} differs from the English file's ${english.data.revision}`,
			);
		}
		for (const fact of factsEntry.table.facts) {
			for (const anchor of fact.anchors) {
				if (!english.analysis.anchors.includes(anchor)) {
					problems.push(`${factsEntry.filePath}: fact ${fact.id} names anchor "${anchor}", not an H2 of the English file`);
				}
			}
		}
		const state = evaluateFacts(factsEntry.table, input.values, input.now, factsEntry.filePath);
		if (english.fixture === (input.scope === "fixture")) warnings.push(...state.warnings);

		for (const document of locales.values()) {
			let reason = state.reason;
			const translatedFrom = document.locale === english.locale ? null : (document.data.translatedFrom ?? null);
			if (translatedFrom !== null) {
				if (translatedFrom > english.data.revision) {
					problems.push(
						`${document.filePath}: translatedFrom ${translatedFrom} is above the English revision ${english.data.revision}`,
					);
				}
				if (translatedFrom === english.data.revision) {
					if (!sameMembers(document.analysis.anchors, english.analysis.anchors)) {
						problems.push(
							`${document.filePath}: anchors [${document.analysis.anchors.join(", ")}] differ from the English file's [${english.analysis.anchors.join(", ")}]`,
						);
					}
					if (!sameMembers(document.tokens, english.tokens)) {
						problems.push(
							`${document.filePath}: value tokens [${document.tokens.join(", ")}] differ from the English file's [${english.tokens.join(", ")}]`,
						);
					}
				}
				if (reason === null && translatedFrom < factsEntry.table.criticalChangedInRevision) reason = "stale-critical";
				// Contract §4.4 (2026-11-30): a stale translation that cannot be checked against the current table is
				// suppressed, by the one function the content checker reports it with (stale.ts).
				if (
					reason === null &&
					staleUnverifiableReasons({
						translatedFrom,
						englishRevision: english.data.revision,
						translationAnchors: document.analysis.anchors,
						englishAnchors: english.analysis.anchors,
						facts: factsEntry.table.facts,
					}).length > 0
				) {
					reason = "stale-unverifiable";
				}
			}
			if (document.fixture !== (input.scope === "fixture")) continue;
			const answers: PageAnswer[] = document.data.answers.map((answer) => ({ group: answer.group, anchor: answer.anchor }));
			pages.push({
				key,
				type: document.type,
				locale: document.locale,
				path: localePath(document.locale, `/${key}/`),
				title: safeFormat(() => formatText(document.data.title, document.locale, input.values), problems, document),
				indexable: true,
				eligible: reason === null,
				ineligibleReason: reason,
				revision: document.data.revision,
				translatedFrom,
				sourceLocale: english.locale,
				fingerprint: safeFormat(() => valuesHash(shownTokens(document, byKey).filter(hasValue), input.values), problems, document),
				answers,
				hreflangGroup: key,
			});
		}
	}
	if (problems.length > 0) throw new ContentError(problems);
	return {
		pages,
		documents: documents.filter((document) => document.fixture === (input.scope === "fixture")),
		warnings,
		settleFingerprints(publication, provider) {
			for (const page of publication.pages) {
				if (page.provider !== provider || page.fingerprint === null) continue;
				const document = byKey.get(page.key)?.get(page.locale);
				if (document === undefined) continue;
				const shown = shownTokens(document, byKey, (key) => publication.isGenerated(key, page.locale));
				page.fingerprint = valuesHash(shown.filter(hasValue), input.values);
			}
		},
	};
}

/**
 * The tokens whose values the page shows: its own (title, description, key points, aliases, body) and those of the
 * titles its related block prints, one link per related article or term of this language that is generated (view.ts
 * prints their formatted titles; `generated` tells which are, once the registry has resolved the pages, see
 * settleFingerprints(); without it every related page counts).
 */
function shownTokens(
	document: ContentDocument,
	byKey: ReadonlyMap<string, ReadonlyMap<string, ContentDocument>>,
	generated: (key: string) => boolean = () => true,
): string[] {
	const related = document.data.related.filter(generated).flatMap((key) => {
		const other = byKey.get(key)?.get(document.locale);
		return other === undefined ? [] : tokensIn(other.data.title).tokens;
	});
	return [...document.tokens, ...related];
}

function safeFormat(run: () => string, problems: string[], document: ContentDocument): string {
	try {
		return run();
	} catch (error) {
		problems.push(`${document.filePath}: ${(error as Error).message}`);
		return "";
	}
}

/** Stale translations (§7) of these keys whose English revision is more than 14 days old at `now`. */
export function staleWarnings(publication: Publication, keys: ReadonlySet<string>, now: Date): string[] {
	const warnings: string[] = [];
	for (const page of publication.pages) {
		if (!page.stale || !page.generated || !keys.has(page.key)) continue;
		const revisionAt = publication.get(page.key, page.sourceLocale)?.ledger?.revisionAt;
		if (revisionAt === undefined) continue;
		// More than 14 days to the millisecond; the message rounds down to whole days.
		const elapsed = now.getTime() - Date.parse(revisionAt);
		const days = Math.floor(elapsed / DAY);
		if (elapsed > 14 * DAY) {
			warnings.push(
				`${page.key} (${page.locale}) is still translated from revision ${page.translatedFrom}; the English file has been newer for ${days} days (since ${revisionAt})`,
			);
		}
	}
	return warnings;
}
