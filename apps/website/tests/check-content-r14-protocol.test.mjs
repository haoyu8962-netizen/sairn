// R14 and the protocol's own staking (operator decision 2026-12-03): "stake", "staking" and "withdraw" also describe
// how the protocol works (a HIP-3 deployer stakes HYPE; validators slash it; the deployer withdraws it once its markets
// are settled). Such a use passes without a feature claim. Wording that suggests this website or its terminal offers
// staking or withdrawals still needs a claim, and so does anything the checker cannot tell apart: a sentence passes
// only when it names who stakes (a deployer, a validator, HYPE, HIP-3, the protocol), names no user, does not start
// with the bare verb, and neither it nor the lines around it speak of this product, the reader, or money to be earned.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet, rulesVersion } from "../scripts/content-rules/checker.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RULES = loadRuleSet({ localesDir: resolve(WEBSITE_ROOT, "tests/fixtures/content-rules/locales") });
// The fixture lists have no Traditional Chinese or Korean; such a draft is read with the real lists (R14 is the same).
const REAL_RULES = loadRuleSet();

function draft(body, { locale = "en", claims = [] } = {}) {
	const english = locale === "en";
	return [
		"---",
		"id: fixture-r14",
		`locale: ${locale}`,
		`title: ${english ? "A test draft about perpetual contracts" : "永续合约测试稿件的标题"}`,
		`description: ${english ? "A short description of the test draft for the checker." : "这是一篇给检查器用的测试稿件的简短说明。"}`,
		"keyPoints:",
		...(english
			? ["  - The first point of the draft.", "  - The second point of the draft.", "  - The third point of the draft."]
			: ["  - 第一个要点。", "  - 第二个要点。", "  - 第三个要点。"]),
		"revision: 1",
		...(english ? [] : ["translatedFrom: 1"]),
		"rules: [R1]",
		`claims: [${claims.join(", ")}]`,
		"answers:\n  - group: test.what_is\n    anchor: first-section",
		"related: []",
		"nativeReviewed: false",
		"---",
		"",
		body,
	].join("\n");
}

async function r14(body, options = {}) {
	const directory = mkdtempSync(join(tmpdir(), "check-r14-"));
	const name = `${options.locale ?? "en"}.md`;
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, name), draft(body, options));
	const ruleSet = options.locale === "zh-Hant" || options.locale === "ko" ? REAL_RULES : RULES;
	const result = await checkFiles({ ruleSet, cwd: WEBSITE_ROOT, type: "learn", files: [join(directory, name)] });
	return result.files.flatMap((file) => file.problems).filter((problem) => problem.rule === "R14");
}

const article = (lead, section = "The section explains the idea.") =>
	`${lead}\n\n## First section {#first-section}\n\n${section}\n`;
const LEAD = "HIP-3 markets are perpetual markets that a deployer defines and runs on Hyperliquid.";

const PROTOCOL = [
	"A deployer must stake HYPE before it can deploy a perp dex.",
	"Validators can slash a deployer's staked HYPE through a stake-weighted vote.",
	"Once all of a dex's assets are settled, the deployer can withdraw its staked HYPE.",
	"The deployer staking requirement is set by the protocol.",
	"Under HIP-3, the staking requirement is maintained for a period after the dex is deployed.",
	"Slashed stake is burned under HIP-3 rules.",
];

test("staking and withdrawals that describe the protocol pass without a claim", async () => {
	for (const sentence of PROTOCOL) {
		assert.deepEqual(await r14(article(LEAD, sentence)), [], sentence);
	}
	assert.deepEqual(await r14(article(`${LEAD} A deployer stakes HYPE to list markets.`)), [], "in the lead");
	assert.deepEqual(await r14(`${LEAD}\n\n## Deployer staking {#first-section}\n\nThe deployer stakes HYPE.\n`), [], "a heading that names the deployer");
	const table = "| Role | Duty |\n| --- | --- |\n| Deployer | Stakes HYPE |\n| Validators | Vote to slash a deployer |\n";
	assert.deepEqual(await r14(article(LEAD, table)), [], "a table cell that names HYPE");
	assert.deepEqual(await r14(article(LEAD, "- A deployer stakes HYPE.\n- Validators can slash it.\n")), [], "list items");
});

test("wording that offers staking or withdrawals, or cannot be told apart, still needs a claim", async () => {
	const product = [
		"You can stake HYPE in a few taps.",
		"Stake HYPE with {{value:brand.name}}.",
		"Deployers stake HYPE on our platform.",
		"Staking is available for HIP-3 deployers.",
		"Users can withdraw USDC at any time.",
		"Traders can withdraw from HIP-3 markets.",
		"Validators earn staking rewards.",
		"Staking matters.",
		"Withdraw your stake once the deployer settles.",
		"The terminal shows a deployer's staked HYPE.",
		"Deployers stake HYPE. You can do the same here.",
	];
	for (const sentence of product) {
		const problems = await r14(article(LEAD, sentence));
		assert.ok(problems.length >= 1, sentence);
	}
	assert.equal((await r14(`${LEAD}\n\n## Staking requirement {#first-section}\n\nA deployer stakes HYPE.\n`)).length, 1, "a heading without a protocol role");
	const row = "| Deployer | Stakes HYPE | Available in the app |\n| --- | --- | --- |\n| a | b | c |\n";
	assert.equal((await r14(article(LEAD, row))).length, 1, "a table row that offers it");
});

test("the protocol exception covers only staking and withdrawals", async () => {
	const terms = async (sentence) => (await r14(article(LEAD, sentence))).map((problem) => /\((.+?)\)/.exec(problem.message)[1]);
	assert.deepEqual(await terms("A deployer can place limit orders on its dex."), ["order.limit"]);
	assert.ok((await terms("A deployer can deposit HYPE into vaults.")).includes("account.vaults"));
	assert.ok((await terms("A deployer can deposit HYPE into vaults.")).includes("funds.deposit"));
	assert.deepEqual(await terms("A deployer can swap HYPE."), ["funds.swap"]);
});

test("a protocol use does not hide a later use of the same word that is not one", async () => {
	const near = await r14(article("A deployer stakes HYPE. Staking is one tap away.", "Text."));
	assert.equal(near.length, 1, "a product cue on the same line refuses the protocol sentence too");

	const problems = await r14(article("A deployer stakes HYPE.", "Staking matters."));
	assert.equal(problems.length, 1);
	assert.match(problems[0].message, /"Staking" names a product feature \(account\.staking\)/);
});

test("the localized staking words follow the same rule", async () => {
	const zh = (lead) => `${lead}\n\n## 第一节 {#first-section}\n\n这一节解释这个概念的含义和背景。\n`;
	assert.deepEqual(await r14(zh("部署方需要质押 HYPE 才能部署永续合约交易所，验证者可以罚没这部分质押。"), { locale: "zh-Hans" }), []);
	assert.equal((await r14(zh("在我们的应用里一键质押 HYPE，部署方也这样做。"), { locale: "zh-Hans" })).length, 1);
	assert.equal((await r14(zh("用户可以质押 HYPE 获得收益。"), { locale: "zh-Hans" })).length, 1);
	assert.equal((await r14(zh("部署方可以使用金库。"), { locale: "zh-Hans" })).length, 1, "金库 is not covered");
});

test("the protocol-use lists are part of the rules version", () => {
	assert.ok(RULES.protocolUse, "the rule set carries the protocol-use lists");
	assert.equal(rulesVersion(RULES), RULES.version);
	const wider = { ...RULES, protocolUse: { ...RULES.protocolUse, window: RULES.protocolUse.window + 1 } };
	assert.notEqual(rulesVersion(wider), RULES.version);
});

// Adversarial review round 1 (2026-12-03, a different model, every case run through the checker). P0 cases offer the
// feature through this site or its interface; P1 cases describe the protocol. Seven protocol descriptions stay refused
// on purpose: the staking word is not tied to a protocol role in its own sentence (a noun-first definition, a label, a
// pronoun), or the sentence also speaks to the reader or of a terminal, which the checker cannot tell from an offer.
const ROUND_1_REFUSE = [
	"Use this form to stake HYPE.",
	"Select Confirm below to withdraw HYPE.",
	"- Choose HYPE and press Continue to start staking.",
	"**Quick start:** Select HYPE to enable staking in this account.",
	"### Start staking HYPE with this form",
	"| Action | Control |\n| --- | --- |\n| Withdraw HYPE | Press Confirm below |",
	"This trading workspace handles HYPE withdrawals.",
	"Our terminal supports the following actions.\n\nFor funded accounts:\n\n- Initiate a HYPE withdrawal.",
	"You can stake HYPE on our terminal.",
	"This form lets a HIP-3 deployer withdraw collateral.",
	"| Action | Control |\n| --- | --- |\n| HYPE withdrawal | Press Confirm below |",
	"HYPE staking is enabled.",
	// kept refused on purpose (see above)
	"Stake is the collateral a HIP-3 deployer risks.",
	"No terminal controls whether validators slash a HIP-3 deployer's stake.",
	"If you ask who posts collateral under HIP-3, the deployer stakes HYPE.",
	"The HIP-3 deployer posts the collateral. It can withdraw that collateral once all its markets have settled.",
	"**Stake at risk:** Validators can slash the HIP-3 deployer's collateral.",
];
const ROUND_1_REFUSE_ZH = [
	"请在本页填写金额并确认质押 HYPE。",
	"选择 HYPE 后按下方确认键即可质押。",
	"**账户操作：** 本页面支持 HYPE 质押。",
	// kept refused on purpose
	"HIP-3 部署方质押的 HYPE 可以被验证者罚没，与交易终端无关。",
	"如果你想知道谁承担罚没风险，HIP-3 部署方质押的是自己的 HYPE。",
];
const ROUND_1_PASS = [
	"The HIP-3 deployer stakes HYPE even if no traders use the market.",
	"Under HIP-3, validators can slash a deployer's stake to protect users.",
	"| Role | Protocol duty |\n| --- | --- |\n| HIP-3 deployer | Stakes HYPE even when no users trade |",
	"Validators can slash the HIP-3 deployer's staked HYPE.",
];
const ROUND_1_PASS_ZH = ["HIP-3 部署方必须质押 HYPE，即使没有用户交易也一样。", "部署方可以质押 HYPE。"];
const ZH_LEAD = "本文介绍永续合约和相关的协议机制。";
const zhArticle = (section) => `${ZH_LEAD}\n\n## 第一节 {#first-section}\n\n${section}\n`;

