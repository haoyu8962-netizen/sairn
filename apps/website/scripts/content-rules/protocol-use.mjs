// R14 and the protocol's own staking (operator decision 2026-12-03). "stake", "staking" and "withdraw" also describe
// how the protocol works: a HIP-3 deployer stakes HYPE, validators can slash that stake, the deployer withdraws it once
// its markets are settled. Such a use passes without a feature claim; wording that offers staking or withdrawals through
// this website or its terminal still needs one, and so does wording the checker cannot tell apart.
//
// The test is an allow-list, not a list of product words (adversarial review round 1: interface words have too many
// synonyms). A staking or withdrawal word passes only when
//   1. it lies inside one of `phrases`, where a protocol role (deployer, validator, delegator) stakes, withdraws or owns
//      the stake, actively, passively ("staked by the deployer") or in a relative clause ("a deployer that still has
//      unsettled markets cannot withdraw"), or a protocol term ("HYPE staking requirement", "stake-weighted vote") names
//      it; a phrase marked `context` also needs a protocol role or HIP-3 elsewhere in the sentence; in Chinese, Japanese
//      and Korean a protocol role in the same clause; or it opens a table cell or line right after a line that is only a
//      role ("| Deployer | Stakes HYPE |");
//   2. its sentence matches none of `sentenceDeny` (the reader, this site, an interface, an offer, money to earn) and,
//      for an English word, every word of the sentence is in `vocabulary` (adversarial review round 2: "with the blue
//      control beside the chart", "from the sidebar", "with F2"; an interface needs no word from any list to be named);
//   3. the lines within `window` lines of it (a paragraph, heading, list item or table cell is one line) match none of
//      `windowDeny` (the reader, an instruction to act in an interface, an offer, money to earn); and
//   4. its whole section (the <h2> with its heading, sub-headings, lead-ins, table headers and link targets; the lead, or
//      the whole string outside the body) matches none of `sectionDeny` (round 2: "### Terminal capabilities" over a
//      list item, a "Trading terminal capability" table header, "Our trading terminal includes…" above a list, a link
//      to /terminal/stake).
// A noun-first definition ("Stake is the collateral…"), a label ("**Staking requirement.**"), a pronoun ("It can
// withdraw…"), a sentence that also speaks to the reader, or a section that also names an interface stays refused: the
// checker cannot tell those apart.

const ROLE = String.raw`(?:HIP-3\s+)?(?:deployer|validator|delegator)s?`;
const MODAL = String.raw`(?:to|has|have|had|must|can|cannot|can't|may|will|should|could|would|has to|have to|needs? to|is required to|are required to|is able to|are able to|also|still|then|first|only|later)`;
const VERB = String.raw`(?:stakes?|staked|staking|withdraws?|withdrew|withdrawn|withdrawing|unstakes?)`;
const OWNED = String.raw`(?:staked\s+HYPE|stakes?|staking(?:\s+(?:requirements?|conditions?|obligations?|amounts?|periods?))?)`;
const CJK_ROLE = "(?:部署方|部署者|验证者|驗證者|验证人|驗證人|デプロイヤー|デプロイ者|バリデーター|배포자|디플로이어|검증자|밸리데이터)";
const CJK_WORD = "(?:质押|質押|ステーキング|스테이킹)";
const CLAUSE = "[^，。！？；,.!?;\\n]*";

