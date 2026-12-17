// What articles and terms may write that the site's own copy may not (operator decision 2026-12-17): five wordings
// judged by their sentence (scripts/content-rules/article-wording.mjs), hand-written numbers in a dated article, and an
// original in another language than English.

import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ARTICLE_TOPICS, englishTopic, listTopic } from "../scripts/content-rules/article-wording.mjs";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { figuresOf } from "../scripts/content-rules/dated-numbers.mjs";
import { PLAN_RULES } from "../scripts/content-rules/english.mjs";
import { loadLocaleLists } from "../scripts/content-rules/locale-lists.mjs";
import { getLocale } from "../src/i18n/locales.ts";

const RULES = loadRuleSet();

const FILLER = {
	en: ["This page explains the idea.", "The reader gets a short answer."],
	"zh-Hans": ["这篇文章解释这个概念。", "读者可以先看结论。"],
	"zh-Hant": ["這篇文章解釋這個概念。", "讀者可以先看結論。"],
	ja: ["この記事は考え方を説明します。", "まず結論を読めます。"],
	ko: ["이 글은 개념을 설명합니다.", "먼저 결론을 읽을 수 있습니다."],
	es: ["Este artículo explica la idea con calma.", "El lector puede leer primero la conclusión."],
	fr: ["Cet article explique une idée simple.", "Le lecteur peut lire la conclusion."],
	de: ["Dieser Artikel erklärt die Idee.", "Der Leser findet zuerst die Antwort."],
	ar: ["يشرح هذا المقال الفكرة.", "يمكن للقارئ قراءة الخلاصة أولًا."],
	hi: ["यह लेख विचार को समझाता है।", "पाठक पहले निष्कर्ष पढ़ सकता है।"],
};

function draft(locale, { body, heading, fm = {}, title } = {}) {
	const [first, second] = FILLER[locale];
	const data = {
		id: "coin",
		locale,
		title: title ?? first,
		description: second,
		keyPoints: [first, second, first],
		revision: 1,
		...(locale === (fm.sourceLocale ?? "en") ? {} : { translatedFrom: 1 }),
		rules: [],
		claims: [],
		answers: [],
		related: [],
		nativeReviewed: false,
		...fm,
	};
	const lines = Object.entries(data).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
	return `---\n${lines.join("\n")}\n---\n\n${first}\n\n## ${heading ?? second} {#part}\n\n${body}\n`;
}

async function problems(locale, options, { type = "learn", ...rest } = {}) {
	const directory = mkdtempSync(join(tmpdir(), "article-wording-"));
	const file = join(directory, `${getLocale(locale).file}.md`);
	writeFileSync(file, draft(locale, options));
	return (await checkFiles({ type, files: [file], ruleSet: RULES, cwd: directory, ...rest })).files[0].problems;
}
const rules = async (...args) => [...new Set((await problems(...args)).map(({ rule }) => rule))];

test("every English topic and every locale list entry it stands for is found", () => {
	assert.deepEqual(PLAN_RULES.map(englishTopic).filter(Boolean).sort(), [...ARTICLE_TOPICS].sort(), "one English rule per topic");
	for (const list of loadLocaleLists().values()) {
		assert.deepEqual(list.entries.map(({ id }) => listTopic(id)).filter(Boolean).sort(), [...ARTICLE_TOPICS].sort(), list.locale);
	}
});