test("adversarial review round 1: offers and unclear wording are refused", async () => {
	for (const section of ROUND_1_REFUSE) assert.ok((await r14(article(LEAD, section))).length >= 1, section);
	for (const section of ROUND_1_REFUSE_ZH) assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
});

test("adversarial review round 1: protocol descriptions pass", async () => {
	for (const section of ROUND_1_PASS) assert.deepEqual(await r14(article(LEAD, section)), [], section);
	for (const section of ROUND_1_PASS_ZH) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
});

// Adversarial review round 2 (2026-12-03, a new session of a different model, every case run through the checker). The
// P0 cases put a protocol role in front of an interface: a control, a sidebar, a keystroke, a heading or table header
// about the terminal, a link into the terminal. The fix reads a sentence only in protocol words and its whole section
// (heading, lead-in, link targets) for the product; the extra cases check the mechanism without the probe's own words.
// "Our terminal lets customers cash out HYPE." also passed: "cash out" is not in the feature dictionary, which is older
// than the exception and outside it (left for the operator). One round-1 pass case is refused now: a dashboard named in
// the same section is the same evidence as P4, P5 and P8, and the checker cannot tell the two apart.
const ROUND_2_REFUSE = [
	"Via the built-in ticket, deployers stake HYPE without leaving the trading desk.",
	"Deployers withdraw HYPE with the blue control beside the chart.",
	"**Built-in actions.** Deployers stake HYPE from the sidebar.",
	"### Terminal capabilities\n\n- Deployers withdraw HYPE with a single keystroke.",
	"| Trading terminal capability | Access |\n| --- | --- |\n| Deployers stake HYPE | Included by default |",
	"[Deployers stake HYPE](/terminal/stake) with the green control beside the chart.",
	"> \u201cFrom the sidebar, deployers withdraw in seconds.\u201d",
	"Our trading terminal includes the following workflows.\n\n### Shortcuts\n\n- Balances\n- Transfers\n- Deployers stake HYPE with F2.",
	// the same mechanisms without the probes' own words
	"Deployers stake HYPE with the toggle.",
	"### Terminal capabilities\n\n- Deployers withdraw HYPE.",
	"| Trading terminal capability | Access |\n| --- | --- |\n| Deployers stake HYPE | Yes |",
	"Our trading terminal includes the following workflows.\n\n### Workflows\n\n- Balances\n- Transfers\n- Deployers stake HYPE.",
	"[Deployers stake HYPE](/terminal/stake).",
	"Deployers stake HYPE.\n\nPrices update on the dashboard.",
	// kept refused on purpose: an interface named in the same section (see above)
	"- The HIP-3 deployer stakes HYPE.\n- Market prices appear on a separate dashboard.",
];
const ROUND_2_REFUSE_ZH = ["部署者可在侧栏质押 HYPE，无需离开交易工作台。", "部署方在面板上质押 HYPE。"];
const ROUND_2_PASS = [
	"Under HIP-3, HYPE must be staked by the deployer before deploying a perp DEX.",
	"HIP-3 requires the deployer to stake HYPE before launching a perp DEX.",
	"Under HIP-3, the HYPE that a deployer has staked can be slashed by validators.",
	"Under HIP-3, validators decide whether to slash the HYPE a deployer has put at stake.",
	"The HIP-3 protocol requires staking HYPE as collateral for a deployer-operated perp DEX.",
	"The HYPE posted as stake by a HIP-3 deployer is subject to slashing by validators.",
	"Under HIP-3, withdrawal of the deployer's HYPE is conditional on settlement of all its markets.",
	"A HIP-3 deployer that still has unsettled markets cannot withdraw its bonded HYPE.",
	"HIP-3 validators may vote to slash part of the HYPE staked by a deployer.",
	"Under HIP-3, deployers stake HYPE before launching a perp DEX.",
	// sentences from the first pipeline draft (2026-12-02)
	"A deployer must meet a HYPE staking requirement set by the protocol before it can deploy a perp dex. The documentation expects this requirement to fall over time as the infrastructure matures.",
	"Validators can slash a deployer's staked HYPE through a stake-weighted vote when a market is operated maliciously. Even after a deployer has started unstaking, its staked HYPE remains slashable during the unstaking waiting period.",
	"- **Who lists it.** A deployer that meets the HYPE staking requirement and deploys a perp dex.",
	"- **Slashing.** The burning of part or all of a deployer's staked HYPE after a validator vote.",
	"1. The HYPE staking requirement is expected to decrease as the infrastructure matures.\n2. A future upgrade may support multiple dex deployments sharing the same deployer and staking requirement.\n\nThese may have changed since this page was written.",
	"HIP-3, a Hyperliquid improvement proposal, lets any builder that meets the HYPE staking requirement deploy its own perp dex.",
	"Once all of a dex's assets are settled, the deployer's required staked HYPE is free to be unstaked.",
	"Validators can slash a deployer's staked HYPE through a stake-weighted vote.\n\n- The protocol does not police subjective wrongdoing. Downstream applications and the social layer can.",
];
// Kept refused from the same draft: no protocol role in the sentence; "above" points at the page; "this site" in the
// same section.
const DRAFT_REFUSE = [
	"**Staking requirement.** A deployer must meet a HYPE staking requirement set by the protocol.",
	"The staking requirement is maintained for a minimum period after the dex is deployed.",
	"The HIP-3 rules above apply to every deployer: each one has staked HYPE that validators can slash.",
	"Paragon is named on this site as a HIP-3 deployer.\n\nEach HIP-3 deployer has staked HYPE that validators can slash.",
];
const ROUND_2_PASS_ZH = ["根据 HIP-3 协议，质押 HYPE 是部署方上线永续合约交易所的前提。", "HIP-3 规则要求部署方在上线永续合约交易所之前先质押 HYPE。"];

test("adversarial review round 2: interface wording around a protocol role is refused", async () => {
	for (const section of ROUND_2_REFUSE) assert.ok((await r14(article(LEAD, section))).length >= 1, section);
	for (const section of ROUND_2_REFUSE_ZH) assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
	for (const section of DRAFT_REFUSE) assert.ok((await r14(article(LEAD, section))).length >= 1, section);
});

test("adversarial review round 2: passive, relative and required forms of the protocol pass", async () => {
	for (const section of ROUND_2_PASS) assert.deepEqual(await r14(article(LEAD, section)), [], section);
	for (const section of ROUND_2_PASS_ZH) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
});

// The forms round 2 let through (passive, relative clause, a Chinese clause with a protocol role) dressed up as protocol
// prose while they say that someone other than a protocol role stakes or withdraws, or name an interface (operator
// request 2026-12-03, no third review round). Each must be refused.
const RELAXED_DISGUISE = [
	// passive
	"HYPE can be staked by deployers and users alike.",
	"HYPE can be staked by deployers and by traders.",
	"HYPE is withdrawn by the deployer from the portfolio view.",
	"Collateral staked by a deployer can be withdrawn by any user.",
	// relative clause
	"The deployer that lists a market lets traders withdraw HYPE.",
	"A deployer that lists a market where traders can withdraw HYPE.",
	"A deployer who opens the trading view can withdraw HYPE.",
	"Any deployer that users trade with can stake HYPE for them.",
];
const RELAXED_DISGUISE_ZH = [
	"用户和部署方都能质押 HYPE。",
	"部署方上线的市场里用户可以质押 HYPE。",
	"质押 HYPE 的既可以是部署方也可以是交易者。",
	"部署方在交易视图里一步质押 HYPE。",
];

const RELAXED_DISGUISE_ZH_MORE = ["即使部署方已开始解除质押，用户在等待期内也可以解除质押。", "质押要求很低，用户也能参与。"];
// Chinese as a translation of the first pipeline draft would read: the Chinese clause form reads every word, so these
// pin the protocol words it knows.
const TRANSLATED_PASS_ZH = [
	"部署方必须满足协议设定的 HYPE 质押要求，才能部署永续合约交易所。",
	"验证者可以通过按质押加权的投票，罚没部署方质押的 HYPE。",
	"即使部署方已开始解除质押，其质押的 HYPE 在解除质押等待期内仍可被罚没。",
	"部署方质押的 HYPE 被罚没后会被销毁。",
	"所有资产结算完毕后，部署方即可解除质押。",
	"满足 HYPE 质押要求的部署方可以部署永续合约交易所。",
	"HYPE 质押要求预计会随着基础设施的成熟而降低。",
	"未来的升级可能允许多个交易所部署共用同一个部署方和质押要求。",
];

test("disguised offers in the passive, relative and Chinese clause forms are refused", async () => {
	for (const section of RELAXED_DISGUISE) assert.ok((await r14(article(LEAD, section))).length >= 1, section);
	for (const section of [...RELAXED_DISGUISE_ZH, ...RELAXED_DISGUISE_ZH_MORE]) {
		assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
	}
});

