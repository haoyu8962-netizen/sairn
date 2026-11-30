// Checks of the website copy rules on built market pages (work package D; rule numbers of docs/website-plan.md §9):
// R1 the deployer's full name and the not-reviewed statement on every HIP-3 row, group, category card, market page
// block and on each contract a migration notice names; R2 not shares on every company contract's row, overview,
// what-it-is and fact block and on a notice's company contract, and for Pre-IPO not an IPO allocation, cash-settled;
// R4 a 24/7 claim, however worded, with the closed-market pricing note in its block; R5 no leverage multiple, however
// written (fee multipliers only in their marked cells), no cross margin, nothing the language's R5 list forbids (the
// R4 and R5 patterns are work package F's, scripts/content-rules/market-pages.mjs); R6 every link into the terminal inside the
// page-level [data-cta-group] that carries the risk sentence. Each check returns a list of problems, so the tests
// can show that a mutated page fails it.
//
// The sentences the checks look for are written here for all ten locales, copied from the `markets` dictionaries
// of 2026-11-29, not read from them: a dictionary that loses half a sentence changes the page and would change the
// expectation with it. When a reviewed translation replaces a sentence, this file changes with it (on purpose:
// tests/market-catalog.test.mjs compares the two and names the sentence that differs). A locale without sentences
// here is reported as a problem of the page, not thrown. The risk sentence is work package B's (`common`): English is
// written here, the other locales come from B's dictionary until F's per-locale checks join after the merge. Which
// markets are HIP-3, which deployer runs them, which are company contracts and which contracts a notice names comes
// from the snapshot and the migrations the test passes.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BRAND_NAME } from "../src/config/brand.ts";
import { DEPLOYER_NAMES } from "../src/config/deployers.ts";
import { MARKET_MIGRATIONS } from "../src/config/market-migrations.ts";
import snapshotJson from "../src/data/market-structure.json" with { type: "json" };
import { getLocale } from "../src/i18n/locales.ts";
import { BLOCK_ELEMENTS } from "../scripts/content-rules/document.mjs";
import { isClosedDetails, ownHiding, shownIn, treeView } from "../scripts/content-rules/visible.mjs";
import { loadLocaleLists } from "../scripts/content-rules/locale-lists.mjs";
import { AROUND_THE_CLOCK, leverageText, marketLeveragePatterns, ruleText, withoutContractCodes } from "../scripts/content-rules/market-pages.mjs";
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
	"zh-Hans": {
		notReviewedTail: `${BRAND_NAME} 只是交易界面，不审核这些市场。`,
		rowNotReviewed: `${BRAND_NAME} 不审核这个市场。`,
		overviewNotShares: "它跟踪一个参考价格；它不是股份，不给你公司的所有权、分红权或投票权。",
		notShares: "它不是股份，不给你公司的所有权、分红权或投票权。",
		rowNotShares: "不是股份，不给所有权。",
		notIpo: "它不是 IPO 配售，以现金结算。",
		rowNotIpo: "不是 IPO 配售，现金结算。",
		closedPricing: "参考市场休市期间，价格来自部署方，而不是参考交易所。",
		risk: null,
	},
	"zh-Hant": {
		notReviewedTail: `${BRAND_NAME} 只是交易介面，不審核這些市場。`,
		rowNotReviewed: `${BRAND_NAME} 不審核這個市場。`,
		overviewNotShares: "它追蹤一個參考價格；它不是股份，不給你公司的所有權、股利或投票權。",
		notShares: "它不是股份，不給你公司的所有權、股利或投票權。",
		rowNotShares: "不是股份，不給所有權。",
		notIpo: "它不是 IPO 配售，以現金結算。",
		rowNotIpo: "不是 IPO 配售，現金結算。",
		closedPricing: "參考市場休市期間，價格來自部署方，而不是參考交易所。",
		risk: null,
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
	es: {
		notReviewedTail: `${BRAND_NAME} es la interfaz y no revisa estos mercados.`,
		rowNotReviewed: `${BRAND_NAME} no revisa este mercado.`,
		overviewNotShares: "Sigue un precio de referencia; no es una acción y no da propiedad, dividendos ni derechos de voto en la empresa.",
		notShares: "No es una acción y no da propiedad, dividendos ni derechos de voto en la empresa.",
		rowNotShares: "No es una acción; no da propiedad.",
		notIpo: "No es una asignación de una OPV y se liquida en efectivo.",
		rowNotIpo: "No es una asignación de una OPV; se liquida en efectivo.",
		closedPricing: "Mientras el mercado de referencia está cerrado, el precio viene del desplegador, no de la bolsa de referencia.",
		risk: null,
	},
	fr: {
		notReviewedTail: `${BRAND_NAME} est l'interface et n'examine pas ces marchés.`,
		rowNotReviewed: `${BRAND_NAME} n'examine pas ce marché.`,
		overviewNotShares: "Il suit un prix de référence ; ce n'est pas une action et il ne donne ni propriété, ni dividende, ni droit de vote dans la société.",
		notShares: "Ce n'est pas une action et il ne donne ni propriété, ni dividende, ni droit de vote dans la société.",
		rowNotShares: "Pas une action ; ne donne aucune propriété.",
		notIpo: "Ce n'est pas une allocation d'introduction en bourse, et il est réglé en espèces.",
		rowNotIpo: "Pas une allocation d'introduction en bourse ; réglé en espèces.",
		closedPricing: "Pendant la fermeture du marché de référence, le prix vient du déployeur et non de la bourse de référence.",
		risk: null,
	},
	hi: {
		notReviewedTail: `${BRAND_NAME} केवल इंटरफ़ेस है और इन मार्केट की समीक्षा नहीं करता।`,
		rowNotReviewed: `${BRAND_NAME} इस मार्केट की समीक्षा नहीं करता।`,
		overviewNotShares: "यह एक संदर्भ मूल्य को ट्रैक करता है; यह शेयर नहीं है और कंपनी में कोई स्वामित्व, लाभांश या मतदान अधिकार नहीं देता।",
		notShares: "यह शेयर नहीं है और कंपनी में कोई स्वामित्व, लाभांश या मतदान अधिकार नहीं देता।",
		rowNotShares: "शेयर नहीं; कोई स्वामित्व नहीं देता।",
		notIpo: "यह IPO आवंटन नहीं है, और इसका निपटान नकद में होता है।",
		rowNotIpo: "IPO आवंटन नहीं; नकद निपटान।",
		closedPricing: "जब संदर्भ बाज़ार बंद होता है, तब मूल्य डिप्लॉयर से आता है, संदर्भ एक्सचेंज से नहीं।",
		risk: null,
	},
	ar: {
		notReviewedTail: `${BRAND_NAME} هو الواجهة ولا يراجع هذه الأسواق.`,
		rowNotReviewed: `${BRAND_NAME} لا يراجع هذا السوق.`,
		overviewNotShares: "يتتبع سعرًا مرجعيًا؛ وهو ليس سهمًا ولا يمنح ملكية ولا أرباحًا ولا حق تصويت في الشركة.",
		notShares: "ليس سهمًا ولا يمنح ملكية ولا أرباحًا ولا حق تصويت في الشركة.",
		rowNotShares: "ليس سهمًا؛ لا يمنح ملكية.",
		notIpo: "ليس تخصيصًا في طرح عام أولي، ويُسوّى نقدًا.",
		rowNotIpo: "ليس تخصيصًا في طرح عام أولي؛ يُسوّى نقدًا.",
		closedPricing: "أثناء إغلاق السوق المرجعي يأتي السعر من الناشر، لا من البورصة المرجعية.",
		risk: null,
	},
	ko: {
		notReviewedTail: `${BRAND_NAME}은(는) 인터페이스일 뿐이며 이 마켓들을 심사하지 않습니다.`,
		rowNotReviewed: `${BRAND_NAME}은(는) 이 마켓을 심사하지 않습니다.`,
		overviewNotShares: "참조 가격을 따르는 계약이며, 주식이 아니고 회사의 소유권, 배당, 의결권을 주지 않습니다.",
		notShares: "주식이 아니며 회사의 소유권, 배당, 의결권을 주지 않습니다.",
		rowNotShares: "주식이 아니며 소유권을 주지 않습니다.",
		notIpo: "IPO 배정이 아니며 현금으로 결제됩니다.",
		rowNotIpo: "IPO 배정이 아니며 현금 결제됩니다.",
		closedPricing: "참조 시장이 휴장하는 동안 가격은 참조 거래소가 아니라 배포자에게서 나옵니다.",
		risk: null,
	},
	de: {
		notReviewedTail: `${BRAND_NAME} ist die Oberfläche und prüft diese Märkte nicht.`,
		rowNotReviewed: `${BRAND_NAME} prüft diesen Markt nicht.`,
		overviewNotShares: "Es folgt einem Referenzpreis; es ist keine Aktie und gibt kein Eigentum, keine Dividende und kein Stimmrecht an dem Unternehmen.",
		notShares: "Es ist keine Aktie und gibt kein Eigentum, keine Dividende und kein Stimmrecht an dem Unternehmen.",
		rowNotShares: "Keine Aktie; gibt kein Eigentum.",
		notIpo: "Es ist keine Zuteilung aus einem Börsengang und wird in bar abgerechnet.",
		rowNotIpo: "Keine Zuteilung aus einem Börsengang; Barabrechnung.",
		closedPricing: "Solange der Referenzmarkt geschlossen ist, kommt der Preis vom Bereitsteller, nicht von der Referenzbörse.",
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

/** The expected sentences of a locale, or null when this file has none for it. */
export function sentencesFor(locale) {
	const sentences = RULE_SENTENCES[locale];
	if (!sentences) return null;
	return { ...sentences, risk: sentences.risk ?? commonRisk(locale) };
}

/** The problem a check reports for a page in a locale this file has no sentences for. */
export function missingSentencesProblem(locale) {
	return `markets-html-rules.mjs has no expected sentences for ${locale}; add them (copied from the markets dictionary) before rendering it`;
}

function factsOf(dex, deployer, category) {
	const hip3 = dex !== "";
	return {
		dex,
		deployer: hip3 ? deployer : null,
		category,
		company: hip3 && (category === "stocks" || category === "preipo"),
		preIpo: hip3 && category === "preipo",
		listed: true,
	};
}

/**
 * What the checks need to know about each listed market, from the snapshot: its dex, its deployer's full name (null
 * on the main dex) and whether it is a company contract (stocks, preipo) or a Pre-IPO one. The old contract of a
 * migration that has left the snapshot is added with the category the migration records (`listed: false`), so the
 * notice's statements can be checked. Every migration's old contract carries `noticeDeployer`, the name its notice
 * must show: from the static deployer table (`deployerNames`, src/config/deployers.ts DEPLOYER_NAMES) only, never
 * from the snapshot, whether or not the snapshot still lists the contract or its dex (shared contract §2, 2026-11-30;
 * integration branch, third rework, B important 4: with `xyz` taken out of the table the check still found "XYZ" in
 * the snapshot).
 */
export function marketFacts(snapshotDexes, migrations = [], deployerNames = DEPLOYER_NAMES) {
	const markets = new Map();
	for (const dex of snapshotDexes) {
		for (const market of dex.markets) markets.set(market.coin, factsOf(dex.dex, dex.fullName, market.category));
	}
	for (const migration of migrations) {
		const dex = migration.from.includes(":") ? migration.from.slice(0, migration.from.indexOf(":")) : "";
		// Own entries of the table only: an inherited property (constructor) is no deployer's name (review of the
		// integration branch, 2026-11-30, B minor 4).
		const own = Object.hasOwn(deployerNames, dex) ? deployerNames[dex] : null;
		const noticeDeployer = dex !== "" && typeof own === "string" && own.trim() !== "" ? own : null;
		const listed = markets.get(migration.from);
		if (listed) markets.set(migration.from, { ...listed, noticeDeployer });
		else markets.set(migration.from, { ...factsOf(dex, noticeDeployer, migration.fromCategory ?? null), listed: false, noticeDeployer });
	}
	return markets;
}

/** The committed snapshot's and migrations' facts: what the R5 check knows when a caller passes no `markets`. */
const COMMITTED_MARKETS = marketFacts(snapshotJson.dexes, MARKET_MIGRATIONS);

/**
 * The contract codes R5 may blank on a page: every coin `markets` knows, and every code with the prefix of a deployer
 * it knows or the static deployer table names (market-pages.mjs withoutContractCodes).
 */
export function knownContractCodes(markets = COMMITTED_MARKETS) {
	const dexes = new Set(Object.keys(DEPLOYER_NAMES));
	for (const market of markets.values()) if (market.dex) dexes.add(market.dex);
	return { coins: [...markets.keys()], dexes: [...dexes] };
}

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

/**
 * The contracts a migration notice must describe, old and new, from the migration of the notice's coin, each with
 * its block ([data-notice-contract]); a missing migration or block is a problem.
 */
function noticeContracts(body, migrations, problems) {
	const coin = body.attrs["data-market-coin"];
	const migration = coin ? migrations.find((entry) => entry.from === coin) : null;
	if (!migration) {
		problems.push(`the migration notice of ${coin ?? "(no data-market-coin)"} has no migration in the configuration the check was given`);
		return [];
	}
	const contracts = [];
	for (const [role, contract] of [
		["old", migration.from],
		["new", migration.to],
	]) {
		const block = findAll(body, (element) => element.attrs["data-notice-contract"] === contract)[0];
		if (!block) problems.push(`the migration notice has no block for the ${role} contract ${contract}`);
		else contracts.push({ coin: contract, role, block, where: `the migration notice's block of ${contract}` });
	}
	return contracts;
}

/** R1 everywhere a HIP-3 market, group, card or notice appears. */
export function deployerProblems(document, { locale, markets, migrations = [] }) {
	const body = main(document);
	if (!body) return ["no <main>"];
	const sentences = sentencesFor(locale);
	if (!sentences) return [missingSentencesProblem(locale)];
	const { notReviewedTail, rowNotReviewed } = sentences;
	const problems = [];
	const names = [...new Set([...markets.values()].flatMap((market) => (market.deployer ? [market.deployer] : [])))];
	const needs = (element, name, sentence, where) => {
		const text = element ? seenText(element) : "";
		if (!element) problems.push(`R1: ${where} is missing`);
		else if (!text.includes(name)) problems.push(`R1: ${where} does not name ${name}`);
		else if (!text.includes(sentence)) problems.push(`R1: ${where} names ${name} without the not-reviewed statement`);
	};
	// A block that names a deployer anywhere says the brand does not review it ("XYZ", not the XYZ of "XYZ100").
	const named = names.map((name) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u"));
	for (const node of textNodes(body, (value) => named.some((pattern) => pattern.test(value)))) {
		const text = seenText(blockOf(node));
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
				// Only listed markets: the old contract of a migration that has left the snapshot is in `markets` for the
				// notice's checks (listed: false); the card rightly no longer names a deployer that only it had.
				[...markets.values()]
					.filter((market) => market.listed && market.deployer && market.category === category && category !== "crypto")
					.map((market) => market.deployer),
			),
		];
		for (const name of deployers) needs(card, name, notReviewedTail, `the category card ${slug}`);
	}
	// A HIP-3 market page: the first paragraph's block and the fact table's block.
	if (hasAttr("data-market-page")(body)) {
		const coin = body.attrs["data-market-coin"];
		const market = coin ? markets.get(coin) : null;
		if (!coin) problems.push("R1: the page does not say which market it is (data-market-coin)");
		else if (!market?.listed) problems.push(`R1: ${coin} is not a listed market`);
		else if (market.deployer) {
			needs(byId(body, "overview"), market.deployer, notReviewedTail, "the overview");
			needs(byId(body, "facts"), market.deployer, notReviewedTail, "the fact table");
		}
	}
	// A migration notice: the block of each contract it names, old and new, names that contract's deployer with
	// the statement (the review of 2026-11-29 found xyz:TSM → io:OAI naming XYZ only).
	// The old contract's deployer is the static deployer table's (marketFacts() noticeDeployer), never the snapshot's.
	if (hasAttr("data-migration-notice")(body)) {
		for (const { coin, role, block, where } of noticeContracts(body, migrations, problems)) {
			const market = markets.get(coin);
			const deployer = role === "old" ? market?.noticeDeployer : market?.deployer;
			if (!market) problems.push(`R1: ${coin} of the migration notice is neither listed nor a migration's old contract`);
			else if (role === "old" && market.dex && !deployer) problems.push(`R1: the dex of ${coin} is not in the static deployer table`);
			else if (market.dex && !deployer) problems.push(`R1: the dex of ${coin} is not in the snapshot`);
			else if (deployer) needs(block, deployer, notReviewedTail, where);
		}
	}
	return problems;
}

/** R2 on every company contract's row and market page, and the Pre-IPO additions. */
export function sharesProblems(document, { locale, markets, name, migrations = [] }) {
	const body = main(document);
	if (!body) return ["no <main>"];
	const sentences = sentencesFor(locale);
	if (!sentences) return [missingSentencesProblem(locale)];
	const problems = [];
	const needs = (element, sentence, where) => {
		if (!element || !seenText(element).includes(sentence)) problems.push(`R2: ${where} does not say "${sentence}"`);
	};
	for (const row of findAll(body, hasAttr("data-market-row"))) {
		const market = markets.get(coinOfRow(row));
		if (market?.company) needs(row, sentences.rowNotShares, `the row of ${coinOfRow(row)}`);
		if (market?.preIpo) needs(row, sentences.rowNotIpo, `the row of ${coinOfRow(row)}`);
	}
	// A migration notice: each contract's block carries the statements of its class. An old HIP-3 contract that has
	// left the snapshot without a recorded category has no class to check (D important 2, integration branch, third
	// rework: fromCategory null let a stock's notice lose "not shares, no ownership"), so it is a problem itself.
	if (hasAttr("data-migration-notice")(body)) {
		for (const { coin, block, where } of noticeContracts(body, migrations, [])) {
			const market = markets.get(coin);
			if (market && !market.listed && market.dex && !market.category) problems.push(`R2: ${coin} has left the snapshot and its migration records no category`);
			if (market?.company) needs(block, sentences.rowNotShares, where);
			if (market?.preIpo) needs(block, sentences.rowNotIpo, where);
		}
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
				const text = seenText(blockOf(node));
				if (!text.includes(sentences.notShares) && !text.includes(sentences.overviewNotShares)) {
					problems.push(`R2: "${node.value.trim().slice(0, 60)}" names the company in a block without the not-shares statement`);
				}
			}
		}
	}
	return problems;
}

