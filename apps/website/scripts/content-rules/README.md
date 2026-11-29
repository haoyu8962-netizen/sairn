# 内容检查器与共用的文案规则

工作包 F，2026-11-29。接口以本地研究仓库开发文档的共用契约第 9 节为准；本文写官网仓库里的落点、检查了什么和没检查什么。

## 命令

```
node apps/website/scripts/check-content.mjs --type <learn|glossary|market-qa|ui>
     [--against <英文稿路径>] [--facts <核查表或有效期表路径>] [--snapshot <市场快照路径>] <文件…>
```

- 标准输出：`{ ok, rulesVersion, files: [ { file, locale, type, risk, riskBasis, problems: [ { line, rule, message } ] } ] }`。`file` 是命令行上传入的路径原样；`line` 是文件里的行号（从 front matter 第一行算起），整篇文件的问题为 `null`。
- 退出码：全部通过 0；有问题 1；用法错误或内部错误 2（信息写到标准错误，标准输出为空）。下面这些算用法错误：缺 `--type` 或文件、未知选项、读不到文件、`ui` 带 `--against`、`ui` 或 `market-qa` 带 `--facts`、带 `--facts` 时传了不同稿子的文件、`--against` 指的不是英文稿或传了英文稿当译文、快照或核查表读不出来、**该语言的禁用写法清单缺失或不合格**。
- 语言取 front matter（问答取顶层）的 `locale`，没有时取文件名：`ja.md`、`zh-hans.json`，或最后一段，如 `draft.en.md`。两者都有且不一致时报问题。
- 标准输出的夹具在 `tests/fixtures/check-content/`，工作包 E 和本地研究仓库的流水线用同一组。

`rule` 的取值：官网规划第 9 节的规则号（`R2`、`R3`、`R5`、`R9`、`R11`、`R12`、`R14`），以及检查器自己的代号：

| 代号 | 含义 |
|---|---|
| `withdrawn` | 已撤回的产品主张（原 `FORBIDDEN_CLAIMS`） |
| `latency` | 延迟数字 |
| `front-matter` | 字段缺失、类型不对、未知字段（日期、风险级别不写在 front matter）、语言与文件名不符、读不出来 |
| `structure` | 正文有 H1、H2 没有显式锚点、锚点字符不合规或重复、文章用了留给问答的 `qa-` 前缀、`answers` 指向不存在的锚点、正文以标题开头或为空 |
| `values` | 取数标记不在登记模块里，或写法不是 `{{value:<编号>}}` |
| `numbers` | 正文写死的费率（`%`、`bps`）和金额（`$`、`USDC` 等）；问答的回答里任何数字 |
| `contracts` | 带 dex 前缀的合约代码不在快照里；问答的 `market` 不在快照里 |
| `translation` | 译文和英文稿不对应：小节数量、顺序或锚点，`answers`、`rules`、`claims`，以及逐节的取数标记、数字、链接；`translatedFrom` 不等于英文稿的 `revision` |
| `script` | 文字和语言不符 |
| `residual-english` | 残留英文超过门槛 |
| `facts` | 核查表不是这篇稿子的，或其中的锚点在稿子里不存在 |
| `format` | 问答或词典不是合规的 JSON |

## 检查了什么

