// R14 and the protocol's own staking (operator decision 2026-12-03). "stake", "staking" and "withdraw" also describe
// how the protocol works: a HIP-3 deployer stakes HYPE, validators can slash that stake, the deployer withdraws it once
// its markets are settled. Such a use passes without a feature claim; wording that offers staking or withdrawals through
// this website or its terminal still needs one, and so does wording the checker cannot tell apart.
//
// The test is an allow-list, not a list of product words (adversarial review round 1: interface words have too many
// synonyms). A staking or withdrawal word passes only when
//   1. it lies inside one of `phrases`, where a protocol role (deployer, validator, delegator) stakes, withdraws or owns
//      the stake, or a protocol term ("HYPE staking requirement", "stake-weighted vote") names it; a phrase marked
//      `context` also needs a protocol role or HIP-3 elsewhere in the sentence; or it opens a table cell or line right
//      after a line that is only a role ("| Deployer | Stakes HYPE |");
//   2. its sentence matches none of `sentenceDeny` (the reader, this site, an interface, an offer, money to earn); and
//   3. the lines within `window` lines of it (a paragraph, heading, list item or table cell is one line) match none of
//      `windowDeny` (the reader, an instruction to act in an interface, an offer, money to earn).
// A noun-first definition ("Stake is the collateral…"), a label ("**Staking requirement.**"), a pronoun ("It can
// withdraw…") or a sentence that also speaks to the reader stays refused: the checker cannot tell those apart.

const ROLE = String.raw`(?:HIP-3\s+)?(?:deployer|validator|delegator)s?`;
const MODAL = String.raw`(?:must|can|cannot|can't|may|will|should|could|would|has to|have to|needs? to|is required to|are required to|is able to|are able to|also|still|then|first|only|later)`;
const VERB = String.raw`(?:stakes?|staked|staking|withdraws?|withdrew|withdrawn|withdrawing|unstakes?)`;
const OWNED = String.raw`(?:staked\s+HYPE|stakes?|staking(?:\s+(?:requirements?|conditions?|obligations?|amounts?|periods?))?)`;
const CJK_ROLE = "(?:部署方|部署者|验证者|驗證者|验证人|驗證人|デプロイヤー|デプロイ者|バリデーター|배포자|디플로이어|검증자|밸리데이터)";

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
	"页面|頁面|平台|应用|應用|终端|終端|账户|帳戶|账号|帳號|按钮|按鈕|支持|支援|现在|現在",
	"ページ|アプリ|ターミナル|プラットフォーム|ボタン|アカウント|対応",
	"페이지|앱|터미널|플랫폼|버튼|계정|지원",
];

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
		{ pattern: new RegExp(`${CJK_ROLE}[^，。！？；、,.!?;\\n]{0,8}?(?:质押|質押)`, "gu"), context: false },
		{ pattern: new RegExp(`${CJK_ROLE}[^、。！？,.!?\\n]{0,12}?ステーキング`, "gu"), context: false },
		{ pattern: new RegExp(`${CJK_ROLE}[^,.!?\\n]{0,12}?스테이킹`, "gu"), context: false },
	],
	context: new RegExp(String.raw`\b(?:deployers?|validators?|delegators?|HIP-3)\b|${CJK_ROLE}`, "iu"),
	roleLine: new RegExp(String.raw`^\s*(?:(?:the|a|an|each)\s+)?${ROLE}\s*:?\s*$`, "iu"),
	roleCell: new RegExp(String.raw`^\s*(?:(?:must|can|may|also|then|first)\s+){0,2}(?:stakes|staked|withdraws|withdrew|withdrawn)\b`, "iu"),
	sentenceDeny: new RegExp([...PRODUCT_WORDS, ...INTERFACE_WORDS].join("|"), "iu"),
	windowDeny: new RegExp(PRODUCT_WORDS.join("|"), "iu"),
	window: 2,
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
	};
}

/**
 * `(termId, match, text, sentencesOf) => true` when the match of a feature term in `text` (the shown text of a view)
 * describes the protocol as above.
 */
export function protocolUseTest(rules = PROTOCOL_USE) {
	if (!rules) return () => false;
	const terms = new Set(rules.terms);
	return (termId, match, text, sentencesOf) => {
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
		const around = lines.slice(Math.max(0, lineIndex - rules.window), lineIndex + rules.window + 1).join("\n");
		return !rules.windowDeny.test(around);
	};
}
