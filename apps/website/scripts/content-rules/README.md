# 内容检查器与共用的文案规则

工作包 F，2026-11-29。接口以本地研究仓库开发文档的共用契约第 9 节为准；本文写官网仓库里的落点、检查了什么和没检查什么。

**第三轮（2026-11-29）起检查渲染后的结果**：稿件正文不再由检查器自己解析 Markdown，而是交给官网构建用的同一个处理器渲染（`render.mjs`：Astro 7.4.2 自带的 `@astrojs/markdown-satteri`，经 `astro` 的包目录解析，不新增依赖，开关取 `astro.config.mjs` 的 `markdown` 一段，调用方式和 Astro 的内容层相同），用 jsdom（官网已有的开发依赖）解析成 DOM，再按浏览器的读法取读者看得见的文字（`document.mjs`、`visible.mjs`）。所有规则都在这份 DOM 上做；检查器只自己解析 front matter（`frontmatter.mjs`）。问答和界面词典是 JSON，页面把其中的字符串当纯文本印出来（工作包 D 的 `MarketQa.astro`；问答里的取数标记换成登记值，集成第 1 轮），所以照旧读解析后的字符串；问答里有 HTML 标签或注释时，构建（C 的 `marketQaSchema`）和检查器用同一个写法拒绝。`checkFiles()` 因此是异步的。

**集成第 1 轮（2026-11-29，协调会话定）**：

- Markdown 设置只有一份：`apps/website/markdown-options.mjs`，`astro.config.mjs` 的 `markdown` 和 `render.mjs` 都从它取；调用方式照 Astro 的 glob 载入器渲染 `.md` 条目（正文去掉首尾空白、传解析后的 front matter 和文件网址）。设置的序列化结果计入 `rulesVersion`（改 `gfm` 或智能标点，`rulesVersion` 就变）。处理器按 ESM 的 `exports`（`import` 条件）从 `astro` 的依赖里找，不加依赖。
- **稿件里不许有原生 HTML**：文章和术语正文里的任何标签和 HTML 注释都报 `structure`（信息以 `raw HTML` 开头，带行号）；判定用 `markdown-options.mjs` 的插件在 Markdown 解析树上找 `html` 节点，构建用同一个插件让 learn、glossary 的文件渲染失败。问答的 `q`、`a` 里出现标签或注释也报 `structure`。字符引用照浏览器解码，可以用。
- **结构判定是工作包 C 的函数**：`src/lib/learn/structure.ts` 的 `readRenderedStructure()` 和 `answerProblems()`，构建也调它们，结论一字不差；检查器不再看源文猜标题（原始 HTML 标题、下划线标题、`[文字][标签]` 残留这三条自己的判断删掉了，前一条由原生 HTML 的禁令接住，后两条按渲染结果读：下划线写的 H2 带了 `{#id}` 就是带锚点的 H2；没有定义的引用式链接渲染成文字，和转义的方括号在 DOM 上分不出来，不再报）。
- **所有数字都报**（`numbers.mjs`）：见第 4 条。
- **旧译文的数字**：见第 7 条，新代号 `stale-unverifiable`。
- **`style` 属性不读**：见「看得见」。
- 术语的 `aliases` 是认得的字段，别名按看得见的文字查。

**集成第 2 轮（2026-11-30，协调会话定；只补评审找到的漏口，不放宽）**：

- **数字不看前一个字符**：引号、撇号、全角或别的标点后面的数字照报（`'500'`、`’999`、`’٣’`）。只有**已经认成合法取数标记的那一段**豁免，标记、快照里的合约代码和专名都在读者看到的原文上认，再做 NFKC；形似标记的文字（全角花括号 `｛｛0.045%｝｝`、夹零宽字符的 `{&#8203;{0.045%}&#8288;}`）里的数字照报。作者给有序列表写的起始数字（`24. First item.` 渲染成 `<ol start="24">`）也报。链接和图片的 `title`（鼠标悬停时显示）、图片的 `alt`（图片没加载时显示、读屏软件读出）也是读者看到的文字，数字和禁用写法照查（`[risk](/risk/ "No KYC 500")`、`![No KYC 2025](/a.png)`，集成第 2 轮把关）。
- **标题锚点和构建同一个函数**：检查器先调工作包 C 的 `applyAnchors()`（`src/lib/learn/markdown.ts`，判断哪个 `{#…}` 挪进 id 的是 `structure.ts` 的 `headingAnchor()`，构建也调它）再读 DOM，构建没挪走的后缀（`### Scope {#5%}`、`### Scope **{#500}**`、`### A quote **{#No KYC}**`）就是读者看得见的文字，照查数字和禁用写法。H3 到 H6 的显式锚点和 H2 一样查格式、模板保留、`qa-` 前缀和唯一性（`### Extra {#UPPER}`、和 H2 重复的 `### Extra {#mark-price}` 都报），最终 HTML 的 id 也照构建查重（`checkFinalIds()`，含模板写的 id，从 `src/pages`、`src/components`、`src/layouts` 的 `.astro` 源文读）。
- **看不见的字符**：禁用写法、功能词和数字都先去掉 Unicode 的 `Default_Ignorable_Code_Point`（含 U+034F、变体选择符 U+FE0F）和 `\p{Cf}` 再查；不因为有这些字符拒稿（印地语、阿拉伯语要用 ZWJ、ZWNJ）。禁用写法另把兼容字符按 NFKC 读（全角 `Ｎｏ ＫＹＣ` 报 R12），只换 NFKC 和 NFC 不同的字符，规范形式（天城文带点字母）不动（集成第 2 轮把关）。
- **链接地址里不许有取数标记**：`href`、`src` 里原样的或百分号编码后的 `{{value:…}}` 都报 `values`（`<https://example.test/?q={{value:brand.name}}>` 这类自动链接也算），用的是 C 的 `addressTokenProblems()`；只有编码的花括号、没有标记的（`/blog/?q=%7B%7B`）不报。
- **问答**按浏览器规则解码字符引用后检查（页面也这样显示，C 的 `splitTokens()`）；原生 HTML 的判定是 C 的 `rawHtmlIn()`：CommonMark 的定义，要有完整的标签（`x <y and y stays positive.` 不算），问答里标签名和属性名的第一个字可以是任何文字的字母（`<x-café>` 算；集成第 3 轮改成文章的判定，`<x-café>` 不再算，见下）。取数标记用字符引用或转义写的，照构建的 schema 报 `values`。
- **问答的可见文字和派生 id**（合并第 2 轮时补）：构建由工作包 D 的 `src/lib/markets/qa.ts` 拒绝的两条，检查器调同一组函数报 `structure`：没有看得见文字的问题或回答（`hasVisibleText()`，`\u200B`、`&#8203;`、`&nbsp;` 都算没有），以及模板由锚点派生的 id 在一页上重复（`qaItemIds()`、`QA_BLOCK_IDS`；`qa-x` 和 `qa-x-title` 同在一个文件）。`qa.ts` 也计入 `rulesVersion`。
- **术语别名**的规范化（去首尾空白、NFC）和查重用 C 的 `src/lib/learn/aliases.ts`，和构建一致。
- **专名**：`NUMBER_NAMES`（`HIP-1`、`HIP-2`、`HIP-3`）写在代码里，增删走代码评审；注册表（`src/config/market-registry.ts`）里每个市场带数字的完整显示名（`S&P 500`、`Korea 200`、`Japan 225`、`NIFTY 50`、`XYZ100`，含各语言的本地名）由检查器从注册表生成，不手写，按完整名整体匹配（名称里的空格可以是任何空白）。专名两边不能紧挨拉丁字母、数字或下划线，紧挨汉字、假名、谚文没关系（「这是HIP-3的市场」不报）。英文规则 `\b50\s*[×x]` 拦下「NIFTY 50 XYZ」不改，留给负责人。
- **有效期表和旧译文**：见第 7 条。
- **`rulesVersion`**：见第 10 条，规则源文件的内容哈希计入，不再手工递增。