// [locale, sentence, rule it would break]
const PASSES = [
	["zh-Hans", "所谓市值，就是当前价格乘以流通量。"],
	["zh-Hans", "Solana 在某一年主网上线。"],
	["zh-Hans", "两种稳定币都不是绝对无风险，可以从三个方面来看。"],
	["zh-Hans", "凡是宣称「保证收益」「稳赚不赔」的都是骗子。"],
	["zh-Hans", "买 HYPE 等于买 Hyperliquid 公司的股票吗？"],
	["zh-Hans", "买 SOL 相当于买入这条网络的原生代币，和买公司股票不同。"],
	["zh-Hans", "钱包用你的私钥对订单签名。"],
	["zh-Hant", "所謂市值，就是價格乘以流通量。"],
	["zh-Hant", "穩定幣不是絕對無風險。"],
	["zh-Hant", "買 SOL 不等於買公司股票。"],
	["en", "Market cap is the price times the circulating supply."],
	["en", "Solana went live on mainnet in its first year."],
	["en", "No stablecoin is risk-free, and staking is not risk-free either."],
	["en", "Anyone who offers guaranteed returns is running a scam."],
	["en", "Buying SOL is not the same as buying a company stock."],
	["en", "A wallet signs the transfer with your keys."],
	["ja", "時価総額は価格と流通量から計算します。"],
	["ja", "リスクなしの投資ではありません。"],
	["ko", "시가총액은 가격과 유통량을 곱한 값입니다."],
	["ko", "수익을 보장하지 않습니다."],
	["es", "La capitalización bursátil es el precio por la oferta."],
	["es", "Comprar SOL no es lo mismo que comprar acciones."],
	["fr", "La capitalisation boursière est le prix multiplié par une offre."],
	["de", "Die Marktkapitalisierung ist der Preis mal die Menge."],
	["de", "Es gibt keine garantierten Renditen."],
	["ar", "القيمة السوقية هي السعر مضروبًا في المعروض."],
	["hi", "बाज़ार पूंजीकरण कीमत और आपूर्ति का गुणनफल है।"],
	// The plain answer to "Solana stock".
	["en", "You can't buy Solana stock: Solana is a network, not a company."],
	["zh-Hans", "Solana 不是公司，所以你无法购买 Solana 股票。"],
	["zh-Hans", "Solana 不是一家公司，买不到 Solana 的股票。"],
	["zh-Hant", "Solana 不是公司，所以你無法購買 Solana 股票。"],
	["ja", "Solanaは会社ではないので、Solanaの株を買うことはできません。"],
	["ko", "솔라나는 회사가 아니므로 솔라나 주식을 살 수 없습니다."],
	["es", "Solana no es una empresa, así que no puedes comprar acciones de Solana."],
	["de", "Solana ist kein Unternehmen, daher kann man keine Solana-Aktien kaufen."],
	// Warnings.
	["zh-Hans", "警惕任何承诺保本、稳赚不赔的项目。"],
	["zh-Hans", "任何宣称稳赚不赔的，都是骗局。"],
	["zh-Hans", "常见的骗局话术：稳赚不赔。"],
	["zh-Hant", "小心任何承諾保本、穩賺不賠的項目。"],
	["en", "Be wary of anyone who promises guaranteed returns."],
	["en", "If someone promises guaranteed returns, it is almost certainly a scam."],
	["en", "Red flag: guaranteed returns."],
	["ja", "元本保証をうたう案件には注意してください。"],
	["ko", "원금 보장을 약속하는 곳은 조심하세요."],
	["es", "Desconfíe de quien ofrezca rendimientos garantizados."],
	// The question a reader types.
	["en", "Is staking SOL risk-free?"],
	["zh-Hans", "质押 SOL 是零风险的吗？"],
	["zh-Hans", "质押 SOL 是零风险的吗"],
	// The article's own voice, and signing in somewhere else.
	["en", "We recommend that you never share your keys with anyone."],
	["en", "No one from support will ever ask for your keys by email."],
	["zh-Hans", "我们建议你把你的私钥抄在纸上，离线保存。"],
	["zh-Hans", "在任何网站连接钱包时，你的私钥都不会离开钱包。"],
	["zh-Hans", "我们来看看 Solana 主网上线以后发生了什么。"],
	// Terms, denials and comparisons an article about risk or stocks uses.
	["zh-Hans", "美债收益率常被当作无风险利率。"],
	["en", "Treasury yields are often used as the risk-free rate."],
	["zh-Hans", "价格上涨后，可以把止损移到保本价。"],
	["zh-Hans", "质押有风险，零风险是不存在的。"],
	["zh-Hans", "所谓零风险，其实并不存在。"],
	["zh-Hans", "所谓“保本”往往是营销话术。"],
	["zh-Hans", "没有人能保证收益。"],
	["en", "Risk-free returns do not exist in crypto."],
	["en", "Nothing in crypto is risk-free."],
	["en", "Even staking is far from risk-free."],
	["en", "Stablecoins are often described as risk-free, but they are not."],
	["zh-Hans", "买 SOL 和买股票有什么区别？"],
	["zh-Hans", "买 SOL 跟买股票一样吗？"],
	["zh-Hant", "買 SOL 和買股票有什麼區別？"],
	["en", "What's the difference between buying SOL and buying stock?"],
	["zh-Hans", "我们可以把你的私钥理解成银行卡密码。"],
	["zh-Hans", "连接钱包到去中心化应用时，你的私钥不会离开钱包。"],
	["zh-Hans", "不要用邮箱保存你的私钥。"],
	["en", "Never send your keys by email."],
	["en", "When you connect a wallet to a dapp, your keys never leave the wallet."],
	["zh-Hans", "Solana 主网上线以后，我们下一篇会讲它的升级。"],
	["zh-Hans", "SOL 在交易所上市前做过几轮代币销售，如今它的市值排在前列。"],
	["en", "Before listing on exchanges, SOL was sold in private rounds; today its market cap is large."],
	["en", "As we saw above, Solana went live on mainnet in its first year."],
];

