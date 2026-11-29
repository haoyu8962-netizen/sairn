# 内容检查器与共用的文案规则

工作包 F，2026-11-29。接口以本地研究仓库开发文档的共用契约第 9 节为准；本文写官网仓库里的落点、检查了什么和没检查什么。

## 命令

```
node apps/website/scripts/check-content.mjs --type <learn|glossary|market-qa|ui>
     [--against <英文稿路径>] [--facts <核查表或有效期表路径>] [--snapshot <市场快照路径>] <文件…>
```

- 标准输出：`{ ok, rulesVersion, files: [ { file, locale, type, risk, riskBasis, problems: [ { line, rule, message } ] } ] }`。`file` 是命令行上传入的路径原样；`line` 是文件里的行号（从 front matter 第一行算起），整篇文件的问题为 `null`。
- 退出码：全部通过 0；有问题 1；用法错误或内部错误 2（信息写到标准错误，标准输出为空）。下面这些算用法错误：缺 `--type` 或文件、未知选项、**同一个选项给了两次、选项或文件路径是空的**（`--against=`）、读不到文件、`ui` 带 `--against`、`ui` 或 `market-qa` 带 `--facts`、带 `--facts` 时传了不同稿子的文件、`--against` 指的不是英文稿或传了英文稿当译文、快照或核查表读不出来、**该语言的禁用写法清单缺失或不合格**。
- 语言取 front matter（问答取顶层）的 `locale`，没有时取文件名：`ja.md`、`zh-hans.json`，或最后一段，如 `draft.en.md`。两者都有且不一致时报问题。
- 标准输出的夹具在 `tests/fixtures/check-content/`，工作包 E 和本地研究仓库的流水线用同一组。

`rule` 的取值：官网规划第 9 节的规则号（`R2`、`R3`、`R5`、`R9`、`R11`、`R12`、`R14`），以及检查器自己的代号：

| 代号 | 含义 |
|---|---|
| `withdrawn` | 已撤回的产品主张（原 `FORBIDDEN_CLAIMS`） |
| `latency` | 延迟数字 |
| `front-matter` | 字段缺失、类型不对、未知字段（日期、风险级别不写在 front matter）、语言与文件名不符、读不出来 |
| `structure` | 正文有 H1（含原始 HTML 的 `<h1>`…`<h6>`）、引用块里有标题、H2 没有显式锚点、锚点字符不合规或重复、文章用了留给问答的 `qa-` 前缀、`answers` 指向不存在的锚点、正文以标题开头或为空、引用式链接 `[文字][标签]` 的标签在稿子里没有定义 |
| `values` | 取数标记不在登记模块里，写法不是 `{{value:<编号>}}`（和工作包 C 的解析一致：不许空格，编号只用 `a-z`、`0-9`、`.`、`-`；`{{ value:brand.name }}` 报 malformed），或有没闭合、落单的 `{{`、`}}` |
| `numbers` | 正文（含小节标题和 front matter）写死的费率（`%`、`bps`）、金额（`$`、`USDC` 等）和市场参数（时长：`8 hours`、`24-hour`、`8 時間`；张数：`10 contracts`），十种语言的单位词都在；时长和张数只在讲市场参数的句子或小节里算（见下文第 4 条）；问答的回答里任何数字 |
| `contracts` | 合约代码不在快照里：检查器自己的写法认小写字母开头、可带数字的前缀和至少有一个大写字母的代码（`xyz:Q`、`dex2:ZZZ`、`para:2Y`）；和源码测试共用的 R10 写法不变；问答的 `market` 不在快照里 |
| `translation` | 译文和英文稿不对应：小节数量、顺序或锚点，`answers`、`rules`、`claims`，以及逐节的取数标记、数字、链接（问答的 `q` 和 `a` 分别比）；`translatedFrom` 大于英文稿的 `revision`；英文稿自己有任何一条规则的问题（第 2 轮返工起不只是格式和结构，信息里写明「the English draft … has a problem of its own (规则, 行号)」） |
| `script` | 文字和语言不符 |
| `residual-english` | 残留英文超过门槛 |
| `facts` | 核查表不是这篇稿子的，或其中的锚点在稿子里不存在 |
| `format` | 问答或词典不是合规的 JSON |