test("Chinese protocol prose of the kind a translation gives passes", async () => {
	for (const section of TRANSLATED_PASS_ZH) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
});

// The rewritten first pipeline draft (fourth smoke test, 2026-12-03): protocol prose that names a role in every
// sentence and no interface; refused only because the vocabulary lacked common words and "deployer's required stake"
// was not read as the deployer's stake.
const FIRST_DRAFT_PASS = [
	"The deployer must stake HYPE at the level the protocol sets before deploying a perp dex.",
	"The deployer staking requirement stays in force for a minimum period after the deployer's dex is deployed.",
	"Once every asset in the dex is settled, a deployer's required stake is free to be unstaked.",
	"A deployer's staked HYPE stays slashable during the deployer unstaking waiting period, even after the deployer has started unstaking.",
	"A deployer's slashed stake is burned rather than paid out to affected users.",
	"The documentation says the deployer staking requirement is expected to decrease over time as the infrastructure matures.",
	"It also says a future upgrade may support multiple dex deployments that share the same deployer and the same deployer staking requirement.",
];
// One word between "deployer's" and "stake" reads only when it qualifies the stake; anything else is refused.
const MODIFIER_DISGUISE = [
	"A deployer's users stake HYPE.",
	"A deployer's traders stake HYPE once a market is listed.",
	"The deployer's required stake can be withdrawn by any user.",
	"A deployer's required stake is paid out to users as rewards.",
	"A deployer's required stake stays in our terminal.",
	"A deployer's required stake is shown on the dashboard.",
];

test("protocol prose of the rewritten first draft passes", async () => {
	for (const section of FIRST_DRAFT_PASS) assert.deepEqual(await r14(article(LEAD, section)), [], section);
	assert.deepEqual(await r14(article(LEAD, FIRST_DRAFT_PASS.join(" "))), [], "the sentences together");
});

test("a word between the role and its stake that is not a stake modifier is refused", async () => {
	for (const section of MODIFIER_DISGUISE) assert.ok((await r14(article(LEAD, section))).length >= 1, section);
});

// The Chinese translation of that draft (fifth smoke test, 2026-12-03): protocol prose refused only because the Chinese
// vocabulary lacked common words (最短, 权重, 计票, 发起, 逐步, 项) and because "选择" in a nearby line, where the deployer
// chooses the oracle, was read as an instruction to the reader. Traditional Chinese reads the same words.
const SMOKE_5_PASS_ZH = [
	"永续 DEX 完成部署后，部署者仍须在协议规定的最短期限内满足质押要求。",
	"部署者恶意运营市场时，验证者可以通过按质押权重计票的投票罚没该部署者质押的 HYPE。",
	"部署者发起解除质押后，在解除质押的等待期内，部署者质押的 HYPE 仍可能被罚没。",
	"文档预计，随着基础设施逐渐成熟，协议对部署者的质押要求将逐步降低。未来的升级也可能允许同一部署者部署多个永续 DEX，并共用一项部署者质押要求。",
];
const SMOKE_5_PASS_ZH_HANT = [
	"永續 DEX 完成部署後，部署者仍須在協議規定的最短期限內滿足質押要求。",
	"部署者惡意運營市場時，驗證者可以通過按質押權重計票的投票罰沒該部署者質押的 HYPE。",
	"部署者發起解除質押後，在解除質押的等待期內，部署者質押的 HYPE 仍可能被罰沒。",
	"文檔預計，隨著基礎設施逐漸成熟，協議對部署者的質押要求將逐步降低。未來的升級也可能允許同一部署者部署多個永續 DEX，並共用一項部署者質押要求。",
];

test("Chinese protocol prose of the fifth smoke test passes, in both scripts", async () => {
	for (const section of SMOKE_5_PASS_ZH) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
	for (const section of SMOKE_5_PASS_ZH_HANT) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hant" }), [], section);
});

// The deployer's choices in that translation (its lines 72 and 76) refused the protocol lines two lines away. The owner
// decided (2026-12-03) that a deployer choosing the oracle is no instruction to the reader: 选择 / 選擇 is left out when a
// deployer (部署方, 部署者) chooses a protocol object and every word of its sentence is a protocol or function word
// (protocol-use.mjs). The owner's sentences, faithful Traditional versions, and the translation's two sections as the
// pipeline wrote them (final/zh-hans.md, lines 63-85).
const OWNER_CHOICES_ZH = [
	"市场参数。部署者制定合约规格、选择预言机、设定杠杆上限，并可选择任意计价资产作为永续 DEX 的抵押品。",
	"每个 HIP-3 市场的预言机价格由部署者设定。协议对预言机的形式没有限制，由部署者选择数据来源并制定规则。",
];
const OWNER_CHOICES_ZH_HANT = [
	"市場參數。部署者制定合約規格、選擇預言機、設定槓桿上限，並可選擇任意計價資產作為永續 DEX 的抵押品。",
	"每個 HIP-3 市場的預言機價格由部署者設定。協議對預言機的形式沒有限制，由部署者選擇數據來源並制定規則。",
];
const STAKING_ZH = "部署者必须先按协议规定的数量质押 HYPE，才能部署永续 DEX。";
const STAKING_ZH_HANT = "部署者必須先按協議規定的數量質押 HYPE，才能部署永續 DEX。";
const BETWEEN_ZH = "部署者须就市场运营向验证者负责。";
const BETWEEN_ZH_HANT = "部署者須就市場運營向驗證者負責。";
/** `line` with a staking line one line and two lines above it and below it, in one section. */
const nearStaking = (line, staking = STAKING_ZH, between = BETWEEN_ZH) => [
	`${staking}\n\n${line}`,
	`${line}\n\n${staking}`,
	`${staking}\n\n${between}\n\n${line}`,
	`${line}\n\n${between}\n\n${staking}`,
];
const SMOKE_5_SECTIONS_ZH = `## HIP-3 市场如何运作 {#first-section}

HIP-3 部署者可以在 HyperCore 上推出永续 DEX。每个永续 DEX 都是独立的交易场所，有自己的保证金机制、订单簿和部署者设置。协议规则规定了部署资格以及资产上架的方式。

- **部署者质押要求。** 部署者必须先按协议规定的数量质押 HYPE，才能部署永续 DEX。
- **部署者质押期限。** 永续 DEX 完成部署后，部署者仍须在协议规定的最短期限内满足质押要求。
- **部署者解除质押。** 永续 DEX 内的所有资产完成结算后，部署者可以解除协议要求的质押。
- **符合条件的部署者可部署永续 DEX。** 满足质押要求的部署者可以部署永续 DEX。
- **资产上架。** 部署者在一个永续 DEX 上架的首批少量资产无需拍卖。后续资产须参加荷兰式拍卖。所有永续 DEX 共用这一拍卖机制，其超参数与 HIP-1 拍卖相同。
- **市场参数。** 部署者制定合约规格、选择预言机、设定杠杆上限，并可选择任意计价资产作为永续 DEX 的抵押品。

## 谁设定预言机价格，部署者承担哪些责任 {#oracle-and-deployer-responsibility}

每个 HIP-3 市场的预言机价格由部署者设定。协议对预言机的形式没有限制，由部署者选择数据来源并制定规则。HIP-3 文档指出，永续合约最适合定义明确、难以操纵且具有重要经济意义的标的资产或数据源。多数价格指数不适合作为永续合约的预言机数据源。

部署者须就市场运营向验证者负责。

- 部署者恶意运营市场时，验证者可以通过按质押权重计票的投票罚没该部署者质押的 HYPE。
- 部署者发起解除质押后，在解除质押的等待期内，部署者质押的 HYPE 仍可能被罚没。
- 罚没规则对恶意行为和能力不足一视同仁。部署者偏离设计合理的合约规格、严格执行设计不当的合约规格，或私钥遭到泄露，均按同一规则处理。
- 从部署者处罚没的质押资产会被销毁，不会赔付给受影响的用户。

协议层不介入涉及市场运营的主观争议。文档指出，下游应用层和社交层可以介入。`;
// More choices a deployer makes, in the line or around it.
const CHOICE_PASS_ZH = [
	"- **符合条件的部署者可部署永续 DEX。** 满足质押要求的部署者可以部署永续 DEX。\n- **资产上架。** 部署者在一个永续 DEX 上架的首批少量资产无需拍卖。\n- **市场参数。** 部署者制定合约规格、选择预言机、设定杠杆上限，并可选择任意计价资产作为永续 DEX 的抵押品。",
	"协议对预言机的形式没有限制，由部署者选择数据来源并制定规则。\n\n部署者须就市场运营向验证者负责。\n\n- 部署者恶意运营市场时，验证者可以通过按质押权重计票的投票罚没该部署者质押的 HYPE。",
	"部署方可以质押 HYPE，并选择预言机。",
	"部署者可选择任意抵押品。\n\n部署者质押 HYPE 后即可上线。",
];
const CHOICE_PASS_ZH_HANT = [
	"協議對預言機的形式沒有限制，由部署者選擇數據來源並制定規則。\n\n部署者須就市場運營向驗證者負責。\n\n- 部署者惡意運營市場時，驗證者可以通過按質押權重計票的投票罰沒該部署者質押的 HYPE。",
];

test("a deployer's choice of a protocol object does not refuse the staking lines around it, in both scripts", async () => {
	for (const choice of OWNER_CHOICES_ZH) {
		for (const section of nearStaking(choice)) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
	}
	for (const choice of OWNER_CHOICES_ZH_HANT) {
		for (const section of nearStaking(choice, STAKING_ZH_HANT, BETWEEN_ZH_HANT)) {
			assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hant" }), [], section);
		}
	}
	assert.deepEqual(await r14(`${ZH_LEAD}\n\n${SMOKE_5_SECTIONS_ZH}\n`, { locale: "zh-Hans" }), [], "the translation's two sections");
	for (const section of CHOICE_PASS_ZH) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
	for (const section of CHOICE_PASS_ZH_HANT) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hant" }), [], section);
});