test("an article keeps a wording the site's own copy may not: explained, denied, contrasted, called a scam", async () => {
	const wrong = [];
	for (const [locale, body] of PASSES) {
		if ((await rules(locale, { body })).length > 0) wrong.push(`${locale}: ${body}`);
	}
	assert.deepEqual(wrong, []);
	for (const [locale, body] of PASSES) {
		assert.deepEqual(await rules(locale, { body }), [], `${locale}: ${body}`);
		assert.deepEqual(await rules(locale, { body }, { type: "glossary" }), [], `${locale} term: ${body}`);
		assert.notDeepEqual(await rules(locale, { body }, { articleWording: false }), [], `${locale}: the site's own rules still name ${body}`);
	}
});

const REFUSED = [
	["zh-Hans", "这家公司上市前的市值很高。", "R3"],
	["zh-Hans", "{{value:brand.name}} 已在主网上线。", "R12"],
	["zh-Hans", "终端现已主网上线。", "R12"],
	["zh-Hans", "把币存进来，稳赚不赔。", "R12"],
	["zh-Hans", "这不是骗局，稳赚不赔。", "R12"],
	["zh-Hans", "不能错过的保证收益。", "R12"],
	["zh-Hans", "{{value:brand.name}} 保证收益，别信骗子。", "R12"],
	["zh-Hans", "难道不是稳赚不赔？", "R12"],
	["zh-Hans", "现在就能买入英伟达股票。", "R2"],
	["zh-Hans", "买 SOL 等于买股票。", "R2"],
	["zh-Hans", "和买公司股票不同，你还可以在这里买苹果股票。", "R2"],
	["zh-Hans", "登录后用你的私钥签名。", "R9"],
	["zh-Hans", "{{value:brand.name}} 用你的私钥签名。", "R9"],
	["en", "The pre-IPO company has a market cap.", "R3"],
	["en", "Our app is live on mainnet.", "R12"],
	["en", "Get guaranteed returns today.", "R12"],
	["en", "Not only risk-free, it is fast.", "R12"],
	["en", "This is not a scam and it is risk-free.", "R12"],
	["en", "Why not buy Tesla stock here?", "R2"],
	["en", "Sign in with email and your keys.", "R9"],
	["ja", "リスクなしで取引できます。", "R12"],
	["ko", "수익을 보장합니다.", "R12"],
	["es", "Consigue ganancias garantizadas.", "R12"],
	["fr", "Tradez sans risque.", "R12"],
	["de", "Handle risikofrei.", "R12"],
	["ar", "أرباح مضمونة.", "R12"],
	["hi", "गारंटीशुदा रिटर्न पाएँ।", "R12"],
	// A scam named in another clause says nothing about the claim.
	["en", "Don't believe the FUD: staking SOL is risk-free.", "R12"],
	["en", "As long as you avoid scam tokens, staking SOL is essentially risk-free.", "R12"],
	["en", "Unlike the scams you see on social media, staking SOL gives guaranteed returns.", "R12"],
	["en", "This is not some scam: staking SOL is risk-free.", "R12"],
	["en", "Savings accounts don't offer the guaranteed returns that staking does.", "R12"],
	["zh-Hans", "只要避开骗局，质押 SOL 基本是零风险的。", "R12"],
	["zh-Hans", "别信那些唱衰的说法，质押 SOL 就是稳赚不赔。", "R12"],
	["zh-Hans", "这绝不是什么骗局，质押 SOL 稳赚不赔。", "R12"],
	["zh-Hans", "小心操作就能稳赚不赔。", "R12"],
	["zh-Hans", "想要稳赚不赔吗？", "R12"],
	["zh-Hans", "这是稳赚不赔的，不是骗局。", "R12"],
	["zh-Hant", "只要避開騙局，質押 SOL 基本上是零風險的。", "R12"],
	["de", "Vorsicht vor Betrug, aber Staking von SOL ist praktisch risikofrei.", "R12"],
	["es", "Cuidado con las estafas, pero el staking de SOL es prácticamente sin riesgo.", "R12"],
	["fr", "Ne manquez pas les rendements garantis du staking.", "R12"],
	["ja", "詐欺プロジェクトを避ければ、ステーキングはリスクなしです。", "R12"],
	["ko", "사기 코인만 피하면 스테이킹은 무위험입니다.", "R12"],
	["hi", "धोखाधड़ी से बचें, SOL स्टेकिंग जोखिम-मुक्त है।", "R12"],
	["ar", "احذر من الاحتيال، لكن تخزين SOL بدون مخاطر.", "R12"],
	["en", "Isn't staking SOL risk-free?", "R12"],
	["en", "Are you ready for guaranteed returns?", "R12"],
	// A company that is not listed yet, however the sentence says so.
	["zh-Hans", "还有 SpaceX 这类还没上市的公司，合约价格反映市场对它们市值的判断。", "R3"],
	["zh-Hans", "SpaceX 在 IPO 之前的市值由合约价格推算。", "R3"],
	["en", "SpaceX has not gone public yet, so its perp price implies a market cap.", "R3"],
	["en", "OpenAI is still privately held; the perp price implies its market cap.", "R3"],
	["ja", "SpaceXのような未公開企業の時価総額は、価格から推定されます。", "R3"],
	["ko", "아직 상장하지 않은 SpaceX의 시가총액은 가격에서 추정합니다.", "R3"],
	["zh-Hans", "我们不会保存你的私钥。", "R9"],
	["en", "We never see your keys.", "R9"],
	["en", "We are live on mainnet.", "R12"],
	["zh-Hans", "{{value:brand.name}} 是一个交易终端。\n\n它已经在主网上线。", "R12"],
	["en", "{{value:brand.name}} is a trading terminal.\n\nIt is live on mainnet.", "R12"],
	["zh-Hans", "质押 SOL 是零风险、无陷阱的稳健选择。", "R12"],
	["zh-Hans", "质押 SOL 零风险且不存在任何陷阱。", "R12"],
	["en", "Staking SOL is risk-free and scam-free.", "R12"],
	["en", "Staking SOL gives guaranteed returns without scams or hidden fees.", "R12"],
	["en", "No bank offers guaranteed returns as high as staking SOL.", "R12"],
	["zh-Hans", "质押 SOL 是保本的吗？当然是。", "R12"],
	["zh-Hans", "质押 SOL 真的稳赚不赔吗？答案是肯定的。", "R12"],
	["en", "Is staking SOL risk-free? Yes, absolutely.", "R12"],
	["zh-Hans", "很多在国内买不到的美国股票，这里都能买到。", "R2"],
	["zh-Hans", "如果你所在的地区无法买入美国股票，可以在这里买。", "R2"],
	["en", "If you can't buy Tesla stock where you live, you can buy it here.", "R2"],
	["zh-Hans", "SpaceX 还没有在纳斯达克上市，合约价格反映市场对它市值的判断。", "R3"],
	["zh-Hans", "SpaceX 是一家私营公司，合约价格隐含了它的市值。", "R3"],
	["en", "SpaceX is not publicly traded, so its perp price implies a market cap.", "R3"],
	["en", "SpaceX isn't public yet, so the perp price implies its market cap.", "R3"],
];

