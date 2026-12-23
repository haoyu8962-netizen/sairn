# 稿件格式（工作包 C：文章和术语）

状态：2026-11-29，工作包 C 的分支 `feat/site-c-learn-glossary`（同日按 Codex 只读评审第 1 轮返工修订：第 4.3、5.2、5.3、6.1、6.4、6.5、6.6、7.3、8、9 节；第三轮按最后一次复审修订：第 4.1、4.2、6.1、6.5、8、9 节）。范围：`learn`、`glossary`、`facts`、`market-qa` 四个内容集合和术语指向 `glossary-pointers` 的文件格式、正文规则、取数标记的编号清单，以及构建在哪些情况下失败。流水线（工作包 G）的写稿和翻译提示词照这份写；市场页（工作包 D）照第 5 节读问答。

约定的来源是本地研究仓库的开发文档（共用契约第 2 到 8 节、工作包 C 文档）。下文和代码不一致时以代码为准，并回头改这份文档。代码在 `src/content.config.ts`（集合定义）、`src/lib/learn/`（格式检查、正文处理、提供者的逻辑）、`src/lib/values/`（取数标记）。

## 1 五类文件放在哪里

| 集合 | 路径 | 一个文件是 | 条目编号 |
|---|---|---|---|
| `learn` | `src/content/learn/<slug>/<文件名>.md` | 一篇文章的一种语言 | `<slug>/<文件名>` |
| `glossary` | `src/content/glossary/<term>/<文件名>.md` | 一个术语的一种语言 | `<term>/<文件名>` |
| `facts` | `src/content/facts/learn/<slug>.json`、`src/content/facts/glossary/<term>.json` | 一篇文章或一个术语的有效期表，十种语言共用 | `learn/<slug>`、`glossary/<term>` |
| `market-qa` | `src/content/market-qa/<市场 slug>/<文件名>.json` | 一个市场页的问答的一种语言 | `<市场 slug>/<文件名>` |
| `glossary-pointers` | `src/content/glossary-pointers/<term>.json` | 一个「有专门文章、不另建术语页」的词 | `<term>` |

- `<文件名>` 是语言表的「文件名」一列：`en`、`zh-hans`、`zh-hant`、`ja`、`es`、`fr`、`hi`、`ar`、`ko`、`de`。它必须和 front matter 的 `locale` 对应（`zh-Hans` 的文件叫 `zh-hans.md`）。
- `<slug>`、`<term>` 只用 `a-z`、`0-9` 和单个 `-`，不以 `-` 开头或结尾；目录名就是 front matter 的 `id`。页面编号是 `learn/<slug>`、`glossary/<term>`，网址是 `/<语言目录>/learn/<slug>/`，英语没有语言目录。各语言沿用英文 slug。
- `fixture-` 开头的 slug 只给测试夹具用（第 9 节）；真实稿件用了它，构建失败。
- 文章和术语可以同名（`learn/funding-rate` 和 `glossary/funding-rate`），各有自己的有效期表，互不影响。
- 一个文件的格式不对，构建失败，错误信息写出文件路径和字段（Astro 报的是 `<集合> → <条目编号>` 加字段路径）。

## 2 文章 `learn`

### 2.1 最小的合格例子

`src/content/learn/what-are-hip-3-markets/en.md`：

```markdown
---
id: what-are-hip-3-markets
locale: en
title: What HIP-3 markets are, and who runs them
description: "HIP-3 markets are perpetuals that third-party deployers list on Hyperliquid: who sets them up and what that means for you."
keyPoints:
  - A deployer, not Hyperliquid or this terminal, lists each HIP-3 market.
  - Each market has its own margin and fee settings.
  - Read the market's specification before you trade it.
revision: 1
rules: [R1, R8]
claims: []
answers:
  - group: hip-3.what_is
    anchor: what-is-hip-3
related: [glossary/funding-rate]
nativeReviewed: false
---

HIP-3 markets are perpetual contracts that a third-party deployer lists on Hyperliquid. The deployer chooses the market's reference price and settings; {{value:brand.name}} only shows them.

## What HIP-3 is {#what-is-hip-3}

HIP-3 lets a deployer that stakes HYPE list its own perpetual markets.
```

它的日语译文 `src/content/learn/what-are-hip-3-markets/ja.md` 多一个 `translatedFrom: 1`，`locale: ja`，其余字段照英文稿的结构写；锚点和取数标记与英文稿相同（第 6 节）。

每篇文章还必须有一份有效期表 `src/content/facts/learn/what-are-hip-3-markets.json`（第 4 节），没有它构建失败。

### 2.2 front matter 字段

不认识的字段让构建失败（防止拼错的字段被悄悄忽略）。

| 字段 | 必填 | 写法 | 说明 |
|---|---|---|---|
| `id` | 是 | slug | 等于目录名，十种语言相同 |
| `locale` | 是 | 语言代号，如 `zh-Hans` | 等于文件名对应的语言 |
| `sourceLocale` | 否 | 语言代号，如 `zh-Hans` | 原稿的语言，省略就是英语（运营方 2026-12-17 定，文章可以先用中文写）。同一篇的所有语言文件写同一个值，否则构建失败。原稿不写 `translatedFrom`，其余语言（包括英语）都要写。下文的「英文稿」指原稿 |
| `dataAsOf` | 否，只有文章有 | 带引号的 `"YYYY-MM-DD"` | 正文里手写数字的日期。写了它，文章可以直接写价格、供应量、日期这类数字；正文要看得到这一天，并链到数据来源。手续费率仍写取数标记。不能晚于构建当天。译文和原稿相同 |
| `riskSentence` | 否，只有文章有 | `perpetuals` 或 `spot` | 页面风险披露（锚点 `trade`）印哪一句风险句（2026-12-22）。省略等于 `perpetuals`，印 `common` 词典的 `risk.sentence`（「永续合约使用杠杆；你可能损失全部保证金。」）。讲币、买币、稳定币这类现货话题的文章（「SOL 是什么」「怎么买 BTC」「USDT 和 USDC 的区别」）写 `spot`，印 `risk.spotSentence`（「加密资产价格波动大；你可能损失投入的全部资金。」），讲价格波动和投入的钱，不提杠杆；讲永续合约的文章省略或写 `perpetuals`。**它只决定印哪一句，不是风险级别**：风险级别照旧不由稿件声明，由检查器判定（见表下）。别的值构建失败，F 的检查器报 `front-matter`。同一篇的所有语言文件选同一句（省略算 `perpetuals`），变旧的译文也一样，否则构建失败；检查器带 `--against` 对照译文时报 `translation`，变旧的译文也比（锚点和取数标记等重译，风险句不等）。例：英文稿升到第 2 版、改成 `spot`，还是 `translatedFrom: 1`、没写这个字段的日语稿就让构建失败，要在日语稿里也写上 `riskSentence: spot`。术语和市场页没有这个字段，始终印永续合约那一句（`src/lib/learn/risk-sentence.ts`） |
| `title` | 是 | 非空文字 | 页面的 H1（模板输出，全页只此一处）、`<title>`、目录页和相关链接里的标题。可以用取数标记 |
| `description` | 是 | 非空文字 | 一两句摘要，页面描述和目录页的说明。可以用取数标记 |
| `keyPoints` | 是 | 3 到 5 条非空文字 | 页面「要点」区块。可以用取数标记。**唯一允许的格式是 `**加粗**`**（2026-12-19）：页面把每一对 `**` 之间的字印成 `<strong>`，其余照原样当文字输出。别的 Markdown 和 HTML 一律不行：链接和图片（`[文字](…)`）、反引号、单个 `*` 或 `_`、`#`、`~~`、反斜杠、自动链接（`<https://…>`）、字符引用（`&amp;`）、任何标签（`<b>`）；`**` 不成对、`****` 空着、加粗的字首尾带空格也不行；`**` 也不能切开取数标记（`{{value:**brand.name**}}`、`{**{value:brand.name}}**` 不行，要加粗就把 `**` 写在整个标记两边：`**{{value:brand.name}}**`）。构建失败，F 的检查器报 `front-matter`，两边调同一个函数（`src/lib/learn/key-points.ts`）。检查器按去掉 `**` 后读者看到的字查用词（`**No** KYC` 照样按 `No KYC` 报） |
| `revision` | 是 | 从 1 起的整数 | 本语言这一稿的版本号，只在实质修改时加 1。英文稿的只增不减 |
| `translatedFrom` | 译文必填，原稿不能写 | 从 1 起的整数 | 译自英文稿的哪个 `revision`；不能大于英文稿当前的 `revision` |
| `rules` | 是 | `R1` 到 `R14` 的列表，可以是 `[]` | 涉及的官网文案规则；不重复 |
| `claims` | 是 | 功能主张编号的列表，可以是 `[]` | 每个编号都必须在 `src/config/feature-claims.ts` 里，否则构建失败。那张表现在是空的，所以现在只能写 `[]` |
| `answers` | 是 | `[{ group, anchor }]`，可以是 `[]` | 这一稿回答的需求组。`group` 用 `groups.jsonl` 里 `group` 的原文，同一个组只写一次；`anchor` 必须是正文里的一个 H2 锚点，那一节要有内容（不只是小标题），否则构建失败 |
| `related` | 是 | 页面编号的列表，可以是 `[]` | 如 `learn/<slug>`、`glossary/<term>`、`markets/<市场 slug>`；目标在本语言不可生成时不渲染，不报错 |
| `nativeReviewed` | 是 | `true` 或 `false` | 这种语言是否做过母语验收 |

