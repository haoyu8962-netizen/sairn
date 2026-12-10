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
//      and Korean a protocol role in the same clause; or it opens a table cell or line right after a line of its own
//      section (as in 3) that is only a role ("| Deployer | Stakes HYPE |"; round 7: an <h2> "## Staked HYPE" does not
//      take its role from the last line of the section above); the passive, relative and Chinese clause forms are `strict`: their sentence
//      (a CJK clause) names no other actor (`others`: "staked by deployers and users"), a relative clause needs a modal
//      before the verb and holds no `nested` clause or causative ("…lets traders withdraw"), and a Chinese clause is
//      all `cjkVocabulary` words ("在交易视图里一步质押" is not);
//   2. its sentence matches none of `sentenceDeny` (the reader, this site, an interface, an offer, money to earn) and,
//      for an English word, every word of the sentence is in `vocabulary` (adversarial review round 2: "with the blue
//      control beside the chart", "from the sidebar", "with F2"; an interface needs no word from any list to be named;
//      a count of days right after a number, "183 days", "7-day", 183 天, 7 日, reads as the number, `dayCount`, here and
//      in the Chinese clause, while day, 天 and 日 alone, up, per, 最高 and 最多 stay out: vocabulary study, round 7);
//   3. the lines within `window` lines of it in its own section (a paragraph, heading, list item or table cell is one
//      line; an <h2> line is the first line of the section it opens, so the lines above it see neither it nor anything
//      after it, an <h3> or lower heading is a line of its section, so is an <h2> whose text has no letter or digit
//      once invisible characters are removed (round 7: "## \u0301"), the lead is a section of its own and a string
//      outside the body one section; owner decision 2026-12-03 on the fifth smoke test, where 提供 under the next <h2>
//      refused the staking line that ended the section above) match none of `windowDeny` (the reader, an instruction
//      to act in an interface, an offer, money to earn); and
//   4. its whole section (as in 3: the <h2> with its heading, sub-headings, lead-ins, table headers and link targets; the lead, or
//      the whole string outside the body) matches none of `sectionDeny` (round 2: "### Terminal capabilities" over a
//      list item, a "Trading terminal capability" table header, "Our trading terminal includes…" above a list, a link
//      to /terminal/stake).
// A noun-first definition ("Stake is the collateral…"), a label ("**Staking requirement.**"), a pronoun ("It can
// withdraw…"), a sentence that also speaks to the reader, or a section that also names an interface stays refused: the
// checker cannot tell those apart.
//
// "选择" / "選擇" in 2 and 3 is the reader's choice, an instruction, unless a deployer chooses a protocol object (`choice`;
// owner decision 2026-12-03 on the fifth smoke test, where "部署者制定合约规格、选择预言机" refused the protocol sentences
// two lines around it). All of these hold:
//   - the word is followed by what a HIP-3 deployer chooses (the oracle, its data source, the quote or collateral asset);
//   - its clause opens with the deployer (部署方 or 部署者, after 由 or a determiner; a validator, a delegator or anyone
//     else choosing does not count), and between the deployer and the word are only modal words (可, 须, 需要, 应当,
//     自行, 负责, 另行, …) or its other actions listed with 、, with no place, causative or second person ("部署者专区里
//     选择", "部署者让读者选择"); or the clause is a conjunction (并, 并且, 而且, 同时, 且, 也, 还) with at most one modal
//     word carrying on such a clause ("…，并可选择任意计价资产");
//   - its sentence (up to 。 or the end of the line) names no other actor and no interface or place, and every word of it,
//     in every clause, is a `cjkVocabulary` word, a protocol object or one of `choice.words` (Latin words: `vocabulary`;
//     `choice.words` are the modal and conjunction words above and 制定, 规格 / 規格, 形式 of the owner's sentences, read
//     for this sentence only and never for a staking clause, round 7: "部署者按此交易所制定的规格质押 HYPE 即可上线。"),
//     so an interface step ("部署者打开后台、选择预言机", "选择抵押品后点确定"), the reader ("（也就是各位要做的第一步）",
//     "各位作为部署者，…", "…，读者亦然"), a call to act ("…，快来试试！") or this exchange ("…，本所即为其上线市场")
//     anywhere in it keeps the word an instruction (adversarial review of the rule, round 2; no new product words).
// Only that word is left out of `sentenceDeny` and `windowDeny`; every other word of its line still counts, and it is
// no protocol word for the Chinese clause form. Japanese 選択 and Korean 선택 are not covered. A link in the section and
// a staking sentence with a word outside the vocabulary do not cancel it (round 7 removed both guards of round 2: links
// on terms, docs/content-format.md §6.5, and on sources are the site's convention, and what the guards refused passes
// with a synonym of 选择 that no rule reads, such as 选定, so they added nothing to the rule).
// "选择 HYPE 后…", "部署者可选择本网站", "部署者专区里选择 HYPE 数量" still refuse (round 1).