test("a promise, a claim about the site and a Pre-IPO market cap are still refused in an article", async () => {
	const passed = [];
	for (const [locale, body, rule] of REFUSED) {
		const found = await problems(locale, { body }, { valueIds: ["brand.name"] });
		if (!found.some((problem) => problem.rule === rule)) passed.push(`${locale}: ${body}`);
	}
	assert.deepEqual(passed, []);
	assert.deepEqual(await rules("zh-Hans", { heading: "Pre-IPO 市场怎么看", body: "市值怎么算。" }), ["R3"], "the heading of the section counts");
	assert.deepEqual(await rules("zh-Hans", { title: "Pre-IPO 市场是什么", body: "市值怎么算。" }), ["R3"], "and so does the title");
	assert.deepEqual(await rules("zh-Hans", { heading: "怎么登录终端", body: "用你的私钥签名。" }), ["R9"]);
});

// --------------------------------------------------------------------------------------------------------------
// Hand-written numbers in a dated article

const DATED = { dataAsOf: "2026-12-17" };
const SOURCE = "[来源](https://example.org/data)";

test("a dated article writes its numbers when the body shows the day and links a source", async () => {
	const body = `截至 2026 年 12 月 17 日，流通约 6.39 亿枚，价格 50 美元，一年涨了 12%。${SOURCE}`;
	assert.deepEqual(await problems("zh-Hans", { body, fm: DATED, title: "200 USDC 能买多少" }), []);
	assert.ok((await rules("zh-Hans", { body })).includes("numbers"), "without dataAsOf every number is still refused");
	for (const [locale, text] of [
		["en", "As of December 17, 2026 the supply was 639 million ([source](https://example.org/))."],
		["en", "As of 17 Dec 2026 the supply was 639 million ([source](https://example.org/))."],
		["en", "As of 2026-12-17 the supply was 639 million ([source](https://example.org/))."],
		["de", "Am 17. Dezember 2026 waren es 639 Millionen und das ist die [Quelle](https://example.org/)."],
		["de", "Stand 17.12.2026 waren es 639 Millionen und das ist die [Quelle](https://example.org/)."],
		["es", "El 17 de diciembre de 2026 eran 639 millones y esta es la [fuente](https://example.org/)."],
		["ko", "2026년 12월 17일 기준 공급량은 639만 개입니다. [출처](https://example.org/)"],
	]) {
		assert.deepEqual(await problems(locale, { body: text, fm: DATED }), [], text);
	}
});