const PRODUCT_WORDS = [
	String.raw`\{\{\s*value:\s*brand\.`,
	String.raw`\{BRAND_[A-Z_]+\}`,
	String.raw`\b(?:we|our|ours|us|you|your|yours|yourself)\b`,
	String.raw`\b(?:click(?:s|ing)?|tap(?:s|ping)?|press|select|choose|confirm|continue|submit|sign(?:ing)?[\s-]?(?:in|up)|log(?:ging)?[\s-]?in|connect(?:ing)? (?:a |the )?wallet|one-click)\b`,
	String.raw`\b(?:available|availability|offer(?:s|ed|ing)?|enable(?:s|d)?|earn(?:s|ed|ing)?|rewards?|yields?|APY|APR|income|profits?|here|below|above)\b`,
	"我们|我們|本站|本页|本頁|本平台|你|您|点击|點擊|一键|一鍵|确认|確認|选择|選擇|填写|填寫|下方|上方|开启|開啟|启用|啟用|可用|提供|收益|奖励|獎勵|年化|立即",
	"私たち|当社|本サイト|このページ|あなた|クリック|タップ|選択|確認|ワンクリック|報酬|利回り|今すぐ|提供|利用でき",
	"우리|저희|당사|당신|여러분|클릭|탭하|선택|확인|원클릭|보상|수익|이자|지금|제공|이용 가능",
];
const INTERFACE_WORDS = [
	String.raw`\b(?:this|these|apps?|application|terminals?|platforms?|site|website|dashboards?|interfaces?|UI|buttons?|forms?|pages?|screens?|tabs?|menus?|panels?|widgets?|fields?|dialogs?|workspaces?|accounts?|tools?|features?|services?|start|enter|fill|handles?|now|today|instantly|easily|directly)\b`,
	"页面|頁面|平台|应用|應用|终端|終端|账户|帳戶|账号|帳號|按钮|按鈕|支持|支援|现在|現在|侧栏|側欄|侧边|側邊|工作台|面板|界面|介面|图表|圖表|快捷|入口|内置|內建|功能",
	"ページ|アプリ|ターミナル|プラットフォーム|ボタン|アカウント|対応|サイドバー|パネル|画面|チャート|ショートカット|機能",
	"페이지|앱|터미널|플랫폼|버튼|계정|지원|사이드바|패널|화면|차트|단축키|기능",
];

// Words that make a whole section product copy. "page" is not one (an article speaks of "this page" about itself), nor
// "app", "application" or "platform" (protocol prose speaks of downstream applications); the sentence still may not
// name them.
const SECTION_WORDS = [
	String.raw`\{\{\s*value:\s*brand\.`,
	String.raw`\{BRAND_[A-Z_]+\}`,
	String.raw`\b(?:we|our|ours|us)\b`,
	String.raw`\b(?:terminals?|site|website|dashboards?|interfaces?|UI|sidebars?|widgets?|workspaces?|desks?|tickets?|buttons?|toggles?|shortcuts?|hotkeys?|keystrokes?|keyboards?|capabilit(?:y|ies)|workflows?|panels?|menus?|screens?|built-in|one-click|click(?:s|ing)?|tap(?:s|ping)?)\b`,
	"我们|我們|本站|本平台|终端|終端|侧栏|側欄|工作台|面板|界面|介面|按钮|按鈕|快捷|内置|內建|功能",
	"私たち|当社|本サイト|ターミナル|サイドバー|パネル|画面|ボタン|ショートカット|機能",
	"우리|저희|당사|터미널|사이드바|패널|화면|버튼|단축키|기능",
];

// Every word of an English sentence that passes (lower case; "deployer's" reads "deployer", "stake-weighted" reads each
// part). Function words and the protocol's own vocabulary; an interface, a device or a place on a screen is not here.
const VOCABULARY = `
a an the of to by for from on in at into onto over under with without within through across against as than and or
but nor so if when whenever while once until unless before after during because whether then also still even only
later first again already not no any all each every some both either neither none part whole other others another own
same more most less least much many few its their theirs it they them that which who whom whose what there where how
is are was were be been being has have had having do does did done must can cannot can't could would should will may
might shall need needs needed able isn't aren't doesn't don't wasn't won't
required requires require requiring requirement requirements expected expects expect set sets meet meets met remain
remains remained keep keeps kept maintain maintains maintained decide decides decided vote votes voted voting
slash slashes slashed slashing slashable burn burns burned burnt burning lose loses lost risk risks protect protects
post posts posted put puts place places placed hold holds held lock locks locked bond bonds bonded return returns
returned release releases released started begins began use uses used using
hip hyperliquid hype hypercore hyperevm deployer deployers validator validators delegator delegators protocol
protocols network chain onchain stake stakes staked staking unstake unstakes unstaked unstaking withdraw withdraws
withdrew withdrawn withdrawing withdrawal withdrawals collateral market markets dex dexes perp perps perpetual
perpetuals futures contract contracts oracle oracles price prices asset assets quote specification specifications
parameter parameters leverage limit limits fee fees settle settles settled settling settlement settlements unsettled
operation operations operate operates operated operating operator operators malicious maliciously irregular deploy
deploys deployed deploying deployment deployments launch launches launched launching list lists listed listing run
runs running define defines defined rule rules documentation docs upgrade upgrades infrastructure mature matures
period periods minimum amount amounts time waiting condition conditions conditional subject obligation obligations
duty duties role roles party parties third builder builders user users trader traders trade trades trading
weighted majority validator-set multiple sharing shared fall falls decrease decreases increase increases change
changes changed future current existing even case cases event events prior full fully partly entire portion support
supports supported improvement proposal proposals let lets allow allows allowed responsible called free
`.trim().split(/\s+/);