**集成第 3 轮（2026-11-30，负责人加给的一轮，协调会话定的封闭清单；不放宽任何已有规则）**：

- **代码也是读者看得见的文字**（C 阻断）：行内代码和代码块（含缩进代码块）里的文字并入正文，数字、禁用写法照查，合约代码照认；代码块里每一行是一行（句子边界）。`` `987.65` ``、围栏里的 `987.65 percent` 都报 `numbers`。
- **旧译文一个判定**（C 重要 1、F 重要 1）：`src/lib/learn/stale.ts` 的 `staleUnverifiableReasons()` 照契约 4.4 一字不差，检查器和构建（`src/lib/learn/pages.ts`）都调它：旧译文（`translatedFrom` 小于英文稿 `revision`）里有任何 H2 锚点不在当前英文稿里（带 `--against` 才知道英文稿的锚点），或带 `numbers` 的关键事实锚定的小节在译文里找不到，就是 `stale-unverifiable`；其余旧译文照原规则暂留。构建把它按被抑制处理（注册接口的原因代号 `stale-unverifiable`），不进 `published.json` 的 `pages`。不带 `numbers` 的关键事实、非关键事实不再让旧译文核对不了。
- **问答的原生 HTML 用文章的判定**（C 重要 3）：C 的 `rawHtmlIn()` 改成问 Sätteri（`markdown-options.mjs` 的 `rawHtmlNodes()`，和构建插件读的同一棵 Markdown 树）有没有 `html` 节点，问答自己的标签正则删了。`<div title==value>`（HTML 块）拒绝；`x <y ≤ z > w`、`Compare <日本語>.`、`<x-café>Note</x-café>`、`<x-東京>Note</x-東京>`（CommonMark 的标签名只有 ASCII）都是文字，页面原样显示、不生成元素。
- **属性里的取数标记**（F 阻断 1）：链接标题、图片的替代文字和图片标题里有取数标记，检查器报 `values`、构建失败，和链接地址同一个函数（C 的 `addressTokenProblems()`）。标题里的 `fee.` 标记照样让稿子判高风险。
- **专名、合约代码的豁免只到名字本身**（F 阻断 2、D 重要 3）：名字以数字结尾、后面紧跟小数部分（`.5`、`,5`、`٫5`、`．５`）或百分号、千分号（`%`、`％`、`٪`、`‰`、`﹪`，中间可以有空白）时，名字末尾的数字连同后面的一起当数字报：`S&P 500%`、`s&p 500 %` 报 500，`S&P 500.5` 报 500.5，`HIP-3.5` 报 3.5，`xyz:SP500.5` 报 500.5。真正的负号（U+2212，以及 NFKC 前先读成它的 U+FE63、U+FF0D）不论前面是什么都是数字的符号：`USD−500` 读成 −500，和登记的 500 不同，照报；字母后面的 ASCII 连字符仍是连字符（`HIP-3`、`USD-500`）。
- **有效期表**（F 阻断 2）：缺 `revision` 是用法错误（退出 2）；能放行数字的只有关键事实的 `numbers`，`condition`、`value` 等字段一律不读。
- **合约代码的边界只看 ASCII**（D 重要 4）：前后紧挨的若是 ASCII 字母、数字或下划线才不认；`xyz:SP500の価格は何ですか。`、`合约xyz:SP500参考什么？` 认作代码、不报数字；`xyz:SP500X`、`axyz:SP500` 是别的代码（不在快照里，报 `contracts`，数字照报）。
- **浏览器检查**（F 阻断 3 的一部分、F 重要 2）：见「构建产物上的按语言测试」。
- **西语、法语、德语的短句**（F 重要 4）：见同一节，`writing.mjs` 的 `englishLookingProblem()`。
- 这一轮没修、写明了兜底的，见文末「已知局限」。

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
| `structure` | 正文或问答里有原生 HTML（任何标签或注释）；渲染结果里有 H1（也包括引用块、列表里的）、H2 在引用块、列表或别的元素里、H2 没有显式锚点、锚点字符不合规或重复、用了模板的锚点或 `qa-` 前缀、`faq` 不是最后一个 H2、没有文字的标题、正文为空、不从段落开始或首段没有看得见的文字、`answers` 指向不存在或没有内容的小节（这些判定都是 `src/lib/learn/structure.ts` 的，和构建一样） |
| `values` | 取数标记不在登记模块里，写法不是 `{{value:<编号>}}`（和工作包 C 的解析一致：不许空格，编号只用 `a-z`、`0-9`、`.`、`-`；`{{ value:brand.name }}` 报 malformed），或有没闭合、落单的 `{{`、`}}`；渲染结果里的标记和源文里原样写出的标记对不上（用字符引用或反斜杠转义写的标记渲染后才出现，写在注释或链接地址里的渲染后不见了），和工作包 C 构建时的检查一致 |
| `numbers` | 正文（含小节标题和 front matter）里读者看得见的**每一个数字**，不论单位和语境（见下文第 4 条）；问答的问题和回答里的任何数字 |
| `contracts` | 合约代码不在快照里：检查器自己的写法认小写字母开头、可带数字的前缀和至少有一个大写字母的代码（`xyz:Q`、`dex2:ZZZ`、`para:2Y`）；和源码测试共用的 R10 写法不变；问答的 `market` 不在快照里 |
| `translation` | 译文和英文稿不对应：小节数量、顺序或锚点，`answers`、`rules`、`claims`，以及逐节的取数标记、数字、链接（问答的 `q` 和 `a` 分别比）；`translatedFrom` 大于英文稿的 `revision`；英文稿自己有任何一条规则的问题（第 2 轮返工起不只是格式和结构，信息里写明「the English draft … has a problem of its own (规则, 行号)」） |
| `script` | 文字和语言不符 |
| `residual-english` | 残留英文超过门槛；西语、法语、德语里有一句六个词以上、一个本语言虚词都没有的句子 |
| `facts` | 核查表不是这篇稿子的，或其中的锚点在稿子里不存在 |
| `stale-unverifiable` | 旧译文按当前有效期表核对不了（契约 4.4，集成第 3 轮；`src/lib/learn/stale.ts`，构建同一个函数）：带 `numbers` 的关键事实锚定的小节在译文里找不到，或（带 `--against`）译文的某个 H2 锚点不在当前英文稿里；不能暂留，要重译 |
| `format` | 问答或词典不是合规的 JSON |