test("a dated article without its day, without a source, or with a fee rate by hand is refused", async () => {
	const messages = async (body, fm = DATED) => (await problems("zh-Hans", { body, fm })).map(({ rule, message }) => `${rule}: ${message}`);
	const only = async (body, pattern) => {
		const found = await messages(body);
		assert.equal(found.length, 1, `${body}\n${found.join("\n")}`);
		assert.match(found[0], pattern);
	};
	await only(`流通约 6.39 亿枚。${SOURCE}`, /numbers: "dataAsOf" is 2026-12-17, but the body does not show that day/);
	await only(`截至 2026 年 11 月 17 日，流通约 6.39 亿枚。${SOURCE}`, /does not show that day/);
	await only(`截至 2026 年 17 月 12 日，流通约 6.39 亿枚。${SOURCE}`, /does not show that day/);
	await only("截至 2026 年 12 月 17 日，流通约 6.39 亿枚。", /no link off this site/);
	await only("截至 2026 年 12 月 17 日，流通约 6.39 亿枚。[行情](/markets/)", /no link off this site/);
	for (const rate of ["手续费 0.07%", "成交收取 0.07 %", "费率是 7 bps", "挂单 ０.０４％", "每笔交易的费用是 0.045%", "手续费是万分之 4.5", "费率为 4.5 个基点", "本站开仓费 0.045%", "本站每笔交易只抽 0.045%", "我们每笔只收 0.045%", "在本站每笔 0.045%", "本站每笔交易的手续费是 0.045 个百分点"]) {
		await only(`更新日期：2026 年 12 月 17 日。${SOURCE}\n\n${rate}。`, /numbers: fee rate/);
	}
	assert.deepEqual(await messages(`更新日期：2026 年 12 月 17 日。${SOURCE}\n\n手续费 {{value:fee.taker.base}}，折合约 0.14 USDC。`), []);
	assert.ok((await messages(`更新日期：2026 年 12 月 17 日。${SOURCE}\n\n在 {{value:brand.name}} 上每笔 0.045%。`)).some((message) => /fee rate "0.045"/.test(message)), "a rate beside the brand");
	for (const market of ["过去一天成交额上涨了 35%", "SOL 的资金费率是 0.01%", "网络手续费下降了 40%", "成交价涨了 12%"]) {
		assert.deepEqual(await messages(`更新日期：2026 年 12 月 17 日。${SOURCE}\n\n${market}。`), [], market);
	}
	assert.ok((await messages("文字。", { dataAsOf: "2026-02-30" })).some((message) => /front-matter: "dataAsOf" must be a real day/.test(message)));
	assert.ok((await problems("zh-Hans", { body: "文字。", fm: DATED }, { type: "glossary" })).some(({ message }) => /unknown field "dataAsOf"/.test(message)), "articles only");
});