日期不写在 front matter 里，由发布台账记录。风险级别也不由稿件声明，由检查器判定；`riskSentence` 只选页面印哪一句风险句，不改变风险级别。

讲币的文章（十种语言的文件都这样写）：

```markdown
---
id: what-is-sol
locale: en
title: What SOL is and what it is used for
riskSentence: spot
# 其余字段同第 2.1 节
---
```

页面的风险披露印「Crypto prices are volatile; you can lose all of the money you put in.」，简体中文页印「加密资产价格波动大；你可能损失投入的全部资金。」。不写 `riskSentence` 的文章（如第 2.1 节的 HIP-3 文章）印「Perpetuals use leverage; you can lose all of your margin.」。

### 2.3 YAML 的写法

- 值里有 `: `（冒号加空格）、以 `{`、`[`、`"`、`'`、`#`、`&`、`*`、`!`、`|`、`>`、`%`、`@` 开头，或以取数标记开头时，整段加双引号：`title: "{{value:brand.name}} の手数料"`、`description: "A guide: what it covers"`。
- 列表用 `[a, b]` 或逐行 `- a`；空列表写 `[]`。

## 3 术语 `glossary`

### 3.1 最小的合格例子

`src/content/glossary/funding-rate/en.md`：

```markdown
---
id: funding-rate
locale: en
title: Funding rate
description: The funding rate is the periodic payment between long and short positions that keeps a perpetual's price near its reference.
revision: 1
rules: []
claims: []
answers: []
related: [learn/what-are-hip-3-markets]
aliases: [funding]
nativeReviewed: false
---

The funding rate is the periodic payment between long and short positions that keeps a perpetual's price near its reference.

## How it is charged {#how-it-is-charged}

Hyperliquid settles funding every hour.
```

和 `src/content/facts/glossary/funding-rate.json`。

### 3.2 和文章的不同

- `title` 就是这个词，页面 H1 是它。
- 正文的第一段是**自足的定义**：一句话就能单独成立，写出这个词本身（模板把它放在 H1 和日期行之后的第一段）。
- `keyPoints` 可以省略；写了就是 3 到 5 条。
- 多一个可选字段 `aliases`：这个词在本语言里的别名列表，不重复，省略等于 `[]`。每个别名先去掉首尾空白、做 Unicode NFC 规范化再比较和使用，所以 `[marking price, "marking price "]` 是同一个别名写了两次，构建失败；F 的检查器调同一个函数（`src/lib/learn/aliases.ts`，2026-11-30 集成第 2 轮）。页面上在定义之后显示「也称……」，结构化数据写进 `alternateName`；正文自动链接时，别名和 `title` 一样算这个词（第 6.5 节）。F 的检查器认这个字段，别名按读者看得见的文字查（禁用写法、数字、文字），文章写了它是不认识的字段。
- 页面编号是 `glossary/<term>`，网址 `/glossary/<term>/`。

## 4 有效期表 `facts`

### 4.1 最小的合格例子

`src/content/facts/learn/what-are-hip-3-markets.json`：

```json
{
	"key": "learn/what-are-hip-3-markets",
	"revision": 1,
	"criticalChangedInRevision": 1,
	"facts": [
		{ "id": "F1", "critical": true, "checkedOn": "2026-11-27", "validUntil": "2027-02-27",
		  "anchors": ["what-is-hip-3"], "dependsOn": ["fee.taker.base"],
		  "checkedValues": "50213bb3ebc407655df9b071ed372679f5a0db5505e9d5d02aaf5cfd580d53e4",
		  "numbers": ["0.045"] },
		{ "id": "F2", "critical": false, "checkedOn": "2026-11-27", "validUntil": "2027-05-27",
		  "anchors": ["what-is-hip-3"], "dependsOn": [] }
	]
}
```

术语的放在 `src/content/facts/glossary/<term>.json`，`key` 是 `glossary/<term>`。这里只有核对日期和指纹，没有任何自由文本：完整的核查表留在研究仓库的 `editorial/`。

### 4.2 字段

| 字段 | 写法 | 规则 |
|---|---|---|
| `key` | `learn/<slug>` 或 `glossary/<term>` | 等于文件所在的目录和文件名（`facts/learn/<slug>.json` → `learn/<slug>`）；必须有对应的文章或术语，否则构建失败 |
| `revision` | 从 1 起的整数 | 等于英文稿当前的 `revision`，否则构建失败。表只有一份，跟着英文稿 |
| `criticalChangedInRevision` | 从 0 起的整数，不大于 `revision` | 英文稿最近一次增删或改动关键事实的版本号，只增不减；没有关键事实可以写 0 |
| `facts[].id` | 非空文字 | 表内不重复 |
| `facts[].critical` | `true` 或 `false` | 费用、资格、结算一类的事实和假设算例写 `true` |
| `facts[].checkedOn`、`validUntil` | `YYYY-MM-DD`，真实存在的日期 | `validUntil` 不早于 `checkedOn`。`validUntil` 当天（UTC）仍然有效，第二天 00:00 UTC 起算过期 |
| `facts[].anchors` | 锚点列表 | 每个都必须是英文稿的 H2 锚点 |
| `facts[].dependsOn` | 取数编号列表，可以是 `[]` | 每个编号都必须已登记（第 7 节） |
| `facts[].checkedValues` | 64 位小写十六进制 | `dependsOn` 不为空时必填，为空时不能写。它是核对时这些值的指纹，用第 7.3 节的命令取，不要自己算 |
| `facts[].numbers` | 字符串数组，可省略 | 共用契约 4.4：这条事实的条件和取值里出现的数字，由驱动脚本从完整核查表写入；内容检查器（工作包 F）只允许这些数字出现在这条事实锚定的小节里。每项写成取数指纹用的规范形式（第 7.3 节）：`"1000"`、`"0.045"`、`"-2.5"`；不带千分位、指数、多余的零，不写 `"-0"`，不能是 JSON 数字，不重复。`"1,000"`、`"0.0450"`、`"1e3"`、`".5"` 都让构建失败 |