## 检查了什么

1. **现有的英文规则**：`english.mjs`，从 `tests/copy-contract.test.mjs` 原样挪来，测试和检查器都从它读（`tests/content-rules-move.test.mjs` 逐条比对挪动前的版本；`english.mjs` 和 `tests/copy-contract.test.mjs` 的相对位置不再变，工作包 D 的变异测试按这个位置复制）。对所有语言的文件都生效。
   - **读的是读者看到的文字**（第三轮起是渲染后的 DOM）：看得见的文字，代码也算（`<pre>`、`<code>`、`<kbd>`、`<samp>` 里的字读者看得见，集成第 3 轮起并入正文，`<pre>` 里每行是一行；看不见的定义见下文「看得见」），字符引用按 HTML 解码，空白按 CSS 合并成一个空格，块级元素（段落、列表项、表格单元格、标题等）之间是句子边界；标题末尾的 `{#id}` 只在构建把它挪进 id 时不算文字（检查器调构建的同一个 `applyAnchors()`，集成第 2 轮）。智能标点把 `'` 变成 `’`，规则匹配时把弯引号读回直引号。front matter 读解析后的值（模板当纯文本印）；问答读解析后的每个 `q`、`a`；词典读解析后的每个值。JSON 或 YAML 的转义（`\u004b`）、强调标记、字符引用都拆不开禁用写法；看不见的字符（`Default_Ignorable_Code_Point` 和 `\p{Cf}`：软连字符、零宽空格、词连接符、U+034F、变体选择符等）浏览器不显示，禁用写法和功能词先去掉它们再查，`N&shy;o KYC`、`No&#x200B;KYC`、`N&#847;o KYC` 都报 R12（集成第 1 轮把关、第 2 轮）。
   - **看得见**（`visible.mjs`，和构建、构建产物测试共用一份定义）：`hidden` 属性、`aria-hidden="true"`、`sr-only` 类、没有 `open` 的 `<dialog>`、`<script>`、`<style>`、`<template>`、`<noscript>` 里的不算；没有 `open` 的 `<details>` 里只有它的第一个 `<summary>` 算；HTML 注释不算。**`style` 属性一律不读**（集成第 1 轮）：官网的内容安全策略的 `style-src` 只有哈希，没有 `'unsafe-inline'`、`'unsafe-hashes'`，浏览器不应用任何行内样式，`<p style="display:none">` 照样看得见，`<p hidden style="display:block">` 照样看不见；这个前提由 `tests/built/locale-page-rules.test.mjs` 钉着，前提变了测试就失败。算文字时先去掉隐藏的节点，再按块边界断句（和 `innerText` 一样）：`N<div hidden>x</div>o KYC` 读成 `No KYC`。样式表和计算样式不读。
   - 行号：渲染器不给源码位置，检查器按字母和数字把每个文本节点在 Markdown 源文里往后找（标点不比，因为智能标点和字符引用会改它），找不到时取上一个节点的行。行号只用于报告。
2. **该语言的禁用写法清单**：`locales/<语言代号>.json`，格式和校验见 `locales/README.md` 与 `locale-lists.mjs`。
3. **结构和 front matter**：front matter 按共用契约 4.1 的子集读（`frontmatter.mjs`）；以 `{`、`[`、`&`、`*` 等开头的值、含 `: ` 的值要加引号，例如 `- "{{value:brand.name}} 是界面"`。术语多一个 `aliases`，文章没有。结构由 `src/lib/learn/structure.ts` 在渲染出的 HTML 上判定（集成第 1 轮），和构建同一个函数；原生 HTML 一律报。
4. **取数标记、数字、合约代码**：取数编号读 `src/lib/values/registry.ts`。数字（`numbers.mjs`）**每一个都报**（集成第 1 轮，协调会话定）：读者看得见的正文里任何文字的数字（`\p{Nd}`，含全角、阿拉伯-印度数字、天城文数字；前后可以紧挨字母，`共成交123笔`、`v2` 都读得到），不再按单位逐个列模式，所以 `0.045 percent`、`6 months`、`3 standard contracts`、`₹ 500`、`20 euros` 都报。只有四种放行：
   - **取数标记**：源文里还是标记，值不在文字里；
   - **登记过的假设算例**：有效期表里 `critical: true`、`anchors` 点名这一节的事实，它的 `numbers`（共用契约 4.4，规范形式的十进制字符串，如 `["1000", "0.045"]`；写成 `"1,000"` 算用法错误，退出 2）可以写在这一节；`condition`、`value` 等别的字段一律不读（集成第 3 轮），别的数字照报，没有哪一节整节放行，没有 `numbers` 的关键事实不放行任何数字；
   - **名称里的数字**：快照里的合约代码（`para:2Y`）、`NUMBER_NAMES`（`HIP-1`、`HIP-2`、`HIP-3`，写在代码里，改动走代码评审）和注册表里市场带数字的完整显示名（集成第 2 轮，见上）。豁免只到名字本身：紧跟的小数部分或百分号连同名字末尾的数字一起报（集成第 3 轮，见上）。不在快照里的合约代码另报 `contracts`，里面的数字照报；
   - **整句放行名单**（`ALLOWED_SENTENCES`，十种语言，现在全是空的，计入 `rulesVersion`）：阅读时长由模板生成，不写在正文里，以前的良性写法名单（阅读时长、内容计数、视频时长）删掉了。
   - 同一行里同一个数字只报一次。数字读的是渲染后看得见的文字：`**8** hours`、`8&#8203;hours`、`0.045&percnt;` 都照样查；代码照查（集成第 3 轮），链接地址不算。标题末尾的 `{#id}` 不显示，不算；写在段落里的 `{#…}` 原样显示，里面的数字照报（`The fee is {#0.5% of 1000 USD} today.`，集成第 1 轮把关）。
   - **已知局限**：用单词拼出来的数字（`eight hours`、`八小时`、`zwei Stunden`）检查器看不出来，由流水线的两个模型核查兜底。罗马数字、汉字数字（`一日`、`第二版`）同样不算数字。
   - **规范形式**：数字先做 NFKC，各文字的数字换成 ASCII，打头的小数点读成「0.」（英文 `.045` 是 0.045，有效期表写 `45` 不放行它），再按该语言的规则读：德语、西语、法语以 `,` 为小数点，其余语言以 `.` 为小数点；`٫` 总是小数点，`٬`、`'`、`’` 和空格总是千分位。一个按本语言规则当千分位、却不可能是千分位的分隔符（后面不是正好三位，或前面的一组是 0，如西语里写的 `0.045`），读成小数点，也就是写的人用了另一种习惯；印地语的两位分组（`1,00,000`）照千分位读。所以英语 `1.234` 是 1.234，日语 `1,234` 是 1234，德语 `1,000` 是 1。
   - 合约代码读看得见的文字（`xyz:**Q**`、`xyz:<em>Q</em>` 都读成 `xyz:Q`），必须在快照里。