/** The blocks R4 reads apart: a claim and the closed-market note must be in the same one. */
const R4_BLOCKS = new Set(["main", "section", "header", "footer", "article", "aside", "nav", "table", "dialog", "details"]);
const isR4Block = (element) => R4_BLOCKS.has(element.name) || hasAttr("data-market-row")(element);

/**
 * A block's own text: what is in it but in none of the blocks inside it (each of those leaves a space). Every block
 * element of work package F's list (scripts/content-rules/document.mjs BLOCK_ELEMENTS, the boundaries the content
 * checker reads a rendered draft with) is read apart from its neighbours, as a browser lays it out: a heading and
 * the paragraph after it are two runs of text (review of the integration branch, 2026-11-30, D important 4:
 * `</h2><p>24/7 trading</p>` read as "Fees24/7 trading", where `\b24` does not match).
 */
function ownText(block) {
	const parts = [];
	const visit = (node) => {
		if (node.type === "text") parts.push(node.value);
		else if (node.type === "element" && node !== block && isR4Block(node)) parts.push(" ");
		else if (node.type === "element") {
			// What a reader sees only (work package F's scripts/content-rules/visible.mjs, the one definition of visible
			// text): an element with `hidden`, aria-hidden="true", the sr-only class, a closed <dialog>, <script>, <style>,
			// <template> or <noscript> adds nothing, and of a closed <details> only its first <summary> counts. A hidden
			// closed-market note is no disclosure (integration branch, third rework, D important 5).
			const view = treeView(node);
			if (ownHiding(view)) return;
			const separated = BLOCK_ELEMENTS.has(node.name);
			if (separated) parts.push(" ");
			const children = isClosedDetails(view) ? [summaryOf(node)].filter(Boolean) : (node.children ?? []);
			for (const child of children) visit(child);
			if (separated) parts.push(" ");
		}
	};
	visit(block);
	return parts.join("").replace(/\s+/g, " ").trim();
}

