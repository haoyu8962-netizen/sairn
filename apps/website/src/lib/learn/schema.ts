// Schemas of the four content collections (shared contract §4, §5) and of the glossary pointers. content.config.ts
// uses them for the build; tests run them in node. Astro reports a failing entry with its file and the field path,
// and the build stops. Checks that need more than one file (anchors against the English source, facts against the
// article, pairing with the ledger) are in pages.ts. Market Q&A has only its single-file checks here, its value tokens
// among them; comparing its anchors with the English file and finding hard-coded numbers in its answers belong to
// work package D's provider and F's checker (docs/content-format.md, "市场页问答").

import { z } from "astro/zod";
import { hasFeatureClaim } from "../../config/feature-claims.ts";
import { LOCALE_CODES } from "../../i18n/locales.ts";
import { CANONICAL_NUMBER_PATTERN } from "../values/fingerprint.ts";
import { hasValue, VALUE_ID_PATTERN } from "../values/registry.ts";
import { aliasProblems, normalizeAlias } from "./aliases.ts";
import { rawHtmlIn } from "./html.ts";
import { keyPointProblem, keyPointProblems } from "./key-points.ts";
import { encodedTokenProblem, encodedTokens, tokensIn } from "./markdown.ts";
import { RISK_SENTENCES } from "./risk-sentence.ts";

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ANCHOR_PATTERN = /^[a-z0-9-]+$/;
export const QA_ANCHOR_PATTERN = /^qa-[a-z0-9-]+$/;
export const RULE_PATTERN = /^R(?:[1-9]|1[0-4])$/;
/** A page key a `related` entry may name: `learn/<slug>`, `glossary/<term>`, `markets/<slug>` or a directory page. */
export const PAGE_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HEX64_PATTERN = /^[0-9a-f]{64}$/;
/** A number in the canonical form of the value fingerprint (contract §4.4): one pattern, in src/lib/values/fingerprint.ts. */
export { CANONICAL_NUMBER_PATTERN };

const text = z.string().trim().min(1);
const slug = z.string().regex(SLUG_PATTERN, "lowercase a-z, 0-9 and single hyphens");
const locale = z.enum(LOCALE_CODES);
const revision = z.number().int().min(1);
const rules = z.array(z.string().regex(RULE_PATTERN, "a website copy rule R1–R14")).refine(unique, "repeated rule");
const claims = z
	.array(z.string().min(1))
	.refine(unique, "repeated claim")
	.superRefine((ids, context) => {
		for (const [index, id] of ids.entries()) {
			if (!hasFeatureClaim(id)) {
				context.addIssue({
					code: "custom",
					path: [index],
					message: `feature claim "${id}" is not in src/config/feature-claims.ts`,
				});
			}
		}
	});
/** Key points: plain text with `**bold**` as the only markup (key-points.ts, the check F's checker reports too). */
const keyPoints = z
	.array(text)
	.min(3)
	.max(5)
	.superRefine((points, context) => {
		for (const [index, point] of points.entries()) {
			const problems = keyPointProblems(point);
			if (problems.length > 0) context.addIssue({ code: "custom", path: [index], message: keyPointProblem(point, problems) });
		}
	});
const answers = z.array(
	z.strictObject({ group: text, anchor: z.string().regex(ANCHOR_PATTERN, "anchors use a-z, 0-9 and -") }),
);

/**
 * A question or answer of market Q&A: its value tokens are well formed and registered, and none is written with
 * character references or escapes (D may render the text as HTML or Markdown; the same token rules as articles). It is
 * plain text: raw HTML fails the file (rawHtmlIn(), the function F's checker reports as structure: an HTML node of the
 * Markdown tree Sätteri parses, the judgment of an article's body; integration round 3, C important 3), so `<div
 * title==value>` fails and `x <y ≤ z > w` and `<x-café>Note</x-café>` are text). The page prints the text with its character
 * references decoded (splitTokens()), as a browser would.
 */