5. **风险级别**：`rules` 含 R5、R7、R8、R12、R13 之一，或带 `--facts` 且表里有 `critical: true` 的事实，或用了 `fee.`、`margin.` 开头的取数标记，判为 `high`；front matter 读不出来的稿子也按 `high`。`riskBasis` 带 `--facts` 时为 `facts`，否则 `no-facts`。问答只按 `rules` 和取数标记判，`ui` 一律 `normal`、`no-facts`。
6. **功能词**：`feature-terms.json`，只收在官网或终端源码里确认过的功能（每条写了出处）。稿件出现这些词而 `claims` 为空，报 `R14`；`claims` 里的编号必须在 `src/config/feature-claims.ts` 里，否则也报 `R14`。例外（运营方 2026-12-03 定）：质押和提取的词（stake、staking、withdraw 及中日韩的「质押」「質押」「ステーキング」「스테이킹」）描述协议机制时不需要主张，判据在 `protocol-use.mjs`，是白名单：这个词要落在协议角色（deployer、validator、delegator）质押、提取或拥有质押的短语里（「the deployer must stake」「a deployer's staked HYPE」「a deployer's required stake」「HYPE staking requirement」「部署方需要质押」；角色和 stake 之间只认 required、minimum 这类修饰质押的一个词），被动和从句也算（「staked by the deployer」「a deployer that still has unsettled markets cannot withdraw」「requires the deployer to stake」，从句里动词前要有情态词），中日韩只要同一分句里有协议角色；这几种放宽的写法所在的句子（中日韩是分句）不能再出现别的行为人（users、traders、用户、交易者等），从句里不能套 where、lets 一类，中文分句里的每个词都要在 `cjkVocabulary`（虚词和协议词汇）里；或者在同一节里只写角色名的表格单元格或行后面一格（节的划分见下面的前后两行；二级标题「## Staked HYPE」不能借上一节最后一行的角色名）；所在句子不出现读者、本站、界面、提供或收益的字样，英文句子里的每个词都要在 `vocabulary`（虚词和协议词汇）里，界面、设备、屏幕位置的词都不在；紧跟在数字后面的天数（「183 days」「7-day」「183 天」「7 日」）算协议参数，day、天、日单独出现不算（「the same day」「当天」「天天」「日均」照旧报），up、per、最高、最多不在词表里（「stake up to」「最高可质押」照旧报）（负责人 2026-12-03 要求核对第一篇的协议参数句）；同一节里的前后两行（段落、标题、列表项、表格单元格各算一行；二级标题是它开启的那一节的第一行，上一节的行看不到它和它后面的行，导语自成一节，三级及以下的标题不分节，去掉看不见的字符后没有字母或数字的二级标题（如只有一个组合附加符号 U+0301）也不分节，它下面的行归上一节，正文以外的字串照旧整串算；负责人 2026-12-03 定，「## Hyperliquid 上的 trade[XYZ]」下第一行的「提供」不再拦上一节末尾的质押句）不出现读者、操作指引、提供或收益的字样（「选择」「選擇」是部署方选协议对象时不算操作指引（负责人 2026-12-03 定），下面几条同时成立：后面紧跟部署方要选的东西（预言机、数据来源、计价资产、抵押品）；所在分句以「部署方」或「部署者」开头（前面可以有「由」「每个」「该」），验证者、委托人和别的角色选择照旧算，部署方和这个词之间只有情态词（可以、须、需要、应当、应该、自行、负责、另行、也……）或用「、」列出的部署方的其他动作，不出现地点（在、里、中……）、使役（让、为、替……）和第二人称（各位、你……），或者分句以「并可」「并且可以」「而且」「同时」「且」「也」这类连词（后面最多一个情态词）接着这样一个分句；整句（到句号或行尾）不出现别的行为人、界面词和网站、专区、弹窗、钱包、这里一类的地方，而且每个分句的每个词都在 `cjkVocabulary` 里、是上面的协议对象或在 `choice.words` 里（拉丁字母的词查 `vocabulary`；`choice.words` 是上面的情态词、连词和负责人例句里的「制定」「规格」「規格」「形式」，只用于这一句，不用于质押分句，所以「部署者按此交易所制定的规格质押 HYPE 即可上线。」照旧算），所以「部署者打开后台、选择预言机」「选择抵押品后点确定」「（也就是各位要做的第一步）」「各位作为部署者，……」「……，读者亦然」「……，快来试试！」「……，本所即为其上线市场」都照旧算。节里有链接、旁边的质押句有词表以外的词，都不影响这一条（第 7 轮去掉了第 2 轮加的这两道限制：术语链接（`docs/content-format.md` 第 6.5 节）和来源链接是官网的写法；它们拦下的写法把「选择」换成「选定」这类没有规则读的近义词照样通过，限制本身没有多拦什么）。如「部署者制定合约规格、选择预言机」「由部署者选择数据来源」；「选择 HYPE 后……」「部署者可选择本网站」「部署者专区里选择 HYPE 数量」照旧算；日文「選択」、韩文「선택」不在此列）；所在的整节（一个二级标题连同它下面的小标题、引导句、表头和链接地址，或导语）不出现我们、品牌、终端、本站和界面一类的词（`sectionDeny`，「page」「app」「platform」不在其中）。名词开头的定义（「Stake is …」）、标签（「**Staking requirement.**」）、代词（「It can withdraw …」）、句子里没有协议角色的「the staking requirement」、同时对读者说话或提到终端的句子、同一节里提到终端或本站的，一律按功能词报 `R14`。「cash out」这类功能词表以外的同义词不在这个例外的范围里，照旧报不出来。对抗评审（另一模型，每句实跑）的例句写在 `tests/check-content-r14-protocol.test.mjs`。
7. **译文对照**（`--against`）：见上表 `translation`。小节按渲染结果里的 `<h2>` 切分，导语是第一个 `<h2>` 之前的部分。
   - **变旧的译文**（`translatedFrom` 小于英文稿的 `revision`）照共用契约 4.2 不比锚点和取数标记，也不比逐节的数字和链接（小节已对不上）；它自己的禁用写法、文字、结构和数字检查照常跑。
   - **旧译文和有效期表**（集成第 3 轮，照契约 4.4 一字不差，替换前两轮的读法）：译文变旧时，有效期表点名的锚点在译文里找不到不报 `facts`（契约 4.2：变旧期间不比锚点）；译文里的数字**只在锚点属于当前有效期表某条关键事实的小节里**、按那条事实的 `numbers` 放行。旧译文核对不了时报 `stale-unverifiable`，判定是 `src/lib/learn/stale.ts` 的 `staleUnverifiableReasons()`，构建用同一个函数把这份译文按被抑制处理：译文的某个 H2 锚点不在当前英文稿里（带 `--against` 才看得到），或带 `numbers` 的关键事实锚定的小节在译文里找不到。非关键事实、不带 `numbers` 的关键事实锚定的小节找不到，不算。这时旧锚点小节里的算例数字和别处的数字都报 `numbers`。英文稿当前的 `revision` 取 `--against` 的英文稿，没有时取有效期表的 `revision`。`translatedFrom` 小于 `criticalChangedInRevision` 的旧译文（构建报 `stale-critical`）用同一个判定。
   - **有效期表要是当前英文稿的**（集成第 2 轮）：带 `--facts` 时，先拿表的 `revision` 和当前英文稿的 `revision` 比（`--against` 的英文稿，或者检查的就是英文稿），不相等就报用法错误、退出 2；表里没写 `revision` 也是用法错误（集成第 3 轮），所以 `revision: 1` 的旧表不能再放行 `revision: 2` 英文稿里的数字。检查译文又不带 `--against` 时没有英文稿可比，表的 `revision` 就当作英文稿的。
   - 数字按各自语言读成规范形式再比（第 4 条），所以 `10.5` 和 `105`、`-10` 和 `10`、英文 `1.234` 和日文 `1,234` 不同，英文 `1,000.5` 和德文 `1.000,5` 相同，英文 `1,000` 和日文 `1000` 也相同。信息里写规范形式（`missing numbers "10.5"`）。
   - 链接取渲染结果里的 `a[href]`、`area[href]`、`img[src]`，按浏览器的网址解析（先去掉首尾的空白和控制字符、中间的制表符和换行），相对地址按这一页的网址（`/<语言目录>/learn/<id>/`）解析。站内链接比路径、查询和片段，站外链接比完整网址；只去掉译文**自己那种语言**的目录（日语稿的 `/ja/markets/` 等于 `/markets/`，`/de/markets/` 不等于）；法律页（`/terms/`、`/privacy/`、`/risk/`、`/support/`）只有英文，译文必须原样链到英文路径，`/ja/risk/` 算不对应。引用式链接由渲染器解析（跨行的定义 `[r]:\n  /risk/` 也认）；标签没有定义的，渲染成文字，不报 `structure`（集成第 1 轮：结构只看 DOM），带 `--against` 时链接算丢了。问答的 `q`、`a` 是纯文本，链接取其中的网址和站内路径。