const ROLE = String.raw`(?:HIP-3\s+)?(?:deployer|validator|delegator)s?`;
const MODAL = String.raw`(?:to|has|have|had|must|can|cannot|can't|may|will|should|could|would|has to|have to|needs? to|is required to|are required to|is able to|are able to|also|still|then|first|only|later)`;
const VERB = String.raw`(?:stakes?|staked|staking|withdraws?|withdrew|withdrawn|withdrawing|unstakes?)`;
const OWNED = String.raw`(?:staked\s+HYPE|stakes?|staking(?:\s+(?:requirements?|conditions?|obligations?|amounts?|periods?))?)`;
// One word that qualifies a stake ("a deployer's required stake"); any other word between the role and the stake is
// not read ("a deployer's users stake HYPE").
const STAKE_MODIFIER = String.raw`(?:required|minimum|posted|locked|bonded|entire|full|current|existing|own)`;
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
level levels stay stays stayed force rather pay pays paid paying out affect affects affected say says said share shares
mainnet queue initiated according
`.trim().split(/\s+/);

// A count of days right after a number ("183 days", "7-day", "183 天", "7 日") is a protocol parameter (vocabulary study
// 2026-12-03 on the first article: the 183-day minimum and the 7-day unstaking queue). The unit is no word on its own, so
// "the same day", "each day", 当天, 天天 and 日均 stay outside the vocabularies.
const DAY_COUNT = {
	latin: /(\p{N})[\s\u00a0\u2010\u2011-]*days?\b/giu,
	cjk: /(\p{N})\s*[天日]/gu,
};

// Who else could stake or withdraw: a strict form (above) that names one of them is refused, because "staked by
// deployers and users" or "a deployer that lists a market lets traders withdraw" says someone else does it.
const OTHER_ACTORS = [
	String.raw`\b(?:users?|traders?|customers?|clients?|holders?|investors?|members?|anyone|anybody|everyone|everybody|people|individuals?|retail|them|behalf)\b`,
	"用户|用戶|交易者|交易员|交易員|客户|客戶|投资者|投資者|持有人|持有者|任何人|所有人|大家|人们|人們|散户|散戶",
	"ユーザー|トレーダー|顧客|投資家|誰でも|利用者",
	"사용자|이용자|트레이더|고객|투자자|누구나",
];

// Every Chinese word of a clause that lets 质押 / 質押 pass: function words and the protocol's own words, read
// longest first; a character outside them refuses (adversarial disguises: "在交易视图里一步质押"). The analogue of
// `vocabulary`, for a script that does not separate words. Latin words in the clause are read against `vocabulary`.
// The words only the sentence of a deployer's choice needs are in `choice.words`, not here.
const CJK_VOCABULARY = `
部署方 部署者 验证者 验证人 委托人 驗證者 驗證人 委託人
质押 質押 罚没 罰沒 没收 沒收 销毁 銷毀 惩罚 懲罰 处罚 處罰 削减 削減 扣除 解除 解押 取回 提取 退回 返还 返還 锁定 鎖定 冻结 凍結
协议 協議 规则 規則 机制 機制 规定 規定 根据 根據 按照 依照 要求 前提 条件 條件 门槛 門檻 数量 數量 金额 金額 期间 期間 期限 时间 時間
一段 至少 最低 最少 最短 保持 维持 維持 投票 表决 表決 加权 加權 权重 權重 计票 計票 多数 多數 比例 结算 結算 清算 上线 上線 部署 发行 發行 永续合约 永續合約 永续 永續
合约 合約 交易所 交易 市场 市場 资产 資產 预言机 預言機 价格 價格 杠杆 槓桿 上限 限制 费用 費用 抵押品 抵押 保证金 保證金 担保 擔保 保障
链上 鏈上 链 鏈 网络 網絡 網路 升级 升級 基础设施 基礎設施 成熟 下降 降低 减少 減少 增加 提高 变化 變化 文档 文檔 文件 说明 說明 恶意 惡意
不当 不當 违规 違規 操作 运营 運營 營運 运行 運行 经营 經營 管理 定义 定義 设定 設定 设置 設置 满足 滿足 达到 達到 承担 承擔 风险 風險
责任 責任 保护 保護 判定 决定 決定 认定 認定 等待期 等待 开始 開始 自己 自身 自有 全部 部分 这部分 這部分 一部分 所有 每个 每個 各个 各個
任何 该 該 此 其 项 項 它们 它們 他们 他們 它 之前 之后 之後 以前 以后 以後 前 后 後 时 時 当 當 如果 若 即使 即便 只有 只要 才能 才 就 先 再
仍然 仍 还 還 也 都 均 已经 已經 已 尚 未 不 没有 沒有 无论 無論 无 無 是否 是 为 為 成为 成為 作为 作為 由 被 把 将 將 对 對 向 从 從
在 于 於 与 與 和 及 以及 或者 或 并 並 而 但是 但 因此 所以 因为 因為 需要 需 必须 必須 须 須 应当 應當 应该 應該 应 應 可以 可 能够 能夠
能 会 會 要 得 的 地 了 着 著 过 過 之 等 个 個 种 種 次 一些 一 些 一样 一樣 同样 同樣 用于 用於 用来 用來 承诺 承諾 有 没 沒 这 這 那
通过 通過 按 内 內 发起 發起 逐步 完毕 完畢 即可 即 预计 預計 随着 隨著 随 隨 未来 未來 可能 允许 允許 多个 多個 多 共用 共享 同一个 同一個 同一
主网 主網 队列 隊列 指出 表示 透过 透過
`.trim().split(/\s+/).sort((a, b) => b.length - a.length);

// The choice a deployer makes (see the head of this file). Only the deployer: the owner's decision names 部署方 and 部署者.
const CJK_DEPLOYER = "(?:部署方|部署者)";
const CJK_MODAL = "(?:可以|可|须|須|必须|必須|需要|需|要|也|还|還|自行|负责|負責|能够|能夠|能|会|會|将|將|应当|應當|应该|應該|应|應|另行|并|並)";
// What a HIP-3 deployer chooses; in the choice's sentence these count as protocol words.
const CHOICE_OBJECTS = "预言机 預言機 数据来源 數據來源 数据源 數據源 资料来源 資料來源 资料源 資料源 计价资产 計價資產 报价资产 報價資產 抵押品 擔保品".split(" ");
// The other words only the choice's sentence needs (adversarial review of the rule, round 7): the modal and conjunction
// words the rule allows before the word (`between`, `carryOn`), and the deployer's other actions in the owner's
// sentences ("部署者制定合约规格、选择预言机", "协议对预言机的形式没有限制，由部署者选择数据来源并制定规则"). They are
// read for that sentence only, never for a staking clause (R7A-8: "部署者按此交易所制定的规格质押 HYPE 即可上线。").
const CHOICE_WORDS = "自行 负责 負責 另行 同时 同時 而且 并且 並且 且 需要 需 要 应当 應當 应该 應該 制定 规格 規格 形式".split(" ");
const CHOICE = {
	word: /选择|選擇/u,
	// What the deployer chooses, right after the word.
	object: new RegExp(`^(?:任意|任何|任一|自己的|自身的|其|一种|一種|一个|一個)?(?:${CHOICE_OBJECTS.join("|")})`, "u"),
	objects: new Set(CHOICE_OBJECTS),
	words: new Set(CHOICE_WORDS),
	subject: new RegExp(`^(?:由|每个|每個|各个|各個|各|该|該|HIP-3\\s*)?${CJK_DEPLOYER}`, "u"),
	// Between the deployer and the word: modal words, or its other actions listed before it ("制定合约规格、").
	between: new RegExp(`^${CJK_MODAL}*$|、$`, "u"),
	carryOn: new RegExp(`^(?:并且|並且|而且|同时|同時|并|並|且|也|还|還)${CJK_MODAL}?$`, "u"),
	// A place, someone else who chooses, the reader.
	nested: /在|里|裡|内|內|中|处|處|上(?![架线線限调調升])|让|讓|使|令|请|請|叫|帮|幫|替|代|为|為|给|給|供|允许|允許|邀请|邀請|引导|引導|指导|指導|教|提示|建议|建議|推荐|推薦|读者|讀者|各位|阁下|閣下|咱们|咱們|你|妳|您|新手|（|\(/u,
	// Interface words, and places and steps of a website the shared lists do not name.
	deny: new RegExp([...INTERFACE_WORDS, "网站|網站|网页|網頁|专区|專區|弹窗|彈窗|控制台|列表|这里|這裡|这儿|這兒|此处|此處|在此|钱包|錢包|登录|登錄|登入|注册|註冊|扫码|掃碼|右上|左上|右下|左下|Portal|Web"].join("|"), "iu"),
};

export const PROTOCOL_USE = {
	terms: ["account.staking", "funds.withdraw", "zh-hans.account", "zh-hant.account", "ja.account", "ko.account"],
	words: /^(?:stak(?:e|es|ed|ing)|withdraw(?:s|al|als|ing|n)?|质押|質押|ステーキング|스테이킹)$/iu,
	phrases: [
		{ pattern: new RegExp(String.raw`\b${ROLE}(?:\s*[:—–]\s*|\s+)(?:${MODAL}\s+){0,2}${VERB}\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\b${ROLE}(?:'s|s')?\s+(?:${STAKE_MODIFIER}\s+)?${OWNED}\b`, "giu"), context: false },
		{ pattern: new RegExp(String.raw`\bslash(?:es|ed|ing)?\s+(?:(?:a|an|the|its|their)\s+)?(?:${ROLE}(?:'s|s')?\s+)?(?:staked\s+HYPE|stakes?)\b`, "giu"), context: false },
		{ pattern: /\bHYPE\s+staking\s+(?:requirements?|conditions?)\b/gu, context: false },
		{ pattern: /\bstake-weighted\s+(?:votes?|voting)\b/giu, context: false },
		{ pattern: /\b(?:its|their)\s+(?:staked\s+HYPE|stakes?)\b/giu, context: true },
		{ pattern: /\bstaked\s+HYPE\b/gu, context: true },
		{ pattern: /\bstaking\s+(?:requirements?|conditions?)\b/giu, context: true },
		{ pattern: /\bslashed\s+stakes?\b/giu, context: true },
		// The forms below (round 2) are `strict`: the sentence (a CJK clause: the clause) may name no other actor.
		{ pattern: new RegExp(String.raw`\b${VERB}\s+by\s+(?:(?:the|a|an|each|its|their)\s+)?${ROLE}\b`, "giu"), context: false, strict: true },
		{ pattern: new RegExp(String.raw`\b${ROLE}\s+(?:that|which|who)\s+[^,;:.!?\n]{0,60}?\b(?:${MODAL}\s+){1,2}${VERB}\b`, "giu"), context: false, strict: true },
		{ pattern: new RegExp(String.raw`\b${ROLE}\s+(?:${MODAL}\s+){0,2}(?:puts?|posted|posts?|placed|places?)\s+(?:\w+\s+)?(?:at|as)\s+stakes?\b`, "giu"), context: false, strict: true },
		{ pattern: new RegExp(String.raw`\b(?:put|posted|placed|held)\s+(?:at|as)\s+stakes?\s+by\s+(?:(?:the|a|an|each)\s+)?${ROLE}\b`, "giu"), context: false, strict: true },
		{ pattern: new RegExp(String.raw`\bwithdrawals?\s+of\s+(?:(?:the|a|an|each)\s+)?${ROLE}(?:'s|s')`, "giu"), context: false, strict: true },
		{ pattern: /\b(?:requires?|required|requiring)\s+staking\b/giu, context: true, strict: true },
		{ pattern: /HYPE\s*(?:质押|質押)要求/gu, context: false, strict: true },
		{ pattern: /(?:其|其所|所|解除)(?:质押|質押)|(?:质押|質押)要求/gu, context: true, strict: true },
		// A whole clause (between commas or full stops) that holds a protocol role and the word.
		{ pattern: new RegExp(`${CLAUSE}(?:${CJK_ROLE}${CLAUSE}${CJK_WORD}|${CJK_WORD}${CLAUSE}${CJK_ROLE})${CLAUSE}`, "gu"), context: false, strict: true },
	],
	context: new RegExp(String.raw`\b(?:deployers?|validators?|delegators?|HIP-3)\b|${CJK_ROLE}`, "iu"),
	roleLine: new RegExp(String.raw`^\s*(?:(?:the|a|an|each)\s+)?${ROLE}\s*:?\s*$`, "iu"),
	roleCell: new RegExp(String.raw`^\s*(?:(?:must|can|may|also|then|first)\s+){0,2}(?:stakes|staked|withdraws|withdrew|withdrawn)\b`, "iu"),
	sentenceDeny: new RegExp([...PRODUCT_WORDS, ...INTERFACE_WORDS].join("|"), "iu"),
	windowDeny: new RegExp(PRODUCT_WORDS.join("|"), "iu"),
	window: 2,
	sectionDeny: new RegExp(SECTION_WORDS.join("|"), "iu"),
	vocabulary: new Set(VOCABULARY),
	others: new RegExp(OTHER_ACTORS.join("|"), "iu"),
	nested: /\b(?:where|when|whose|while|whom|let|lets|allow|allows|allowed|enable|enables|enabled|help|helps)\b/iu,
	cjkVocabulary: new Set(CJK_VOCABULARY),
	dayCount: DAY_COUNT,
	choice: CHOICE,
};

/** The protocol-use lists as data, for the rules version. */
export function protocolUseData(rules = PROTOCOL_USE) {
	const data = (pattern) => ({ source: pattern.source, flags: pattern.flags });
	return {
		terms: rules.terms,
		words: data(rules.words),
		phrases: rules.phrases.map(({ pattern, context, strict }) => ({ ...data(pattern), context, strict: Boolean(strict) })),
		context: data(rules.context),
		roleLine: data(rules.roleLine),
		roleCell: data(rules.roleCell),
		sentenceDeny: data(rules.sentenceDeny),
		windowDeny: data(rules.windowDeny),
		window: rules.window,
		sectionDeny: data(rules.sectionDeny),
		vocabulary: [...rules.vocabulary].sort(),
		others: data(rules.others),
		nested: data(rules.nested),
		cjkVocabulary: [...rules.cjkVocabulary].sort(),
		dayCount: rules.dayCount ? { latin: data(rules.dayCount.latin), cjk: data(rules.dayCount.cjk) } : null,
		choice: rules.choice
			? {
					...Object.fromEntries(["word", "object", "subject", "between", "carryOn", "nested", "deny"].map((key) => [key, data(rules.choice[key])])),
					objects: [...rules.choice.objects].sort(),
					words: [...rules.choice.words].sort(),
				}
			: null,
	};
}

const LATIN_WORD = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;

/**
 * Whether every word of `sentence` is in `vocabulary` (value tokens set aside; a number is a word, and so is a number
 * with its count of days, `dayCount`).
 */
function inVocabulary(sentence, vocabulary, dayCount = null) {
	const counted = dayCount ? sentence.replace(dayCount.latin, "$1") : sentence;
	const words = counted.replace(/\{\{[^}]*\}\}/g, " ").toLowerCase().match(LATIN_WORD) ?? [];
	const known = (word) => vocabulary.has(word) || /^\p{N}+$/u.test(word);
	return words.every((word) => {
		const bare = word.replace(/'s$|s'$/, (end) => (end === "s'" ? "s" : ""));
		return known(word) || known(bare) || bare.split(/['-]/).every(known);
	});
}

/** The clause of `sentence` (between commas, semicolons or full stops) around `local`. */
function clauseOf(sentence, local) {
	const stop = /[，。！？；,.!?;\n]/u;
	let start = local.start;
	while (start > 0 && !stop.test(sentence[start - 1])) start -= 1;
	let end = local.end;
	while (end < sentence.length && !stop.test(sentence[end])) end += 1;
	return sentence.slice(start, end);
}

/**
 * Whether a Chinese clause is all protocol words: its Han characters read longest word first (`cjkVocabulary` and
 * `extra`), its Latin words.
 */
function inCjkVocabulary(text, rules, extra = []) {
	const clause = rules.dayCount ? text.replace(rules.dayCount.cjk, "$1") : text;
	const latin = clause.match(/[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}'-]*/gu) ?? [];
	if (!inVocabulary(latin.join(" "), rules.vocabulary, rules.dayCount)) return false;
	const han = clause.replace(/[^\p{Script=Han}]+/gu, "\n");
	const words = [...rules.cjkVocabulary, ...extra].sort((a, b) => b.length - a.length);
	for (const run of han.split("\n")) {
		let at = 0;
		while (at < run.length) {
			const word = words.find((candidate) => run.startsWith(candidate, at));
			if (!word) return false;
			at += word.length;
		}
	}
	return true;
}

// A sentence for the choice rule runs to 。 or the end of the line (longer than `sentencesOf`'s, so a question mark does
// not cut an offer off its choice); a clause also ends at a comma, a colon, a question or exclamation mark.
const SENTENCE_STOP = /[。\n]/u;
const CLAUSE_STOP = /[，,；;：:？！?!]/u;
// What opens a line before its words: list and quote markers, emphasis, a number.
const LINE_LEAD = /^[\s*_~>#|\-–—]*(?:\d+[.)、]\s*)?[\s*_~>#|\-–—]*/u;

/** `text` with each choice of a protocol object (the word and the object after it) blanked out, its length kept. */
function withoutChoicePhrases(text, choice) {
	let shown = text;
	for (const found of text.matchAll(new RegExp(choice.word.source, "gu"))) {
		const end = found.index + found[0].length;
		const object = choice.object.exec(text.slice(end));
		if (object) shown = shown.slice(0, found.index) + " ".repeat(found[0].length + object[0].length) + shown.slice(end + object[0].length);
	}
	return shown;
}

/**
 * Whether `sentence` is all protocol words, a choice of a protocol object, the objects counted as such and the words
 * of the choice's sentence (`choice.words`).
 */
function inChoiceVocabulary(sentence, rules) {
	return inCjkVocabulary(withoutChoicePhrases(sentence, rules.choice), rules, [...rules.choice.objects, ...rules.choice.words]);
}

/** `text` with each choice a deployer makes (`choice`) blanked out, its length kept. */
function withoutDeployerChoices(text, rules) {
	const choice = rules.choice;
	if (!choice) return text;
	let shown = text;
	for (const found of text.matchAll(new RegExp(choice.word.source, "gu"))) {
		let start = found.index;
		while (start > 0 && !SENTENCE_STOP.test(text[start - 1])) start -= 1;
		let end = found.index + found[0].length;
		while (end < text.length && !SENTENCE_STOP.test(text[end])) end += 1;
		const sentence = text.slice(start, end);
		if (!choice.object.test(text.slice(found.index + found[0].length))) continue;
		if (rules.others.test(sentence) || choice.deny.test(sentence)) continue;
		// Every clause of the sentence, not only the choice's own (round 2: "各位作为部署者，…", "…，快来试试！").
		if (!inChoiceVocabulary(sentence, rules)) continue;
		const clauses = text.slice(start, found.index).split(CLAUSE_STOP).map((clause) => clause.replace(LINE_LEAD, ""));
		// The rest of the clause after the deployer that opens it, or null.
		const afterDeployer = (clause) => {
			const deployer = choice.subject.exec(clause);
			return deployer ? clause.slice(deployer.index + deployer[0].length) : null;
		};
		const own = clauses[clauses.length - 1];
		const between = afterDeployer(own);
		const previous = clauses.length > 1 ? afterDeployer(clauses[clauses.length - 2]) : null;
		const chosen = (between !== null && choice.between.test(between) && !choice.nested.test(between)) ||
			(choice.carryOn.test(own) && previous !== null && !choice.nested.test(previous));
		if (chosen) shown = shown.slice(0, found.index) + "\u3000".repeat(found[0].length) + shown.slice(found.index + found[0].length);
	}
	return shown;
}

/**
 * `(termId, match, text, sentencesOf, sectionOf) => true` when the match of a feature term in `text` (the shown text of
 * a view) describes the protocol as above. `sectionOf(index)` gives `{ text, lines }` for the section around `index`:
 * its text followed by its link targets, and its first and last line in `text` (the window of rule 3 and the role-only
 * line of rule 1 stay between them); without it the whole text is the section.
 */
export function protocolUseTest(rules = PROTOCOL_USE) {
	if (!rules) return () => false;
	const terms = new Set(rules.terms);
	const seen = { text: null, shown: null };
	return (termId, match, text, sentencesOf, sectionOf = () => ({ text, lines: [0, Infinity] })) => {
		if (!terms.has(termId) || !rules.words.test(match[0])) return false;
		const start = match.index;
		const end = start + match[0].length;
		const sentence = sentencesOf(text).find(({ index, text: piece }) => index <= start && start < index + piece.length);
		if (!sentence) return false;
		const local = { start: start - sentence.index, end: end - sentence.index };
		const inPhrase = rules.phrases.some(({ pattern, context, strict }) => {
			if (context && !rules.context.test(sentence.text)) return false;
			for (const found of sentence.text.matchAll(new RegExp(pattern.source, pattern.flags))) {
				if (found.index > local.start || local.end > found.index + found[0].length) continue;
				if (!strict) return true;
				const latin = /\p{Script=Latin}/u.test(match[0]);
				const clause = latin ? sentence.text : clauseOf(sentence.text, local);
				if (rules.others.test(clause) || rules.nested.test(found[0])) continue;
				if (!latin && /^(?:质押|質押)$/u.test(match[0]) && !inCjkVocabulary(clause, rules)) continue;
				return true;
			}
			return false;
		});
		const lines = text.split("\n");
		const lineIndex = text.slice(0, start).split("\n").length - 1;
		const line = lines[lineIndex];
		const lineStart = text.lastIndexOf("\n", start - 1) + 1;
		const section = sectionOf(start);
		// The role-only line is in the same section (adversarial review of the window, round 7: an <h2> took its role
		// from the last line of the section above).
		const inRoleCell = lineIndex > section.lines[0] && rules.roleLine.test(lines[lineIndex - 1]) && rules.roleCell.test(line) &&
			rules.roleCell.exec(line).index + rules.roleCell.exec(line)[0].length >= end - lineStart;
		if (!inPhrase && !inRoleCell) return false;
		if (seen.text !== text) Object.assign(seen, { text, shown: withoutDeployerChoices(text, rules) });
		if (rules.sentenceDeny.test(seen.shown.slice(sentence.index, sentence.index + sentence.text.length))) return false;
		if (/\p{Script=Latin}/u.test(match[0]) && !inVocabulary(sentence.text, rules.vocabulary, rules.dayCount)) return false;
		const from = Math.max(section.lines[0], lineIndex - rules.window);
		const to = Math.min(section.lines[1], lineIndex + rules.window) + 1;
		const around = seen.shown.split("\n").slice(from, to).join("\n");
		if (rules.windowDeny.test(around)) return false;
		return !rules.sectionDeny.test(section.text);
	};
}