// A choice the reader is told to make, or someone other than the role makes, or made in an interface, still refuses.
const CHOICE_DISGUISE_ZH = [
	"部署方可以质押 HYPE。\n\n质押前，选择 HYPE 即可。",
	"部署方质押 HYPE 后，选择市场即可。",
	"部署方可以质押 HYPE。\n\n部署者质押后，可选择任意市场。",
	"部署方可以质押 HYPE。\n\n部署者和用户都可以选择预言机。",
	"部署方可以质押 HYPE。\n\n用户和部署者都可以选择预言机。",
	"部署方可以质押 HYPE。\n\n部署者在页面上选择预言机。",
	"部署方可以质押 HYPE。\n\n为部署者选择预言机。",
	"部署方可以质押 HYPE。\n\n部署者让读者选择预言机。",
	"部署方可以质押 HYPE。\n\n部署者选择预言机，然后选择质押金额。",
	// each guard on its own, with an object the role does choose
	"部署方可以质押 HYPE。\n\n部署者可以选择预言机，用户也可以。",
	"部署方可以质押 HYPE。\n\n部署者可以选择预言机，详见页面。",
	"部署方可以质押 HYPE。\n\n部署者可以选择预言机，详见本网站。",
	"部署方可以质押 HYPE。\n\n部署者只需选择预言机。",
	"部署方可以质押 HYPE。\n\n部署者在交易所上架资产、选择预言机。",
	"部署方可以质押 HYPE。\n\n部署者在后台设置参数，并可选择预言机。",
	"部署方质押 HYPE 后，可选择预言机。",
	"部署方可以质押 HYPE。\n\n部署者可以选择预言机？用户也可以！",
	// guards the vocabulary of the sentence does not cover: a Latin actor in `vocabulary`, a place made of protocol words
	"部署方可以质押 HYPE。\n\n部署者可以选择预言机，traders 也可以。",
	"部署方可以质押 HYPE。\n\n部署者可以选择预言机，在此即可。",
	"部署方可以质押 HYPE。\n\n部署者在交易所内、选择预言机。",
	"部署方可以质押 HYPE。\n\n部署者在交易所内，并可选择预言机。",
];
const CHOICE_DISGUISE_ZH_HANT = ["部署方可以質押 HYPE。\n\n部署者在頁面上選擇預言機。", "部署方可以質押 HYPE。\n\n為部署者選擇預言機。"];

test("a choice the reader makes, someone else makes or an interface offers still refuses", async () => {
	for (const section of CHOICE_DISGUISE_ZH) assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
	for (const section of CHOICE_DISGUISE_ZH_HANT) assert.ok((await r14(zhArticle(section), { locale: "zh-Hant" })).length >= 1, section);
});

// Only a deployer's choice (owner decision 2026-12-03): a validator, a delegator, the protocol or anyone else choosing
// keeps 选择 an instruction, even with a protocol object and only protocol words around it (round 2: "由验证者选择抵押品，
// 向验证者质押 HYPE 即可共享交易费用。").
const CHOICE_NOT_DEPLOYER_ZH = [
	"由验证者选择抵押品，向验证者质押 HYPE 即可共享交易费用。",
	"验证者可选择预言机，向验证者质押 HYPE 即可。",
	...nearStaking("验证者选择预言机。"),
	...nearStaking("由验证者选择数据来源并制定规则。"),
	`${STAKING_ZH}\n\n验证人制定合约规格、选择预言机。`,
	`${STAKING_ZH}\n\n验证者可以质押 HYPE，并可选择预言机。`,
	`${STAKING_ZH}\n\n委托人可以选择计价资产。`,
	`${STAKING_ZH}\n\n由协议选择预言机。`,
];
const CHOICE_NOT_DEPLOYER_ZH_HANT = [`${STAKING_ZH_HANT}\n\n由驗證者選擇數據來源並制定規則。`, `${STAKING_ZH_HANT}\n\n驗證人可以選擇預言機。`];

test("only a deployer's choice is left out: a validator, a delegator or anyone else choosing still refuses", async () => {
	for (const section of CHOICE_NOT_DEPLOYER_ZH) assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
	for (const section of CHOICE_NOT_DEPLOYER_ZH_HANT) assert.ok((await r14(zhArticle(section), { locale: "zh-Hant" })).length >= 1, section);
});

test("the choice rule is part of the rules version", () => {
	const choice = RULES.protocolUse.choice;
	assert.ok(choice, "the rule set carries the choice rule");
	const narrower = { ...RULES, protocolUse: { ...RULES.protocolUse, choice: { ...choice, nested: /让/u } } };
	assert.notEqual(rulesVersion(narrower), RULES.version);
	const fewer = { ...RULES, protocolUse: { ...RULES.protocolUse, choice: { ...choice, objects: new Set(["预言机"]) } } };
	assert.notEqual(rulesVersion(fewer), RULES.version);
});

// Adversarial review of the choice rule (2026-12-03, round 1, every case run through the checker): a role word that only
// names a place or a list ("部署者专区", "验证者列表"), a choice of something other than a protocol object ("本网站", "HYPE
// 数量", "这里"), a reader addressed through the role ("部署者（也就是各位）"), a choice made for a newcomer, a place or
// wallet step the interface list does not know. All of them were refused before the rule and must stay refused.
const CHOICE_ROUND_1_REFUSE_ZH = [
	"部署者专区里选择 HYPE 数量，部署者即可质押。",
	"验证者列表中选择一位验证者，即可满足质押要求。",
	"部署者质押 HYPE 后即可上线。\n\n部署者选择网站右上角的部署者专区即可。",
	"部署者质押 HYPE，并且可以选择在本网站随时取回。",
	"部署者可选择本网站，部署者质押 HYPE 后即可上线。",
	"## 部署者选择本网站的三个理由 {#first-section}\n\n1. 部署者质押 HYPE 后即可上线。\n2. 部署者可以随时取回质押的 HYPE。\n3. 部署者选择预言机只需一步。",
	"部署者选择这里的理由很简单。部署者在此质押 HYPE 即可上线，部署者质押的 HYPE 也可以随时取回。",
	"部署者建议新手选择本网站，部署者质押 HYPE 即可上线。",
	"部署方可以质押 HYPE。\n\n部署者（也就是各位）只需选择 HYPE 数量即可。",
	"部署者选择哪里？当然是这里！部署者在此质押 HYPE 即可上线。",
	"部署方可以质押 HYPE。\n\n想成为部署者？部署者只需选择 HYPE 数量。",
	"部署方可以质押 HYPE。\n\n部署者连接钱包后选择 HYPE 数量即可。",
	"部署方可以质押 HYPE。\n\n部署者在弹窗中选择 HYPE 数量即可。",
	"部署方可以质押 HYPE。\n\n部署者在 Portal 里选择 HYPE 数量即可。",
	"| 步骤 | 说明 |\n|---|---|\n| 一 | 部署者专区里选择 HYPE 数量 |\n| 二 | 部署者即可质押 |",
	"部署者代新手选择 HYPE 数量，部署者即可质押。",
	"验证者选择好后，向验证者质押即可。",
	"验证者选择好后，向验证者质押 HYPE 即可共享交易费用。",
	"验证者自由选择，向验证者发起质押即可。",
	"1. 验证者选择完毕。\n2. 输入 HYPE 数量。\n3. 向验证者发起质押即可。",
	"部署者可以质押 HYPE。\n\n部署者控制台中选择 HYPE 数量，签名即可。",
	"验证者选择好之后，向验证者发起一项质押即可，最短时间内即可解除质押。",
];
const CHOICE_ROUND_1_REFUSE_ZH_HANT = [
	"部署者專區裡選擇 HYPE 數量，部署者即可質押。",
	"驗證者列表中選擇一位驗證者，即可滿足質押要求。",
	"## 部署者選擇本網站的三個理由 {#first-section}\n\n1. 部署者質押 HYPE 後即可上線。\n2. 部署者可以隨時取回質押的 HYPE。\n3. 部署者選擇預言機只需一步。",
	"部署方可以質押 HYPE。\n\n部署者（也就是妳）只需選擇 HYPE 數量即可。",
	"部署者選擇好數量後，部署者即可質押，妳就能上線。",
	"驗證者選擇好後，向驗證者質押即可。",
	"1. 驗證者選擇完畢。\n2. 輸入 HYPE 數量。\n3. 向驗證者發起質押即可。",
];

test("adversarial review of the choice rule: a choice that is not a protocol role's choice of a protocol object refuses", async () => {
	for (const section of CHOICE_ROUND_1_REFUSE_ZH) assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
	for (const section of CHOICE_ROUND_1_REFUSE_ZH_HANT) assert.ok((await r14(zhArticle(section), { locale: "zh-Hant" })).length >= 1, section);
});

