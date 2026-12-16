<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-learn-glossary",
  "date": "2026-11-29",
  "title": "官网工作包 C：文章和术语的集合、模板、目录页与取数标记",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "在接缝提交 53a62b6b 上做工作包 C：learn、glossary、facts、market-qa 四个集合和 glossary-pointers，显式锚点与取数标记的处理函数，文章和术语的提供者（资格、valuesHash、跨文件检查、14 天变旧告警），文章、术语和两个目录页的模板与路由，Article/BreadcrumbList/DefinedTerm/CollectionPage 结构化数据，取数标记登记模块和 checkedValues 指纹命令，learn 词典（九种译文是临时的），稿件格式说明。夹具只在 WEBSITE_FIXTURES=1 时读入。官网源码测试 193 项、构建、构建后测试 116 项、test:brand 全部通过；普通构建的 dist/ 与基线相比只差两组同哈希 SVG 的文件名。没有推送、没有开 PR、没有做交叉评审。同日按 Codex 只读评审（范围 53a62b6b..0c25e98e）做第 1 轮返工，提交 7839aba0：渲染后正文的二次检查（引用和列表里的标题、重复 id、只有注释的小节、源文件看不到的取数标记），字符引用或转义写出的标记让构建失败，市场页问答在单文件校验里查取数标记，变旧译文缺指向的小节时不链，跨行内格式的首次提及，14 天按时刻比，指纹命令拒绝空编号，模板给页头传 pageType，产物测试只查 C 自己的页面；合并时要改的地方记在正文。同日按 Codex 第二次只读评审（范围 53a62b6b..6e22d0c4，7 条）做第 2 轮返工，也是最后一轮，提交 cc0ccc93：模板写的全部 id 从路由文件顺着引入读出、按解码后的值查重，产物测试解析每个 C 页面的 DOM 查重；结构和取数检查先去掉注释，注释里的取数标记让构建失败，网址编码不算标记；小节有内容只算看得见的文字；每个文章和术语页正好一个进终端区块；术语提及按解码后的可读文字找；列表和引用里的 H2 一律失败。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["02d0de65", "7839aba0", "cc0ccc93", "83227483", "e9c7bf2f"],
  "sources": [
    { "path": "apps/website/docs/content-format.md" },
    { "path": "apps/website/docs/publication-interface.md" },
    { "path": "apps/website/src/content.config.ts" },
    { "path": "apps/website/src/lib/learn/pages.ts" },
    { "path": "apps/website/src/lib/learn/markdown.ts" },
    { "path": "apps/website/src/lib/learn/template-ids.ts" },
    { "path": "apps/website/src/lib/learn/terms.ts" },
    { "path": "apps/website/src/lib/learn/html.ts" },
    { "path": "apps/website/src/lib/learn/route-pages.ts" },
    { "path": "apps/website/tests/learn-review-round3.test.mjs" },
    { "path": "apps/website/src/lib/values/registry.ts" },
    { "path": "apps/website/src/lib/values/fingerprint.ts" },
    { "path": "apps/website/tests/built/learn-fixture-build.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网工作包 C：文章和术语（2026-11-29）

## 背景与范围

同步记录，2026-11-29，未取得任务标识。第二波并行开发的工作包 C，由工作流脚本派给的子代理执行。工作树 `.claude/worktrees/site-c-learn`，分支 `feat/site-c-learn-glossary`，基线是协调会话的接缝提交 `53a62b6b`（在 B 骨架 `f06c000e` 之上）。依据研究仓库的开发文档：开发约定、共用契约第 2 到 8、10、15 节、工作包 C 文档、流水线第 3、6 节。只改契约第 15 节归给 C 的文件；B 的公共接口、布局、`seo.ts`、`terminal-links.ts`、`astro.config.mjs` 都没动。

## 结论与依据

- **集合**（`src/content.config.ts`、`src/lib/learn/schema.ts`）：`learn`、`glossary`、`facts`（`facts/learn/`、`facts/glossary/` 分目录，`key` 是完整页面编号）、`market-qa`（只定义，D 使用），另加 `glossary-pointers`（术语目录的指向配置，一个词一个文件）。字段严格，不认识的字段报错；`claims` 查功能主张登记表，`dependsOn` 查取数登记模块。加载器（`src/lib/learn/loader.ts`）是按目录跑的 glob 加载器：普通构建只读 `src/content/<集合>/`，`WEBSITE_FIXTURES=1` 时再读 `tests/fixtures/content/<集合>/`（`WEBSITE_FIXTURE_CONTENT` 可换目录，构建测试用它弄坏夹具）；不在当前目录集合里的旧条目从内容缓存里删掉。
- **正文**（`src/lib/learn/markdown.ts`）：没有用 Astro 的 Markdown 插件（Astro 7.4.2 的 satteri 处理器要从未声明的依赖导入）。源文件检查 H1、H2 锚点、保留锚点、`faq` 位置、首段、取数标记写法；渲染后的 HTML 再把 `{#id}` 移进标题的 `id`、换出取数值（数字包 `<bdi dir="ltr">`）、拆出首段。取数值在渲染之后换，内容缓存里的旧渲染结果不会把旧数值带上页面。
- **取数**（`src/lib/values/`）：登记 12 个编号（品牌名、法律实体、费率、builder fee、growth mode 系数、部署方个数、合约个数、24 小时成交额、快照时刻），各有含义、来源、是否易变。指纹按契约 4.4 的规范字节实现，固定向量和 `shasum -a 256` 独立算的一致；`node apps/website/scripts/values-fingerprint.mjs --ids … [--snapshot …]`。
- **提供者**（`providers/learn.ts`、夹具的 `providers/learn-fixtures.ts`，逻辑在 `src/lib/learn/pages.ts`，可在 node 里测）：资格按 `critical-fact-expired`、`value-changed`、`stale-critical`；跨文件检查（英文源、当前译文的锚点和标记、`answers`、有效期表的版本与锚点、指向）不过就构建失败，一次列出全部问题。14 天变旧告警在 `onResolved` 里发。
- **模板**：组件放在 `src/components/Learn*.astro`（平铺）：`tests/markets-structure.test.mjs` 和 `tests/motion-contract.test.mjs` 按平铺目录读 `src/components/`，子目录会让它们 EISDIR；动效契约也不许 `transition-colors`。路由在 `src/pages/[...locale]/learn/`、`glossary/`。H1 之后的日期行是 `<div>`，第一段 `<p>` 是首段。进终端链接用 `terminalUrl("/", slot, { locale, pageType })`。
- **夹具编辑政策**：夹具打开时，结构化数据的发布者链接指向夹具里的 `fixture-c-editorial-policy`，避免将来真实的 `editorial-policy` 和夹具台账冲突。
- **词典**：`src/i18n/ui/learn/` 十份；九种译文是本任务写的临时译文，没有走翻译和核对，之后由 Codex 从英文重译覆盖。`common` 只有英文时，日期标签和风险句暂用英文（接口缺口，见下）。

## 验证与限制

本机读数，Node 24.15.0，提交 `02d0de65` 的工作区：

- `pnpm --filter @sairn/website test`：193 项，通过 193，失败 0，跳过 0（基线 162 项）。中途失败过：构建测试原先放在 `tests/` 并行跑，与 B 的出计划测试争用 `.astro/`（`UnknownFilesystemError`、`.prerender` 改名 ENOENT），改为放进 `tests/built/`、输出目录放在 `node_modules/.learn-build-*`、一次跑一个；组件子目录让两个既有测试 EISDIR，改为平铺。
- `pnpm --filter @sairn/website build`：退出码 0。`dist/` 与基线逐文件比较：只有 `xyz--BRENTOIL`/`xyz--CL`、`xyz--SKHX`/`xyz--SKHY` 两组内容相同的 SVG 取了另一个文件名（首页引用跟着变），按文件名归一后首页相同；第一次重建时逐文件完全相同。Tailwind 一度因新类名 `mt-14`、`gap-x-2` 改了共用 CSS，已换成已有的类。
- `pnpm --filter @sairn/website test:dist`：116 项，通过 116，失败 0，跳过 0（含夹具真实构建 18 项、无夹具检查 3 项）。
- `pnpm test:brand`：brand:check、og:check 通过；终端 vitest 8 个文件 64 项通过；官网测试 193 项通过；跨应用品牌测试 7 项通过。
- 变异：用 `WEBSITE_FIXTURES=1` 构建进 `dist/` 后，`learn-no-fixtures` 3 项全部失败；重新普通构建后通过。
- `tsc --noEmit -p apps/website`：新文件没有类型错误（只有两条既有的终端路径别名错误）；`.astro` 文件没有类型检查。Biome 的配置忽略 `apps/website`。
- `pnpm memory:test`：12 项通过。`pnpm memory:check`：退出码 1，ENOENT `apps/terminal/public/charting_library/charting_library.js`（新工作树没有取图表库，已知问题，没有为它改无关文件，所以本记录的格式没有经它核对）。

没有做的：交叉评审（Codex 只读评审）没有跑；没有推送、没有开 PR；`<html lang>`、互指标注、页头页脚本地化和终端链接 `lang` 参数的产物断言留到和 B 第二步合并之后；「同一份夹具走检查器」等 F 交付。

## 第 1 轮返工（2026-11-29）

Codex 对固定范围 `53a62b6b..0c25e98e` 做了只读的对抗评审（11 条：阻断 3、重要 5、次要 3），协调会话定了第 2、3、7、10 条的处理方式。修正在提交 `7839aba0`。逐条：

| 条 | 结论 | 处理 | 修正前会失败的测试，或文档里的对应规则 |
|---|---|---|---|
| 1 正文的第二个 H1、引用里无锚点的 H2、重复 id | 成立。在 `0c25e98e` 上照评审改夹具复现：构建成功，页面两个 H1，`unanchored-h2` 自动锚点，H2、H3 都是 `id="funding"` | `markdown.ts` 新增 `checkRenderedHtml()`，在 Astro 渲染出的 HTML 上再查：任何 H1、不带 `{#…}` 的 H2、和逐行分析不一致的 H2 锚点序列、应用显式锚点后重复的 `id`（模板的 `key-points`、`related`、`trade` 一并算）；`pages.ts` 的 `readDocument()` 调它，问题带文件路径；`collections.ts` 要求构建里每个条目都有渲染结果 | `learn-fixture-build` 的 `rendered-structure`（评审的三处改动，三条报错都要出现）；`learn-markdown` 的「the rendered body: a second H1…」；`learn-pages` 的「rendered bodies…」 |
| 2 HTML 实体写的标记显示了费率、不计指纹 | 成立。复现：`&#123;&#123;value:fee.taker.base&#125;&#125;` 显示 0.045%；反斜杠转义 `\{\{value:fee.maker.base\}\}` 同样显示 0.015% | 按协调会话的决定选「构建失败」：识别仍只有 `TOKEN` 一份（`tokensIn()`、`replaceTokens()`）；`encodedTokens()` 把花括号的字符引用（十进制、十六进制、`&lbrace;` 等，数字形式不带分号也算）和 Markdown 反斜杠转义还原后再找，多出来的标记就是问题，正文、front matter、问答都查；渲染后 HTML 里的标记还必须和源文件逐个对应。`content-format.md` 第 6.4 节写明 | `encoded-token`（评审原样）；`learn-pages` 的「an encoded token is neither shown unseen by valuesHash nor hidden from the translation comparison」（含当前译文绕过标记比对的那一半） |
| 3 合入 B 后两项产物测试把 B 的页面算进来 | 成立（测试部分）。路由不重复生成网址，评审自己也这样说 | 照协调会话：(a) 产物测试只查 C 的页面，选**前缀**：slug 以 `fixture-c-` 开头的文章和术语，加 C 的提供者声明的两个目录页（它们的子页只取 C 的编号）；测试文件开头和 `content-format.md` 第 9 节写明，全站集合留给 B。(b) 路由按 `page.provider` 过滤留到合并，见下面「合并时要改的地方」 | 叠加 B 第二步 `004db42c` 的临时副本里 `test:dist` 126 项全过（评审时 119 过 2 败） |
| 4 只有注释和小标题的答案照样登记 | 成立。复现：构建成功 | 逐行分析不把 HTML 注释（单行、多行）算作内容；渲染后的检查另算一遍「有内容的小节」，`answers` 要两边都算有内容 | `answer-comment-only`（评审原样）；`learn-markdown` 两条 |
| 5 旧译文生成时术语指向落到不存在的小节 | 成立（`pages.ts` 只对英文稿查锚点，`view.ts` 只看目标页是否生成） | `view.ts` 新增 `pointerReachable()`：目标在这种语言可生成**并且**这种语言的文件有这个锚点，正文链接和术语目录都用它；`content-format.md` 第 6.6 节加了这个例子 | 构建成功的夹具副本 `stale-pointer`（评审的事件序列）和测试「a stale translation without the pointer's section…」 |
| 6 指纹命令吞掉空编号 | 成立 | 列表里有空项（`a,,b`、末尾逗号）时退出码 1、标准输出为空 | `values-fingerprint` 测试加了两组参数 |
| 7 页头链接用首页活动代号 | 成立 | 照协调会话：文章和术语模板传 `pageType={kind}`，目录模板传 `learn` 或 `glossary`。本分支的 Nav 不认这个属性，没有影响 | 新文件 `tests/learn-templates.test.mjs` 读模板源码；产物效果合并后测。临时副本里已看到 `ja_learn`、`ja_glossary`、`en_learn` |
| 8 非英语风险句的变异不被发现 | 成立 | 每个内容页的进终端区块必须含这种语言的 `common` 风险句（没有这种语言的文件时照 `ui.ts` 回退英文） | 照评审的变异改 `view.ts` 后，「every article and term page…」在 `de/learn/fixture-c-guide/` 失败 |
| 9 满 15 天才报警 | 成立（先取整再比） | 按毫秒比是否超过 14 天，消息里的天数仍向下取整；`content-format.md` 第 4.3 节写了例子 | `learn-pages` 的变旧测试加了 `2026-11-24T06:00:01Z` 必须报警 |
| 10 问答的跨文件和回答内容规则 | 成立。C 的部分已改 | 照协调会话：问答 `q`、`a` 里没登记、写法不对、编码写出的标记在单文件校验（`marketQaSchema`）里就让构建失败；跨文件锚点比对归 D 的提供者，写死数字归 F 的检查器，`content-format.md` 第 5.3 节列了分工和评审的例子 | `qa-unknown-token`（评审原样：锚点改 `qa-other`、回答 `{{value:fee.no-such}} 5%.`）；`learn-pages` 的问答测试 |
| 11 跨行内格式时链到第二次提及 | 成立 | `terms.ts` 改为在读者看到的文字上找（跨 `em`、`strong`、`bdi` 等行内标签，别的标签和跳过的元素当分隔）；第一次提及能整个包住（必要时把紧邻的开、闭标签一起包进去）就链，包不住就这一页不链，不再链到后面 | `learn-markdown` 的「term links: a first mention across inline formatting…」，在旧 `terms.ts` 上失败 |

「修正前会失败」的核对方法：把这次改过的九个源文件临时换回 `0c25e98e` 的版本，保留新测试跑一遍：源码测试 8 项失败、夹具构建测试 5 项失败（上表各条都在其中）；换回后全部通过。第 8 条另用评审的变异核对。

比评审多做的、偏保守的地方：模板的三个保留锚点不管区块是否渲染都算已占用；front matter 里用字符引用写的标记也让构建失败（页面上显示为字面文字，不会显示数值，但写法同样不合规）；问答里反斜杠转义的花括号也拒绝，因为 D 怎样渲染回答还没定。

### 本轮验证

本机，Node 24.15.0，工作区即提交 `7839aba0`：

- `pnpm --filter @sairn/website test`：204 项，通过 204，失败 0，跳过 0（上一轮 193）。
- `pnpm --filter @sairn/website build`：退出码 0。新旧源文件（`0c25e98e` 和本轮）的普通构建各做一份比较：文件集合相同（70 个）；HTML、CSS、JS 按那两组同哈希 SVG 的文件名归一后逐字节相同，其余文件逐字节相同。
- `pnpm --filter @sairn/website test:dist`：121 项，通过 121，失败 0，跳过 0（夹具构建测试 23 项，多了 4 份弄坏的副本和 1 份应当构建成功的副本）。
- `pnpm test:brand`：brand:check、og:check 通过；终端 vitest 8 个文件 64 项通过；官网测试 204 项通过；跨应用品牌测试 7 项通过。
- `tsc --noEmit -p apps/website`：只有两条既有的终端路径别名错误。
- `pnpm memory:test`：12 项通过。`pnpm memory:check` 仍是上一轮那个 ENOENT（工作树没有终端的图表库），本记录的元数据只用 `JSON.parse` 和四个必需标题核对过。
- 叠加 B 第二步：把本分支克隆到临时目录，`git merge --no-commit 004db42c`（无冲突），复用本工作树的依赖。`test:dist` 126 项全过；源码测试 238 项里 9 项失败，其中 `fees.test.mjs` 是因为临时副本没有终端的依赖，另 8 项都在 B 的 `tests/i18n-site-build.test.mjs`，见下一节。临时副本不属于仓库，用完删除。

### 合并时要改的地方

- **路由按提供者过滤**：`apps/website/src/lib/learn/routes.ts` 第 29 行（`contentPaths` 的 `.filter`）加 `C_PROVIDERS.has(page.provider)`，第 40 行（`catalogPaths` 的 `.filter`）同样加。C 的提供者编号是 `learn`（`src/lib/publication/providers/learn.ts`：真实稿件和两个目录页的声明）和 `learn-fixtures`（`providers/learn-fixtures.ts`，`fixture: true`）。`C_PROVIDERS` 建议就放在 `routes.ts`。现在不改，因为本分支的 `ResolvedPage` 还没有 B 第二步加的 `provider` 字段。
- **页头的活动代号**：两个模板已传 `pageType`。合并后在 `learn-fixture-build.test.mjs` 加产物断言：页头的终端链接是 `<语言>_learn`（文章、学习目录）或 `<语言>_glossary`（术语、术语目录）。
- **B 的全站测试和 C 的夹具**：`WEBSITE_FIXTURES=1` 同时打开 B 和 C 的夹具，B 的 `tests/i18n-site-build.test.mjs` 是按只有 B 夹具的全站写的（页面清单、德语和韩语没有页面、站点地图文件列表、语言切换和 404 的链接、`published.json`、终端链接），合并后失败 8 项。这不是本轮引入的，C 的夹具从第一次提交就有。合并时二选一：B 的这个测试给它的构建设 `WEBSITE_FIXTURE_CONTENT=<空目录>`，只读 B 的夹具；或者它的期望把 C 的夹具页面算进去。文件归 B。
- 上一轮记下的仍然有效：`ui.ts` 的 `commonText` 接 B 的 `common` 词典后去掉英文回退；D 接 `market-qa` 时实现第 5.3 节归 D 的检查。

## 第 2 轮返工（2026-11-29）

Codex 对固定范围 `53a62b6b..6e22d0c4`（以 `0c25e98e` 为对照）做了第二次只读评审：上一轮的 11 条里 2、3、5、6、7、9、10 已关，1、4、8、11 部分关，新列重要 5 条、次要 2 条。协调会话定了每条的处理方式，并定这是最后一轮返工。修正在提交 `cc0ccc93`。逐条：

| 条 | 结论 | 处理 | 修正前会失败的测试 |
|---|---|---|---|
| 1 真实的重复 id 仍可发布（`## Main example {#main}` 撞 `<main id="main">`；`<div id="tra&#100;e">` 撞 `#trade`） | 成立。旧检查只预置 `key-points`、`related`、`trade` 三个，并比较属性的原始拼写 | 照协调会话：新文件 `src/lib/learn/template-ids.ts` 从文章、术语两个路由文件起，顺着 `import … .astro` 读出模板（`LearnContentPage`、`Base`、`Nav`、`Footer`、`LearnTradeBlock` 等 14 个文件）里全部 `id="…"`，现在是 `main`、`key-points`、`related`、`trade`；模板里写成表达式的 `id={…}` 读不出值，算问题让构建失败。构建经 Vite 的 `import.meta.glob(…, { query: "?raw" })` 拿源码（`collections.ts`），node 测试从磁盘读（`tests/learn-template-sources.mjs`）。`checkRenderedHtml()` 改为只读标签里的属性（不读文字和注释），按浏览器解码后的值比较。产物测试新加「every C page: no id occurs twice in the final DOM」：用 jsdom 解析每个 C 页面（文章、术语、两个目录页），按解码后的 `id` 查重。`TEMPLATE_ANCHORS` 保留给源文件检查的报错，测试要求它正好等于模板里 H2 的 `id` | 夹具构建 `round2-term-structure`（评审的两处改动，都要报 `used twice`）；`learn-markdown` 的「round 2 #1」；`learn-pages` 的「rendered bodies, round 2」（`m&#97;in`）。产物层的 DOM 查重在现有夹具上修正前后都通过，它是最后一道检查，测试里另用一段自带重复 id 的 HTML 证明它能查出 |
| 2 渲染后检查拦下合法稿件（注释里的 `<h1>`、注释里的 `id="trade"`、链接里的 `%7B%7B`） | 成立，三处都复现 | 结构和取数检查先去掉 HTML 注释；`id` 只从标签属性读；去掉 `%7B%7B` 的检查（`checkRenderedHtml()` 和 `transformHtml()` 两处），只解 HTML 字符引用和 Markdown 反斜杠转义。写在链接地址里的源文件标记渲染后成了网址编码，源文件和渲染结果的标记对不上，照样失败（原测试保留这一半） | 构建成功的夹具副本 `round2-readable`（三处原样放进 `fixture-c-guide/en.md`）；`learn-markdown` 的「round 2 #2」；`transformHtml` 测试改为网址编码原样保留 |
| 3 软连字符冒充已回答 | 成立 | 「有内容」改用 `visibleText()`：去掉注释和标签、解开字符引用（数字形式和全部表示空格、不可见字符的名称）、再去掉空白（含不换行空格）、`Default_Ignorable_Code_Point`、`Cf`、控制字符之后不为空才算 | 夹具构建 `round2-unseen-answer`（评审原样：`#funding` 的答案换成 `&shy;`）；`learn-markdown` 的「round 2 #3」（九种写法）；`learn-pages` 的「rendered bodies, round 2」 |
| 4 缺少整个进终端区块时风险句测试会通过 | 部分成立。风险句那段断言确实只遍历找到的 `data-cta-group`，一个都没有就跳过。但评审的那次变异（日文页跳过 `<LearnTradeBlock>`）在旧测试集里并不会全过：「explicit anchors」测试断言日文 `fixture-c-guide` 的 H2 序列以 `trade` 结尾，在 `6e22d0c4` 的测试上照样失败（本轮实测）。只去掉不在那张锚点表里的页面（如日文术语页）的区块时，旧测试集才会全过 | 照协调会话：每个文章和术语页面必须正好一个 `data-cta-group`，它是 `section`、里面有 `h2#trade`，然后才查链接和风险句 | 照评审的变异改 `LearnContentPage.astro`：新测试在 `ja/glossary/fixture-c-term/` 报「one trade block」失败 |
| 5 自动链接跳过读者看到的第一次提及（`funding&nbsp;*rate*`、`funding<!-- note --> *rate*`） | 成立 | `terms.ts` 先把注释单独切出（当作不存在，不再当分隔），每段文字解码成读者看到的字（字符引用解开，软连字符、零宽字符去掉）并记下每个字在原始 HTML 里的位置；术语名里的空格匹配任意空白（含不换行空格、换行）；链接包在原始 HTML 上。第一次可读的提及包不住时这个词整页不链，不挪到后面（原规则不变） | `learn-markdown` 的「round 2 #5」；夹具副本 `round2-readable` 的产物断言（第一次提及 `funding&nbsp;<em>rate</em>` 被链、只链一次） |
| 6 列表内的 H2 仍可通过 | 成立。两格缩进的 `## Nested {#nested}` 逐行读也算 H2，所以两边锚点序列一致 | 渲染后的检查跟踪 `ul`、`ol`、`li`、`menu`、`blockquote` 的开闭，H2 落在其中任何一个里就失败，带不带锚点都一样 | `round2-term-structure` 里的 `an H2 inside a list`；`learn-markdown` 的「round 2 #6」（列表和引用） |
| 7 注释里的取数标记进入页面指纹 | 成立 | 照协调会话选更保守的：注释里有 `{{`（含字符引用和反斜杠写的）就构建失败，不展开、不计入指纹；这时不再重复报「标记和源文件不一致」。`content-format.md` 第 6.1 节写明 | `round2-term-structure` 里的 `a value token in an HTML comment`；`learn-markdown` 的「round 2 #7」 |

`content-format.md` 第 6.1、6.4、6.5、8、9 节同步改了：模板 `id` 的来源和解码比较、列表和引用里的 H2、注释的处理和注释里的标记、「有内容」的定义、网址编码不算标记、按可读文字找术语、产物测试新加的两项。

「修正前会失败」的核对：把 `markdown.ts`、`pages.ts`、`terms.ts`、`collections.ts` 换回 `6e22d0c4` 的版本（为了让新模块能导入，给旧 `markdown.ts` 补了一个原样返回的 `decodeHtml`，不影响旧检查），保留新测试：源码测试里 9 项失败（上表各条的新测试，加上 `template-ids` 自己的测试，和改为网址编码原样保留的 `transformHtml` 测试）；夹具构建测试 3 项失败（`round2-term-structure`、`round2-unseen-answer`、`round2-readable`）。第 4 条另用评审的变异核对，结果见上表。

### 本轮验证

本机，Node 24.15.0，工作区即提交 `cc0ccc93`：

- `pnpm --filter @sairn/website test`：213 项，通过 213，失败 0，跳过 0（上一轮 204）。
- `pnpm --filter @sairn/website build`：退出码 0。另在临时目录用 `git archive 53a62b6b` 的源码、复用本工作树的依赖、单独的输出和缓存目录构建一份做比较：文件 70 个；69 个逐字节相同，剩下的首页把 `xyz--SKHY`/`xyz--SKHX` 这组同哈希 SVG 的文件名归一后相同。中途发现新写的英文注释和测试名里的 `invisible` 一词让 Tailwind 生成了 `.invisible` 规则、改了共用 CSS（Tailwind 自动扫描整个官网目录，含 `tests/`），已全部改成别的词，复建后 CSS 相同。
- `pnpm --filter @sairn/website test:dist`：125 项，通过 125，失败 0，跳过 0（上一轮 121；新加 DOM 查重、两份弄坏的副本和一份应当构建成功的副本）。
- `pnpm test:brand`：brand:check、og:check 通过；终端 vitest 8 个文件 64 项通过；官网测试 213 项通过；跨应用品牌测试 7 项通过。
- `tsc --noEmit -p apps/website`：只有两条既有的终端路径别名错误（中途 `template-ids.ts` 有一条类型错误，已改）。
- `pnpm memory:test`：12 项通过。`pnpm memory:check` 仍是那个 ENOENT（工作树没有终端的图表库），本记录的元数据用 `JSON.parse` 核对过。
- 叠加 B 第二步最新头 `14e39171`：本分支克隆到临时目录，`git merge --no-commit 14e39171` 无冲突，依赖逐项链接到本工作树（不共用 `.astro` 缓存），先普通构建再跑：`test:dist` 131 项全过（含 C 的夹具构建测试和本轮新加的各项）；源码测试 262 项里 1 项失败，是 `fees.test.mjs`，因为临时副本没有终端的依赖（`big.js`），与 C 无关。上一轮记下的 B 的 `tests/i18n-site-build.test.mjs` 8 项失败这次没有出现。临时副本用完删除。

### 合并时要改的地方（本轮补充）

- 上一轮那几条仍然有效（路由按提供者过滤、页头活动代号的产物断言、`commonText` 去掉英文回退）。
- B 或别的工作包以后在布局、页头页脚里加 `id`，要写成字面量：`template-ids.ts` 读不出 `id={…}` 的值，构建会失败并指出文件；加了字面量 `id` 会自动进保留集合，正文里同名的锚点随之失败。
- 不要在官网目录（含 `tests/`、`docs/`）的英文文字里随手写 Tailwind 的类名单词，比如 `invisible`：会改共用 CSS，普通构建的 `dist/` 就和基线对不上。

## 第三轮（2026-11-29 晚，负责人批准）

负责人批准了第三轮（研究仓库 `docs/dev/handoff-wave2.md` 第 6 节），工作流脚本派子代理执行（Opus 5.5，high）。依据是 Codex 对 `53a62b6b..cf541ba0` 的最后一次只读复审：0 阻断、4 重要、2 次要，上一轮 7 条里 3 条已关、4 条部分关。协调会话定了处理方式，并把合并接缝里属于 C 的三件放进这一轮。修正在 `83227483`（代码、文档、测试）和 `e9c7bf2f`（把一份构建夹具里会和译文锚点检查叠在一起的改动挪到只有英文的术语上）。

| 条 | 结论 | 处理 | 修正前会失败的测试 |
|---|---|---|---|
| 重要 1 取数替换后才重复的 `id`（`id="{{value:fee.taker.base}}"` 加 `id="0.045%"`） | 成立 | 照协调会话：查重从 `checkRenderedHtml()` 挪到 `checkFinalIds()`，`pages.ts` 对每个文件按它的语言走一遍 `transformHtml()`（取数换成格式化后的值、注释去掉、显式锚点放进 `id`）后在最终 HTML 上查，模板的 `id` 照旧保留。`tokenOutput()` 从 `view.ts` 挪到 `pages.ts`，两处用同一个 | `learn-review-round3` 的「round 3 #1」；夹具构建 `round3-final-html`；`learn-markdown` 里原来的查重断言改为对最终 HTML 断言 |
| 重要 2 隐藏文字算已回答，只含软连字符的首段能通过 | 成立 | 照协调会话：新文件 `src/lib/learn/html.ts` 按浏览器的分词读 HTML（注释、带引号属性里的 `>`、字符引用），「看得见的文字」不算 `hidden`（自己的行内样式另设 `display` 的除外）、`aria-hidden="true"`、`sr-only` 类、行内 `display:none`、`opacity` 不大于 0、继承的 `visibility` 隐藏值（后代可以再设 `visible`）、没有 `open` 的 `details`（第一个 `summary` 除外）和 `dialog`、`template`/`script`/`style`/`noscript`，格式字符和空白不算字。条目和工作包 F 工作树里正在写的 `scripts/content-rules/visible.mjs` 逐条对齐。小节「有内容」和新加的「首段必须有看得见的字」都用它 | 「round 3 #2」两项（二十多种隐藏和显示的写法）和「visible text」；`round3-final-html` 里的 `<div hidden>` 答案和 `&shy;` 首段 |
| 重要 3 术语链接写进属性 | 成立。旧代码用 `<[^>]*>` 切标签，`title="Compare > mark price"` 被切开 | 照协调会话：`terms.ts` 改用 `html.ts` 的分词，只在文本节点上找和插，跳过 `a`、`code`、`pre`、`kbd`、`samp`、标题、`script`、`style`、`template`。同一类问题还在 `replaceTokens()`：属性里带 `>` 时取数会换成 `<bdi>` 写进属性，一并改用分词 | 「round 3 #3」（含取数在带 `>` 的属性里）；构建成功的副本 `round3-readable` 用 DOM 断言 `span` 的 `title` 和文字完好、链接落在属性外那一处 |
| 重要 4 注释夹在 `<em>` 里、别名含软连字符 | 成立 | 照协调会话按看得见的文字匹配：包链接时注释和看不见内容的文字段可以跨过（去找 `</em>` 或前面的开始标签）；开始标签要和要补的那个同名才包进来；术语名先去掉软连字符这类字符再比；隐藏元素里的字不算提及；名字去掉这些字符后为空的不参与 | 「round 3 #4」；`round3-readable` 断言 `funding <em>rate</em>` 整个被链 |
| 次要 1 HTML 块里的 H2 能通过；首段前的注释被拒 | 两半都成立 | 渲染后的检查用分词跟踪所有打开的元素，H2 不在顶层（列表、引用或任何 HTML 元素里）就失败，报错写出容器；逐行检查先认「只有注释的行」再判断第一块，注释后同一行还有字的仍是 HTML 块，照旧失败；`transformHtml()` 先去掉注释再取首段 | 「round 3 minor #1」；`round3-final-html`（`<div>` 里的 H2）；`round3-readable`（术语首段前的注释）在旧头上报 `the body must start with its first paragraph` |
| 次要 2 模板扫描误报注释、漏掉属性展开 | 两半都成立 | 扫描前去掉 `<!-- … -->` 和 `{/* … */}`；属性展开：对象字面量里的字符串 `id` 登记，非字面量、计算键、别的变量算问题；组件把自己 `Astro.props` 的剩余部分原样传下去（`Button`、`ButtonLink` 的 `{...rest}`）不算，那里的 `id` 由调用方写、调用方的模板同样被读。现有模板读出的仍是 `main`、`key-points`、`related`、`trade`，没有问题 | 「round 3 minor #2」 |
| 接缝 有效期表的 `numbers` | 照协调会话 | `facts[].numbers` 可省略，每项是取数指纹的规范十进制字符串（`CANONICAL_NUMBER_PATTERN`，测试逐个对照 `canonicalDecimal()`），不重复；夹具 `fixture-c-guide` 的 F1 带上 `["0.045"]`，正常构建因此也经过它 | 「merge seam: numbers」（旧 schema 是 strictObject，带这个字段就失败） |
| 接缝 夹具构建写临时发布目录 | 照协调会话 | C 的每次夹具构建把 `WEBSITE_RELEASE_DIR` 设到自己的 `node_modules/.learn-build-*/<名字>/release`。本分支的基线还没有读这个变量的代码（B 第二步的 `integrations/release-files.mjs` 才读），实际效果合并后才看得到 | 产物测试新加「every fixture build writes its release files to its own temporary directory」（核对每次构建的环境）；旧头上没有这项设置 |
| 接缝 路由按提供者过滤 | 照协调会话 | 新文件 `src/lib/learn/route-pages.ts`：只取提供者是 `learn` 或 `learn-fixtures` 的页面（目录页由 `learn` 声明）。基线的 `ResolvedPage` 还没有 `provider` 字段（B 第二步加），没有这个字段的页面照旧按类型和文件取；合并后可以去掉这个回退 | 「merge seam: routes」：别的提供者同键同语言的页面被排除。旧头上这段过滤写在 `routes.ts` 里、不按提供者（核对时用一个照抄旧过滤的替身模块） |

上一轮的七条复审结论：4、6、7 评审说已关，本轮没有再动；1、2、3、5 的剩余部分就是上表的重要 1、次要 1 后一半、重要 2、重要 4。

「修正前会失败」的核对：在临时目录用 `git archive cf541ba0` 取出 `apps/website`（另取 `apps/terminal/src`、`brand`、`legal` 供导入和构建，只读），依赖链接到本工作树。新文件 `html.ts`、`route-pages.ts` 在旧头上不存在，为了让测试文件能导入，放了两个照抄旧行为的替身（旧 `markdown.ts` 的 `visibleText` 加旧 `terms.ts` 那种按 `<[^>]*>` 切的分词；旧 `routes.ts` 的过滤）。`learn-review-round3` 的 10 项在旧头上全部失败，各自断在评审描述的那一处（如旧输出把 `<a href>` 插进了 `title`、`<div hidden>` 的小节算有内容、注释夹在 `<em>` 里时两处都没链）。夹具构建只跑本轮新加的两份副本：`round3-final-html` 在旧头上构建成功、四条报错一条都没有；`round3-readable` 在旧头上因首段前的注释构建失败。

本轮发现的另一件事：新代码和测试里的英文单词会让 Tailwind 生成新的类。第一次构建后共用 CSS 多了 `.collapse`、`.not-sr-only`、`.invisible`（来自 `visibility` 的那个表格值、测试里的类名、一个字段名），已改写（字段改名、那个值写成模式 `col{2}apse`、测试里拼出来）；复建后和 `cf541ba0` 的普通构建逐文件比较，见下。

### 本轮验证

本机，Node 24.15.0：

- `pnpm --filter @sairn/website test`：223 项，通过 223，失败 0，跳过 0（上一轮 213，新加 10 项）。
- `pnpm --filter @sairn/website build`：退出码 0。和临时目录里 `cf541ba0` 的普通构建逐文件比较：两边都是 70 个文件，除了 `xyz--BRENTOIL`/`xyz--CL`、`xyz--SKHX`/`xyz--SKHY` 两组内容相同的 SVG 取了另一个文件名，其余逐字节相同；首页把这两个文件名归一后也相同（前几轮记过的同一个现象）。
- `pnpm --filter @sairn/website test:dist`：128 项，通过 128，失败 0，跳过 0（上一轮 125；新加两份副本 `round3-final-html`、`round3-readable` 的测试和发布目录那一项），是 `e9c7bf2f` 的测试文件在最新普通构建上的结果。
- `pnpm test:brand`：brand:check、og:check 通过；终端 vitest 8 个文件 64 项通过；官网测试 223 项通过；跨应用品牌测试 7 项通过；退出码 0。这一轮没有遇到 G-06 或 `status-motion-surface-contract` 的偶发失败。
- `tsc --noEmit -p apps/website`：只有两条既有的终端路径别名错误。
- `pnpm memory:test`：12 项通过。`pnpm memory:check` 仍是 ENOENT `apps/terminal/public/charting_library/charting_library.js`（工作树没有终端的图表库），本记录的元数据用 `JSON.parse` 核对过。
- 中途失败过的：第一次 `test:dist` 128 项里 1 项失败，是本轮新测试自己的错（按 `tagName` 找元素，测试工具的树用 `name`），改后通过。

### 合并时要做的（本轮补充）

- `route-pages.ts` 里「没有 `provider` 字段就照旧取」的回退，在 B 第二步合进来后去掉，并确认两个目录页的 `provider` 是 `learn`。
- 合并后确认 C 的夹具构建不再写默认的 `.release/`（B 的 `release-files.mjs` 读 `WEBSITE_RELEASE_DIR`）。
- 「看得见的文字」现在有两份实现：C 的 `src/lib/learn/html.ts`（在 HTML 文本上）和 F 的 `scripts/content-rules/visible.mjs`（在 DOM 树上），条目相同，集成时留一份或用同一组用例锁住两份。
- `numbers` 现在可省略、对不是关键事实的条目也接受；要不要对关键事实必填，和 G4 的驱动脚本、F 的检查器一起定。
- B 用 `@source` 收窄 Tailwind 的扫描范围之后，`html.ts` 里为避开类名写的模式和测试里拼字的写法可以改回直白的写法。

## 后续与替代关系

本记录不取代其他记录。合并后要补：非英语页面的 `common` 词典接上之后去掉英文回退；市场页（D）接 `market-qa` 并做译文锚点比对；D 的 `src/components/markets/**` 子目录同样会让上面两个既有测试 EISDIR，需要有人改测试或改放法。