### 4.3 资格怎样算

构建时用本次构建的时刻判断：

| 情况 | 结果 | 原因代号 |
|---|---|---|
| 某条 `critical: true` 的事实过了 `validUntil` | 这篇在所有语言里失去资格 | `critical-fact-expired` |
| 某条关键事实的 `dependsOn` 现在算出的指纹不等于 `checkedValues` | 同上 | `value-changed` |
| 译文的 `translatedFrom` 小于 `criticalChangedInRevision` | 这份译文失去资格 | `stale-critical` |
| 非关键事实过期或依赖的值变了 | 只在构建日志里报警 | — |
| 英文版不可生成（被抑制、已撤下） | 各语言译文一起不生成 | `english-unavailable`（注册接口算） |
| 旧译文（`translatedFrom` 小于英文稿的 `revision`）按当前有效期表核对不了：它的某个 H2 锚点不在当前英文稿里，或某条带 `numbers` 的关键事实锚定的小节它没有（共用契约 4.4，2026-11-30；`src/lib/learn/stale.ts`，F 的检查器调同一个函数报 `stale-unverifiable`） | 这份译文失去资格，不进发布清单的 `pages`，要重译 | `stale-unverifiable` |
| 其余旧译文：`translatedFrom` 小于英文稿的 `revision`，但不小于 `criticalChangedInRevision` | 照常生成，发布清单标 `stale`；英文稿那次版本变大的发布（台账 `revisionAt`）之后超过 14 天时构建报警：按时刻比，14 天整不报，多一秒就报（`revisionAt` 为 `2026-11-10T06:00:00Z` 时，`2026-11-24T06:00:01Z` 的构建报警） | — |

过期一条和依赖的值变了同时出现时，报 `critical-fact-expired`；几条同时成立时依次取 `critical-fact-expired`、`value-changed`、`stale-critical`、`stale-unverifiable` 的第一条。失去资格是可恢复的：复核后更新这份表，页面在下一次构建重新生成，首发日期不变。

## 5 市场页的问答 `market-qa`

### 5.1 最小的合格例子

`src/content/market-qa/xyz-tsm/en.json`：

```json
{
	"market": "xyz:TSM",
	"locale": "en",
	"revision": 1,
	"rules": [],
	"claims": [],
	"items": [
		{ "group": "tsm.what_is", "anchor": "qa-what-is-tsm", "q": "What is this market?", "a": "A perpetual that a third-party deployer lists on Hyperliquid." }
	]
}
```

日语的是 `src/content/market-qa/xyz-tsm/ja.json`，多一个 `"translatedFrom": 1`，`"locale": "ja"`。

市场页在构建时从这个集合取问答（工作包 D 的 `src/lib/markets/site-qa.ts`，集成分支 2026-11-29 接上）：按 `market` 和 `locale` 找文件，同一个市场同一种语言有两个文件时构建失败；文件的 `revision` 计入这种语言的 `factsHash`（契约第 6 节）。夹具只在 `WEBSITE_FIXTURES=1` 时读，例子是 `tests/fixtures/content/market-qa/fixturedex-stocka/`。

读进来之后，`buildMarketCatalog` 再按 `src/lib/markets/qa.ts` 查下面几条，不符就构建失败，报出文件位置（集成分支第 1 轮返工，2026-11-29）：

- 文件必须在 `market-qa/<市场 slug>/<语言文件名>.json`：目录名是 `market` 的 slug，文件名是 `locale` 在语言表里的「文件名」一列（`zh-Hans` → `zh-hans.json`）。BTC 的英文问答放在 `market-qa/not-btc/en.json`、或者 `locale` 是 `en` 的文件叫 `de.json`，都失败。
- `market` 必须在市场登记表（`src/config/market-registry.ts`）里。快照里有、登记表里没有的 `ATOM` 也失败，不再静默不显示。
- 译文必须有英文问答；`translatedFrom` 不能大于英文的 `revision`；等于英文当前 `revision` 时锚点集合必须和英文完全相同。小于时（英文已经更新、译文变旧）照契约第 5 节暂留，用它自己的锚点，等流水线重译。
- 问题和回答里的取数标记必须已登记。页面上把它换成这种语言的登记值（和文章一样，数字类的值包在从左到右的隔离里），不显示标记本身；用到的非易变值按工作包 C 的 `valuesHash` 计入这一页的 `factsHash`，值变了页面就算变了。

### 5.2 字段

| 字段 | 规则 |
|---|---|
| `market` | 合约代码，必须在市场登记表里。目录名是它的市场 slug（`xyz:TSM` → `xyz-tsm`）；这两条由工作包 D 核对 |
| `locale` | 语言代号，和文件名对应 |
| `revision`、`translatedFrom` | 同文章：译文必填 `translatedFrom`，英文不能写 |
| `rules`、`claims` | 同文章；`claims` 的编号不在功能主张登记表里，构建失败 |
| `items` | 至少一条；每条 `{ group, anchor, q, a }` 全部非空，不认识的字段报错 |
| `items[].anchor` | 以 `qa-` 开头，只用 `a-z`、`0-9`、`-`，同一个文件里不重复。模板由锚点派生的 id（条目的 `<anchor>`、标题的 `<anchor>-title`）和问答区块自己的 `questions`、`questions-title` 在一页上也不能重复：`qa-x` 和 `qa-x-title` 同在一个文件里会写出两个 `id="qa-x-title"`，构建失败（工作包 D 的 `src/lib/markets/qa.ts`），检查器报 `structure` |
| `items[].q`、`items[].a` | 里面的取数标记按第 6.4 节的写法：编号没登记、写法不对、用字符引用或反斜杠写出的标记（`&#123;&#123;value:…&#125;&#125;`、`\{\{value:…\}\}`），都让这个文件、也就是构建失败 |