1. **现有的英文规则**：`english.mjs`，从 `tests/copy-contract.test.mjs` 原样挪来，测试和检查器都从它读（`tests/content-rules-move.test.mjs` 逐条比对挪动前的版本）。对所有语言的文件都生效，和源码测试一样扫描整个文件（Markdown 的代码块除外）。
2. **该语言的禁用写法清单**：`locales/<语言代号>.json`，格式和校验见 `locales/README.md` 与 `locale-lists.mjs`。
3. **结构和 front matter**：front matter 按共用契约 4.1 的子集读（`frontmatter.mjs`）；以 `{`、`[`、`&`、`*` 等开头的值、含 `: ` 的值要加引号，例如 `- "{{value:brand.name}} 是界面"`。
4. **取数标记、写死的数字、合约代码**：取数编号读 `src/lib/values/registry.ts`；写死的费率和金额，只在核查表里某条关键事实的 `anchors` 点名的小节里放行（假设算例），所以不带 `--facts` 时算例小节也会报。`HIP-3` 这类带数字的专名不算数字。
5. **风险级别**：`rules` 含 R5、R7、R8、R12、R13 之一，或带 `--facts` 且表里有 `critical: true` 的事实，或用了 `fee.`、`margin.` 开头的取数标记，判为 `high`；front matter 读不出来的稿子也按 `high`。`riskBasis` 带 `--facts` 时为 `facts`，否则 `no-facts`。问答只按 `rules` 和取数标记判，`ui` 一律 `normal`、`no-facts`。
6. **功能词**：`feature-terms.json`，只收在官网或终端源码里确认过的功能（每条写了出处）。稿件出现这些词而 `claims` 为空，报 `R14`；`claims` 里的编号必须在 `src/config/feature-claims.ts` 里，否则也报 `R14`。
7. **译文对照**（`--against`）：见上表 `translation`。数字先做 NFKC 并把阿拉伯–印度数字、天城文数字换成 ASCII，再去掉千分位和小数点比较；站内链接去掉语言目录再比较。
8. **文字和语言相符**（`writing.mjs`）：日语要有假名，且假名占假名加汉字的 10% 以上；中文不能有假名和谚文，简体、繁体按 `han-variants.json` 里两张各自独有的常用字表（376 对）区分，对方独有字不少于本方时报问题；韩语、阿拉伯语、印地语要有本文字，且占非拉丁字母的 80% 以上；英语、西语、法语、德语里非拉丁字母不超过 10%。
9. **残留英文**：合约代码、取数标记、占位符、链接地址、`EXEMPT_TERMS`（Hyperliquid、HIP-3、USDC、Arbitrum、TWAP 等）和快照里的合约代码、部署方名称不计入。非拉丁文字的语言：拉丁字母占全部字母不超过 40%；西语、法语、德语：英语独有的虚词占全部词不超过 5%。少于 40 个字母的文本只做「有没有本文字」这一项。
10. **`rulesVersion`**：上面所有规则、清单、词表、字表和门槛的规范 JSON 的 SHA-256，另含检查器逻辑的版本号 `CHECKER_LOGIC_VERSION`（改动判断逻辑时手动加 1）。快照不计入。

## 各语言清单里拿不准的条目（留给负责人和母语验收）

九份清单（`locales/<语言代号>.json`，各 29 条）由 Codex 起草，Claude 于 2026-11-29 对照规划第 9 节原文、`english.mjs` 和本地研究仓库的术语表（`editorial/glossary/`）逐条核对，每条至少补了一个自己写的反例。改过的条目在 `why` 里写「Claude 核对：…」，拿不准的写「拿不准：…」。原则：本地写法和英文规则一样严，不更宽也不更窄；英文规则本来就对每种语言的文件生效，借用的英文词（fork、VPN、cross margin、MIT 等）由它拦下。

**跨语言的取舍，要负责人决定的：**

1. **否定的说明句照英文规则命中**（R2 的 buy … stock、invest in、own）。英文规则连 "you do not own the shares" 也拦，所以清单去掉了草稿里只对中文、韩语开的否定例外。R2 要求写的「不是股份、不给所有权、没有分红和投票权」不用这些动词，不受影响；但「持有合约不等于持有公司股份」「株式を取得できません」「지분을 보유하지 않습니다」「no tienes acciones」「kaufst du keine Aktien」「لا يمكنك امتلاك أسهم」都会命中。要放行这类句子，英文规则得一起改。
2. **R12 的 VPN**：缩写 VPN（以及音译的 वीपीएन、في بي إن）照英文规则一律拦，引条款时也拦。全称（虚拟专用网络、red privada virtual、virtuelles privates Netzwerk 等）和「用代理绕过地区限制」只在句子里没有禁止词时才算，因为 R12 原文允许 FAQ 引条款 §2.3 的禁止规避，条款原文写的也是全称。漏洞：句子里有禁止词就整句放行。
3. **R5 的 HIP-3 同句规则**：「HIP-3 市场不支持全仓」这类解释句和英文规则一样命中（见下一节），要拆成两句。各语言补上了术语表的单独形（クロス、교차、क्रॉस、modo cruzado、mode croisé、الوضع المتقاطع）。
4. **R5 的裸区间 1–50 和 50×**：和英文规则一样严，合约规格、公式里的「50 × 价格」也会命中。
5. **术语表和规则冲突**：术语表给 market cap 的译名（市场总值、市值、時価総額、시가총액、Capitalisation、القيمة السوقية 等）都被 R3 拦下，这些词条写不进官网文案。

**各语言（母语验收时看）：**

| 语言 | 条目 | 拿不准的地方 |
|---|---|---|
| 简体、繁体 | `*-r2-01`、`*-r2-03` | 「买入……股票」的窗口收到 8 个字，并排除「参考、跟踪……股票价格的合约」，长句可能漏 |
| 繁体 | `zh-hant-r5-05` | 全倉和跨倉的地区偏好；术语表用全倉 |
| 日语 | `ja-r5-05` | 单独的「クロス」只要后面不接片假名就算，同句里另有别的「クロス」时会误伤 |
| 韩语 | `ko-r2-01`、`ko-r9-01` | 单字「주」「내」只在前面不是谚文时算 |
| 西语、德语、阿语 | `es-r5-05`、`de-r5-05`、`ar-r5-05` | 草稿用的 operador del mercado、Marktbetreiber、الناشر 比部署方宽，保留；术语表的 Desplegador、Deployer、جهة النشر 已在式中 |
| 繁体、法语、阿语 | `*-withdrawn-03` | 本地动词（分叉、forker、تفريع）的接受度；借用的 fork 由英文规则拦 |
| 印地语 | `hi-withdrawn-10`、`hi-r2-02` | 否定词位置灵活，可能漏；「… में निवेश करें」不限对象，和英文 invest in 一样 |
| 阿语 | 全部 | 前缀只补了 و、ف、ب、ل、ال、لل，没处理带元音符号的写法 |