## 检查了什么

1. **现有的英文规则**：`english.mjs`，从 `tests/copy-contract.test.mjs` 原样挪来，测试和检查器都从它读（`tests/content-rules-move.test.mjs` 逐条比对挪动前的版本；`english.mjs` 和 `tests/copy-contract.test.mjs` 的相对位置不再变，工作包 D 的变异测试按这个位置复制）。对所有语言的文件都生效。
   - **读的是读者看到的文字**，不只是文件的字节：稿件读三份——原文（代码块除外，源码测试也这样扫；代码块的边界照 CommonMark：缩进四列的代码块（不接在段落后面，列表项里按内容列算）、最多缩进三列的围栏，只有同一种字符、不短于开头的围栏才关闭它，引用块里的围栏随引用块结束）、去掉 Markdown 标记后的正文（`**max** leverage` 读成 max leverage，`<em>V</em>PN` 读成 VPN，HTML 注释不读，单个换行和连续空格读成一个空格）、解析后的 front matter 值；问答读解析后的每个 `q`、`a`；词典读解析后的每个值。JSON 或 YAML 的转义（`\u004b`）、强调标记都拆不开禁用写法。同一处在两份里都命中只报一次。
2. **该语言的禁用写法清单**：`locales/<语言代号>.json`，格式和校验见 `locales/README.md` 与 `locale-lists.mjs`。
3. **结构和 front matter**：front matter 按共用契约 4.1 的子集读（`frontmatter.mjs`）；以 `{`、`[`、`&`、`*` 等开头的值、含 `: ` 的值要加引号，例如 `- "{{value:brand.name}} 是界面"`。
4. **取数标记、写死的数字、合约代码**：取数编号读 `src/lib/values/registry.ts`；写死的费率、金额和市场参数一律报，**只有登记过的假设算例的数字例外**：核查表里 `critical: true`、`anchors` 点名这一节的事实，它列出的数字可以写在这一节，别的数字照报，没有哪一节整节放行。「列出的数字」是有效期表里这条事实的 `numbers`（共用契约 4.4，规范形式的十进制字符串，如 `["1000", "0.045"]`；写成 `"1,000"` 算用法错误，退出 2），完整核查表的 `condition` 和 `value` 里出现的数字也算。两者都没有的关键事实不放行任何数字，所以不带 `--facts` 时算例小节也会报。稿件里的数字按稿件语言读成规范形式再比（德语 `0,045 %` 等于 `0.045`）。`HIP-3` 这类带数字的专名不算数字。
   - **数字读的是读者看到的文字**（第 2 轮返工）：去掉 Markdown 标记、HTML 标签和注释、不可见的格式字符（软连字符、零宽空格、方向标记），`**8** hours`、`8<!-- -->hours` 都照样查；数字和单位之间可以是空格、连字符或短横（`24-hour`、`8–hour`）。代码块和引用式链接的定义不算正文。
   - **时长和张数只在讲市场参数时算**：所在的句子，或所在小节的标题，里有资金费、结算、间隔、交易时段、成交额、到期、下单、仓位、最小／最大一类的词（十种语言，`checker.mjs` 的 `MARKET_CONTEXT`，计入 `rulesVersion`）。所以「Read this in 2 minutes」「2 分钟读完」「本文比较 10 份合约」不报，「The funding interval is 8 hours」「资金费率每 8 小时结算一次」「最小下单量为 10 张合约」报；在「## 资金费的间隔」下面写「间隔是 8 小时」也报，但这个小节里的阅读时长同样会报。费率和金额不看语境，一律算。限制：语境只看本句和小节标题，「Funding is paid between traders. It happens after 8 hours.」这种把语境放在上一句、小节标题又不讲参数的写法查不出来。