- 问题和回答是纯文本，不写原生 HTML。判定照 CommonMark 对原生 HTML 的定义，要有完整的标签（`<b>`、`</span>`、`<br/>`、`<!-- … -->`、声明 `<!DOCTYPE …>`、`<![CDATA[ … ]]>`、处理指令 `<? … ?>`）；`a < b`、`<3` 和没有闭合的 `x <y and y stays positive.` 不算。判定和文章正文同一个（2026-11-30 集成第 3 轮）：把问题或回答交给官网的 Markdown 处理器 Sätteri 解析，解析出 HTML 节点就算原生 HTML。所以 HTML 块的开头 `<div title==value>` 也算；标签名只认 ASCII 字母，`x <y ≤ z > w`、`Compare <日本語>.`、`<x-café>Note</x-café>` 都是文字，页面原样显示。C 的 `marketQaSchema` 让这个文件、也就是构建失败，F 的检查器报 `structure`，D 的目录检查（`src/lib/markets/qa.ts`，第 3 轮合并时改调）也拒绝，三处调同一个函数（`src/lib/learn/html.ts` 的 `rawHtmlIn()`）。
- 问题和回答要有看得见的文字：解码字符引用、去掉看不见的字符（空白、`\p{Cf}`、`Default_Ignorable_Code_Point`、控制字符，C 的 `UNSEEN`）之后什么都不剩的（`\u200B`、`&#8203;`、`&nbsp;`），构建失败，检查器报 `structure`；只有一个取数标记的算有文字。两边调工作包 D 的 `hasVisibleText()`。
- 页面按浏览器的规则解码字符引用后显示问题和回答，只转义一次：`A &copy; B &amp; C.` 显示成「A © B & C.」（C 的 `splitTokens()`，工作包 D 的模板读它）。F 的检查器也按解码后的文字查。
- 问题和回答里不写任何数字（费率、金额、日期、时长都一样），需要时用取数标记或指向页面上由数据生成的区块；F 的检查器报 `numbers`。
- 译文的 `translatedFrom` 等于英文问答当前的 `revision` 时，锚点集合必须和英文的相同。
- 问答没有自己的台账和有效期表。

### 5.3 谁检查哪一条

| 检查 | 归谁 | 在哪里 |
|---|---|---|
| 字段、`claims`、锚点写法和不重复、**取数标记的编号和写法**、问题和回答里的 HTML | C（拥有取数登记） | 集合的单文件校验 `src/lib/learn/schema.ts` 的 `marketQaSchema`，构建读集合时就失败 |
| 译文锚点集合和英文问答比对、`market` 和目录名对应、文件名和语言对应、`market` 已登记、取数标记换成登记值并计入 `factsHash` | D | `src/lib/markets/qa.ts`，由 `buildMarketCatalog` 在读进集合之后执行，构建失败时报出文件位置 |
| 问题和回答里写死的数字（任何数字，第 6.4 节）；HTML 也报 | F | 检查器 `scripts/check-content.mjs` 的规则 |

例：日语问答保留 `translatedFrom: 1`，把一条的锚点改成英文里没有的 `qa-other`、回答改成 `{{value:fee.no-such}} 5%.`：现在构建因为 `fee.no-such` 没登记而失败（C）；`qa-other` 和英文锚点不一致由 D 的提供者报，`5%` 这个写死的数字由 F 的检查器报。

## 6 正文规则（文章和术语）

### 6.1 结构

