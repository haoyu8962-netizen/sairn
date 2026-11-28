// Checks of the website copy rules on built market pages (work package D; rule numbers of docs/website-plan.md §9):
// R1 deployer and not-reviewed statement in the same block, R2 not shares (and for Pre-IPO not an IPO allocation),
// R4 a 24/7 claim with the closed-market pricing note, R5 no leverage multiple or cross margin, R6 every link into the
// terminal inside a [data-cta-group] that carries the risk sentence. Each check returns a list of problems, so the
// tests can show that a mutated page fails it. The sentences come from the page locale's dictionaries.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BRAND_NAME } from "../src/config/brand.ts";
import { getLocale } from "../src/i18n/locales.ts";
import { byName, closest, findAll, hasAttr, normalizedText, walk } from "./built/html.mjs";

const UI_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../src/i18n/ui");

function dictionary(namespace, locale) {
	const file = resolve(UI_ROOT, namespace, `${getLocale(locale).file}.json`);
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return JSON.parse(readFileSync(resolve(UI_ROOT, namespace, "en.json"), "utf8"));
	}
}

/** The locale's sentences the checks look for. */
export function ruleSentences(locale) {
	const markets = dictionary("markets", locale);
	const common = dictionary("common", locale);
	const english = dictionary("common", "en");
	const tail = (key) => {
		const text = markets[key];
		return text.slice(text.indexOf("{brand}")).replace("{brand}", BRAND_NAME);
	};
	return {
		notReviewed: tail("deployer.notReviewed"),
		notReviewedMany: tail("deployer.notReviewedMany"),
		notShares: markets["whatItIs.notShares"],
		overviewNotShares: markets["overview.notShares"],
		notIpo: markets["whatItIs.notIpo"],
		closedPricing: markets["howItWorks.closed"],
		risk: common["risk.sentence"] ?? english["risk.sentence"],
	};
}

const AROUND_THE_CLOCK = /24\/7|around the clock/i;
const LEVERAGE_MULTIPLE = /(?<![\w.×])\d+(?:[.,]\d+)?\s?[x×](?![\w.])/i;
const LEVERAGE_WORDS = /\b(?:full|max|maximum) leverage\b|\bleverage multiplier\b/i;
const CROSS_MARGIN = /cross[\s-]?margin|\b(?:same|shared) margin\b/i;
const TERMINAL_LINK = (element) => element.name === "a" && /[?&]utm_source=website(?:&|$)/.test(element.attrs.href ?? "");

function main(document) {
	return findAll(document, byName("main"))[0] ?? null;
}

function blockOf(node) {
	return closest(node, byName("section")) ?? closest(node, byName("main"));
}

function textNodes(root, predicate) {
	const found = [];
	walk(root, (node) => {
		if (node.type !== "text" || !predicate(node.value)) return;
		if (closest(node, (element) => ["script", "style", "title", "head"].includes(element.name))) return;
		found.push(node);
	});
	return found;
}

/** R1: a block that names a deployer says the brand does not review it; a HIP-3 row names its deployer. */
export function deployerProblems(document, { locale, deployers }) {
	const body = main(document);
	if (!body) return ["no <main>"];
	const sentences = ruleSentences(locale);
	const problems = [];
	const names = Object.values(deployers);
	for (const node of textNodes(body, (value) => names.some((name) => value.includes(name)))) {
		const block = blockOf(node);
		const text = normalizedText(block);
		if (!text.includes(sentences.notReviewed) && !text.includes(sentences.notReviewedMany)) {
			problems.push(`R1: "${node.value.trim().slice(0, 60)}" names a deployer in a block without the not-reviewed statement`);
		}
	}
	for (const row of findAll(body, hasAttr("data-market-row"))) {
		const coin = row.attrs["data-market-coin"] ?? "";
		if (!coin.includes(":")) continue;
		const name = deployers[coin.slice(0, coin.indexOf(":"))];
		if (!name || !normalizedText(row).includes(name)) problems.push(`R1: the row of ${coin} does not name its deployer`);
	}
	return problems;
}

/** R2 on a market page of a stock or Pre-IPO contract. */
export function sharesProblems(document, { locale, name }) {
	const body = main(document);
	const marketClass = body?.attrs["data-market-class"];
	if (marketClass !== "stocks" && marketClass !== "preipo") return [];
	const sentences = ruleSentences(locale);
	const has = (id, sentence) => {
		const section = findAll(body, (element) => element.attrs.id === id)[0];
		return section !== undefined && normalizedText(section).includes(sentence);
	};
	const problems = [];
	if (!has("overview", sentences.overviewNotShares)) problems.push("R2: the overview does not say the contract is not a share");
	if (!has("what-it-is", sentences.notShares)) problems.push("R2: what-it-is does not say the contract is not a share");
	if (marketClass === "preipo" && !has("what-it-is", sentences.notIpo)) {
		problems.push("R2: a Pre-IPO page does not say it is not an IPO allocation and is cash-settled");
	}
	for (const node of textNodes(body, (value) => value.includes(name))) {
		const text = normalizedText(blockOf(node));
		if (!text.includes(sentences.notShares) && !text.includes(sentences.overviewNotShares)) {
			problems.push(`R2: "${node.value.trim().slice(0, 60)}" names the company in a block without the not-shares statement`);
		}
	}
	return problems;
}

/** R4: a 24/7 claim sits with the closed-market pricing note. */
export function closedPricingProblems(document, { locale }) {
	const body = main(document);
	if (!body) return [];
	const { closedPricing } = ruleSentences(locale);
	return textNodes(body, (value) => AROUND_THE_CLOCK.test(value))
		.filter((node) => !normalizedText(blockOf(node)).includes(closedPricing))
		.map((node) => `R4: "${node.value.trim().slice(0, 60)}" has no closed-market pricing note in its block`);
}

/** R5: no leverage multiple, no leverage limits, no cross or shared margin. */
export function leverageProblems(document) {
	const body = main(document);
	if (!body) return [];
	const text = normalizedText(body);
	const problems = [];
	for (const pattern of [LEVERAGE_MULTIPLE, LEVERAGE_WORDS, CROSS_MARGIN]) {
		const match = pattern.exec(text);
		if (match) problems.push(`R5: "${match[0]}"`);
	}
	return problems;
}

/** R6: every link into the terminal sits in a [data-cta-group] with the risk sentence; the header carries none. */
export function riskProblems(document, { locale }) {
	const { risk } = ruleSentences(locale);
	const problems = [];
	for (const link of findAll(document, TERMINAL_LINK)) {
		if (closest(link, byName("header"))) continue;
		const group = closest(link, hasAttr("data-cta-group"));
		if (!group) problems.push(`R6: ${link.attrs.href} is outside any [data-cta-group]`);
		else if (!normalizedText(group).includes(risk)) problems.push(`R6: the [data-cta-group] around ${link.attrs.href} has no risk sentence`);
	}
	return problems;
}

export function allRuleProblems(document, options) {
	return [
		...deployerProblems(document, options),
		...(options.name ? sharesProblems(document, options) : []),
		...closedPricingProblems(document, options),
		...leverageProblems(document),
		...riskProblems(document, options),
	];
}