const qaText = text.superRefine((value, context) => {
	const { tokens, malformed } = tokensIn(value);
	for (const id of new Set(tokens)) {
		if (!hasValue(id)) context.addIssue({ code: "custom", message: `value token "${id}" is not registered in src/lib/values/registry.ts` });
	}
	for (const fragment of malformed) context.addIssue({ code: "custom", message: `malformed value token "${fragment}"; write {{value:<id>}}` });
	for (const fragment of encodedTokens(value, true)) context.addIssue({ code: "custom", message: encodedTokenProblem(fragment) });
	const tag = rawHtmlIn(value);
	if (tag !== null) context.addIssue({ code: "custom", message: `raw HTML ${JSON.stringify(tag)}: questions and answers are plain text, without HTML tags or comments` });
});

function unique(values: readonly unknown[]): boolean {
	return new Set(values).size === values.length;
}

function day(): z.ZodString {
	return z
		.string()
		.regex(DAY_PATTERN, "YYYY-MM-DD")
		.refine((value) => {
			const time = Date.parse(`${value}T00:00:00Z`);
			return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
		}, "not a real date");
}

/** The front matter fields articles and terms share (§4.1). */
const shared = {
	id: slug,
	locale,
	// The language of the original, English when left out (operator decision 2026-12-17). Every file of a page says the same.
	sourceLocale: locale.optional(),
	title: text,
	description: text,
	revision,
	translatedFrom: revision.optional(),
	rules,
	claims,
	answers,
	related: z.array(z.string().regex(PAGE_KEY_PATTERN, "a page key such as learn/<slug>")).refine(unique, "repeated key"),
	nativeReviewed: z.boolean(),
};

function translationRule(data: { locale: string; sourceLocale?: string; translatedFrom?: number }, context: z.RefinementCtx): void {
	const source = data.sourceLocale ?? "en";
	if (data.locale === source && data.translatedFrom !== undefined) {
		context.addIssue({ code: "custom", path: ["translatedFrom"], message: source === "en" ? "English files have no translatedFrom" : `the ${source} original has no translatedFrom` });
	}
	if (data.locale !== source && data.translatedFrom === undefined) {
		context.addIssue({ code: "custom", path: ["translatedFrom"], message: "a translation needs translatedFrom" });
	}
}

function answerRule(data: { answers: readonly { group: string; anchor: string }[] }, context: z.RefinementCtx): void {
	const groups = data.answers.map((answer) => answer.group);
	if (!unique(groups)) context.addIssue({ code: "custom", path: ["answers"], message: "a group is answered twice" });
}

export const learnSchema = z
	.strictObject({
		...shared,
		keyPoints,
		// The day the hand-written numbers of the article are from; the content checker holds the body to it.
		dataAsOf: day().optional(),
		// Which risk sentence the page prints (risk-sentence.ts): "spot" for a coin or spot page, "perpetuals" (also
		// when left out) otherwise. Not the risk level, which the content checker judges.
		riskSentence: z.enum(RISK_SENTENCES).optional(),
	})
	.superRefine(translationRule)
	.superRefine(answerRule);

export const glossarySchema = z
	.strictObject({
		...shared,
		keyPoints: keyPoints.optional(),
		// Normalised and checked by the function F's checker calls too (aliases.ts): trimmed, NFC, no repeats.
		aliases: z
			.array(z.string())
			.superRefine((names, context) => {
				for (const problem of aliasProblems(names)) context.addIssue({ code: "custom", message: `${problem}; aliases are distinct non-empty names` });
			})
			.transform((names) => names.map(normalizeAlias))
			.default([]),
	})
	.superRefine(translationRule)
	.superRefine(answerRule);