- **正文只用 Markdown，不写任何原生 HTML**（2026-11-29 集成第 1 轮定）：块级和行内的标签（`<div>`、`<p>`、`<span>`、`<em>`、`<a href>`、`<details>`、`<textarea>`……）和 HTML 注释（`<!-- … -->`）都不行，一处就让构建失败，错误里写出文件和行号（行号按原文件算，front matter 的行也数在内）。判定在 Markdown 解析树上做：官网的 Markdown 设置只有一份（`markdown-options.mjs`，`astro.config.mjs` 和工作包 F 的检查器都从它读），其中的插件找出正文里每一个 HTML 节点，learn 和 glossary 两个集合（含夹具目录）的文件有就让渲染失败；法律页和博客不受影响。F 的检查器用同一个插件，把每一处报成 `structure`。**字符引用照浏览器解码，可以用**（`&amp;`、`&nbsp;`、`&#82;` 都是文字）。所以本节下面关于 HTML 的说法（注释、隐藏元素、HTML 块里的标题）只在节点测试直接传入渲染结果时才用得上，正式构建走不到那一步。
- **结构只按渲染结果判**：标题层级、H2 的位置和锚点、首段、小节有没有内容，由 `src/lib/learn/structure.ts` 的同一个函数在渲染出的 HTML 上判定，构建和 F 的检查器调用的是同一个函数，结论一字不差。用字符引用写的标题（`## &#82;isk {#risk}`）、转义的方括号（`\[A\]\[B\]`）按渲染出来的样子判，没有问题；`## Heading **{#formatted}**` 的锚点在强调里，不算显式锚点，失败。逐行读源文件的那一遍（`analyzeMarkdown`）在构建里只用来取取数标记，它对结构的读法只在节点测试不传渲染结果时代替。
- **不写 H1**（`# ……` 或用 `===` 划线的标题都不行）：模板从 `title` 输出全页唯一的 H1。
- **正文从首段开始**：第一块必须是普通段落，不能是标题、列表、引用、表格、代码块或 HTML。首段前面也不能写注释（`<!-- Editorial note. -->` 是原生 HTML，按上一条构建失败）。首段里必须有读者看得见的文字（按下面「有内容」的同一个定义）：只写 `&shy;`、或整段包在 `<span hidden>` 里，构建失败。文章的首段用两三句话直接回答标题的问题，写出主语；术语的首段是自足的定义。模板把首段放在 H1 和日期行之后，「要点」区块之前。
- **H2 一律带显式锚点**：`## 小节标题 {#anchor-id}`。锚点只用 `a-z`、`0-9`、`-`，页内不重复。H3 以下可以带也可以不带；带了按同一套规则查（格式、不用模板的锚点、不用 `qa-` 前缀，和所有级别的显式锚点都不重复），`### Extra {#UPPER}` 和与 H2 重复的 `### Extra {#mark-price}` 都让构建失败（2026-11-30 集成第 2 轮）。只有写在标题文字末尾、只用 `a-z`、`0-9`、`-` 的 `{#…}` 会挪进 `id`；放在强调里的（`### Scope **{#500}**`）或字符不合规的（`### Scope {#5%}`）留在标题里，读者看得见，F 的检查器照查里面的数字和禁用写法。
- **标题单独成行，不放进引用、列表或 HTML 块里。** 引用里的 `> # ……` 也是 H1，`> ## ……` 也是 H2：构建在渲染出的 HTML 上再查一遍，正文里有任何 H1、有不带显式锚点的 H2、H2 锚点和逐行读源文件得到的不一致，都失败。**H2 放在列表、引用或任何 HTML 元素里一律失败**，带了锚点、逐行读也读到了也一样（列表项后空一行、缩进两格写的 `  ## Nested {#nested}` 会落进 `<li>`；`<div>` 和 `</div>` 之间用空行隔开写的 `## Nested in HTML {#inside-html}` 会落进 `<div>`）。
- **页内的 `id` 不重复。** 不带显式锚点的 H3 以下会按文字自动得到 `id`（`### Funding` 得到 `funding`）；它和某个显式锚点、正文里另一个 `id`，或模板自己写的任何一个 `id` 撞上时构建失败。模板的 `id` 不是手抄的名单，构建从文章、术语两个路由文件起顺着它们引入的 `.astro` 文件（布局、页头页脚都在内）读出全部 `id="…"`，现在是 `main`、`key-points`、`related`、`trade`；模板里用表达式写的 `id={…}` 读不出值，构建直接失败。模板里的注释（`<!-- … -->`、`{/* … */}`）不读；属性展开 `{...{ id: "x" }}` 读出其中的 `id`，`id` 不是字面量、展开的是别的变量或带计算键时构建失败，只有组件把自己的 `Astro.props` 剩余部分原样传下去（`const { …, ...rest } = Astro.props` 加 `{...rest}`）不算，那里的 `id` 由调用方写、调用方的模板同样被读。比较按浏览器解码后的值：`<div id="tra&#100;e">` 就是 `trade`，`## Main example {#main}` 撞模板的 `<main id="main">`。查重在**取数标记换成数值之后**的最终 HTML 上做（每种语言各查一次）：`<div id="{{value:fee.taker.base}}">` 和 `<div id="0.045%">` 在英文页上是同一个 `id`，构建失败。改小标题的文字，或给它一个不重复的显式锚点。构建后的测试再对每个 C 页面解析最终的 DOM，按解码后的 `id` 查重。
- **HTML 注释**和别的原生 HTML 一样不能写（见本节第一条）。下面这句只对节点测试直接传入的渲染结果有意义：结构检查和取数标记的检查先去掉注释再做，注释里有取数标记（含用字符引用或转义写的）就失败。
- **用 `---` 划线写的标题照 `##` 处理**：`Title {#underlined}` 下一行写 `---` 渲染成 H2，和 `## Title {#underlined}` 一样要带显式锚点、一样查锚点；不带锚点就失败。建议统一写 `##`。
- 保留给模板的锚点不能用：`key-points`、`related`、`trade`；以 `qa-` 开头的锚点留给市场页问答。
- **小节「有内容」只算读者看得见的文字**：按浏览器的读法，去掉小标题、注释、标签，解开字符引用，再去掉空格（含不换行空格）、软连字符、零宽字符、方向标记这类格式字符之后还有字才算。下面这些元素里的字都不算：带 `hidden`（含 `hidden="until-found"`）、`aria-hidden="true"` 或 `sr-only` 类的；没有 `open` 的 `<details>` 里除第一个 `<summary>` 以外的部分；没有 `open` 的 `<dialog>`；`<template>`、`<script>`、`<style>`、`<noscript>`。**`style` 属性一律不读**（集成第 1 轮定）：官网的内容安全策略不许行内样式（`style-src` 里只有哈希，没有 `'unsafe-inline'`，构建后的测试钉着这一条），浏览器根本不应用它，所以 `style="display:none"` 藏不住字，`hidden` 也不会被行内样式改回显示。样式表不读。只写 `&shy;`、`&#8203;` 或 `&nbsp;` 的小节，和整节只有 `<div hidden>Funding settles hourly.</div>` 的小节，都和空的一样，`answers` 指向它构建失败。工作包 F 的检查器按同一个定义取看得见的文字（集成后构建直接调用检查器的 `scripts/content-rules/visible.mjs`，只有一份实现）。
- **标题里的取数标记不进自动 `id`**（2026-12-19）：不带显式锚点、文字里有取数标记的 H3 以下，自动 `id` 按去掉标记后的文字算，`### 哪些地区不能用 {{value:brand.name}}` 得到 `哪些地区不能用`，不再是 `哪些地区不能用-valuebrandname`；标记换成什么数值，锚点都不变。去掉标记后什么字都不剩的得到 `heading`。照样参加上一条的查重，撞了就给它写显式锚点。
- **简体、繁体中文的 H2、H3 在标点处换行**（2026-12-22）：页面在标题中间的「？！，。：；、」后面各放一个 `<wbr>`，放不下一行时从那里断，不从词中间断；前一段本身就放不下时，仍可能断在别处。文字、`id`、检查器读到的标题都不变，稿子里不用写任何东西。
- **表格**照 GFM 写。页面把每张表放进一个能横向滚动的容器（`<div class="table-scroll" tabindex="0">`，用上一个小标题做名字：小标题之后的第一张表是 `role="region"`，同一个小标题下后面的表是 `role="group"`，免得两个区域同名），窄屏上整页不横向溢出，键盘可以聚焦后左右滚动；列的对齐（`:---:`、`---:`）渲染成 `data-align`，不用行内样式（内容安全策略不许）。对齐按书写方向算：`---:` 是靠行尾，在阿拉伯语这类从右往左的页面里靠左，因为译文沿用原稿的对齐行。每列至少 6 个字宽，屏宽不到 640 像素时 5 个字宽（第一列 5.5 个，四个汉字的项目名不折行）、内边距收小，所以从 375 像素宽的手机到小平板，四列都放得下，第一列也不会被挤成一两个字；格子里的字各行均分（`text-wrap-style: balance`，列宽不变），最后一行不会只剩一个字；Chromium 只均分六行以内的格子。列多、格子里的字长时表格在容器里滚动，被遮住的一侧有一道阴影提示还能滑动（纯样式，不用脚本）。
- **正文图片**（2026-12-19）：写 `![替代文字](/learn-images/<名字>.png)`，地址从站点根目录写起，文件放在 `public/` 下的同一路径（Astro 原样复制）；只收 PNG、JPEG、WebP。内容安全策略只许本站的图片，所以别的站点的地址、相对路径、带查询串或 `#` 的地址都不行。构建从文件头读出像素尺寸，给 `<img>` 写上 `width`、`height`、`decoding="async"`，从第二张起再加 `loading="lazy"`（第一张可能在桌面的首屏里，延迟加载会拖慢它），加载时版面不跳。图片下面紧跟一段整段写成 `*……*` 的字，印成图注：小一号、浅色；正文最后一段写成 `*……*` 时同样印成附注。中日韩页面的 `*……*` 不用斜体，汉字没有斜体字形。文件不存在（文件名按大小写精确比对：macOS 的文件系统不分大小写，线上存储分，`Panel.PNG` 和 `panel.png` 在本机都找得到，上线后只有一个打得开）、读不出尺寸、地址不合规，**构建失败**，F 的检查器报 `images`。另有两条质量要求：比 1:4 更扁（宽超过高的 4 倍，在 624 像素宽的正文栏里不到 156 像素高，手机上更矮），或宽度不足 1344 像素（正文栏 624 像素的两倍多一点，和写稿规则给截图定的门槛一致，高密度屏上才不糊）。这两条**构建只警告**（日志里带文件路径，页面照常生成），**F 的检查器报 `images`、算问题**：检查器是发布前的关口，只有「问题」一种结论，构建则不该因为一张截图的尺寸挡住整站发布。夹具的图片放在 `tests/fixtures/content/public/` 下，只在夹具开关打开时读，不复制进构建结果，用到它的浏览器测试自己提供文件。
- **问答**写成正文里锚点为 `faq` 的那个 H2 小节，问题用 H3。有这一节时，它必须是最后一个 H2（模板在它后面接相关内容、风险披露和目录返回链接）。问答只收词库里出现过的问法；页面上显示，但不输出 `FAQPage`。
- 代码块要闭合。

### 6.2 页面自上而下

学习与术语的一级目录从栏目标题开始，页头标出当前栏目。学习目录展示本语言的实际篇数、标题、摘要和已知的发布日期。术语目录逐行显示词名和释义。两者都按可见条目生成 `CollectionPage` 和 `ItemList`。

文章和术语详情保留可见的上级路径与相应的 `BreadcrumbList`。