5. **风险级别**：`rules` 含 R5、R7、R8、R12、R13 之一，或带 `--facts` 且表里有 `critical: true` 的事实，或用了 `fee.`、`margin.` 开头的取数标记，判为 `high`；front matter 读不出来的稿子也按 `high`。`riskBasis` 带 `--facts` 时为 `facts`，否则 `no-facts`。问答只按 `rules` 和取数标记判，`ui` 一律 `normal`、`no-facts`。
6. **功能词**：`feature-terms.json`，只收在官网或终端源码里确认过的功能（每条写了出处）。稿件出现这些词而 `claims` 为空，报 `R14`；`claims` 里的编号必须在 `src/config/feature-claims.ts` 里，否则也报 `R14`。
7. **译文对照**（`--against`）：见上表 `translation`。
   - **变旧的译文**（`translatedFrom` 小于英文稿的 `revision`）照共用契约 4.2 不比锚点和取数标记，也不比逐节的数字和链接（小节已对不上）；它自己的禁用写法、文字、结构和数字检查照常跑。
   - 数字先做 NFKC 并把阿拉伯–印度数字、天城文数字换成 ASCII，再比规范形：保留正负号，小数点和千分位一律记作分隔符，所以 `10.5` 和 `105`、`-10` 和 `10` 不同，`1,000.5` 和德语的 `1.000,5` 相同；`1,000` 和 `1000` 也不同，译文照英文稿的分组写。
   - 链接读行内链接、图片、引用式链接、任意引号的 `href`、尖括号链接和裸网址。引用式链接按「标签 → 目标」解析（`[文字][标签]`、`[标签][]`，以及标签有定义时的 `[标签]`，标签不分大小写、空白合并），算的是用到它的链接：译文把 `[参照][r]` 改成 `[参照][missing]`、只留下 `[r]: /risk/` 的定义，算丢了这条链接，同时报 `structure`。只去掉译文**自己那种语言**的目录（日语稿的 `/ja/markets/` 等于 `/markets/`，`/de/markets/` 不等于）；法律页（`/terms/`、`/privacy/`、`/risk/`、`/support/`）只有英文，译文必须原样链到英文路径，`/ja/risk/` 算不对应。
8. **文字和语言相符**（`writing.mjs`）：日语要有假名，且假名占假名加汉字的 10% 以上；中文不能有假名和谚文，简体、繁体按 `han-variants.json` 里两张各自独有的常用字表（376 对）区分，对方独有字不少于本方时报问题；韩语、阿拉伯语、印地语要有本文字，且占非拉丁字母的 80% 以上；英语、西语、法语、德语里非拉丁字母不超过 10%。
9. **残留英文**：合约代码、取数标记、占位符、链接地址、`EXEMPT_TERMS`（Hyperliquid、HIP-3、USDC、Arbitrum、TWAP 等）和快照里的合约代码、部署方名称不计入。非拉丁文字的语言：拉丁字母占全部字母不超过 40%；西语、法语、德语：英语独有的虚词占全部词不超过 5%。少于 40 个字母的文本只做「有没有本文字」这一项。
10. **`rulesVersion`**：上面所有规则、清单、词表、字表和门槛的规范 JSON 的 SHA-256（含 HIP-3 同句规则的理由、残留英文用的英语虚词表、合约代码和数字的写法、法律页路径），另含检查器逻辑的版本号 `CHECKER_LOGIC_VERSION`（改动判断逻辑时手动加 1；第 1 轮返工改为 2，第 2 轮返工改为 3），以及市场参数的语境词表和取数标记的写法。快照不计入。

## 各语言清单里拿不准的条目（留给负责人和母语验收）

九份清单（`locales/<语言代号>.json`，各 29 条）由 Codex 起草，Claude 于 2026-11-29 对照规划第 9 节原文、`english.mjs` 和本地研究仓库的术语表（`editorial/glossary/`）逐条核对，每条至少补了一个自己写的反例。改过的条目在 `why` 里写「Claude 核对：…」，拿不准的写「拿不准：…」。原则：本地写法和英文规则一样严，不更宽也不更窄；英文规则本来就对每种语言的文件生效，借用的英文词（fork、VPN、cross margin、MIT 等）由它拦下。

**跨语言的取舍，要负责人决定的：**