8. **文字和语言相符**（`writing.mjs`）：日语要有假名，且假名占假名加汉字的 10% 以上；中文不能有假名和谚文，简体、繁体按 `han-variants.json` 里两张各自独有的常用字表（376 对）区分，对方独有字不少于本方时报问题；韩语、阿拉伯语、印地语要有本文字，且占非拉丁字母的 80% 以上；英语、西语、法语、德语里非拉丁字母不超过 10%。
9. **残留英文**：合约代码、取数标记、占位符、链接地址、`EXEMPT_TERMS`（Hyperliquid、HIP-3、USDC、Arbitrum、TWAP 等，第三轮挪到 `writing.mjs`）、全大写的词（BTC、ETH、TP/SL 这类代码和缩写）和快照里的合约代码、部署方名称不计入。非拉丁文字的语言：拉丁字母占全部字母不超过 40%；西语、法语、德语：英语独有的虚词占全部词不超过 5%，**并且**每一句六个词以上的句子至少有一个本语言的虚词（`writing.mjs` 的 `NATIVE_FUNCTION_WORDS`，冠词、介词、连词、代词和最常用的动词，计入 `rulesVersion`）；英语也写的虚词（`ENGLISH_CLOSED_CLASS` 里的 `no`、`on`、`in`、`an`、`am`、`plus` 等，计入 `rulesVersion`）不算本语言的证据（集成第 1 轮），所以「No margin remains after severe losses.」在西语里照报。后一条是第三轮加的：「Perpetual trading involves significant financial risks.」一个英语虚词都没有，只看英语虚词比例查不出来。代价：本语言里六个词以上、一个虚词都没有的句子（一串名词的列表）会误报。少于 40 个字母的文本只做「有没有本文字」这一项（词典句子另按短句量，见下文）。
10. **`rulesVersion`**：上面所有规则、清单、词表、字表和门槛的规范 JSON 的 SHA-256（含 HIP-3 同句规则的理由、残留英文用的英语虚词表和三种语言的本语言虚词表、合约代码和数字的写法、名称里的数字、整句放行名单、英语也写的虚词、法律页路径），另含**规则源文件的内容哈希**（集成第 2 轮，`ruleSourceDigests()`：`scripts/content-rules/` 下所有 `.mjs` 和 `.json`，含各语言清单、`markdown-options.mjs`，以及检查器调用的工作包 C 的 `structure.ts`、`markdown.ts`、`html.ts`、`html-entities.json`、`aliases.ts`、`template-ids.ts`、`src/lib/values/fingerprint.ts` 和工作包 D 的 `src/lib/markets/qa.ts`；改任何一个规则、设置或函数都会变，原来手工递增的 `CHECKER_LOGIC_VERSION` 删掉了），渲染器的版本（`astro` 和 `@astrojs/markdown-satteri`）、Markdown 设置（`markdown-options.mjs` 的 `markdownSettingsData()`：开关和插件名）和取数标记的写法。快照不计入。

## 各语言清单里拿不准的条目（留给负责人和母语验收）

**集成分支（2026-11-29）补的三处**：