/**
 * An element's text as a reader sees it, for the statements R1 and R2 require: what visible.mjs hides (`hidden`,
 * aria-hidden="true", sr-only, a closed <dialog>, <script>, <style>, <template>, <noscript>, a closed <details> but
 * its first <summary>) is no statement, as for R4 (integration round 3 check, D minor 3: a stock's "not shares"
 * statement only inside <p hidden> passed).
 */
function seenText(element) {
	// A statement inside a hidden ancestor is not seen either (round 3 re-check, minor).
	if (!isShownElement(element)) return "";
	const parts = [];
	const visit = (node) => {
		if (node.type === "text") parts.push(node.value);
		else if (node.type === "element") {
			const view = treeView(node);
			if (ownHiding(view)) return;
			const separated = BLOCK_ELEMENTS.has(node.name);
			if (separated) parts.push(" ");
			const children = isClosedDetails(view) ? [summaryOf(node)].filter(Boolean) : (node.children ?? []);
			for (const child of children) visit(child);
			if (separated) parts.push(" ");
		}
	};
	visit(element);
	return parts.join("").replace(/\s+/g, " ").trim();
}

/** The first <summary> child of a <details> of the tree. */
function summaryOf(details) {
	return (details.children ?? []).find((child) => child.type === "element" && child.name === "summary") ?? null;
}