export const PROTOCOL_USE = {
	terms: ["account.staking", "funds.withdraw", "zh-hans.account", "zh-hant.account", "ja.account", "ko.account"],
	words: /^(?:stak(?:e|es|ed|ing)|withdraw(?:s|al|als|ing|n)?|质押|質押|ステーキング|스테이킹)$/iu,
	phrases: [
		{ pattern: new RegExp(String.raw`\b${ROLE}(?:\s*[:—–]\s*|\s+)(?:${MODAL}\s+){0,2}${VERB}\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\b${ROLE}(?:'s|s')?\s+${OWNED}\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\bslash(?:es|ed|ing)?\s+(?:(?:a|an|the|its|their)\s+)?(?:${ROLE}(?:'s|s')?\s+)?(?:staked\s+HYPE|stakes?)\b`, "giu"), context: false },
		{ pattern: /\bHYPE\s+staking\s+(?:requirements?|conditions?)\b/gu, context: false },
		{ pattern: /\bstake-weighted\s+(?:votes?|voting)\b/giu, context: false },
		{ pattern: /\b(?:its|their)\s+(?:staked\s+HYPE|stakes?)\b/giu, context: true },
		{ pattern: /\bstaked\s+HYPE\b/gu, context: true },
		{ pattern: /\bstaking\s+(?:requirements?|conditions?)\b/giu, context: true },
		{ pattern: /\bslashed\s+stakes?\b/giu, context: true },
		{ pattern: new RegExp(String.raw`\b${VERB}\s+by\s+(?:(?:the|a|an|each|its|their)\s+)?${ROLE}\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\b${ROLE}\s+(?:that|which|who)\s+[^,;:.!?\n]{0,60}?\b(?:${MODAL}\s+){0,2}${VERB}\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\b${ROLE}\s+(?:${MODAL}\s+){0,2}(?:puts?|posted|posts?|placed|places?)\s+(?:\w+\s+)?(?:at|as)\s+stakes?\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\b(?:put|posted|placed|held)\s+(?:at|as)\s+stakes?\s+by\s+(?:(?:the|a|an|each)\s+)?${ROLE}\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\bwithdrawals?\s+of\s+(?:(?:the|a|an|each)\s+)?${ROLE}(?:'s|s')`, "giu"), context: false },
		{ pattern: /\b(?:requires?|required|requiring)\s+staking\b/giu, context: true },
		{ pattern: new RegExp(`${CJK_ROLE}${CLAUSE}${CJK_WORD}|${CJK_WORD}${CLAUSE}${CJK_ROLE}`, "gu"), context: false },
	],
	context: new RegExp(String.raw`\b(?:deployers?|validators?|delegators?|HIP-3)\b|${CJK_ROLE}`, "iu"),
	roleLine: new RegExp(String.raw`^\s*(?:(?:the|a|an|each)\s+)?${ROLE}\s*:?\s*$`, "iu"),
	roleCell: new RegExp(String.raw`^\s*(?:(?:must|can|may|also|then|first)\s+){0,2}(?:stakes|staked|withdraws|withdrew|withdrawn)\b`, "iu"),
	sentenceDeny: new RegExp([...PRODUCT_WORDS, ...INTERFACE_WORDS].join("|"), "iu"),
	windowDeny: new RegExp(PRODUCT_WORDS.join("|"), "iu"),
	window: 2,
	sectionDeny: new RegExp(SECTION_WORDS.join("|"), "iu"),
	vocabulary: new Set(VOCABULARY),
};