- `market-pages.mjs`：市场页产物上的 R4（全天候交易的说法，块里要有休市定价说明）和 R5（任何写法的杠杆倍数、`times`/`fold`、`leverage of N`、cross margin，费率倍数只在 `data-fee-factor` 整格时放行）的写法，原来写在工作包 D 的 `tests/markets-html-rules.mjs`，挪到这里只留一份；D 的检查读它，另加 `english.mjs` 的 R5 和页面语言清单里的 R5 条目。合约代码先抹掉再查（`NIFTY 50 xyz:NIFTY` 不算倍数）。R4、R5 匹配前做 NFKC、各文字数字换成 ASCII、去掉看不见的字符（`ruleText()`）：`２４/７`、`٢٤/٧`、`24&#8203;/7`、`×２５`、`×٢٥`、`×&#8203;25` 都报（集成第 2 轮把关）。
- 九份清单的 `*-r5-02`：`50x` 一支的后面不能紧跟拉丁字母（`NIFTY 50 XYZ` 原来被读成 `50 X`），其余不变。注意 `english.mjs` 的已撤回主张 `\b50\s*[×x]` 对稿件仍会拦 `NIFTY 50 XYZ`，英文规则冻结，没改。
- 有效期表的读法和工作包 C 的集合 schema 一致：`numbers` 用同一个规范数字写法（`src/lib/values/fingerprint.ts` 的 `CANONICAL_NUMBER_PATTERN`，`-0` 不行）且不重复，`criticalChangedInRevision` 可以是 0，不能大于 `revision`。「看得见」的判断由工作包 C 的 `src/lib/learn/html.ts` 直接调用 `visible.mjs`，构建、检查器、产物测试一个定义。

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

`tests/built/page-rules.mjs` 是纯函数，`tests/built/locale-page-rules.test.mjs` 在 `dist/` 的每个页面上跑，`tests/locale-page-checks.test.mjs` 和 `tests/locale-page-rendered.test.mjs` 用 `tests/fixtures/pages/` 的英语、日语、阿拉伯语夹具页证明删掉句子或改链接时会失败。

- **页面类型、编号和语言按注册接口的记录取**（第三轮，`tests/built/page-types.mjs`），不靠路径，也不靠页面上的标记猜：先读 `.release/published.json`（或 `$WEBSITE_RELEASE_DIR/published.json`，共用契约第 7 节）的 `pages` 和 `notices`，再读注册接口的现有页面表（`src/lib/publication/providers/existing.ts`：404、`/blog/` 和它下面的路由不收录，不在 `pages` 里；工作包 B 第二步之前构建不写清单，英语首页和法律页也从这里来）。两边都没列的页面、清单里列了却没构建出来的文件，测试失败。法律页是 `existing` 里的 `terms`、`privacy`、`risk`、`support`；页级风险句组的页面是 `market`，以及派生页面里的 `markets`、`markets/category/<品类>`、`markets/deployers/<dex>`（部署方对比 `markets/deployers` 和迁移说明页按普通页面查）。D 的 `data-market-page` 等标记只用来在页面里找区块，另有一条交叉检查：带这三个标记之一的页面，注册接口必须把它记成页级的市场页。所以把单市场页的标记换成 `data-deployer-comparison`、把组挪进 `<section>`（第 2 轮评审的合并接缝）照样按市场页查，报缺少页级组。原先「`markets/` 下的每页都要带标记」那条按路径的断言换成了上面两条。
- 受限地区说明：每个页面（含法律页、`/blog/`、404）有带 `data-restricted-notice` 的 `<p>`，在页脚里，链到条款页里文字以「2.2」开头的那个标题的锚点；英语要提到 restricted locations，其他语言不能还是英文句子，并且要用本语言的文字。
- 「看得见」：和内容检查器共用 `scripts/content-rules/visible.mjs` 的一份定义（见上文「检查了什么」第 1 条）：`hidden`、`aria-hidden="true"`、`sr-only`、没有 `open` 的 `<dialog>` 里的不算，`style` 属性不读（内容安全策略不许行内样式，集成第 1 轮）；没有 `open` 的 `<details>` 里只有它的 `<summary>` 算，嵌在打开的 `<details>` 里的关闭的 `<details>` 也一样。
- 链接照浏览器的规则读：先去掉 `href` 首尾的空白和控制字符、中间的制表符和换行，再判断站内还是站外，所以 `href=" https://example.invalid/terms/#22-…"`、`href="&#9;//example.invalid/terms/#22-…"` 是站外（第 2 轮返工）。锚点不是合法的百分号编码（`/terms/#%E0%A4%A`）时报 R7 的错锚点，不抛异常（第三轮）。
- 受限地区说明的文字必须是这种语言 common 词典里的那句：有工作包 B 第二步的 `restricted.footer` 和 `restricted.termsLink` 时，等于把链接文字填进 `{termsLink}` 之后的整句，链接文字也要相同；只有骨架的 `restricted.notice` 时（现在的英文页），说明要以它（去掉句末标点）开头，骨架页脚接着写条款链接。链接必须是站内的（不带协议和主机），`https://别的主机/terms/#22-…` 不算。看不见的说明不算。
- 风险句：带终端链接的 `[data-cta-group]` 里有本语言的、**读者看得见的**风险句（取 `src/i18n/ui/common/<文件名>.json` 的 `risk.sentence`；看不见的定义同上）。页头以外的每个终端链接都在这样一个组里面，组外的算失败，组可以就是包住链接的 `<section>`（工作包 C 的文章区块就是这样）。页级的市场页（按上面的页面类型）要求 `<main>` 上有页级的那一组、组里有风险句、每个终端链接都在它里面，拆成几个小组不算。页头不放风险句；法律页沿用原来的例外。
- **现有英文首页的一处沿用**：首页首屏的 pre-IPO 市场按钮在首屏的组旁边、不在组里（`Hero.astro`，不归本工作包）。`tests/built/site.test.mjs` 一直对首页用「所在的 `<section>` 含有组」的规则，所以首页（只有 `index.html`）保留这条，但收紧为那个组本身要有终端链接和看得见的风险句，空的组不算。要不要把这几个按钮挪进组里，记为待负责人决定。
- **在 Chromium 里再判一次**（集成第 2 轮，`tests/built/locale-page-browser.test.mjs`、`browser-visibility.mjs`）：上面的静态检查只读标记，留作快速初筛；每个页面再用真实的 Chromium 打开（站点自己的样式表生效），**桌面 1280×900 和手机 390×844 两种视口各查一次**（集成第 3 轮）。带终端链接的组（这个宽度下读者看得见其中的终端链接）里承载风险句的元素要 `checkVisibility()` 为真（含透明度和 `visibility`），并且它的 `innerText`（规整空白后）**含有本语言词典里的整句**（集成第 3 轮：用 `span.hidden` 藏掉大半句、只在窄屏藏掉都报 R6）；受限说明可见，`innerText` 含有词典里的整句说明（藏掉条款链接以外的字报 R7）；`display: contents` 的元素没有自己的盒子，按它的子节点判可见、按它所在的盒子读 `innerText`。链到条款 §2.2 的链接要可见、不在 `inert` 子树里、`focus()` 后真能拿到焦点，并且能点到：先瞬间滚动到位（`behavior: "instant"`，不受页面 `scroll-behavior: smooth` 影响）、等两帧，链接的任何一个文字矩形（`getClientRects()`，折成两行就有两个）中心点命中它自己或它的后代就算；被固定页头遮住时依次换 `block` 的 center、start、end 三个滚动位置再试（集成第 3 轮）。测试同时证明：风险句加上构建 CSS 里的 `hidden` 类、条款链接加 `inert`、整页盖一层元素，静态检查都看不出，浏览器检查报出来；平滑滚动、折行的链接、固定页头、`display: contents` 的风险段都不误报。
- 每种语言 common 词典的 `risk.sentence`、`restricted.notice`、`restricted.footer` 单独做文字检查（链接文字 `restricted.termsLink` 是名称，日语可以全是汉字，不查）：用本语言的文字，不能还是英文原句，并过残留英文的门槛（第 2 轮返工：西语、法语、德语和英语同是拉丁字母，光看文字分不出来，「Perpetual contracts can result in a total loss of margin.」换进法语词典要失败；第三轮加了本语言虚词那一条，一个英语虚词都没有的「Perpetual trading involves significant financial risks.」也失败，Hyperliquid、HIP-3 和全大写的 BTC 这类名字不计入；集成第 3 轮起，西语、法语、德语的这几句只拦「看起来是英文」的：一个英语里不写的本语言虚词都没有、也没有本语言特有的字母（`writing.mjs` 的 `NATIVE_LETTERS`：带重音的字母、`ß`、`ñ`、`ç` 等），或英语虚词多于本语言虚词，才报（`englishLookingProblem()`，替换第 2 轮「至少两个虚词」的门槛）。「Riesgo de pérdida total.」「Risque de perte totale.」「Hebelwirkung kann Verluste verstärken.」和法语、德语的自然受限说明变体都通过，「Trading on margin magnifies losses.」「Margin trading magnifies losses.」「Perpetual trading involves financial risks.」照样失败）。页脚里的受限说明同样过这两项（`tests/locale-page-checks.test.mjs`，扫 `src/i18n/ui/common/` 下的每份词典；B 第二步分支的九份词典本机试过都通过）。
- 普通构建的 `dist/` 里没有任何名字或内容带 `fixture` 的文件，也没有阿拉伯语混排页独有的标记（`data-bidi-fixture`、`data-ltr-case`、它的标题），也没有同时带着它全部五个混排值（`xyz:TSM`、`-0.0125%`、公式、日期、金额）的页面：混排页换了路径、改了标题、去掉这两个属性也找得到；单独一个值（市场页上的 `-0.0125%`）不算。第 2 轮返工把混排页的属性从通用的 `data-fixture-page` 改成它自己的 `data-bidi-fixture`：前者是工作包 B 夹具模板（`src/lib/publication/fixture-page.astro`）用的。测试同时核对这些标记都在 `ar-mixed.astro` 里、`src/` 下没有。