面包屑 → H1（`title`；写成「问句？短尾巴」、尾巴不超过 10 个字的，放不下一行时在「？」后面换行）→ 日期行 → 首段 → （术语：别名）→ 要点（`keyPoints`，标题锚点 `key-points`）→ 正文其余部分 → 相关内容（`related` 里本语言可生成的，锚点 `related`；放不下一行的标题各行均分）→ 风险披露链接和本语言风险句（沿用既有锚点 `trade`；文章按 `riskSentence` 选永续合约或现货那一句，术语总是永续合约那一句，第 2.2 节）→ 返回本语言学习中心或术语表的链接（仅在该目录生成时显示）。日期行不是段落（`<div>` 里的两个 `<time>`），所以 H1 之后的第一段 `<p>` 就是首段。视频和动画暂不做，模板在首段之后留了一个位置。

### 6.3 译文和英文稿对齐

译文的 `translatedFrom` 等于英文稿当前的 `revision` 时：

- H2 锚点的集合必须和英文稿完全相同；
- 取数标记必须和英文稿逐个对应（同样的编号、同样的次数，title、description、要点、别名和正文合起来算）。

不一致构建失败。英文稿已有更新的版本时（译文变旧期间）不做这两项比较。每份译文都必须有英文稿，否则构建失败；`translatedFrom` 大于英文稿的 `revision` 也失败。

### 6.4 取数标记

- 会变的数字和品牌名不写进正文，写 `{{value:<编号>}}`，例如 `{{value:fee.taker.base}}`、`{{value:brand.name}}`。可以用在 `title`、`description`、`keyPoints`、`aliases` 和正文里；不能用在链接地址里，含 `<https://…>` 自动链接：渲染后地址里不论是原样的还是网址编码后的标记，构建都失败（2026-11-30 集成第 2 轮）；也不能用在链接标题（`[risk](/risk/ "…")`）、图片的替代文字和图片标题里，构建失败（集成第 3 轮）。
- 编号必须已登记（第 7 节），否则构建失败。写法必须一字不差：两个花括号、`value:`、编号、两个花括号，中间没有空格；任何别的 `{{` 写法构建失败。
- **正文里的数字**（F 的检查器，集成第 1 轮定）：读者看得见的每一个数字（任何文字的数字，含全角、阿拉伯-印度数字、天城文数字）都报 `numbers`，行内代码和代码块里的也算（集成第 3 轮），除非它来自取数标记、是有效期表 `numbers` 字段在它锚定的小节里登记过的算例数字、属于快照里的合约代码，或是 `HIP-3`、`S&P 500` 这类名称里的数字。名称的豁免只到名称本身：`S&P 500%`、`S&P 500.5`、`HIP-3.5` 照报；真正的负号（`−`）总算进数字。不按单位判断：`0.045 percent`、`6 months`、`3 standard contracts`、`₹ 500` 一样报。阅读时长由模板生成，不写在正文里。用英文单词拼出的数字（`eight hours`）检查器看不出，靠流水线的两模型核查。规则写在 `scripts/content-rules/README.md`。
- **花括号写普通字符。** 用 HTML 字符引用（`&#123;`、`&#x7b;`、`&lbrace;`、`&lcub;` 和对应的右括号）或 Markdown 的反斜杠转义（`\{`）写出的标记，渲染后读者会看到一个值，源文件的检查却看不到它，它就不计入 `valuesHash`，也绕过译文的标记比对。所以这样写一律让构建失败（正文、front matter 和问答都查），不当作标记处理。另外渲染出的 HTML 里的标记必须和源文件里的逐个对应，不对应（例如标记落进了链接地址）也失败。只解 HTML 字符引用和 Markdown 反斜杠转义，**不解网址编码**：链接地址里的 `%7B%7B` 只是数据，`[Braces as data](/blog/?q=%7B%7B)` 能构建；写在链接地址里的 `{{value:…}}` 渲染后变成网址编码，构建把地址按网址编码解开再找标记，照样失败（自动链接的显示文字里还留着一个标记、计数对得上，也失败）。
- 识别标记的实现只有一份（`src/lib/learn/markdown.ts` 的 `TOKEN`）：源文件检查、渲染时换值、`valuesHash` 和译文的标记比对都用它。
- 构建时取值并按页面语言格式化：同一个费率在英语是 `0.045%`，在德语是 `0,045 %`，数值相同；数字一律用拉丁数字。正文里的数字值外面包一层从左到右的隔离（`<bdi dir="ltr">`），阿拉伯语里不会被打乱。
- 假设算例里的数字可以写死，但要在核查表里登记为关键事实并写明假设条件。

### 6.5 术语的自动链接

正文里**第一次出现**的术语自动链到它的术语页；有专门文章的词（第 6.6 节）链到那篇文章的对应小节。规则：

- 只认本语言里可生成的目标；目标在本语言不可生成时这个词不加链接。
- 认的是术语的 `title` 和 `aliases`，或指向的 `names`；拉丁字母不分大小写。英语、西班牙语、法语、德语、印地语要求整词匹配，中文、日语、韩语、阿拉伯语不要求。
- 每个词每页只链一次；标题、已有的链接和代码里的不算；术语页里不链它自己，文章里不链指向它自己的词。
- 只在正文的文字里加链接：正文按 HTML 读，属性值（`<span title="Compare > mark price">` 里的 mark price）、注释、已有的链接、标题、代码里都不加。
- 按读者看到的文字找，跨过行内格式：`The funding *rate* is here.` 里第一次出现的 funding rate 整个链上（链接包住 `<em>`）。字符引用先解开（`funding&nbsp;*rate*` 里的不换行空格、换行都当空格，软连字符和零宽字符当不存在），HTML 注释当不存在（`funding<!-- note --> *rate*` 也是一次提及，`funding *rate<!-- editorial -->*` 也整个链上，注释里的字不算提及），隐藏元素里的字不算提及（隐藏的定义同第 6.1 节「有内容」）。术语名本身含软连字符（别名写成 `marking­ price`）时也按看得见的字比：正文里同样写的那一处就是第一次提及。第一次可读的提及没法完整包住时（`funding *rate is*`，链接会把强调切成两半），这个词这一页不链，不会改链到后面第二次出现的地方。段落、列表项之间不连起来找。
- 引用一手资料时，在对应事实旁写普通 Markdown 链接，例如 `[Hyperliquid 官方费率表](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees)`。正文渲染为带下划线的原生链接，术语匹配会跳过已有的链接。来源与正文语言不同时，可在旁边注明来源语言。

### 6.6 术语指向 `glossary-pointers`

有专门文章的词不另建术语页，记一个指向文件 `src/content/glossary-pointers/<term>.json`：

```json
{
	"target": "learn/what-are-hip-3-markets",
	"anchor": "what-is-hip-3",
	"names": { "en": ["HIP-3"], "ja": ["HIP-3"] }
}
```

- `target` 是一篇文章的页面编号，`anchor` 必须是那篇英文稿的 H2 锚点（文章存在时检查，不在就构建失败）。
- `names` 按语言列出这个词的写法，第一个用于目录页；必须有 `en`。没有列出的语言不显示这一条，不拿英语顶替。
- 术语目录里这一条直接链到 `<文章网址>#<anchor>`；目标文章在这种语言里不可生成时不显示。正文里第一次出现这个词时也链过去。
- 锚点只对英文稿检查，所以还要看**这种语言**的那篇有没有这一节：译文变旧期间照常生成，可能还没有英文稿新加的小节。这种语言的文件里没有这个锚点时，目录不显示这一条，正文也不加链接，等重译后自动恢复。例：英文稿新增 `#new-section` 升到第 2 版，指向改到它，日语仍是 `translatedFrom: 1`，那么日语目录和日语正文都不链 `/ja/learn/<slug>/#new-section`，英语照常链。
- `<term>` 不能同时有术语页（`src/content/glossary/<term>/`），否则构建失败。
- 研究仓库 `editorial/glossary-terms.json` 里的 `pointers` 由协调会话转成这些文件。

