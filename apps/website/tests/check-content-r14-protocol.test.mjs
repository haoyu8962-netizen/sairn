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
// The fixture lists have no Traditional Chinese; a zh-Hant draft is read with the real lists (R14 is the same).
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
	const ruleSet = options.locale === "zh-Hant" ? REAL_RULES : RULES;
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

// The Chinese translation of that draft (fifth smoke test, 2026-12-03): protocol prose refused because the Chinese
// vocabulary lacked common words (最短, 权重, 计票, 发起, 逐步, 项). Traditional Chinese reads the same words. ("选择" in a
// nearby line, where the deployer chooses the oracle, still refuses the lines around it: a narrower reading of it did not
// survive two rounds of adversarial review and waits for the operator.)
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