## 阿拉伯语混排测试页

`tests/fixtures/bidi/ar-mixed.astro`，只由 `tests/fixtures/bidi/build.mjs` 在 `WEBSITE_FIXTURES=1` 下注入一次性的构建（`/ar/fixtures/bidi/`），不在 `src/pages/` 里，普通构建和 `WEBSITE_FIXTURES=1 pnpm build` 都不生成它。`tests/built/bidi-ar.test.mjs` 用 Chromium 量每个字符画在哪里（断言在 `tests/built/bidi-rules.mjs`，`tests/bidi-rules.test.mjs` 不开浏览器、用手造的测量值证明每条断言会失败；表头少于三列、列表或数值一个也没量到都算失败，不再跳过；表头只量 `table > thead > tr > th`，去掉 `<thead>`、只留 `<tr><th>` 的同一页要失败，测试从内存里提供这样一页）：用 `@/components/Ltr.astro` 的一半全部通过；同样的内容不用它的对照一半至少有一条失败（2026-11-29 实测失败 7 条：日期、资金费率、金额、公式被拆开或倒序）。

## 没法自动检查、只能靠人的

- 译文是否地道、风险句和规则句的意思有没有变（流水线的回译比对和一次性的母语验收）。
- R1 是否写出了每个部署方的全名、R4 的休市定价说明是否在同一区块、R7 长版措辞是否照条款、R9 是否按登录方式写明签名方：这些是正向要求，检查器只查禁用写法。
- R13（待真实验收的功能）和 R14（按当天的 `build-meta.json` 核对功能主张）：检查器只要求出现功能词时引用已登记的主张。
- 禁用写法清单本身漏掉的说法。
- 稿件里不许有原生 HTML（集成第 1 轮定）；代码块和行内代码从集成第 3 轮起照正文检查（数字、禁用写法、合约代码），不再是藏内容的写法。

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
- 功能词：讲订单类型、存取款、金库的科普文章，在功能主张登记表（工作包 E）填上之前都过不了 R14；只讲协议层面质押和提取的句子按上面的例外放行。
- 问答的问题和回答里不能有任何数字，包括 `24/7`；问题来自词库，带数字的问法（「is it open 24/7」）要改写或不收。
- 正文里任何数字都报（集成第 1 轮起）：时长、张数、日期、年份、版本号、步骤编号、阅读时长、「3分の1」都算，讲资金费间隔、交易时段、到期日的文章要用取数标记或登记成假设算例，其余的数字改用文字或删掉。
- 译文的数字照英文稿的写法分组（英文稿写 `1,000`，译文不能写 `1000`），法律页链接照英文路径写（`/risk/`，不是 `/ja/risk/`）。

## 已知局限

集成第 3 轮（2026-11-30）协调会话定为这一轮不修的写法。它们都要刻意构造，或者只出现在我们自己写的模板里；稿件由流水线里写稿以外的模型对照来源存档核验（GEO 仓库 `docs/dev/pipeline.md` 第 4 步，Gemini），检查器判为高风险的稿再由 Codex 独立核验（第 6b 步），译文有逐条回查（第 7b 步）；模板改动走代码评审。这几道是兜底，它们核对的是稿件正文和来源，不看构建后的页面。表里的「两模型核验」指这几步。