1. **否定的说明句照英文规则命中**（R2 的 buy … stock、invest in、own）。英文规则连 "you do not own the shares" 也拦，所以清单去掉了草稿里只对中文、韩语开的否定例外。R2 要求写的「不是股份、不给所有权、没有分红和投票权」不用这些动词，不受影响；但「持有合约不等于持有公司股份」「株式を取得できません」「지분을 보유하지 않습니다」「no tienes acciones」「kaufst du keine Aktien」「لا يمكنك امتلاك أسهم」都会命中。要放行这类句子，英文规则得一起改。
2. **R12 的 VPN**（2026-11-29 第 1 轮返工时由协调会话定下）：缩写 VPN（以及音译的 वीपीएन、في بي إن）、全称（虚拟专用网络、red privada virtual、virtuelles privates Netzwerk 等）和「用代理绕过地区限制」一律拦，引条款时也拦。原先「句子里有禁止词就放行全称」的例外删掉了：评审找到「尽管条款禁止规避限制，但可用虚拟专用网络交易」这种整句放行的写法。代价很小：官网首页的 FAQ 只有英文，引条款用英文；译文引条款 §2.3 时写「不得隐藏所在地来规避限制」，不点名工具。
3. **R5 的 HIP-3 同句规则**：「HIP-3 市场不支持全仓」这类解释句和英文规则一样命中（见下一节），要拆成两句。各语言补上了术语表的单独形（クロス、교차、क्रॉस、modo cruzado、mode croisé、الوضع المتقاطع）。
4. **R5 的裸区间 1–50 和 50×**：和英文规则一样严，合约规格、公式里的「50 × 价格」也会命中。
5. **术语表和规则冲突**：术语表给 market cap 的译名（市场总值、市值、時価総額、시가총액、Capitalisation、القيمة السوقية 等）都被 R3 拦下，这些词条写不进官网文案。

**各语言（母语验收时看）：**

| 语言 | 条目 | 拿不准的地方 |
|---|---|---|
| 简体、繁体 | `*-r2-01`、`*-r2-03` | 「买入……股票」的窗口第 1 轮返工放宽到 20 个字（评审的「买入苹果公司在纳斯达克上市的股票」），排除「参考、跟踪、合约、不是、并非、不等于」；更长的句子仍可能漏 |
| 日语、韩语、西语、法语、德语、阿语、印地语 | `*-r2-01` | 第 1 轮返工允许动词和「股票」之间夹几个词（日 8 字，韩 2 词，西 3 词，法 2 词，德 3 词，阿 2 词，印 2 词），并排除「参考、合约、价格」一类词；夹得更多的写法仍可能漏 |
| 九种语言 | `*-r12-01` | 第 1 轮返工补上「身份验证可选、不是必须的」一类说法；别的否定说法仍可能漏 |
| 繁体、韩语、印地语 | `zh-hant-r5-05`、`ko-r5-05`、`hi-r5-05` | 第 1 轮返工排除了「全倉庫」「교차 비교/검증」「क्रॉस चेक」；别的复合词仍可能误伤 |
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
- 「看得见」：`hidden`、`aria-hidden="true"`、`sr-only`、行内 `display:none` 或 `visibility:hidden`、没有 `open` 的 `<dialog>` 里的不算；没有 `open` 的 `<details>` 里只有它的 `<summary>` 算（第 2 轮返工）。
- 链接照浏览器的规则读：先去掉 `href` 首尾的空白和控制字符、中间的制表符和换行，再判断站内还是站外，所以 `href=" https://example.invalid/terms/#22-…"` 是站外（第 2 轮返工）。
- 受限地区说明的文字必须是这种语言 common 词典里的那句：有工作包 B 第二步的 `restricted.footer` 和 `restricted.termsLink` 时，等于把链接文字填进 `{termsLink}` 之后的整句，链接文字也要相同；只有骨架的 `restricted.notice` 时（现在的英文页），说明要以它（去掉句末标点）开头，骨架页脚接着写条款链接。链接必须是站内的（不带协议和主机），`https://别的主机/terms/#22-…` 不算。看不见的说明不算。
- 风险句：带终端链接的 `[data-cta-group]` 里有本语言的、**读者看得见的**风险句（取 `src/i18n/ui/common/<文件名>.json` 的 `risk.sentence`；`hidden`、`aria-hidden="true"`、`sr-only`、行内 `display:none` 里的不算）。页头以外的每个终端链接都在这样一个组里面，组外的算失败，组可以就是包住链接的 `<section>`（工作包 C 的文章区块就是这样）。市场页（`<main>` 上带工作包 D 的 `data-market-page`、`data-market-directory` 或 `data-market-listing`；第 2 轮返工起按这个标记认，不按路径，B 的夹具构建放在 `markets/` 下的占位页按普通页面查）要求 `<main>` 上有页级的那一组、组里有风险句、每个终端链接都在它里面，拆成几个小组不算。普通构建里 `markets/` 下的每一页都要带这三个标记之一，或 D 的部署方对比页、迁移说明页的 `data-deployer-comparison`、`data-migration-notice`（这两种按普通页面查），否则测试失败，免得市场页丢了标记就被当成普通页面。页头不放风险句；法律页沿用原来的例外。
- **现有英文首页的一处沿用**：首页首屏的 pre-IPO 市场按钮在首屏的组旁边、不在组里（`Hero.astro`，不归本工作包）。`tests/built/site.test.mjs` 一直对首页用「所在的 `<section>` 含有组」的规则，所以首页（只有 `index.html`）保留这条，但收紧为那个组本身要有终端链接和看得见的风险句，空的组不算。要不要把这几个按钮挪进组里，记为待负责人决定。
- 每种语言 common 词典的 `risk.sentence`、`restricted.notice`、`restricted.footer` 单独做文字检查（链接文字 `restricted.termsLink` 是名称，日语可以全是汉字，不查）：用本语言的文字，不能还是英文原句，并过残留英文的门槛（第 2 轮返工：西语、法语、德语和英语同是拉丁字母，光看文字分不出来，「Perpetual contracts can result in a total loss of margin.」换进法语词典要失败）。页脚里的受限说明同样过这两项（`tests/locale-page-checks.test.mjs`，扫 `src/i18n/ui/common/` 下的每份词典；B 第二步分支的九份词典本机试过都通过）。
- 普通构建的 `dist/` 里没有任何名字或内容带 `fixture` 的文件，也没有阿拉伯语混排页独有的标记（`data-bidi-fixture`、`data-ltr-case`、它的标题），也没有同时带着它全部五个混排值（`xyz:TSM`、`-0.0125%`、公式、日期、金额）的页面：混排页换了路径、改了标题、去掉这两个属性也找得到；单独一个值（市场页上的 `-0.0125%`）不算。第 2 轮返工把混排页的属性从通用的 `data-fixture-page` 改成它自己的 `data-bidi-fixture`：前者是工作包 B 夹具模板（`src/lib/publication/fixture-page.astro`）用的。测试同时核对这些标记都在 `ar-mixed.astro` 里、`src/` 下没有。