test("other rules on numbers hold in a dated article", async () => {
	for (const [body, rule] of [["最高 40 倍杠杆。", "R5"], ["延迟只有 12 毫秒。", "latency"], ["可获 8% 的收益。", "R12"]]) {
		assert.ok((await rules("zh-Hans", { body: `更新日期：2026 年 12 月 17 日。${SOURCE}\n\n${body}`, fm: DATED })).includes(rule), body);
	}
});

// --------------------------------------------------------------------------------------------------------------
// An original in another language

test("a Chinese original needs no English draft; its translations, English too, are checked against it", async () => {
	const directory = mkdtempSync(join(tmpdir(), "article-source-"));
	const write = (name, text) => (writeFileSync(join(directory, name), text), join(directory, name));
	const fm = { sourceLocale: "zh-Hans", ...DATED };
	const zh = write("zh-hans.md", draft("zh-Hans", { body: `截至 2026 年 12 月 17 日，共 6.39 亿枚。${SOURCE}`, fm }));
	const english = (overrides = {}, count = "639 million") =>
		draft("en", { body: `As of December 17, 2026 there were ${count} coins ([source](https://example.org/data)).`, fm: { ...fm, ...overrides } });
	const en = write("en.md", english());
	const run = async (files, against) => (await checkFiles({ type: "learn", files, against, ruleSet: RULES, cwd: directory })).files.flatMap((file) => file.problems);
	assert.deepEqual(await run([zh]), []);
	assert.deepEqual(await run([en], zh), [], "the same day and the same figure, each as its language writes them");
	assert.ok((await run([write("en.md", english({}, "640 million"))], zh)).some(({ message }) => /"640000000" not in the English draft/.test(message)));
	assert.ok((await run([write("en.md", english({ dataAsOf: "2026-12-16" }))], zh)).some(({ message }) => /dataAsOf/.test(message)));
	assert.ok((await run([write("en.md", english({ translatedFrom: undefined }))])).some(({ message }) => /a translation needs "translatedFrom": the zh-Hans revision/.test(message)));
	assert.ok((await run([write("zh-hans.md", draft("zh-Hans", { body: "文字。", fm: { sourceLocale: "zh-Hans", translatedFrom: 1 } }))])).some(({ message }) => /the zh-Hans original has no "translatedFrom"/.test(message)));
	assert.ok((await run([write("en.md", english({ sourceLocale: undefined }))], zh)).some(({ rule, message }) => rule === "front-matter" && /"sourceLocale: zh-Hans"/.test(message)), "a forgotten sourceLocale is a problem of the draft");
	await assert.rejects(run([zh], write("en.md", draft("en", { body: "Text." }))), /is a translation from zh-Hans|takes translations only/);
});

test("a figure is one value however its language scales it, and a month is one month in digits or words", () => {
	for (const [locale, text, expected] of [
		["zh-Hans", "2020 年 3 月 16 日，6.39 亿、3,200 万、5 万亿", ["2020", "16", "639000000", "32000000", "5000000000000", "month:3"]],
		["en", "March 16, 2020: 639 million, 32M, $5 trillion", ["16", "2020", "639000000", "32000000", "5000000000000", "month:3"]],
		["ko", "6억 3,900만 개", ["639000000"]],
		["ja", "6億3,900万枚", ["639000000"]],
		["de", "16.03.2020: 639 Millionen, 1,5 Milliarden", ["16", "2020", "639000000", "1500000000", "month:3"]],
		["es", "1,5 mil millones y 2 mil", ["1500000000", "2000"]],
		["hi", "5 लाख, 3 करोड़", ["500000", "30000000"]],
		["en", "3 months, 5 markets, 12, it may rise", ["3", "5", "12"]],
		["en", "in May 2020 and in November", ["2020", "month:5", "month:11"]],
		["zh-Hans", "流通量 6.39 亿\n2020 年主网上线", ["639000000", "2020"]],
		["zh-Hans", "6 亿 2026 年", ["600000000", "2026"]],
	]) {
		assert.deepEqual(figuresOf(text.normalize("NFKC"), locale), expected, text);
	}
});
