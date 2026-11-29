// Checks of the website copy rules on built market pages (work package D; rule numbers of docs/website-plan.md §9):
// R1 the deployer's full name and the not-reviewed statement on every HIP-3 row, group, category card, market page
// block and migration notice; R2 not shares on every company contract's row, overview, what-it-is and fact block, and
// for Pre-IPO not an IPO allocation, cash-settled; R4 a 24/7 claim with the closed-market pricing note in its block;
// R5 no leverage multiple or cross margin; R6 every link into the terminal inside the page-level [data-cta-group] that
// carries the risk sentence. Each check returns a list of problems, so the tests can show that a mutated page fails it.
//
// The sentences the checks look for are written here, not read from the `markets` dictionaries: a dictionary that
// loses half a sentence changes the page and would change the expectation with it. A locale the market pages render
// in needs its sentences here first (sentencesFor throws). The risk sentence is work package B's (`common`): English is
// written here, the other locales come from B's dictionary until F's per-locale checks join after the merge. Which
// markets are HIP-3, which deployer runs them and which are company contracts comes from the snapshot the test passes.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BRAND_NAME } from "../src/config/brand.ts";
import { getLocale } from "../src/i18n/locales.ts";
import { byName, closest, findAll, hasAttr, normalizedText, walk } from "./built/html.mjs";

const COMMON_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../src/i18n/ui/common");

/** Expected sentences per locale, fixed here. */
export const RULE_SENTENCES = {
	en: {
		notReviewedTail: `${BRAND_NAME} is the interface and does not review these markets.`,
		rowNotReviewed: `${BRAND_NAME} does not review this market.`,
		overviewNotShares: "It tracks a reference price; it is not a share and gives no ownership, dividend or voting rights in the company.",
		notShares: "It is not a share and gives no ownership, dividend or voting rights in the company.",
		rowNotShares: "Not a share; gives no ownership.",
		notIpo: "It is not an IPO allocation, and it is cash-settled.",
		rowNotIpo: "Not an IPO allocation; cash-settled.",
		closedPricing: "While the reference market is closed, the price comes from the deployer, not from the reference exchange.",
		risk: "Perpetuals use leverage; you can lose all of your margin.",
	},
	ja: {
		notReviewedTail: `${BRAND_NAME} はインターフェースであり、これらのマーケットを審査しません。`,
		rowNotReviewed: `${BRAND_NAME} はこのマーケットを審査しません。`,
		overviewNotShares: "参照価格に連動する契約で、株式ではなく、会社の所有権、配当、議決権は得られません。",
		notShares: "株式ではなく、会社の所有権、配当、議決権は得られません。",
		rowNotShares: "株式ではなく、所有権は得られません。",
		notIpo: "IPO の割当ではなく、現金で決済されます。",
		rowNotIpo: "IPO の割当ではなく、現金決済です。",
		closedPricing: "参照市場の休場中、価格は参照取引所ではなくデプロイヤーから来ます。",
		risk: null,
	},
};

function commonRisk(locale) {
	for (const file of [getLocale(locale).file, "en"]) {
		try {
			const text = JSON.parse(readFileSync(resolve(COMMON_ROOT, `${file}.json`), "utf8"))["risk.sentence"];
			if (text) return text;
		} catch {
			// The locale has no common dictionary yet; English is the fallback the pages render.
		}
	}
	throw new Error("no risk sentence in the common dictionary");
}

export function sentencesFor(locale) {
	const sentences = RULE_SENTENCES[locale];
	if (!sentences) throw new Error(`markets-html-rules.mjs has no expected sentences for ${locale}; add them before rendering it`);
	return { ...sentences, risk: sentences.risk ?? commonRisk(locale) };
}

/**
 * What the checks need to know about each listed market, from the snapshot: its dex, its deployer's full name (null
 * on the main dex) and whether it is a company contract (stocks, preipo) or a Pre-IPO one.
 */
export function marketFacts(snapshotDexes) {
	const markets = new Map();
	for (const dex of snapshotDexes) {
		for (const market of dex.markets) {
			const hip3 = dex.dex !== "";
			markets.set(market.coin, {
				dex: dex.dex,
				deployer: hip3 ? dex.fullName : null,
				category: market.category,
				company: hip3 && (market.category === "stocks" || market.category === "preipo"),
				preIpo: hip3 && market.category === "preipo",
			});
		}
	}
	return markets;
}