## 阿拉伯语混排测试页

`tests/fixtures/bidi/ar-mixed.astro`，只由 `tests/fixtures/bidi/build.mjs` 在 `WEBSITE_FIXTURES=1` 下注入一次性的构建（`/ar/fixtures/bidi/`），不在 `src/pages/` 里，普通构建和 `WEBSITE_FIXTURES=1 pnpm build` 都不生成它。`tests/built/bidi-ar.test.mjs` 用 Chromium 量每个字符画在哪里（断言在 `tests/built/bidi-rules.mjs`，`tests/bidi-rules.test.mjs` 不开浏览器、用手造的测量值证明每条断言会失败；表头少于三列、列表或数值一个也没量到都算失败，不再跳过；表头只量 `table > thead > tr > th`，去掉 `<thead>`、只留 `<tr><th>` 的同一页要失败，测试从内存里提供这样一页）：用 `@/components/Ltr.astro` 的一半全部通过；同样的内容不用它的对照一半至少有一条失败（2026-11-29 实测失败 7 条：日期、资金费率、金额、公式被拆开或倒序）。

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
- 时长和张数在讲市场参数的句子或小节里算写死的参数：`funding every 8 hours`、`24-hour trading volume`、`8h funding`、`minimum order of 10 contracts`、`8 時間ごとに精算`、`每 8 小时结算`、`8시간마다 정산` 等，讲资金费间隔、交易时段的文章要用取数标记或登记成假设算例。阅读时长和文章自己的计数不算，但写在讲参数的小节里时照报。日语的「3分の1」不算。
- 译文的数字照英文稿的写法分组（英文稿写 `1,000`，译文不能写 `1000`），法律页链接照英文路径写（`/risk/`，不是 `/ja/risk/`）。