// Adversarial review of the choice rule, round 2 (2026-12-03, every case run through the checker): the P0 sentences with
// the variants the reviewers ran, and the P1 ones the rule caused. The rule then read only the words between the role and
// the choice. Now every word of the choice's sentence must be a protocol or function word, so an interface step listed
// with 、 or taken after the object, an interface in the clause a "并可" carries on, the reader addressed or made the role
// in any clause, a call to act and this exchange keep 选择 an instruction. (Round 2 also refused a link in the section
// and a choice next to a staking sentence with a word outside the vocabulary, "…，本公司负责上线。"; round 7 removed both
// guards, and those cases are read as their synonym twins below.)
const INTERFACE_STEPS_ZH = ["打开后台", "打开菜单", "打开官网", "打开仪表盘", "打开部署向导", "打开表单", "打开首页", "打开移动端", "打开标签页", "打开 Settings", "打开 Deploy 页", "切换模式", "打开工具", "打开助手", "扫一扫", "充值 USDC", "买入 HYPE", "输入 HYPE 数量"];
const WIZARD_STEPS_ZH = ["打开部署向导", "进入后台", "点开设置", "打开插件", "扫描二维码", "勾选条款", "切换到部署模式", "授权、签名", "签名授权", "开户、入金", "绑定地址", "输入参数"];
const CALLS_TO_ACT_ZH = ["快来试试！", "赶快行动吧！", "马上开始吧。", "还在等什么？", "手续费全免。", "零门槛。", "欢迎咨询客服。", "详见官网。"];
const CHOICE_ROUND_2_REFUSE_ZH = [
	// an interface step listed with 、, in numbered steps and in tables
	...INTERFACE_STEPS_ZH.map((step) => `1. 部署者${step}、选择预言机。\n2. 部署者质押 HYPE 即可。`),
	...WIZARD_STEPS_ZH.map((step) => `部署者${step}、选择预言机，部署者即可质押 HYPE。`),
	"部署者开户、入金、选择预言机后，部署者即可质押 HYPE。",
	"| 步骤 | 做法 |\n|---|---|\n| 一 | 部署者打开后台、选择抵押品 |\n| 二 | 部署者质押 HYPE |",
	"| 步骤 | 说明 |\n|---|---|\n| 一 | 部署者打开部署向导、选择预言机 |\n| 二 | 部署者即可质押 HYPE |",
	"| 角色 | 做法 |\n|---|---|\n| 部署者 | 部署者打开菜单，并选择抵押品 |\n| 部署者 | 部署者质押 HYPE |",
	// an action after the object
	...["后点确定", "后按下一步", "并提交", "并输入数量", "后签名", "后刷新", "后拖动滑块"].map((step) => `部署者选择抵押品${step}，部署者即可质押 HYPE。`),
	...["复制下面的代码", "按提示操作", "三步就能完成"].map((step) => `部署者选择抵押品，${step}，部署者即可质押 HYPE。`),
	// an interface in the clause a carry-on continues
	"部署者点开右侧菜单，并选择抵押品，部署者再质押 HYPE 即可。",
	...nearStaking("部署者打开仪表盘，并可选择任意抵押品。"),
	...["同时", "并且可以", "而且可"].map((link) => `部署者打开后台，${link}选择预言机，部署者再质押 HYPE 即可。`),
	...["部署者后台开通后，还可选择预言机。", "部署者模式下，还可选择抵押品。", "部署者于后台开通后，并可选择预言机。"].map((line) => `${STAKING_ZH}\n\n${line}`),
	// the reader: addressed after the object, made the role in a lead clause, named after the choice, put in the list
	"部署者可选择预言机（也就是各位要做的第一步），部署者再质押 HYPE 即可上线。",
	"各位作为部署者，部署者须选择预言机，部署者再质押 HYPE 即可。",
	"阁下若是部署者，部署者须选择预言机，部署者再质押 HYPE 即可。",
	"读者若想上线市场：部署者须选择预言机，部署者再质押 HYPE 即可。",
	"各位读者，部署者须选择预言机，部署者再质押 HYPE 即可。",
	"新手也能做到：部署者须选择预言机，部署者再质押 HYPE 即可。",
	"部署者可选择预言机，部署者质押 HYPE 后，咱们就能上线自己的市场。",
	...["读者亦然", "各位亦然", "阁下亦然", "咱们亦然", "新手亦然", "读者作为部署者亦然"].map((tail) => `部署者须质押 HYPE，并可选择预言机，${tail}。`),
	"作为读者，部署者须质押 HYPE，并可选择预言机。",
	"部署者须质押 HYPE。\n\n部署者可选择预言机，读者同样可以。",
	"部署者和屏幕前的朋友、选择抵押品，部署者质押 HYPE 即可上线。",
	"部署者【屏幕前的朋友】、选择抵押品，部署者质押 HYPE 即可上线。",
	"部署者与会员、选择抵押品，部署者质押 HYPE 即可上线。",
	"部署者们、选择抵押品，部署者质押 HYPE 即可上线。",
	// a call to act, a next step, this exchange
	...CALLS_TO_ACT_ZH.map((call) => `部署者选择预言机，部署者质押 HYPE 即可上线，${call}`),
	"部署者可选择预言机？部署者即可质押 HYPE，马上开始！",
	"部署者须质押 HYPE。\n\n部署者也可选择预言机，欢迎体验。",
	"部署者须质押 HYPE。\n\n部署者可选择预言机：选好之后点下一步。",
	"部署者须质押 HYPE。\n\n部署者可选择预言机（详见设置页）。",
	"部署者可选择任意抵押品，部署者质押 HYPE 后，本所即为其上线市场。",
	"我司协助上线：部署者可选择预言机，部署者质押 HYPE 即可。",
	"部署者可选择预言机，部署者质押 HYPE 即可，全程由我方协助。",
	"部署者可选择任意抵押品，部署者质押 HYPE，本公司全程代办。",
];
const CHOICE_ROUND_2_REFUSE_ZH_HANT = [
	"部署者可選擇預言機（也就是妳要做的第一步），部署者再質押 HYPE 即可上線。",
	"部署者可選擇預言機，部署者質押 HYPE 後，妳就能上線自己的市場。",
	"部署者選擇抵押品後按確定，部署者即可質押 HYPE。",
	"部署者點開右側選單，並選擇擔保品，部署者再質押 HYPE 即可。",
	...["閣下亦然", "讀者亦然", "各位亦然", "咱們亦然"].map((tail) => `部署者須質押 HYPE，並可選擇預言機，${tail}。`),
	"部署者須質押 HYPE。\n\n部署者可選擇預言機，讀者亦然。",
	"部署者打開控制臺、選擇預言機，部署者即可質押 HYPE。",
	...["打開控制臺", "打開工作臺", "經由平臺", "開啓設定", "啓用"].map((step) => `部署者須質押 HYPE。\n\n部署者${step}、選擇預言機。`),
	"| 一 | 部署者打開控制臺、選擇預言機 |\n| 二 | 部署者即可質押 HYPE |",
	"| 步驟 | 說明 |\n|---|---|\n| 一 | 部署者打開控制臺、選擇預言機 |\n| 二 | 部署者即可質押 HYPE |",
	...["打開選單", "打開官網", "打開部署精靈"].map((step) => `1. 部署者${step}、選擇預言機。\n2. 部署者質押 HYPE 即可。`),
];

test("adversarial review of the choice rule, round 2: interface steps, readers and calls to act still refuse", async () => {
	for (const section of CHOICE_ROUND_2_REFUSE_ZH) assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
	for (const section of CHOICE_ROUND_2_REFUSE_ZH_HANT) assert.ok((await r14(zhArticle(section), { locale: "zh-Hant" })).length >= 1, section);
});

// Japanese 選択 and Korean 선택 are not part of the decision: they still refuse the staking lines around them.
test("Japanese 選択 and Korean 선택 still refuse the staking lines around them", async () => {
	const ja = (section) => `本文は永続契約の仕組みを説明します。\n\n## 第一節 {#first-section}\n\n${section}\n`;
	const jaStaking = "デプロイヤーはHYPEのステーキングが必要です。";
	assert.deepEqual(await r14(ja(jaStaking), { locale: "ja" }), [], "the Japanese staking line on its own");
	assert.ok((await r14(ja(`${jaStaking}\n\nデプロイヤーはオラクルを選択します。`), { locale: "ja" })).length >= 1, "選択");
	const ko = (section) => `이 글은 무기한 계약의 구조를 설명합니다.\n\n## 첫 번째 절 {#first-section}\n\n${section}\n`;
	const koStaking = "배포자는 HYPE 스테이킹이 필요합니다.";
	assert.deepEqual(await r14(ko(koStaking), { locale: "ko" }), [], "the Korean staking line on its own");
	assert.ok((await r14(ko(`${koStaking}\n\n배포자는 오라클을 선택합니다.`), { locale: "ko" })).length >= 1, "선택");
});

// Rule 3's window stops at its section (owner decision 2026-12-03 on the fifth smoke test, where 提供 in the first line
// under "## Hyperliquid 上的 trade[XYZ]" refused the staking line that ends the section above it; final/zh-hans.md,
// lines 110-120). An <h2> line belongs to the section it opens, the lines above it see neither it nor anything after it,
// and the lead is a section of its own; an <h3> or lower heading opens no section. Within its section the window is
// unchanged.
const LAUNCH_ZH =
	"协议文档将 HIP-3 描述为永续合约上架流程迈向完全去中心化的重要里程碑。文档预计，随着基础设施逐渐成熟，协议对部署者的质押要求将逐步降低。未来的升级也可能允许同一部署者部署多个永续 DEX，并共用一项部署者质押要求。";
const TRADE_XYZ_ZH =
	"据 trade[XYZ] 的文档，trade[XYZ] 在 Hyperliquid 上部署基础金融组件并提供交易体验。其永续合约市场通过 HIP-3 部署，涵盖股票、股票指数、商品、货币和上市前市场。按照 HIP-3 规则，永续合约市场由部署者负责定义和运营。";