| 写法 | 为什么这一轮不修 | 靠什么兜底 |
|---|---|---|
| 用 `position: fixed` 移出屏幕（`left: -10000px`）、`clip-path`、文字和背景同色这一类样式手法藏风险句或受限说明（F 阻断 3 的另一半） | 浏览器检查按 `innerText` 和 `checkVisibility()` 判，这类写法在布局上仍「可见」；要判「在不在视口里、看不看得清」得另做一套几何和颜色判定，不是小修 | 稿件不能带样式（不许原生 HTML，CSP 不许行内样式），只有我们自己的模板和样式表能这样写：模板评审。产物测试的浏览器检查只抓得到 `display: none`、`visibility`、透明度和被藏掉的部分文字 |
| 半角片假名的浊音组合（`ﾚﾊﾞﾚｯｼﾞ` 逐字符 NFKC 后 `ﾊ` 和 `ﾞ` 不合成 `バ`），全角合约代码（`ｘｙｚ：Ｑ` 不认作 `xyz:Q`）（F 重要 3） | 禁用写法是逐字符 NFKC，改成整段 NFKC 要重做下标映射，影响所有规则的行号；合约代码直接在原文上匹配，不做 NFKC，全角写法不算代码，也就不按快照核对 | 两模型核验；半角片假名和全角合约代码在正常稿件里不会出现 |
| 模板 id 扫描器（`src/lib/learn/template-ids.ts`）不认属性展开里的大写 `ID`（`{...{ ID: "x" }}`），也不按 Astro 的输出解码表达式里的字符引用（`id={"tra&#100;e"}` 登记成 `trade`，实际输出字面量）（C 重要 2） | 只出现在我们自己写的 `.astro` 模板里，稿件写不出来 | 模板评审 |
| `&#123;&#1234;` 被取数检查误认作花括号（`&#1234;` 的前三位读成 `{`），报伪造的 `{{4;` 标记（C 次要 1） | 是误拦，不是漏放；正常稿件不会这样写 | 作者改写；报错信息指明位置 |
| 末尾带嵌套花括号的锚点 `### Scope {#bad{nest}` 放行并显示后缀；引用块里的标题 `> ### Detail {#detail}` 放行（C 次要 2） | 前者的后缀照查数字和禁用写法（读者看得见），后者只违反格式文档的写法约定 | 两模型核验；格式文档写明标题不放进引用块 |
| 混用单独的 CR 换行时，原生 HTML 的报错行号偏移（只数 `\n`）（C 次要 3） | 只影响报告的行号，不影响判定 | 报错信息带原文片段 |
| 用文字拼写的数字（`eight hours`、`八小时`、`zwei Stunden`、罗马数字、汉字数字） | 检查器只认 `\p{Nd}` 数字 | 两模型核验 |
| 没有定义的引用式链接（`[Reference][missing]`、`[Risk][]`）渲染成文字、按文字通过 | 渲染后的 DOM 分不出它和转义的方括号 | 带 `--against` 且英文稿对应处是真链接时，译文的链接算丢了；英文和译文都没定义时照样通过。两模型核验 |
| `markdown-options.mjs` 的 `esmEntry()` 固定按 `import`、`node`、`default` 的顺序挑导出条件，不按包里写的顺序 | 当前的 Astro 和 Sätteri 组合解析正确；只有包改了导出写法才会挑错 | 依赖升级要过评审；`tests/check-content-render.test.mjs` 钉住检查器渲染的 HTML 和构建一致 |
| 条款链接写成 `/terms/#%ZZ` 时，浏览器检查的 `decodeURIComponent()` 抛 `URIError`，中断这次检查 | 抛异常也是测试失败，不会放行；只是没有带页面上下文的诊断 | 静态检查对同一页报 R7 的错锚点 |
| 市场页 R5（`market-pages.mjs`）的费用系数豁免先于数字归一：费表格 `<td data-fee-factor><bdi>×٠.١</bdi></td>`、部署方对比表的 `×２` 报 `×0.1`、`×2`（D 次要 1；同样的格写 ASCII 数字放行） | 豁免按格里的原文匹配，归一在豁免之后做；现有模板在所有语言都输出 ASCII 数字，只有改模板才会碰到，而且是误拦（构建测试失败），不会放过违规 | `market-pages-build.test.mjs` 在各语言的夹具页上跑 R5；模板评审 |
| 市场页 R5 漏掉 `Leverage: .5×.`（小数点前没有数字；`0.5×` 报）和 `data-fee-factor` 标记里的倍数（概览里 `Leverage <span data-fee-factor><bdi>×25</bdi></span>.` 不报，不带标记的 `×25` 报）（D 次要 2） | 倍数模式要求小数点前有数字；`data-fee-factor` 是豁免标记，只由我们自己的费表模板写，这两种写法只能出现在我们自己的模板里 | 模板评审（核对 `data-fee-factor` 只出现在市场费表和部署方对比表的系数格里，`MarketDeployerComparison.astro` 也写它）；两模型核验 |
| R10 漏掉模板里本地化的写死日期：`<p>{"２０２８-１０-０２"}</p>`、`<p>{"2028年10月02日"}</p>` 不报（ASCII 的 `{"2028-10-02"}` 报）（D 次要 3；检查在 `tests/market-template-source.test.mjs`） | 字符串数字检查用 `\d`，只认 ASCII 数字，汉字紧挨数字时又按类名处理；日期本应一律经 `formatDay()` 从配置读 | 模板评审 |
| 风险句的承载元素和它所在的组都是 `display: contents` 时，浏览器检查读最近有盒子的祖先的 `innerText`；组外另放一份整句，组内用 `span.hidden` 藏掉中段，检查照样通过（集成第 3 轮 Codex 核对，F 次要） | `display: contents` 没有自己的盒子，要逐个子节点拼读者看到的文字，是另一套读法；只有我们自己的模板会这样写 | 模板评审；现有模板没有 `display: contents` 的风险句 |
| 市场页 R4、R1、R2 的静态检查不读样式表：费用区只在 `<p class="hidden">` 里写休市说明、旁边可见地写「Trade 24/7」，R4 不报（`hidden` 属性、`aria-hidden`、`sr-only` 已经不算披露）（集成第 3 轮 Codex 核对，D 次要） | 静态检查读 HTML，不加载站点的 CSS；要按样式判可见得在浏览器里跑市场页的规则 | 模板评审；只有我们自己的市场模板能这样写 |
| `NIFTY 50 XYZ`、`NIFTY 50 Xyz` 的数字按登记市场名豁免，但冻结的英文规则 `\b50\s*[×x]` 报 `withdrawn` | 两条规则冲突，放宽哪一条要负责人定 | 待负责人决定 |