const AROUND_THE_CLOCK = /24\s?\/\s?7|around the clock/i;
const LEVERAGE_MULTIPLE = /(?<![\w.×])\d+(?:[.,]\d+)?\s?[x×](?![\w.])/i;
const LEVERAGE_TIMES = /\b\d+(?:[.,]\d+)?\s?(?:-\s?)?(?:times|fold)\b/i;
const LEVERAGE_WORDS = /\b(?:full|max|maximum) leverage\b|\bleverage multiplier\b|\bleverage of \d/i;
const CROSS_MARGIN = /cross[\s-]?margin|\b(?:same|shared) margin\b/i;
const TERMINAL_LINK = (element) => element.name === "a" && /[?&]utm_source=website(?:&|$)/.test(element.attrs.href ?? "");
const BLOCK = (element) => element.name === "section" || element.name === "main" || hasAttr("data-market-row")(element);

function main(document) {
	return findAll(document, byName("main"))[0] ?? null;
}

function blockOf(node) {
	return closest(node, BLOCK);
}

function byId(root, id) {
	return findAll(root, (element) => element.attrs.id === id)[0] ?? null;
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

function coinOfRow(row) {
	return row.attrs["data-market-coin"] ?? "";
}

/** R1 everywhere a HIP-3 market, group, card or notice appears. */
export function deployerProblems(document, { locale, markets }) {
	const body = main(document);
	if (!body) return ["no <main>"];
	const { notReviewedTail, rowNotReviewed } = sentencesFor(locale);
	const problems = [];
	const names = [...new Set([...markets.values()].flatMap((market) => (market.deployer ? [market.deployer] : [])))];
	const needs = (element, name, sentence, where) => {
		const text = element ? normalizedText(element) : "";
		if (!element) problems.push(`R1: ${where} is missing`);
		else if (!text.includes(name)) problems.push(`R1: ${where} does not name ${name}`);
		else if (!text.includes(sentence)) problems.push(`R1: ${where} names ${name} without the not-reviewed statement`);
	};
	// A block that names a deployer anywhere says the brand does not review it ("XYZ", not the XYZ of "XYZ100").
	const named = names.map((name) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u"));
	for (const node of textNodes(body, (value) => named.some((pattern) => pattern.test(value)))) {
		const text = normalizedText(blockOf(node));
		if (!text.includes(notReviewedTail) && !text.includes(rowNotReviewed)) {
			problems.push(`R1: "${node.value.trim().slice(0, 60)}" names a deployer in a block without the not-reviewed statement`);
		}
	}
	// Every HIP-3 row names its deployer and carries the statement itself.
	for (const row of findAll(body, hasAttr("data-market-row"))) {
		const market = markets.get(coinOfRow(row));
		if (!market) problems.push(`R1: the row of ${coinOfRow(row)} is not a listed market`);
		else if (market.deployer) needs(row, market.deployer, rowNotReviewed, `the row of ${coinOfRow(row)}`);
	}
	// Every group of HIP-3 rows names its deployer with the statement.
	for (const group of findAll(body, hasAttr("data-market-group"))) {
		const first = findAll(group, hasAttr("data-market-row"))[0];
		const market = first ? markets.get(coinOfRow(first)) : null;
		if (market?.deployer) needs(group, market.deployer, notReviewedTail, `the group ${group.attrs.id}`);
	}
	// Every category card names each HIP-3 deployer of its category with the statement, whether or not it renders it.
	for (const card of findAll(body, hasAttr("data-category-card"))) {
		const slug = card.attrs["data-category-card"];
		const category = slug === "pre-ipo" ? "preipo" : slug;
		// HIP-3 crypto markets have no card of their own (rules.ts categoryCardOf): the crypto card holds the main dex.
		const deployers = [
			...new Set(
				[...markets.values()]
					.filter((market) => market.deployer && market.category === category && category !== "crypto")
					.map((market) => market.deployer),
			),
		];
		for (const name of deployers) needs(card, name, notReviewedTail, `the category card ${slug}`);
	}
	// A HIP-3 market page: the first paragraph's block and the fact table's block; a notice of a HIP-3 contract.
	if (hasAttr("data-market-page")(body) || hasAttr("data-migration-notice")(body)) {
		const coin = body.attrs["data-market-coin"];
		const market = coin ? markets.get(coin) : null;
		if (!coin) problems.push("R1: the page does not say which market it is (data-market-coin)");
		else if (!market && hasAttr("data-market-page")(body)) problems.push(`R1: ${coin} is not a listed market`);
		else if (market?.deployer && hasAttr("data-market-page")(body)) {
			needs(byId(body, "overview"), market.deployer, notReviewedTail, "the overview");
			needs(byId(body, "facts"), market.deployer, notReviewedTail, "the fact table");
		} else if (hasAttr("data-migration-notice")(body)) {
			// The old contract has usually left the snapshot: its deployer is the one of its dex.
			const dex = coin.includes(":") ? coin.slice(0, coin.indexOf(":")) : "";
			const deployer = [...markets.values()].find((entry) => entry.dex === dex && entry.deployer)?.deployer;
			if (dex && !deployer) problems.push(`R1: the dex of ${coin} is not in the snapshot`);
			if (deployer) needs(body, deployer, notReviewedTail, "the migration notice");
		}
	}
	return problems;
}

/** R2 on every company contract's row and market page, and the Pre-IPO additions. */
export function sharesProblems(document, { locale, markets, name }) {
	const body = main(document);
	if (!body) return ["no <main>"];
	const sentences = sentencesFor(locale);
	const problems = [];
	const needs = (element, sentence, where) => {
		if (!element || !normalizedText(element).includes(sentence)) problems.push(`R2: ${where} does not say "${sentence}"`);
	};
	for (const row of findAll(body, hasAttr("data-market-row"))) {
		const market = markets.get(coinOfRow(row));
		if (market?.company) needs(row, sentences.rowNotShares, `the row of ${coinOfRow(row)}`);
		if (market?.preIpo) needs(row, sentences.rowNotIpo, `the row of ${coinOfRow(row)}`);
	}
	if (hasAttr("data-market-page")(body)) {
		const market = markets.get(body.attrs["data-market-coin"] ?? "");
		if (market?.company) {
			needs(byId(body, "overview"), sentences.overviewNotShares, "the overview");
			needs(byId(body, "what-it-is"), sentences.notShares, "what-it-is");
			needs(byId(body, "facts"), sentences.notShares, "the fact table");
		}
		if (market?.preIpo) {
			needs(byId(body, "overview"), sentences.notIpo, "the overview of a Pre-IPO page");
			needs(byId(body, "what-it-is"), sentences.notIpo, "what-it-is of a Pre-IPO page");
			needs(byId(body, "facts"), sentences.notIpo, "the fact table of a Pre-IPO page");
		}
		if (market?.company && name) {
			for (const node of textNodes(body, (value) => value.includes(name))) {
				const text = normalizedText(blockOf(node));
				if (!text.includes(sentences.notShares) && !text.includes(sentences.overviewNotShares)) {
					problems.push(`R2: "${node.value.trim().slice(0, 60)}" names the company in a block without the not-shares statement`);
				}
			}
		}
	}
	return problems;
}

/** R4: a block whose text claims 24/7 trading carries the closed-market pricing note, however the claim is marked up. */
export function closedPricingProblems(document, { locale }) {
	const body = main(document);
	if (!body) return [];
	const { closedPricing } = sentencesFor(locale);
	const blocks = [body, ...findAll(body, (element) => element.name === "section")];
	return blocks
		.filter((block) => {
			const text = normalizedText(block);
			return AROUND_THE_CLOCK.test(text) && !text.includes(closedPricing);
		})
		.map((block) => `R4: the block ${block.attrs.id ?? block.name} claims 24/7 trading without the closed-market pricing note`);
}

/** R5: no leverage multiple, however written, no leverage limits, no cross or shared margin. */
export function leverageProblems(document) {
	const body = main(document);
	if (!body) return [];
	const text = normalizedText(body);
	const problems = [];
	for (const pattern of [LEVERAGE_MULTIPLE, LEVERAGE_TIMES, LEVERAGE_WORDS, CROSS_MARGIN]) {
		const match = pattern.exec(text);
		if (match) problems.push(`R5: "${match[0]}"`);
	}
	return problems;
}

/** R6: every link into the terminal sits in a [data-cta-group] with the risk sentence; the header carries none. */
export function riskProblems(document, { locale }) {
	const { risk } = sentencesFor(locale);
	const problems = [];
	for (const link of findAll(document, TERMINAL_LINK)) {
		if (closest(link, byName("header"))) continue;
		const group = closest(link, hasAttr("data-cta-group"));
		if (!group) problems.push(`R6: ${link.attrs.href} is outside any [data-cta-group]`);
		else if (!normalizedText(group).includes(risk)) problems.push(`R6: the [data-cta-group] around ${link.attrs.href} has no risk sentence`);
	}
	return problems;
}

/** R6, contract §12: the market directory, the listings and the market pages use one page-level group, on <main>. */
export function pageGroupProblems(document) {
	const body = main(document);
	if (!body) return ["no <main>"];
	const pageLevel = ["data-market-page", "data-market-directory", "data-market-listing"].some((name) => hasAttr(name)(body));
	if (!pageLevel) return [];
	const problems = [];
	if (!hasAttr("data-cta-group")(body)) problems.push("R6: <main> of a market page or directory does not carry data-cta-group");
	const nested = findAll(body, hasAttr("data-cta-group")).filter((element) => element !== body);
	if (nested.length > 0) problems.push(`R6: ${nested.length} element(s) inside <main> carry their own data-cta-group`);
	return problems;
}

export function allRuleProblems(document, options) {
	return [
		...deployerProblems(document, options),
		...sharesProblems(document, options),
		...closedPricingProblems(document, options),
		...leverageProblems(document),
		...riskProblems(document, options),
		...pageGroupProblems(document),
	];
}