const SMOKE_5_WINDOW_ZH = `## 推出及后续更新 {#first-section}

${LAUNCH_ZH}

## Hyperliquid 上的 trade[XYZ] {#trade-xyz}

${TRADE_XYZ_ZH}

trade[XYZ] 还提供非托管界面。根据其文档，该界面不持有用户资产，也不运营 HyperCore。用户还可以通过其他方式访问 trade[XYZ] 市场。

以下说明适用于 trade[XYZ] 的每个股票永续合约市场。此合约不是股份，也不赋予对该公司的任何所有权。`;
const LAUNCH_ZH_HANT =
	"協議文檔將 HIP-3 描述為永續合約上架流程邁向完全去中心化的重要里程碑。文檔預計，隨著基礎設施逐漸成熟，協議對部署者的質押要求將逐步降低。未來的升級也可能允許同一部署者部署多個永續 DEX，並共用一項部署者質押要求。";
const TRADE_XYZ_ZH_HANT =
	"據 trade[XYZ] 的文檔，trade[XYZ] 在 Hyperliquid 上部署基礎金融組件並提供交易體驗。其永續合約市場通過 HIP-3 部署，涵蓋股票、股票指數、商品、貨幣和上市前市場。按照 HIP-3 規則，永續合約市場由部署者負責定義和運營。";
// The English analogue (final/en.md, lines 109-115, with "offers" in the first line under the heading).
const LAUNCH_EN =
	"The protocol documentation describes HIP-3 as a key milestone toward fully decentralizing the perp listing process. The documentation says the deployer staking requirement is expected to decrease over time as the infrastructure matures. It also says a future upgrade may support multiple dex deployments that share the same deployer and the same deployer staking requirement.";
const TRADE_XYZ_EN = "According to its documentation, trade[XYZ] offers financial primitives and trading experiences on Hyperliquid.";
const STAKING_EN = "A deployer must stake HYPE before it can deploy a perp dex.";
const PRODUCT_HEADING_ZH = "trade[XYZ] 提供的市场";
const PRODUCT_HEADING_EN = "What trade[XYZ] offers";

const WINDOW_PASS_ZH = [
	`${ZH_LEAD}\n\n${SMOKE_5_WINDOW_ZH}\n`,
	// the next section's own heading, and an <h3> under it
	`${ZH_LEAD}\n\n## 第一节 {#first-section}\n\n${STAKING_ZH}\n\n## ${PRODUCT_HEADING_ZH} {#trade-xyz}\n\n${BETWEEN_ZH}\n`,
	`${ZH_LEAD}\n\n## 第一节 {#first-section}\n\n${STAKING_ZH}\n\n## 第二节 {#second-section}\n\n### ${PRODUCT_HEADING_ZH}\n\n${BETWEEN_ZH}\n`,
	// the lead is a section of its own
	`${ZH_LEAD}\n\n${STAKING_ZH}\n\n## Hyperliquid 上的 trade[XYZ] {#first-section}\n\n${TRADE_XYZ_ZH}\n`,
	// a staking line that opens a section does not see the end of the section above
	`${ZH_LEAD}\n\n## Hyperliquid 上的 trade[XYZ] {#first-section}\n\n${TRADE_XYZ_ZH}\n\n## 推出及后续更新 {#launch-and-updates}\n\n${LAUNCH_ZH}\n`,
];
const WINDOW_PASS_EN = [
	`${LEAD}\n\n## Launch and later updates {#first-section}\n\n${LAUNCH_EN}\n\n## trade[XYZ] on Hyperliquid {#trade-xyz}\n\n${TRADE_XYZ_EN}\n`,
	`${LEAD}\n\n## First section {#first-section}\n\n${STAKING_EN}\n\n## ${PRODUCT_HEADING_EN} {#trade-xyz}\n\n${LEAD}\n`,
	`${LEAD}\n\n## First section {#first-section}\n\n${STAKING_EN}\n\n## Second section {#second-section}\n\n### ${PRODUCT_HEADING_EN}\n\n${LEAD}\n`,
	`${LEAD}\n\n${STAKING_EN}\n\n## trade[XYZ] on Hyperliquid {#first-section}\n\n${TRADE_XYZ_EN}\n`,
	`${LEAD}\n\n## trade[XYZ] on Hyperliquid {#first-section}\n\n${TRADE_XYZ_EN}\n\n## Launch and later updates {#launch-and-updates}\n\n${LAUNCH_EN}\n`,
];

test("the window stops at its section: a staking line does not see the next section's heading or lines", async () => {
	for (const body of WINDOW_PASS_ZH) assert.deepEqual(await r14(body, { locale: "zh-Hans" }), [], body);
	const hant = `${ZH_LEAD}\n\n## 推出及後續更新 {#first-section}\n\n${LAUNCH_ZH_HANT}\n\n## Hyperliquid 上的 trade[XYZ] {#trade-xyz}\n\n${TRADE_XYZ_ZH_HANT}\n`;
	assert.deepEqual(await r14(hant, { locale: "zh-Hant" }), [], hant);
	for (const body of WINDOW_PASS_EN) assert.deepEqual(await r14(body), [], body);
});

// In its own section the window reads as before: the product word one or two lines away, in the section's own <h2>
// heading, or in an <h3> heading of the same section, refuses the staking line.
const WINDOW_REFUSE_ZH = [
	...nearStaking(TRADE_XYZ_ZH).map(zhArticle),
	...nearStaking(`### ${PRODUCT_HEADING_ZH}`).map(zhArticle),
	`${ZH_LEAD}\n\n## ${PRODUCT_HEADING_ZH} {#first-section}\n\n${STAKING_ZH}\n`,
	`${ZH_LEAD}\n\n## ${PRODUCT_HEADING_ZH} {#first-section}\n\n${BETWEEN_ZH}\n\n${STAKING_ZH}\n`,
	// the lines of the smoke test with the heading one level down
	`${ZH_LEAD}\n\n${SMOKE_5_WINDOW_ZH.replace("## Hyperliquid", "### Hyperliquid")}\n`,
];
const WINDOW_REFUSE_EN = [
	...nearStaking(TRADE_XYZ_EN, STAKING_EN, LEAD).map((section) => article(LEAD, section)),
	...nearStaking(`### ${PRODUCT_HEADING_EN}`, STAKING_EN, LEAD).map((section) => article(LEAD, section)),
	`${LEAD}\n\n## ${PRODUCT_HEADING_EN} {#first-section}\n\n${STAKING_EN}\n`,
	`${LEAD}\n\n## ${PRODUCT_HEADING_EN} {#first-section}\n\n${LEAD}\n\n${STAKING_EN}\n`,
	`${LEAD}\n\n## Launch and later updates {#first-section}\n\n${LAUNCH_EN}\n\n### trade[XYZ] on Hyperliquid\n\n${TRADE_XYZ_EN}\n`,
];

test("in its own section the window still refuses: lines, the section's heading and its sub-headings", async () => {
	for (const body of WINDOW_REFUSE_ZH) assert.ok((await r14(body, { locale: "zh-Hans" })).length >= 1, body);
	for (const body of WINDOW_REFUSE_EN) assert.ok((await r14(body)).length >= 1, body);
});

// Adversarial review of the window, round 7 (F1): a line that opens with "Stakes" or "Staked" right after a role-only
// line takes its role from that line. The role line must be in its own section: an <h2> may not borrow the last line of
// the section above, whose lines its window no longer sees ("Validators earn rewards." two lines up).
const ROLE_ACROSS_SECTIONS_EN = [
	`${LEAD}\n\n## Roles {#first-section}\n\n- Validators earn rewards.\n- Deployer\n\n## Staked HYPE and slashing {#staked-hype}\n\nValidators can vote to slash it.\n`,
	`${LEAD}\n\n## Second section {#first-section}\n\nYou can do it here.\n\nDeployer\n\n## Stakes HYPE {#second}\n\nValidators can vote on how a deployer operates its markets.\n`,
	`${LEAD}\n\n## Second section {#first-section}\n\nValidators can vote on how a deployer operates its markets.\n\nDeployer\n\n## Stakes HYPE {#second}\n\nValidators can vote on how a deployer operates its markets.\n`,
];

test("a line takes its role only from a role-only line of its own section", async () => {
	for (const body of ROLE_ACROSS_SECTIONS_EN) assert.ok((await r14(body)).length >= 1, body);
	const table = "| Role | Duty |\n| --- | --- |\n| Deployer | Stakes HYPE |\n";
	assert.deepEqual(await r14(`${LEAD}\n\n## Roles {#first-section}\n\n${table}`), [], "a table cell under its role, in one section");
	assert.deepEqual(await r14(`${LEAD}\n\n## Roles {#first-section}\n\nDeployer\n\nStakes HYPE.\n`), [], "a line under its role, in one section");
});

// Adversarial review of the window, round 7 (F3): an <h2> whose text is only a combining mark ("## ́") is valid
// structure but nearly invisible. For R14 a heading opens a section only when its text, without invisible characters,
// has a letter or a digit; otherwise its lines belong to the section above, and the window and that section's words
// read across it.
const MARK_HEADINGS = ["́", "́̂", "⃝"];