/** The protocol-use lists as data, for the rules version. */
export function protocolUseData(rules = PROTOCOL_USE) {
	const data = (pattern) => ({ source: pattern.source, flags: pattern.flags });
	return {
		terms: rules.terms,
		words: data(rules.words),
		phrases: rules.phrases.map(({ pattern, context }) => ({ ...data(pattern), context })),
		context: data(rules.context),
		roleLine: data(rules.roleLine),
		roleCell: data(rules.roleCell),
		sentenceDeny: data(rules.sentenceDeny),
		windowDeny: data(rules.windowDeny),
		window: rules.window,
		sectionDeny: data(rules.sectionDeny),
		vocabulary: [...rules.vocabulary].sort(),
	};
}

const LATIN_WORD = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;

/** Whether every word of `sentence` is in `vocabulary` (value tokens set aside; a number is a word). */
function inVocabulary(sentence, vocabulary) {
	const words = sentence.replace(/\{\{[^}]*\}\}/g, " ").toLowerCase().match(LATIN_WORD) ?? [];
	const known = (word) => vocabulary.has(word) || /^\p{N}+$/u.test(word);
	return words.every((word) => {
		const bare = word.replace(/'s$|s'$/, (end) => (end === "s'" ? "s" : ""));
		return known(word) || known(bare) || bare.split(/['-]/).every(known);
	});
}

/**
 * `(termId, match, text, sentencesOf, sectionOf) => true` when the match of a feature term in `text` (the shown text of
 * a view) describes the protocol as above. `sectionOf(index)` gives the text of the section around `index` with its
 * link targets; without it the whole text is the section.
 */
export function protocolUseTest(rules = PROTOCOL_USE) {
	if (!rules) return () => false;
	const terms = new Set(rules.terms);
	return (termId, match, text, sentencesOf, sectionOf = () => text) => {
		if (!terms.has(termId) || !rules.words.test(match[0])) return false;
		const start = match.index;
		const end = start + match[0].length;
		const sentence = sentencesOf(text).find(({ index, text: piece }) => index <= start && start < index + piece.length);
		if (!sentence) return false;
		const local = { start: start - sentence.index, end: end - sentence.index };
		const inPhrase = rules.phrases.some(({ pattern, context }) => {
			if (context && !rules.context.test(sentence.text)) return false;
			for (const found of sentence.text.matchAll(new RegExp(pattern.source, pattern.flags))) {
				if (found.index <= local.start && local.end <= found.index + found[0].length) return true;
			}
			return false;
		});
		const lines = text.split("\n");
		const lineIndex = text.slice(0, start).split("\n").length - 1;
		const line = lines[lineIndex];
		const lineStart = text.lastIndexOf("\n", start - 1) + 1;
		const inRoleCell = lineIndex > 0 && rules.roleLine.test(lines[lineIndex - 1]) && rules.roleCell.test(line) &&
			rules.roleCell.exec(line).index + rules.roleCell.exec(line)[0].length >= end - lineStart;
		if (!inPhrase && !inRoleCell) return false;
		if (rules.sentenceDeny.test(sentence.text)) return false;
		if (/\p{Script=Latin}/u.test(match[0]) && !inVocabulary(sentence.text, rules.vocabulary)) return false;
		const around = lines.slice(Math.max(0, lineIndex - rules.window), lineIndex + rules.window + 1).join("\n");
		if (rules.windowDeny.test(around)) return false;
		return !rules.sectionDeny.test(sectionOf(start));
	};
}