/** Whether an element of the tree is shown: neither it nor an ancestor hides it (visible.mjs shownIn()). */
function isShownElement(element) {
	return shownIn(element, {
		parentOf: (node) => node.parent,
		viewOf: (node) => (node.type === "element" && node.attrs && node.name !== "#document" ? treeView(node) : null),
		summaryOf,
	});
}

/**
 * R4: the block whose own text claims 24/7 trading carries the closed-market pricing note in its own text, however
 * the claim is marked up inside it. A note in another block does not count, an enclosing <main> or a sibling section
 * included (review of the integration branch, 2026-11-29: a <header> in <main> reading "Trade 24/7" passed because
 * <main>'s whole text had the note of how-it-works). Blocks: R4_BLOCKS and the market rows.
 */
export function closedPricingProblems(document, { locale }) {
	const body = main(document);
	if (!body) return [];
	const sentences = sentencesFor(locale);
	if (!sentences) return [missingSentencesProblem(locale)];
	const { closedPricing } = sentences;
	// Only blocks a reader sees: a claim in a hidden block is not shown, and a note there discloses nothing.
	const blocks = [body, ...findAll(body, (element) => element !== body && isR4Block(element))].filter(isShownElement);
	return blocks
		.filter((block) => {
			const text = ownText(block);
			return AROUND_THE_CLOCK.test(ruleText(text)) && !text.includes(closedPricing);
		})
		.map((block) => `R4: the block ${block.attrs.id ?? block.name} claims 24/7 trading without the closed-market pricing note`);
}