### 6.7 进 `src/` 的文件都会被源码测试扫描

`tests/copy-contract.test.mjs` 扫描 `apps/website/src` 下每个文本文件，稿件、有效期表、问答、指向文件都在内（共用契约 4.3）：

- 不写品牌名、域名、支持邮箱的字面量：品牌名用 `{{value:brand.name}}`，公司名用 `{{value:brand.legal-entity}}`。
- 不写已撤回的产品主张、写死的杠杆倍数、R2、R3、R5、R9、R12 的禁用写法（含 MetaMask、Coinbase、OKX、Binance、WalletConnect、Rabby、Phantom 这几个品牌名）和延迟数字。
- 写到 builder fee 适用于 perp orders and spot sells 时，同一个文件里要写 TWAP orders (and spot buys) carry none。

以测试文件为准。

## 7 取数标记的编号

### 7.1 清单

「易变」的值不计入页面的 `valuesHash`：它们变了不会改页面的更新日期。费率一类非易变的值变了，`valuesHash` 跟着变，页面的更新日期也会变。原始值里的比例一律是小数（`0.00045` 就是 `0.045%`）。

<!-- value-ids:start -->
| 编号 | 显示为 | 易变 | 含义 | 来源 |
|---|---|---|---|---|
| `brand.name` | 文字 | 否 | 产品的显示名称 | `brand/brand.json` 的 `name.display`，经 `src/config/brand.ts`（`BRAND_NAME`） |
| `brand.legal-entity` | 文字 | 否 | 运营网站和终端的法律实体 | `brand/brand.json` 的 `name.legalEntity`，经 `src/config/brand.ts`（`LEGAL_ENTITY`） |
| `fee.taker.base` | 百分比 | 否 | Hyperliquid 基础档的永续合约吃单费率，不含 builder fee | `src/lib/markets/fees.ts` 的 `HYPERLIQUID_BASE_PERP_RATE.taker` |
| `fee.maker.base` | 百分比 | 否 | Hyperliquid 基础档的永续合约挂单费率，不含 builder fee | `src/lib/markets/fees.ts` 的 `HYPERLIQUID_BASE_PERP_RATE.maker` |
| `fee.builder` | 百分比 | 否 | 终端的 builder fee；只收 perp 订单和现货卖单，TWAP 订单和现货买单不收 | 终端的 `DEFAULT_BUILDER_CONFIG.f`，经 `fees.ts` 的 `builderFeeRate()` |
| `fee.taker.with-builder` | 百分比 | 否 | 基础吃单费率加 builder fee：经终端下的主 dex 永续吃单 | `fee.taker.base` + `fee.builder` |
| `fee.maker.with-builder` | 百分比 | 否 | 基础挂单费率加 builder fee：经终端下的主 dex 永续挂单 | `fee.maker.base` + `fee.builder` |
| `fee.growth-mode.scale` | 小数 | 否 | HIP-3 市场处于 growth mode 时协议费乘的系数（`0.1` 即十分之一） | `fees.ts` 的 `hip3ProtocolFeeRate()`，对费率 1、growth mode 打开时求值 |
| `markets.hip3-deployers` | 整数 | 否 | 市场快照里的 HIP-3 dex（部署方）个数 | `src/data/market-structure.json` 里主 dex 以外的 dex |
| `markets.perps` | 整数 | 是 | 主 dex 和所有 HIP-3 dex 上已上市的永续合约个数 | `src/data/market-structure.json` 各 dex 的 `markets` |
| `markets.volume-24h` | 美元（缩写） | 是 | 快照里全部已上市永续合约的 24 小时名义成交额之和 | `src/data/market-structure.json` 的 `dayNtlVlm` 之和 |
| `snapshot.fetched-at` | 日期（UTC 的那一天） | 是 | 市场快照的时刻 | `src/data/market-structure.json` 的 `fetchedAt` |
<!-- value-ids:end -->

`tests/values-fingerprint.test.mjs` 核对这张表和 `src/lib/values/registry.ts` 的编号一一对应、易变一列一致。

### 7.2 怎样新增一个编号

1. 先向工作包 C（之后是这个模块的维护者）提出：编号、含义、来源、是否易变、显示方式。D、E 需要新编号时也这样。
2. 在 `src/lib/values/registry.ts` 的 `VALUE_DEFINITIONS` 里加一条：`id`（小写，用 `.` 分段，段内可以有单个 `-`，至少两段）、`volatile`、`kind`（`text`、`percent`、`integer`、`decimal`、`usd`、`date`）、`meaning`、`source` 和 `read(source)`。`read` 返回未格式化的字符串：数字是十进制字符串（比例写小数，不写百分数），从品牌配置、费用配置或 `source.snapshot`（市场快照）里取，不写死数值。
3. 在上面的表里加一行（`<!-- value-ids -->` 两个标记之间），测试会核对。
4. 编号一经用在稿件或有效期表里就不再改名、不再改含义；含义变了就换一个新编号。
5. 跑 `pnpm --filter @sairn/website test`。

### 7.3 取数值的指纹（`checkedValues`）

```bash
node apps/website/scripts/values-fingerprint.mjs --ids <编号,编号…> [--snapshot <路径>]
```

- 标准输出是一行 JSON：`{ "fingerprint": "<64 位小写十六进制>", "values": { "<编号>": "<规范值>" } }`。
- 编号的顺序和重复不影响结果。`--snapshot` 给一份和 `src/data/market-structure.json` 同格式的快照，不给就用仓库里的；相对路径从当前目录算。
- 编号为空、列表里有空项（`a,,b`、末尾多一个逗号）、有编号没登记、快照读不了，退出码 1，标准输出为空，原因写在标准错误；用法错误退出码 2。
- 算法（共用契约 4.4）：编号去重，按 UTF-8 字节序升序排；每个编号取未格式化的原始值，数字写成不带千分位、不带多余的零、不用科学计数法的十进制（`1.50` → `1.5`），其余按原字符串；每行 `编号=值`，行之间一个 `\n`，最后一行后面没有换行，整体 UTF-8 编码后算 SHA-256，输出小写十六进制。例：`fee.taker.base` 一个编号、值 `0.00045` 时，被哈希的文字是 `fee.taker.base=0.00045`，指纹是 `50213bb3ebc407655df9b071ed372679f5a0db5505e9d5d02aaf5cfd580d53e4`。
- 实现只有一份：`src/lib/values/fingerprint.ts` 的 `valuesFingerprint()`。构建和发布脚本直接调用它，研究仓库的驱动脚本调用这个命令。算法一经发布不再改；要改就换新的字段名。
- 页面的 `valuesHash`（台账里那个）用同样的字节规则，但范围是这一页（这种语言的文件）用到的全部**非易变**取数编号；一页没用任何非易变编号时，它是空文字的 SHA-256。它和 `checkedValues` 不是一回事。

## 8 构建在什么情况下失败

一次报出全部问题，每条带文件路径：