const fact = z
	.strictObject({
		id: text,
		critical: z.boolean(),
		checkedOn: day(),
		validUntil: day(),
		anchors: z.array(z.string().regex(ANCHOR_PATTERN, "anchors use a-z, 0-9 and -")),
		dependsOn: z
			.array(z.string().regex(VALUE_ID_PATTERN, "a value token id"))
			.refine(unique, "repeated value id")
			.superRefine((ids, context) => {
				for (const [index, id] of ids.entries()) {
					if (!hasValue(id)) {
						context.addIssue({ code: "custom", path: [index], message: `value token "${id}" is not registered` });
					}
				}
			}),
		checkedValues: z.string().regex(HEX64_PATTERN, "a lowercase SHA-256 hex fingerprint").optional(),
		// Contract §4.4 (2026-11-29): the numbers in the fact's condition and value, written by the driver script from the
		// full facts table; the content checker (work package F) allows only these in the sections the fact anchors.
		numbers: z
			.array(
				z
					.string()
					.regex(CANONICAL_NUMBER_PATTERN, 'a number in canonical form, written as a string (e.g. "1000", "0.045", "-2.5")'),
			)
			.refine(unique, "repeated number")
			.optional(),
	})
	.superRefine((data, context) => {
		if (data.dependsOn.length > 0 && data.checkedValues === undefined) {
			context.addIssue({ code: "custom", path: ["checkedValues"], message: "a fact with dependsOn needs checkedValues" });
		}
		if (data.dependsOn.length === 0 && data.checkedValues !== undefined) {
			context.addIssue({ code: "custom", path: ["checkedValues"], message: "a fact without dependsOn has no checkedValues" });
		}
		if (data.validUntil < data.checkedOn) {
			context.addIssue({ code: "custom", path: ["validUntil"], message: "validUntil is before checkedOn" });
		}
	});

export const factsSchema = z
	.strictObject({
		key: z.string().regex(/^(?:learn|glossary)\/[a-z0-9]+(?:-[a-z0-9]+)*$/, "learn/<slug> or glossary/<term>"),
		revision,
		criticalChangedInRevision: z.number().int().min(0),
		facts: z.array(fact),
	})
	.superRefine((data, context) => {
		if (data.criticalChangedInRevision > data.revision) {
			context.addIssue({
				code: "custom",
				path: ["criticalChangedInRevision"],
				message: "criticalChangedInRevision is above revision",
			});
		}
		if (!unique(data.facts.map((entry) => entry.id))) {
			context.addIssue({ code: "custom", path: ["facts"], message: "repeated fact id" });
		}
	});

export const marketQaSchema = z
	.strictObject({
		market: text,
		locale,
		revision,
		translatedFrom: revision.optional(),
		rules,
		claims,
		items: z
			.array(
				z.strictObject({
					group: text,
					anchor: z.string().regex(QA_ANCHOR_PATTERN, "Q&A anchors start with qa- and use a-z, 0-9 and -"),
					q: qaText,
					a: qaText,
				}),
			)
			.min(1),
	})
	.superRefine(translationRule)
	.superRefine((data, context) => {
		if (!unique(data.items.map((item) => item.anchor))) {
			context.addIssue({ code: "custom", path: ["items"], message: "repeated anchor" });
		}
	});

export const glossaryPointerSchema = z.strictObject({
	target: z.string().regex(/^learn\/[a-z0-9]+(?:-[a-z0-9]+)*$/, "learn/<slug>"),
	anchor: z.string().regex(ANCHOR_PATTERN, "anchors use a-z, 0-9 and -"),
	names: z
		.partialRecord(locale, z.array(text).min(1).refine(unique, "repeated name"))
		.refine((names) => names.en !== undefined, "names needs an English entry"),
});

export type LearnData = z.infer<typeof learnSchema>;
export type GlossaryData = z.infer<typeof glossarySchema>;
export type FactsData = z.infer<typeof factsSchema>;
export type MarketQaData = z.infer<typeof marketQaSchema>;
export type GlossaryPointerData = z.infer<typeof glossaryPointerSchema>;