const LOCALE_LISTS = loadLocaleLists();

/**
 * R5: no leverage multiple, however written, no leverage limits, no cross or shared margin, in English and by the
 * language's list; the patterns and the fee-factor exemption are work package F's module
 * (scripts/content-rules/market-pages.mjs), so the rule exists once.
 */
export function leverageProblems(document, { locale = "en", markets = COMMITTED_MARKETS } = {}) {
	const body = main(document);
	if (!body) return [];
	// Only codes of the snapshot, or with a known deployer's prefix, are names (market-pages.mjs withoutContractCodes).
	const text = ruleText(withoutContractCodes(leverageText(body), knownContractCodes(markets))).replace(/\s+/g, " ");
	const problems = [];
	for (const pattern of marketLeveragePatterns(locale, LOCALE_LISTS)) {
		const match = new RegExp(pattern.source, pattern.flags.replace("g", "")).exec(text);
		if (match) problems.push(`R5: "${match[0]}"`);
	}
	return problems;
}

/** R6: every link into the terminal sits in a [data-cta-group] with the risk sentence; the header carries none. */
export function riskProblems(document, { locale }) {
	const sentences = sentencesFor(locale);
	if (!sentences) return [missingSentencesProblem(locale)];
	const { risk } = sentences;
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
	if (!sentencesFor(options.locale)) return [missingSentencesProblem(options.locale), ...leverageProblems(document, options), ...pageGroupProblems(document)];
	return [
		...deployerProblems(document, options),
		...sharesProblems(document, options),
		...closedPricingProblems(document, options),
		...leverageProblems(document, options),
		...riskProblems(document, options),
		...pageGroupProblems(document),
	];
}