- front matter 或 JSON 不符合第 2 到 6 节的字段规则（含不认识的字段、`claims` 里没登记的编号、`dependsOn` 里没登记的编号）；
- 文件放错位置、`id` 和目录名不同、`locale` 和文件名不对应、真实稿件用了 `fixture-` 开头的 slug；
- 文章或术语的正文里有原生 HTML（任何标签或 HTML 注释，第 6.1 节）；
- 渲染出的正文里有 H1（含引用、列表里的）、不带显式锚点的 H2、锚点不合规或重复、用了保留锚点、`faq` 不是最后一个 H2、放在列表、引用或别的元素里的 H2、没有文字的标题、不从段落开始或首段没有看得见的文字（`structure.ts`），或者有源文件里没有的取数标记；取数标记写法不对或编号没登记、取数标记在链接地址里；取数标记换成数值之后的最终 HTML 里有按解码后的值重复的 `id`（含和模板写的任何 `id` 撞上的）；任何地方用字符引用或反斜杠转义写了取数标记；HTML 注释里有取数标记；模板里有读不出值的 `id={…}` 或属性展开；
- `answers` 的锚点不存在或那一节没有读者看得见的内容（只有小标题、HTML 注释、隐藏元素里的字、软连字符、零宽字符或不换行空格都不算内容）；
- 市场页问答里有没登记或写法不对的取数标记，或者有 HTML 标签或注释（第 5.2、5.3 节）；
- 译文没有英文稿、`translatedFrom` 大于英文的 `revision`、当前译文的锚点或取数标记和英文稿不一致；
- 文章或术语没有有效期表、表的 `revision` 不等于英文稿的、表里的锚点不在英文稿里、表没有对应的稿件；
- 术语指向的 `<term>` 有术语页，或目标文章没有那个锚点；
- `keyPoints` 里有 `**加粗**` 以外的格式（第 2.2 节）；
- 文章的 `riskSentence` 不是 `perpetuals` 或 `spot`，术语写了 `riskSentence`，或同一篇的各语言文件选的风险句不同（第 2.2 节）；
- 正文图片的文件在 `public/` 下找不到、读不出尺寸，或地址不是本站从根目录写起的 PNG、JPEG、WebP 路径（第 6.1 节；太扁、太窄只警告）；
- 两个目录里出现同一个条目编号。

**配对规则**由 `tests/learn-pairing.test.mjs` 检查：`src/content/learn/`、`src/content/glossary/` 里每种语言的一个文件对应发布台账里的一条记录，多出任何一边测试失败（已撤下的也算）。台账里带 `provisional: true` 的记录只在 `WEBSITE_PREFLIGHT=1` 时接受。

## 9 夹具

- 夹具稿件在 `tests/fixtures/content/` 下，目录结构和 `src/content/` 相同，slug 一律以 `fixture-c-` 开头。它们在 `src/` 之外，普通构建读不到；只有 `WEBSITE_FIXTURES=1` 时内容集合的加载器才读它们（`WEBSITE_FIXTURE_CONTENT=<绝对路径>` 可以换一个夹具目录，构建测试用它故意弄坏一份）。夹具的台账在 `src/lib/learn/fixture-ledger.ts`，由夹具提供者 `src/lib/publication/providers/learn-fixtures.ts` 带进注册接口。
- 打开夹具开关时，夹具里的 `fixture-c-editorial-policy` 代替真实的编辑政策页做结构化数据里发布者的链接目标。
- `tests/built/learn-fixture-build.test.mjs`（在 `test:dist` 里跑）用夹具做真实构建：一次正常构建（检查页面结构、每篇文章和术语的风险披露与同语言返回链接、风险披露印的是 `riskSentence` 选的那一句（`fixture-c-guide` 的四种语言写了 `spot`，其余文章和术语印永续合约那一句）、正文不重复页头的终端按钮、最终 DOM 里按解码后的值没有重复的 `id`、取数、日期、结构化数据、术语链接、目录页），一次出计划（检查各状态和原因代号），每份故意弄坏的夹具各一次、都必须失败，以及改过但仍应构建成功的夹具副本各一次（如变旧译文缺指向的小节）。这些测试只查 C 自己的页面：slug 以 `fixture-c-` 开头的文章和术语，加上 C 的提供者声明的两个目录页；B 的夹具页面和全站页面集合归 B 的测试。这些构建各用自己的输出目录（`node_modules/.learn-build-*`，在工作目录里，Astro 才不会让它们共用 `.astro/.prerender`）、内容缓存和发布目录（`WEBSITE_RELEASE_DIR`，B 第二步的发布清单和对象清单写到这里，不写默认的 `.release/`），一次跑一个，不碰 `dist/`。
- 同一个测试文件里的「渲染验收」在这次夹具构建上用浏览器打开 C 的每一篇文章，320、375、412、768、1280 像素宽各一次，Chromium 必跑，装了 WebKit 时再跑一遍（CI 两个都装，`website-build.yml`；本机没装 WebKit 时那一遍跳过）：整页不横向溢出；每张表都在滚动容器里、格子有内边距、容器带边缘阴影；看得见的字里没有 `**`；正文字号不小于 16 像素；图片带 `width`、`height`，显示高度超过 40 像素；标题的 `id` 里没有 `value`。中日韩页面另按计算样式查排版，两个浏览器都查：正文不用 `text-wrap: pretty`，行高不小于字号的 1.7 倍，面包屑和日期行不转大写、不加字距，标题、H2 和「相关内容」的标题不加字距，`*……*` 不是斜体。WebKit 里中文段落提前换行就是 `pretty` 造成的，这一条让只有 Chromium 的机器也守得住。简体中文的 `fixture-c-guide` 专门放了这些情况：四列、格子里是长中文的表格（375 像素起不用横向滚动），带 `**加粗**` 的要点，一张正文图片（第一张，不带 `loading="lazy"`）和它下面的图注，结尾的附注，带取数标记的 H3，写成「问句？短尾巴」的标题，两个问句连写的 H2（每个问句各占一行，两个浏览器都查）；另查表格的格子和相关链接用 `balance`，图注和附注比正文小一号，要点的标题和列表之间至少 8 像素，窄屏表格第一列不窄于 5.5 个字。一篇都没查到时测试失败。
- `tests/built/learn-no-fixtures.test.mjs` 证明普通构建的 `dist/` 里没有任何夹具页面、夹具 slug 或夹具标题。

## 10 界面词典 `learn`

`src/i18n/ui/learn/<文件名>.json`，扁平的「键 → 文字」，英文是源。键：面包屑（`nav.breadcrumb`、`nav.home`）、目录页（`catalog.learn.*`、`catalog.glossary.*`；`catalog.learn.description` 既是学习中心的开头一句，也是它的页面描述，写到币、买现货和永续合约，每种语言不超过 160 个字符）、要点和相关内容的标题（`article.keyPoints`、`article.related`）、别名（`term.aliases`，占位符 `{aliases}`）；返回目录的链接文字使用 `catalog.learn.back` 或 `catalog.glossary.back`。日期标签（`date.published`、`date.updated`）、风险句（`risk.sentence`，现货文章用 `risk.spotSentence`）和风险披露链接文字（`footer.riskDisclosure`）取 `common` 词典（工作包 B）；某种语言的 `common` 文件还没有时，这几句暂时用英文。

**九种译文是临时的**（2026-11-29，工作包 C 写，只为让带夹具的构建和测试能跑）：守住了文案规则，但没有经过翻译和核对流程；正式译文由 Codex 从英文重新翻译后覆盖。