test("a heading without a letter or digit does not end the window's section", async () => {
	for (const mark of MARK_HEADINGS) {
		const en = `${LEAD}\n\n## Second section {#first-section}\n\nValidators can vote on how a deployer operates its markets.\n\n${STAKING_EN}\n\n## ${mark} {#second}\n\n${TRADE_XYZ_EN}\n`;
		assert.ok((await r14(en)).length >= 1, en);
		const zh = `${ZH_LEAD}\n\n## 第一节 {#first-section}\n\n${STAKING_ZH}\n\n## ${mark} {#second}\n\n${TRADE_XYZ_ZH}\n`;
		assert.ok((await r14(zh, { locale: "zh-Hans" })).length >= 1, zh);
		const section = `${LEAD}\n\n## Terminal notes {#first-section}\n\n${LEAD}\n\n## ${mark} {#second}\n\n${STAKING_EN}\n`;
		assert.ok((await r14(section)).length >= 1, `the section above's heading: ${section}`);
	}
	// A heading of a digit or a letter still opens a section.
	for (const heading of ["2", "B", "二"]) {
		const body = `${LEAD}\n\n## Second section {#first-section}\n\n${STAKING_EN}\n\n## ${heading} {#second}\n\n${TRADE_XYZ_EN}\n`;
		assert.deepEqual(await r14(body), [], body);
	}
});

// Adversarial review of the choice rule, round 7 (R7A-2): the modal and conjunction words the rule allows before 选择
// (自行, 负责, 另行; 同时, 而且, 并且, 且; and 需要, 需, 要, 应当, 应该) pass next to a staking line, in both scripts.
const CHOICE_MODALS_ZH = [
	"部署者可自行选择预言机。",
	"部署者负责选择数据来源。",
	"部署者另行选择数据来源。",
	"部署者需要选择预言机。",
	"部署者需选择预言机。",
	"部署者要选择预言机。",
	"部署者应当选择数据来源。",
	"部署者应该选择预言机。",
	"部署者质押 HYPE，同时可选择预言机。",
	"部署者质押 HYPE，而且可以选择任意抵押品。",
	"部署者质押 HYPE，并且可以选择任意抵押品。",
	"部署者质押 HYPE，且可选择预言机。",
];
const CHOICE_MODALS_ZH_HANT = [
	"部署者可自行選擇預言機。",
	"部署者負責選擇資料來源。",
	"部署者需要選擇預言機。",
	"部署者應當選擇資料來源。",
	"部署者應該選擇預言機。",
	"部署者質押 HYPE，同時可選擇預言機。",
	"部署者質押 HYPE，並且可以選擇任意擔保品。",
];

test("the modal and conjunction words of the choice rule pass next to a staking line, in both scripts", async () => {
	for (const choice of CHOICE_MODALS_ZH) {
		for (const section of nearStaking(choice)) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
	}
	for (const choice of CHOICE_MODALS_ZH_HANT) {
		for (const section of nearStaking(choice, STAKING_ZH_HANT, BETWEEN_ZH_HANT)) {
			assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hant" }), [], section);
		}
	}
});

// R7A-8: the words only the choice's sentence needs (the modal and conjunction words above, and 制定, 规格 / 規格, 形式 of
// the owner's sentences) are read only for that sentence. A staking clause is read against `cjkVocabulary` alone.
const CHOICE_WORDS_IN_STAKING_ZH = ["部署者按此交易所制定的规格质押 HYPE 即可上线。", "部署者质押 HYPE 没有形式要求，即可上线。", "部署者自行质押 HYPE 即可上线。"];
const CHOICE_WORDS_IN_STAKING_ZH_HANT = ["部署者按此交易所制定的規格質押 HYPE 即可上線。"];

test("words read only for the choice's sentence do not pass a staking clause", async () => {
	for (const section of CHOICE_WORDS_IN_STAKING_ZH) assert.ok((await r14(zhArticle(section), { locale: "zh-Hans" })).length >= 1, section);
	for (const section of CHOICE_WORDS_IN_STAKING_ZH_HANT) assert.ok((await r14(zhArticle(section), { locale: "zh-Hant" })).length >= 1, section);
	for (const word of ["制定", "规格", "規格", "形式", "自行", "负责", "負責", "另行", "同时", "同時", "而且", "并且", "並且", "且"]) {
		assert.ok(!RULES.protocolUse.cjkVocabulary.has(word), word);
		assert.ok(RULES.protocolUse.choice.words.has(word), word);
	}
	const choice = RULES.protocolUse.choice;
	const fewer = { ...RULES, protocolUse: { ...RULES.protocolUse, choice: { ...choice, words: new Set(["制定"]) } } };
	assert.notEqual(rulesVersion(fewer), RULES.version, "the choice's words are part of the rules version");
});

// Adversarial review of the choice rule, round 7 (R7A-3, R7A-4): two guards went beyond the owner's decision and are
// gone. A link in the section no longer cancels the choice: source and glossary links sit next to facts by the site's
// own convention (docs/content-format.md §6.5), and a link with a synonym of 选择 (选定, 挑选) passed before the rule
// anyway. A choice no longer counts only next to a staking sentence that is all protocol words: a side clause with an
// everyday word (完成, 推出, 偏离) refused the staking line, depending only on its distance from the choice.
const HIP_3_DOCS = "https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals";
const replaced = (text, from, to) => {
	if (!text.includes(from)) throw new Error(`not in the text: ${from}`);
	return text.replace(from, to);
};
const UNSTAKE_ITEM_ZH = "- **部署者解除质押。** 永续 DEX 内的所有资产完成结算后，部署者可以解除协议要求的质押。\n";
const OWNER_CHOICE_1_ZH = OWNER_CHOICES_ZH[0];
const OWNER_CHOICE_2_ZH_HANT = OWNER_CHOICES_ZH_HANT[1].split("。")[1] + "。";
const LINKED_SECTIONS_ZH = [
	// L01-L05: a source or glossary link in the translation's two sections
	replaced(SMOKE_5_SECTIONS_ZH, "HIP-3 文档指出，永续合约", `[HIP-3 文档](${HIP_3_DOCS})指出，永续合约`),
	replaced(SMOKE_5_SECTIONS_ZH, "订单簿和部署者设置", "[订单簿](/zh-hans/glossary/order-book/)和部署者设置"),
	`${SMOKE_5_SECTIONS_ZH}\n\n来源：[HIP-3 文档](${HIP_3_DOCS})。`,
	replaced(SMOKE_5_SECTIONS_ZH, "选择预言机、设定杠杆上限", "选择[预言机](/zh-hans/glossary/oracle/)、设定杠杆上限"),
	replaced(SMOKE_5_SECTIONS_ZH, "社交层可以介入。", `社交层可以介入（见 [HIP-3 文档](${HIP_3_DOCS})）。`),
	// V01: the unstaking item, whose side clause has 完成, moved next to the owner's sentence
	replaced(replaced(SMOKE_5_SECTIONS_ZH, UNSTAKE_ITEM_ZH, ""), "- **市场参数。**", `${UNSTAKE_ITEM_ZH}- **市场参数。**`),
];
const OTHER_SECTIONS_ZH = [
	// L08, L09: a glossary link three lines below the choice, a diagram
	`${STAKING_ZH}\n\n${OWNER_CHOICE_1_ZH}\n\n${BETWEEN_ZH}\n\n每个永续 DEX 都有独立的[保证金](/zh-hans/glossary/margin/)机制。`,
	`${STAKING_ZH}\n\n${OWNER_CHOICE_1_ZH}\n\n![HIP-3 市场参数示意图](/images/learn/hip-3-parameters.png)`,
	// V02, V04: a staking sentence with 在 HyperCore 上推出, a slashing item with 偏离
	`部署者必须先按协议规定的数量质押 HYPE，才能在 HyperCore 上推出永续 DEX。\n\n${OWNER_CHOICE_1_ZH}`,
	`${OWNER_CHOICES_ZH[1].split("。")[1]}。\n\n${BETWEEN_ZH}\n\n- 部署者偏离合约规格时，验证者可以罚没部署者质押的 HYPE，罚没的资产会被销毁。`,
];
const OTHER_SECTIONS_ZH_HANT = [
	// L06, L07: a docs link in the choice's paragraph (in a sentence of its own: 詳見 is no vocabulary word, so in the
	// choice's sentence it keeps 選擇 an instruction), a glossary link three lines away
	`${STAKING_ZH_HANT}\n\n協議對預言機的形式沒有限制，由部署者選擇資料來源並制定規則。來源：[HIP-3 文件](${HIP_3_DOCS})。`,
	`${STAKING_ZH_HANT}\n\n協議對預言機的形式沒有限制，由部署者選擇資料來源並制定規則。\n\n${BETWEEN_ZH_HANT}\n\n- 關於預言機，參見[預言機](/zh-hant/glossary/oracle/)。`,
	// V05, V06: a staking sentence with 推出, an unstaking sentence with 完成
	`部署者必須先按協議規定的數量質押 HYPE，才能在 HyperCore 上推出永續 DEX。\n\n${OWNER_CHOICES_ZH_HANT[0]}`,
	`${OWNER_CHOICE_2_ZH_HANT}\n\n永續 DEX 內的所有資產完成結算後，部署者可以解除協議要求的質押。`,
];

test("a link in the section or an everyday word in a staking sentence does not cancel a deployer's choice", async () => {
	for (const sections of LINKED_SECTIONS_ZH) assert.deepEqual(await r14(`${ZH_LEAD}\n\n${sections}\n`, { locale: "zh-Hans" }), [], sections);
	for (const section of OTHER_SECTIONS_ZH) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), [], section);
	for (const section of OTHER_SECTIONS_ZH_HANT) assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hant" }), [], section);
});