## 构建产物上的按语言测试

`tests/built/page-rules.mjs` 是纯函数，`tests/built/locale-page-rules.test.mjs` 在 `dist/` 的每个页面上跑，`tests/locale-page-checks.test.mjs` 用 `tests/fixtures/pages/` 的英语、日语、阿拉伯语夹具页证明删掉句子或改链接时会失败。

- 页面语言按路径取（`localeOfPath`），不读 `<html lang>`：B 第二步之前 `<html lang>` 一律是 `en`。
- 受限地区说明：每个页面（含法律页、`/blog/`、404）有带 `data-restricted-notice` 的 `<p>`，在页脚里，链到条款页里文字以「2.2」开头的那个标题的锚点；英语要提到 restricted locations，其他语言不能还是英文句子，并且要用本语言的文字。
- 风险句：带终端链接的 `[data-cta-group]` 里有本语言的风险句（取 `src/i18n/ui/common/<文件名>.json` 的 `risk.sentence`）；页头以外的终端链接所在的 `<section>` 在组里或含有组；`markets/` 下的页面要求每个终端链接都在页级的组里；页头不放风险句；法律页沿用原来的例外。
- 普通构建的 `dist/` 里没有任何名字或内容带 `fixture` 的文件。

## 阿拉伯语混排测试页

`tests/fixtures/bidi/ar-mixed.astro`，只由 `tests/fixtures/bidi/build.mjs` 在 `WEBSITE_FIXTURES=1` 下注入一次性的构建（`/ar/fixtures/bidi/`），不在 `src/pages/` 里，普通构建和 `WEBSITE_FIXTURES=1 pnpm build` 都不生成它。`tests/built/bidi-ar.test.mjs` 用 Chromium 量每个字符画在哪里：用 `@/components/Ltr.astro` 的一半全部通过；同样的内容不用它的对照一半至少有一条失败（2026-11-29 实测失败 7 条：日期、资金费率、金额、公式被拆开或倒序）。

## 没法自动检查、只能靠人的

- 译文是否地道、风险句和规则句的意思有没有变（流水线的回译比对和一次性的母语验收）。
- R1 是否写出了每个部署方的全名、R4 的休市定价说明是否在同一区块、R7 长版措辞是否照条款、R9 是否按登录方式写明签名方：这些是正向要求，检查器只查禁用写法。
- R13（待真实验收的功能）和 R14（按当天的 `build-meta.json` 核对功能主张）：检查器只要求出现功能词时引用已登记的主张。
- 禁用写法清单本身漏掉的说法。

## 现有英文规则会误伤的内容（交给工作包 G 调整题目或写法）

规则对稿件整篇生效，下面这些常见的写法会被拦下，题目里绕不开时要换说法或先请负责人决定：

- `fork`（区块链的「硬分叉」）、`MIT`、`self-host`、`no email`、`no accounts`。
- `invest in`、`own the / own a`（「own a position」）、`buy … stock`、`not securities`：讲股票类永续合约的题目要用「不是股份、不给所有权」的说法。
- `market cap`：加密行业的常用词，讲市值排名、市值类合约的题目写不出来，只能写 implied valuation 或换题。
- `max leverage`、`full leverage`、`leverage multiplier`、任何 `数字x` 的倍数和 `1-50` 这样的区间：讲杠杆的文章不能写具体上限。
- `APR`、`APY`：资金费率的年化写法被拦下。
- `your keys`（「not your keys, not your coins」）、`signed locally`。
- `VPN`、交易所和钱包品牌（MetaMask、Coinbase、OKX、Binance、WalletConnect、Rabby、Phantom）、`TradingView`。
- 同一句里出现 `HIP-3` 或 `deployer` 和 `cross margin`：连「HIP-3 市场不支持全仓」这句解释本身也会被拦，要拆成两句或换说法。
- `12 ms` 一类数字加 ms。
- 功能词：讲订单类型、存取款、质押、金库的科普文章，在功能主张登记表（工作包 E）填上之前都过不了 R14。
- 问答的回答里不能有任何数字，包括 `24/7`。