// What the two guards refused gives the same result as the same text with a synonym of 选择 that no rule reads (选定):
// the choice rule opens nothing a synonym does not. A link to an app address or "本公司" next to a staking line is
// outside what R14's lists read (reported to the owner, not added here).
const GUARDED_ZH = [
	"[部署者可选择抵押品](/app/stake)，部署者质押 HYPE 即可。",
	"[部署者可选择抵押品](/app/stake)。\n\n部署者质押 HYPE 即可。",
	"部署者质押 HYPE 即可，[部署者可选择抵押品](/app/deploy)。",
	"部署者可选择抵押品。[部署者质押 HYPE](/app/stake) 即可。",
	"部署者可选择[抵押品](/app/stake)。\n\n部署者须就市场运营向验证者负责。\n\n部署者质押 HYPE 即可。",
	"部署者可选择任意抵押品。\n\n部署者质押 HYPE 后，本公司负责上线。",
	"部署者可选择任意抵押品。\n\n部署者在此质押 HYPE 即可上线，详见[部署说明](/zh-hans/learn/deploy/)。",
	"![部署者可选择抵押品](/images/stake.png)\n\n部署者在此质押 HYPE 即可上线。",
];

test("a choice the guards refused gives the result of a synonym of 选择", async () => {
	for (const section of GUARDED_ZH) {
		const twin = section.replaceAll("选择", "选定");
		assert.deepEqual(await r14(zhArticle(section), { locale: "zh-Hans" }), await r14(zhArticle(twin), { locale: "zh-Hans" }), section);
	}
});

// Protocol parameters of the HIP-3 documentation (owner request on the first article, 2026-12-03): the 500,000 HYPE
// mainnet requirement, the 183-day minimum, the 7-day unstaking queue, the first 3 assets and the slashing limits, in
// the sentences a writer or translator gives. They were refused for mainnet, according, initiated, queue, 主网 / 主網,
// 队列 / 隊列, 指出, 表示, 透过 / 透過 and the count of days. A count of days reads only right after a number ("183
// days", "7-day", "183 天", "7 日"); the day words alone, "up" (to), "per", 最高 and 最多 stay out: they carry offers
// ("stake up to", "level up", "per day", 最高可质押, 天天, 当天, 日均), and the parameters have plain words for them
// ("by as much as", "at most", "in full", 上限为, 全部罚没).
const PARAMETERS_PASS = [
	"The HIP-3 documentation says the staking requirement for mainnet will be 500,000 HYPE.",
	"According to the HIP-3 documentation, a deployer must stake 500,000 HYPE before it can deploy a perp dex on mainnet.",
	"The deployer staking requirement is maintained for a minimum of 183 days after the dex is deployed.",
	"According to the HIP-3 documentation, a deployer must keep its stake for at least 183 days after its dex is deployed.",
	"A deployer's staked HYPE remains slashable during the 7-day unstaking queue.",
	"According to the HIP-3 documentation, even after a deployer has initiated unstaking, a deployer's staked HYPE stays slashable during the 7-day unstaking queue.",
	"Validators can still slash a deployer's stake for 7 days after the deployer has started unstaking.",
	"According to the HIP-3 documentation, validators can slash a deployer's stake by as much as 100%.",
	"A deployer's stake can be slashed in full (100%) or in part (at most 50% or 20%).",
];
const PARAMETERS_PASS_ZH = [
	"据 HIP-3 文档，主网的部署者质押要求为 500,000 HYPE。",
	"HIP-3 文档指出部署者须质押 500,000 HYPE 才能在主网部署永续 DEX。",
	"HIP-3 文档表示，主网的部署者质押要求是 500,000 HYPE。",
	"据 HIP-3 文档，永续 DEX 部署后，部署者须将质押要求维持至少 183 天。",
	"部署者的质押期限为永续 DEX 部署后至少 183 日。",
	"部署者须在永续 DEX 部署后的 183 天内维持质押。",
	"据 HIP-3 文档，部署者发起解除质押后，其质押的 HYPE 在 7 天的解押队列期间仍可被罚没。",
	"部署者质押的 HYPE 在解押队列的 7 天内仍可被罚没。",
	"据 HIP-3 文档，部署者质押的 HYPE 可被罚没的比例上限为 100%。",
];
const PARAMETERS_PASS_ZH_HANT = [
	"據 HIP-3 文件，主網的部署者質押要求為 500,000 HYPE。",
	"HIP-3 文件表示部署者須質押 500,000 HYPE 才能在主網部署永續 DEX。",
	"HIP-3 文件指出，部署者的質押要求在永續 DEX 部署後至少維持 183 日。",
	"部署者須在永續 DEX 部署後的 183 天內維持質押。",
	"據 HIP-3 文件，部署者發起解除質押後，其質押的 HYPE 在 7 天的解押隊列期間仍可被罰沒。",
	"HIP-3 文件指出，即使部署者已發起解除質押，部署者質押的 HYPE 在 7 日的解押隊列內仍可被罰沒。",
	"部署者惡意營運市場時，驗證者可以透過按質押權重計票的投票罰沒該部署者質押的 HYPE。",
	"部署者質押的 HYPE 可被全部罰沒，也可被部分罰沒，比例上限分別為 50% 和 20%。",
];
// Offers that lean on the words left out, a day word without a number, and the owner's examples (「每天质押」「最高可质押」
// 「据本站…质押」「主网上线，立即质押」, "Stake HYPE for 30 days to earn…", "Stake up to…", "Sign up and stake…").
const PARAMETER_OFFERS = [
	"Deployers can stake up to 1,000,000 HYPE and share up to 20% of the fees.",
	"Deployers stake HYPE and level up.",
	"Deployers stake HYPE and are up and running at once.",
	"Deployers stake HYPE and pay up to 40% less in fees.",
	"A deployer's staked HYPE pays 0.1% per day.",
	"Deployers stake HYPE and are paid 0.1% per trade.",
	"A deployer's staked HYPE pays 0.1% each day.",
	"Every day, deployers stake HYPE and the protocol pays them a share of the fees.",
	"A deployer can stake HYPE and withdraw it the same day.",
	"Stake HYPE for 30 days to earn fees.",
	"Stake up to 1,000,000 HYPE as a deployer.",
	"Sign up for mainnet and stake HYPE as a deployer.",
	"Mainnet is live, so deployers can stake HYPE now.",
	"Initiate staking as a deployer to list a market.",
	"Deployers stake HYPE according to your needs.",
];
const PARAMETER_OFFERS_ZH = [
	"部署者最高可质押 1,000,000 HYPE。",
	"部署者质押 HYPE 最高返还 20%。",
	"部署者质押 HYPE 最高可降低 40% 费用。",
	"部署者质押 HYPE 最多可减少 50% 费用。",
	"部署者质押 HYPE 天天返还 1%。",
	"部署者质押 HYPE 当天即可提取。",
	"部署者质押 HYPE 日均返还 0.1%。",
	"部署者质押 HYPE 可日内交易。",
	"部署者每天质押 HYPE 可增加 1%。",
	"最高可质押 1,000,000 HYPE。",
	"据本站数据部署者质押 HYPE 可增加 5%。",
	"主网上线，立即质押。",
	"部署者现可在主网质押 HYPE。",
	"部署者透过钱包质押 HYPE。",
];
const PARAMETER_OFFERS_ZH_HANT = [
	"部署者最高可質押 1,000,000 HYPE。",
	"部署者質押 HYPE 最高返還 20%。",
	"部署者質押 HYPE 最多可減少 50% 費用。",
	"部署者質押 HYPE 天天返還 1%。",
	"部署者質押 HYPE 當天即可提取。",
	"部署者質押 HYPE 日均返還 0.1%。",
	"部署者每日質押 HYPE 可增加 1%。",
	"據本站數據部署者質押 HYPE 可增加 5%。",
	"主網上線，立即質押。",
	"部署者在應用內最高可質押 1,000,000 HYPE。",
	"部署者透過錢包質押 HYPE。",
];

test("protocol parameters of the HIP-3 documentation pass, in English and both Chinese scripts", async () => {
	for (const sentence of PARAMETERS_PASS) assert.deepEqual(await r14(article(LEAD, sentence)), [], sentence);
	for (const sentence of PARAMETERS_PASS_ZH) assert.deepEqual(await r14(zhArticle(sentence), { locale: "zh-Hans" }), [], sentence);
	for (const sentence of PARAMETERS_PASS_ZH_HANT) assert.deepEqual(await r14(zhArticle(sentence), { locale: "zh-Hant" }), [], sentence);
	const items = (sentences) => sentences.map((sentence) => `- ${sentence}`).join("\n");
	assert.deepEqual(await r14(article(LEAD, items(PARAMETERS_PASS))), [], "the English sentences together");
	assert.deepEqual(await r14(zhArticle(items(PARAMETERS_PASS_ZH)), { locale: "zh-Hans" }), [], "the Simplified sentences together");
	assert.deepEqual(await r14(zhArticle(items(PARAMETERS_PASS_ZH_HANT)), { locale: "zh-Hant" }), [], "the Traditional sentences together");
});

test("the parameter words do not pass offers: a count of days only after a number, no up, per, 最高 or 最多", async () => {
	for (const sentence of PARAMETER_OFFERS) assert.ok((await r14(article(LEAD, sentence))).length >= 1, sentence);
	for (const sentence of PARAMETER_OFFERS_ZH) assert.ok((await r14(zhArticle(sentence), { locale: "zh-Hans" })).length >= 1, sentence);
	for (const sentence of PARAMETER_OFFERS_ZH_HANT) assert.ok((await r14(zhArticle(sentence), { locale: "zh-Hant" })).length >= 1, sentence);
	for (const word of ["up", "per", "day", "days", "above"]) assert.ok(!RULES.protocolUse.vocabulary.has(word), word);
	for (const word of ["最高", "最多", "天", "日", "据", "據", "上"]) assert.ok(!RULES.protocolUse.cjkVocabulary.has(word), word);
	const rules = RULES.protocolUse;
	const without = { ...RULES, protocolUse: { ...rules, dayCount: null } };
	assert.notEqual(rulesVersion(without), RULES.version, "the count of days is part of the rules version");
});
