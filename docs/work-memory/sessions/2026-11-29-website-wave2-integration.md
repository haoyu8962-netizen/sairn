<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-wave2-integration",
  "date": "2026-11-29",
  "title": "官网第二波集成：合并 B 第二步、C、D、F 并补齐合并接缝",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "在 53a62b6b 上的集成分支 feat/site-wave2-integration 依次 --no-ff 合并 B 第二步 5ff2ca0a、C 39270b3f、D 0f476bc3、F 04af1c8f（四个分支改的文件没有交集，没有文本冲突），再补齐交接日志记下的接缝 a 到 l：两条路由撞同一网址时构建失败；Tailwind 只扫 src/；C、D 的路由按 page.provider 过滤；bidi 和 D 的夹具构建写各自的发布目录和缓存；真实市场问答改从 C 的 market-qa 集合取、revision 计入 factsHash；D 市场页的 R4、R5 写法挪进 F 的规则模块，并按页面语言套用语言清单的 R5；B 的夹具市场页改用页级 CTA 组；C 的看得见文字直接调用 F 的 visible.mjs；有效期表的 numbers 和 criticalChangedInRevision 两边同一读法；新增全站 lang/dir、F 渲染与 C 构建一致、合并后夹具构建上的 F 页面规则等测试。每条修正都在修正前的头 cbbc0f8a 的副本上跑过、确认会失败。官网单元测试、普通构建、test:dist、test:brand 结果见正文。没有推送、没有开 PR、没有合并到 main。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["b1c34c2f", "10345633", "266a9ea3", "cbbc0f8a", "0599409a", "daf75946", "850c5086", "d6950be4", "f9f697ec", "fec9bb07", "14e956cd", "4fe33701", "279ea5db", "f53eecae", "613404db", "d2561f50", "47471bce", "984c7dc8", "93f45e34", "5c26761e", "911a1acd", "28cb569e", "a1bfc40c", "835e8205", "743d05b7", "6524f7a5", "fa2c2b07", "15033427", "28a69ff9", "6f14453a", "c09e7fa2"],
  "sources": [
    { "path": "apps/website/astro.config.mjs" },
    { "path": "apps/website/src/styles/global.css" },
    { "path": "apps/website/src/lib/markets/site-qa.ts" },
    { "path": "apps/website/src/lib/markets/site-catalog.ts" },
    { "path": "apps/website/src/lib/markets/route-pages.ts" },
    { "path": "apps/website/src/lib/learn/html.ts" },
    { "path": "apps/website/scripts/content-rules/market-pages.mjs" },
    { "path": "apps/website/scripts/content-rules/checker.mjs" },
    { "path": "apps/website/tests/integration-seams.test.mjs" },
    { "path": "apps/website/tests/built/integration-site.test.mjs" },
    { "path": "apps/website/tests/market-qa-files.mjs" },
    { "path": "apps/website/tests/built/home-layout.test.mjs" },
    { "path": "apps/website/markdown-options.mjs" },
    { "path": "apps/website/src/lib/learn/structure.ts" },
    { "path": "apps/website/scripts/content-rules/numbers.mjs" },
    { "path": "apps/website/tests/check-content-int-r1.test.mjs" },
    { "path": "apps/website/src/lib/markets/qa.ts" },
    { "path": "apps/website/src/lib/learn/schema.ts" },
    { "path": "apps/website/tests/integration-r1-merge.test.mjs" },
    { "path": "apps/website/tests/integration-r1-gate.test.mjs" },
    { "path": "apps/website/tests/built/page-rules.mjs" },
    { "path": "apps/website/tests/integration-r2-merge.test.mjs" },
    { "path": "apps/website/tests/market-pages-build.test.mjs" },
    { "path": "apps/website/src/lib/learn/stale.ts" },
    { "path": "apps/website/tests/integration-r3-fc.test.mjs" },
    { "path": "apps/website/tests/built/browser-visibility.mjs" },
    { "path": "apps/website/integrations/release-files.mjs" },
    { "path": "apps/website/tests/i18n-review-int3.test.mjs" },
    { "path": "apps/website/tests/market-review-int3.test.mjs" },
    { "path": "apps/website/src/lib/markets/qa.ts" },
    { "path": "apps/website/tests/integration-r3-merge.test.mjs" },
    { "path": "apps/website/tests/built/integration-r3-stale.test.mjs" },
    { "path": "apps/website/tests/integration-r2-release.test.mjs" },
    { "path": "apps/website/scripts/content-rules/README.md" },
    { "path": "apps/website/tests/integration-r3-gate.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网第二波集成（2026-11-29）

## 背景与范围

同步记录，2026-11-29 晚，第三轮（负责人批准）。由工作流脚本派给的子代理执行，强度 high。工作树 `.claude/worktrees/site-wave2-integration`，分支 `feat/site-wave2-integration`，从接缝提交 `53a62b6b` 开。依据研究仓库的开发约定、共用契约（第 15 节的文件归属在这个分支上不再限制）、各工作包文档和第二波交接日志第 4 到 6 节。范围只限 `apps/website` 和 `docs/work-memory`。只在本机提交；没有推送、没有开 PR、没有合并到 `main`、没有运行 `gh` 写操作、没有触发发布；没有改 `package.json`、依赖和锁文件；没碰 `apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/` 和主检出。临时文件只放在本会话的 `scratchpad/r3-integration/` 下（测试运行时 `TMPDIR` 也指到那里）。

## 结论与依据

### 合并

合并前用 `git -C` 核对了四个分支的头，和任务给的一致：

| 顺序 | 分支 | 头 | 合并提交 |
|---|---|---|---|
| 1 | `feat/site-b-i18n-step2` | `5ff2ca0a` | `b1c34c2f` |
| 2 | `feat/site-c-learn-glossary` | `39270b3f` | `10345633` |
| 3 | `feat/site-d-market-pages` | `0f476bc3` | `266a9ea3` |
| 4 | `feat/site-f-locale-rules` | `04af1c8f` | `cbbc0f8a` |

四个分支相对 `53a62b6b` 改的文件（B 56 个、C 91 个、D 54 个、F 59 个）两两没有交集，四次合并都没有文本冲突。合并后的头 `cbbc0f8a` 上：普通构建成功；`test:dist` 147 项全过；单元测试 475 项里 19 项失败，全部来自两处语义冲突——D 的「/markets/ 下只有 D 的页面」把 B 的夹具市场页（`markets/fixture-alpha`、`markets/fixture-old`）算进来；D 的「R10 也按 F 的布局跑」在副本里伪造了一个只导出 `MARKET_READERS` 的 `english.mjs`，F 的真实 `copy-contract.test.mjs` 要 `ANY_DEX_MARKET`，模块加载失败。另外 17 项是 D 的配置变动测试，它们在副本里重跑同一套测试，失败原因相同。两处都按两边的意图改了 D 的测试（见下表 D 一行）。

### 接缝逐条

「修正前」指把这一轮新写或改过的测试放到 `cbbc0f8a` 的副本里跑的结果（副本在 `scratchpad/r3-integration/old/`）。

| 接缝 | 处理 | 测试 | 修正前 |
|---|---|---|---|
| a 撞网址 | `astro.config.mjs` 顶层 `prerenderConflictBehavior: "error"` | `tests/integration-seams.test.mjs` a：注入一条生成 `/terms/` 的动态路由，构建必须失败并报 `Could not render /terms/ from route /[page]` | 副本里同样的构建退出 0，只打一条 WARN |
| b Tailwind | `global.css` 改为 `@import "tailwindcss" source(none); @source "../";`，只扫 `src/` | `tests/built/integration-site.test.mjs` b：`tests/fixtures/integration/tailwind-probe.html` 里的 `min-w-[12.3456rem]` 不进产物 CSS | 副本构建的 CSS 含 `12.3456rem` |
| c 按提供者 | C：`route-pages.ts` 去掉「没有 provider 字段照旧取」的回退；D：新 `src/lib/markets/route-pages.ts`（`markets`、`markets-fixtures`），五个市场路由都经 `generatedPages()` 过滤 | C 的 `learn-review-round3` 路由测试改为不带 provider 的页不取；seams c | C 的测试在副本里失败（`learn/legacy` 被取）；D 的函数在副本里不存在 |
| d 发布目录 | `bidi-ar.test.mjs` 和 `tests/fixtures/bidi/build.mjs` 加 `WEBSITE_RELEASE_DIR` 和自己的 `cacheDir`；D 的 `market-pages-build` 另加自己的 `cacheDir`（见下文「另修的三处」）；C、D 原本已设 `WEBSITE_RELEASE_DIR`，核实过 | bidi 新增一项：构建前后默认的 `.release/published.json` 不变、自己的目录里有清单 | 副本里跑旧的 bidi 构建，默认 `published.json` 被换成夹具构建的（64 页、33 个夹具编号） |
| e D 只加载自己的提供者 | D 的分支已做；这一轮 `tests/market-providers.mjs` 改为用 D 的工厂加节点侧的目录来源（站点的提供者对象现在经 `site-qa.ts` 读 `astro:content`） | `market-provider.test.mjs` 原有的辅助文件检查照过 | — |
| f 真实问答 | `site-catalog.ts` 的 `siteCatalogInput(fixtures, qaFiles)` 必须给问答文件；新 `site-qa.ts`（只在构建里）从 `getCollection("market-qa")` 取并缓存目录；提供者经动态导入用它，路由直接用；`qa.ts` 一个市场一种语言只能有一个文件；D 代码里的 `FIXTURE_QA` 改成 C 集合里的两份夹具 `tests/fixtures/content/market-qa/fixturedex-stocka/{en,ja}.json`；节点测试经 `tests/market-qa-files.mjs` 从磁盘读同样的文件、用 C 的 schema 校验 | seams f 两项（查找、重复、revision 只进本语言的 factsHash）；built f：夹具页上的问答文字就是集合文件的、`published.json` 的 `answers` 有它、计划里的 `fingerprint` 等于节点按同样文件算的 `factsHash` | 副本里 built f 失败（集合文件不存在，页面上是代码里的旧文字） |
| g R4、R5 一份 | 新 `scripts/content-rules/market-pages.mjs`：R4 的全天候写法、R5 的倍数、`times`/`fold`、`leverage of N`、cross margin、费率倍数整格放行；D 的 `markets-html-rules.mjs` 删掉自己的副本改读它，R5 另加 `english.mjs` 的 R5 和页面语言清单的 R5；只保留 D 的 R1、R2、页级 R6 | seams g：日语页的「最大レバレッジ」被拦、合规句不拦、`NIFTY 50 xyz:NIFTY XYZ` 不拦、整格倍数放行 | 副本里 D 的检查对日语页的「最大レバレッジ」返回空 |
| h 合并后夹具构建上的 F 检查 | 全站夹具构建（`WEBSITE_FIXTURES=1`，B、C、D、F 全部提供者）+ 夹具计划构建，页面类型按 `published.json`、现有页表，再按计划认未收录的页；B 的夹具模板对市场类页面把 CTA 组挪到 `<main>` | built h：每页 R7 受限说明、按类型的 R6 风险句、D 的页级标记和注册类型一致；阿拉伯语浏览器断言（`bidi-ar.test.mjs`）在 `test:dist` 里跑 | 合并头上 `markets/fixture-alpha` 报两条 R6（没有页级组、终端链接在组外） |
| i `<html lang dir>` | B 的合并已让 D 的阿语页输出 `lang="ar" dir="rtl"` | built i：普通构建和夹具构建每一页按注册接口的语言核对 lang 和 dir | 副本里也通过（钉住用） |
| j 渲染一致 | — | built j：C 的夹具 `fixture-c-guide/en.md` 用 F 的渲染器渲染、经 C 的 `transformHtml()`，与产物正文（去掉要点和别名）看得见的文字和 h2/h3 的 id 一致 | 副本里也通过（钉住用） |
| k numbers | `CANONICAL_NUMBER_PATTERN` 挪到 `src/lib/values/fingerprint.ts`，C 的 schema 和 F 的检查器都读它；F 拒绝重复数字，`criticalChangedInRevision` 允许 0、不能大于 `revision` | seams k：12 种有效期表，schema 和检查器的接受与否一致；只在锚定小节放行 `0.045` | 副本里 4 处不一致：`-0`、重复数字、`criticalChangedInRevision` 为 0（C 的三份夹具表就是 0，F 原来退出 2）、大于 revision |
| l 看得见的文字 | C 的 `html.ts` 删掉自己的隐藏判断，直接调用 F 的 `visible.mjs`（`ownHiding`、`ownVisibility`、`isClosedDetails`）；`visible.mjs` 在 `src/` 外，Tailwind 不扫，所以 C 原来的 `col{2}apse` 写法不再需要 | seams l：17 个输入，C 的 `visibleText()` 和 jsdom + `isShownNode` 结果相同 | 副本里也通过（两份原本就一致，这一轮改成一份） |

#### 另修的三处（集成后才出现）

1. **语言清单的 `50x` 误报**：g 让 D 的检查读语言清单后，日语、阿语目录页的「NIFTY 50 xyz:NIFTY XYZ」被九份清单的 `*-r5-02` 读成 `50 X`（单元测试 1 项、配置变动副本里 17 项失败）。修法：R5 检查前先抹掉合约代码（`withoutContractCodes`），九份清单 `50x` 一支后面不许紧跟拉丁字母（`(?![\p{Script=Latin}\p{Nd}])`）。`english.mjs` 的已撤回主张 `\b50\s*[×x]` 对稿件同样会拦「NIFTY 50 XYZ」，英文规则冻结，没改，列为待决。
2. **D 的夹具构建共用内容缓存**：问答改从集合取以后，`market-pages-build` 有一次构建出的页面缺了问答小节（2 项失败）：它和 `publication-plan.test.mjs` 的计划构建（不带夹具开关）同时用 `node_modules/.astro` 的内容数据。给它自己的 `cacheDir`。
3. **D 的副本复制 `.release/`**：`market-config-copy.mjs` 复制整个网站目录时把 `.release/` 下别的测试正在写的临时构建一起复制，文件中途消失报 ENOENT（1 项失败；`.release/i18n-site-test-*/fault-off-domain/dist/.prerender/_astro`）。`.release/` 是忽略的构建输出，不再复制。

#### 四个修复代理留给集成的事

- B2：C、D 的夹具在开关关闭时不进 `published.json`（含 excluded）——built 测试最后一项；`UNLISTED_STATIC_FILES`：普通构建里 C、D 没有生成未收录的页，不用加；`@source` 已做；D 的计划测试改为按提供者的 `fixture` 标志取夹具页（`market-provider.test.mjs`），C 没有按关键字取的计划测试。博客文章和写进 `blog/index.html` 的夹具内容两条待决照旧。
- C：回退已删，目录页 `learn`、`glossary` 的 provider 是 `learn`（夹具构建生成了它们）；C 的夹具构建写临时发布目录，核实过；看得见的文字一份；`numbers` 见 k；Tailwind 收窄后 `html.ts` 的避字写法已去掉（测试里拼字的写法没动）；渲染一致见 j。
- D：问答接线见 f；R4、R5 见 g，`data-fee-factor` 的整格放行随规则一起挪进 F 的模块；D 的两套夹具构建写临时目录，核实过；路由按 provider 见 c。
- F：渲染一致见 j；`numbers` 见 k；`published.json` 存在后 F 的产物测试照常从它读类型；B 的夹具市场页的 R6 改为页级组（h）；看得见的文字见 l；D 的问答仍按纯文本印、检查器按纯文本读，没变；合并后夹具构建上的 F 检查见 h。

## 验证与限制

### 检查结果

（命令都在工作树里执行，`TMPDIR` 指到本会话的临时目录。）

| 命令 | 结果 |
|---|---|
| 合并头 `cbbc0f8a`：`pnpm --filter @sairn/website test` | 475 项，456 过，19 失败（上文「合并」一节的两处语义冲突） |
| 合并头：`build`、`test:dist` | 构建成功；147 项全过 |
| 中途：`test`（修了 a 到 l 之后） | 482 项，18 失败（语言清单 `50 x` 误报），修后再跑 483 项 2 失败（D 的夹具构建共用内容缓存），再跑 483 项 1 失败（D 的副本复制 `.release/`），各自修正 |
| 最终：`pnpm --filter @sairn/website test` | 483 项，483 过，0 失败，0 跳过（机器负载 40 到 60） |
| 最终：`pnpm --filter @sairn/website build` | 成功，7 页，`published.json` 5 页、`objects.json` 70 个文件 |
| 最终：`pnpm --filter @sairn/website test:dist` | 155 项，155 过，0 失败，0 跳过（含 `bidi-ar` 的 Chromium 断言、`learn-fixture-build`、新的 `integration-site`：它自己做一次全提供者的夹具构建和一次夹具计划构建） |
| `pnpm test:brand` | 退出码 0：`brand:check`、`og:check` 通过；终端 8 个文件 64 项通过（`status-motion-surface-contract` 这次没超时）；官网 483 项全过；`brand-cross-app` 7 项全过 |
| `WEBSITE_FIXTURES=1 pnpm --filter @sairn/website build` 后 `WEBSITE_FIXTURES=1 test:dist` | 构建成功；155 项里 142 过、13 失败。这是按设计的：`test:dist` 的文件查的是普通构建（`locale-page-rules` 开头就断言开关没开，`site`、`markets`、`learn-no-fixtures`、`i18n-site` 都断言没有夹具），夹具构建由各测试文件自己做（`learn-fixture-build`、`bidi-ar`、`integration-site`，以及单元测试里 B 的 `i18n-site-build`、D 的 `market-pages-build`）。13 项里有两项值得记下，见「其余待决」 |
| `pnpm memory:test` | 12 项全过 |
| `pnpm memory:check` | 失败：旧记录引用 Git 忽略的 `apps/terminal/public/charting_library/charting_library.js`（ENOENT），合并前就有，不是这一轮的文件 |

`tests/built/tabs-browser.test.mjs` 的 G-06 和终端的 `status-motion-surface-contract` 这一轮没有出现偶发失败。

修正前的复现（`cbbc0f8a` 的副本，`scratchpad/r3-integration/old/`）：把新测试放进副本，a、g、k（第一项）、b、f、h 和 C 的路由测试失败，c、f 的节点测试因新模块不存在而加载失败；另外直接复现了三件事——注入撞网址路由的构建退出 0 只告警、旧 bidi 构建把默认 `published.json` 换成 64 页的夹具清单、旧的 D 检查放过日语页的「最大レバレッジ」。i、j、l 和 k 的第二项在副本里也通过，是钉住现状的测试。

### 普通构建的 dist/ 与 53a62b6b 的比较

逐文件比较（`diff -rq`）：

- 不同的 HTML：`index.html`、`404.html`、`blog/index.html`、`privacy/index.html`、`risk/index.html`、`support/index.html`、`terms/index.html`。差别全部是 B 第二步的有意改动：`<html dir="ltr">`、页头页脚按语言渲染（逻辑方向的 `-ms-2` 等类名、受限说明的写法）、字体回退的 `@font-face` 名称、CSS 文件名。
- CSS：`_astro/Footer.Dy9FyseN.css` → `_astro/Footer.DTalGofa.css`。B 的各语言字体回退（`:root:lang(...)`）、C 和 D 组件里的类，以及 `@source` 收窄后去掉的 `tests/`、`docs/`、`scripts/` 里的单词带来的类（`.collapse`、`.invisible`、`.container`、`.shadow`、`.transition` 等，核对过任何产物 HTML 都不用它们）。
- 站点地图：`sitemap-0.xml` 换成 `sitemap-en.xml`，`sitemap-index.xml` 跟着变（B 去掉了站点地图插件）。
- 图标：两组内容相同的 SVG 文件名在两次构建之间会换（`xyz--SKHX`/`SKHY`、`xyz--BRENTOIL`/`CL`），是已知的旧行为；最后一次比较里它们碰巧相同。

另和修正前的合并头 `cbbc0f8a` 的普通构建比：七个 HTML 除 CSS 文件名（和首页上一个图标文件名）外逐字节相同，`published.json` 的页面集合相同；差别只有 CSS（`@source` 收窄）。

### 需要负责人决定的事

- 共用契约第 2 节 `fromCategory` 的写法（D 请协调会话改：旧合约仍在快照里时可省、离开快照后必填、只许快照的品类代号或 null，`stock` 拒绝）。契约在研究仓库，不在这个分支的范围里，没改。
- `english.mjs` 的已撤回主张 `\b50\s*[×x]`（不分大小写）会拦「NIFTY 50 XYZ」这类正常写法（指数名后接部署方代号）。英文规则冻结，要放宽需负责人定。
- 第二波交接日志第 5 节清单里原有的事项（F 的 R5、R2、R12、「市值」译法，D 的 io:ANTH、xyz:SOXL、单页条件，B 的 og:locale，首页 hero 两个按钮）这一轮没有涉及，照旧等负责人。

### 其余待决

- `scripts/publication-plan.mjs` 仍用默认的 `node_modules/.astro` 缓存；和普通构建或另一次计划同时跑时会抢同一份内容数据。测试里已经让 D 的夹具构建避开；脚本本身要不要加缓存目录参数，留给 E 的发布脚本一起定（没加，因为改的是产品脚本的行为）。
- 问答文件的 `market` 不在登记表里（例如 C 的 `fixture:CALPHA`）时现在被静默忽略；要不要让构建失败，待定。
- B2 记下的两条（`/blog/<文章>/` 真页面会被 `checkRegisteredHtml()` 拒绝；直接写进已列文件的夹具内容只靠标记查）照旧。
- `pnpm memory:check` 在新工作树里因旧记录引用 Git 忽略的 `apps/terminal/public/charting_library/charting_library.js` 而失败（ENOENT），是环境问题，没有补那个文件（`apps/terminal` 不在范围里）。
- 夹具构建上跑 `test:dist` 暴露的两处潜在冲突：D 的市场目录页把没有单页的合约逐行深链进终端，`tests/built/buttons.test.mjs` 要求每个进终端的链接都是 `.btn` 按钮（`markets/index.html: directory_btc is not a .btn`）；`/markets/` 生成后英语页头的 `/#markets` 换成 `/markets/`（B 预告过），`tests/built/home-layout.test.mjs` 还钉着五个锚点（这一条已由把关修掉，见下节）。普通构建现在不生成市场目录页，所以都不失败；第一个市场首发、目录上线时，按钮这一项会在普通构建上失败，到时要定按钮规则是否适用于目录行。
- 这一轮的改动还没有经过 Codex 评审。

### 独立把关（第三轮，2026-11-29）

把关代理在集成头 `9abe4d28` 上重跑全部检查，另在 `git archive` 出来的副本里做变异，工作树里没有留下变异。

- 检查结果（Node 24.15.0）：`pnpm --filter @sairn/website test` 483 项全过，0 跳过；普通构建退出 0（5 个可索引页面、对象清单 70 个文件）；`test:dist` 155 项全过，0 跳过；`pnpm test:brand` 退出 0（终端 vitest 8 个文件 64 项、官网 483 项、brand-cross-app 7 项）；`WEBSITE_FIXTURES=1` 构建退出 0，其上的 `test:dist` 155 项 142 过 13 败、0 跳过。13 项里 11 项按设计只对普通构建成立（「普通构建没有夹具页」之类，以及 B 故意不列进发布清单的 `ko/fixture-unlisted`），另两项就是上节说的两处潜在冲突。G-06 和终端的 status-motion-surface-contract 这次都没有偶发失败。
- 范围：`git diff --name-only 53a62b6b...HEAD` 只有 `apps/website/`（268 个）和 `docs/work-memory/`（5 个）下的文件，没有 package.json、锁文件、`apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/`；`git ls-remote --heads origin` 只有 `main`。
- 接缝抽查（副本里变异）：a 加一条 `[gatepage]` 路由生成 `/privacy/`，构建以 `PrerenderRouteConflict` 退出 1；b `scripts/` 注释里的 `min-w-[9.8765rem]` 不进 CSS，`src/components` 里的 `min-w-[8.7654rem]` 进；c 让 `ownedByMarkets` 也接受 `type === "market"`、f 让 `site-qa.ts` 不返回文件，对应的 c、f 测试失败；d 跑 bidi 和 D 的夹具构建测试前后默认 `.release/` 两份清单的 SHA-1 不变；g 新写法 `20 X`、`x 20`、`2<b>0</b>x`、德语 `1,5x` 都报 R5，九种语言的 `NIFTY 50 XYZ` 和 `NIFTY 50 xyz:NIFTY` 都不报；h 去掉 B 夹具市场页 `<main>` 的页级组、i 把 `privacy/index.html` 改成 `lang="fr"`，两个产物测试都失败；j 让检查器渲染时关掉 smartypants，j 失败；k 另 12 张有效期表（` 1000`、`+1`、`01`、`0.0`、阿拉伯数字、`.5`、`1.`、修订号 -1 和 1.5、`numbers: null` 拒绝，`0`、`-0.5` 接受）两边一致；l 另 16 段 HTML 两边读出的可见文字相同。e 由 D 的产物测试在 Node 里加载提供者通过体现。
- 上一轮评审复核（新输入）：B2 阻断「发布目录大小写别名」`WEBSITE_RELEASE_DIR=…/DIST` 构建被 `assertOutsideDist` 拒绝；C 重要「取数替换后重复 id」改用 `id="0.045&#37;"` 仍报重复，「隐藏文字当答案」五种新藏法都报没有内容，「自动链接写进属性」单引号属性里的 `>` 不被链接；D 重要「R4、R5 漏检」三条原输入都拦住；F 阻断「写死的市场参数」「`0.045&percnt;`」「列表里未闭合的围栏吞掉 R12」「`--against` 把 1.234 和 1,234 当相同」都按预期报出，另加 `4.5&#x25;`、表格单元格 `8 h`、波浪线围栏、阿拉伯小数点对全角数字也都报出。
- 修正 `4fe33701`：`tests/built/home-layout.test.mjs` 的页头断言在 `dist/markets/index.html` 存在时改为四个锚点加一个 `/markets/` 链接。证明：副本的夹具产物上旧断言失败、新断言通过；把页头的 `/markets/` 链接改掉后新断言失败；普通产物上新文件 16 项全过。
- 留下的发现（没有修，不阻断合并）：D 目录行不是 `.btn`（上节，需定按钮规则）；R4 的写法表放过 `Trade 24 hours, every day` 和日语 `24時間取引できます`（语言清单没有 R4 条目，D 的 R4 只读 `AROUND_THE_CLOCK`）；R5 的 `x 1` 会误报 `USD x 1 share` 这类乘号写法；F 的 `numbers` 不认拼写出来的数字（`every eight hours`）。这些写法表本来就声明不完备，靠发布前两个模型的评审兜底。

## 集成第 1 轮返工：F 和 C 部分（2026-11-29）

工作树 `site-int-fc`，分支 `feat/site-wave2-int-fc`，从集成头 `482a45a5` 开出，修正提交 `279ea5db`；评审原文是 Codex 对集成分支的 F、C 两份（`reviews/int-f.md`、`reviews/int-c.md`），处理方式照协调会话定的十条。市场问答的归属和译文校验（C 重要 5）、问答里取数标记的渲染归另一个代理（D+B），这里没有改 `src/lib/markets/` 和 `MarketQa.astro`。

### 改了什么

- **一份 Markdown 设置**（决定 4）：新增 `apps/website/markdown-options.mjs`，`astro.config.mjs` 写 `markdown: markdownConfig()`，检查器的 `render.mjs` 从同一个模块取设置和处理器，按 Astro glob 载入器的调用方式渲染（正文去首尾空白，传解析后的 front matter 和文件网址）。设置的序列化结果计入 `rulesVersion`；处理器按包的 `exports`（`import` 条件）从 `astro` 的依赖里找。
- **稿件里不许有原生 HTML**（决定 1）：同一模块里的 mdast 插件找出正文的每个 `html` 节点（标签和注释），learn、glossary 两个集合（含夹具目录）的文件有就抛 `RawHtmlError`，内容同步失败、构建失败；法律页和博客不受影响。检查器用同一个插件收集，报 `structure`（带行号）；问答的 `q`、`a` 里有标签或注释也报。
- **结构判定一个函数**（决定 6）：新增 `src/lib/learn/structure.ts` 的 `readRenderedStructure()` 和 `answerProblems()`，只读渲染出的 HTML；C 的 `checkRenderedHtml()` 和检查器都调它，构建里锚点和「有内容」的小节取渲染结果，源文逐行读法只在节点测试不传渲染结果时代替。检查器删掉了自己的原始 HTML 标题、下划线标题、`[文字][标签]` 残留三条源文判断。
- **所有数字都报**（决定 2）：`numbers.mjs` 重写，任何文字的 `\p{Nd}` 都报，前后可以紧挨字母；`.045` 读成 0.045；放行只剩取数标记、有效期表 `numbers` 在锚定小节、快照里的合约代码、`HIP-1/2/3`、整句放行名单（十种语言都是空的）。良性写法名单删除。拼写出的数字写进 README 的已知局限。
- **旧译文**（决定 3）：契约允许暂留的旧译文，数字只在锚点属于当前有效期表某条关键事实的小节里放行；带 `numbers` 的关键事实锚定的小节在译文里找不到时报新代号 `stale-unverifiable`。
- **看得见**（决定 5）：`visible.mjs` 不再读 `style` 属性（`hidden` 一律隐藏）；检查器先去掉隐藏节点再按块边界断句；R7 要求条款链接本身看得见；`tests/built/html.mjs` 的越界字符引用读成 U+FFFD；新增产物测试钉住每页 CSP 的 `style-src` 没有 `'unsafe-inline'`、`'unsafe-hashes'`、`style-src-attr`。西、法、德的残留英文检查里，英语也写的虚词（`ENGLISH_CLOSED_CLASS`）不算本语言证据。
- **别名**（决定 7）：检查器认术语的 `aliases`，别名按看得见的文字查；文章写它仍是不认识的字段。
- **valuesHash**（决定 8）：页面指纹另算相关内容区里本语言相关文章、术语的标题里的取数值。
- **模板 id 扫描**（决定 9）：按标签解析属性，`<div id=main>` 读得到，别的属性值里的 `id="ghost"` 不算。
- 夹具：C 的 `fixture-c-guide` 去掉标题和正文里的阿拉伯数字（「Added in revision 2」等），en、ja、de 加一个引用式链接 `/risk/`，好让 F 渲染和 C 构建的对照测试比链接；`learn-fixture-build` 里用到原生 HTML 的破坏夹具和两个「应能构建」的变体改成 Markdown 或改成「因原生 HTML 失败」的反例。
- 文档：`apps/website/docs/content-format.md`（6.1、6.4、3.2、5.2、第 8 节）、`scripts/content-rules/README.md`。

### 检查结果（Node 24.15.0）

- 新测试 `tests/check-content-int-r1.test.mjs`（13 项）、`tests/learn-int-r1.test.mjs`（4 项）、`tests/locale-page-int-r1.test.mjs`（4 项）在 `git archive 482a45a5` 出来的副本里跑（副本里换上新夹具，`node_modules` 链到工作树）：21 项里 19 项失败、2 项通过。通过的两项本来就该两边都过：`NIFTY 50 XYZ` 钉的是冻结英文规则的现状（交负责人），CSP 前提的源码检查钉的是不变的配置。失败的 19 项里，「Markdown 开关计入 `rulesVersion`」因为 `482a45a5` 没有 `markdown-options.mjs` 在导入时失败，「构建拒绝原生 HTML」因为旧配置没有 `markdown.processor` 而拒绝的原因不对，其余 17 项是断言本身不成立。
- `pnpm --filter @sairn/website test`：507 项全过，0 跳过。
- `pnpm --filter @sairn/website build`：退出 0。
- `pnpm --filter @sairn/website test:dist`：第一次 156 项 147 过 9 败（`learn-fixture-build` 的破坏夹具按新规则改报原生 HTML、term 链接多了新加的 `/risk/`、j 测试把术语自动链接算进去），改完测试后重跑 158 项全过，0 跳过。G-06 两次都没有偶发失败。
- `pnpm test:brand`：退出 0（终端 vitest 8 个文件 64 项、官网 507 项、brand-cross-app 7 项），status-motion-surface-contract 没有偶发失败。

### 没做和留下的

- C 重要 5（市场问答文件归属、未登记的目标、译文锚点）归 D+B 那边，这里没碰。
- 构建里源文逐行读的结构问题（下划线写的 H2、代码块没闭合）不再单独报：结构只看渲染结果，下划线写的 H2 带 `{#id}` 就是带锚点的 H2；没闭合的代码块把后面的小节吞进代码，锚点和 `answers` 的检查会因此失败，但没有单独一条。
- 没有定义的引用式链接（`[参照][missing]`）不再报 `structure`：渲染成文字后和转义的方括号分不出来；带 `--against` 时链接对不上照报。
- 正文里看得见的网址文字里的数字现在也报（以前抹掉网址）。
- 问答的问题里的数字也报：问题来自词库，带数字的问法要改写或不收。

## 集成分支第 1 轮返工：DB 部分（2026-11-29 晚）

工作树 `site-int-db`，分支 `feat/site-wave2-int-db`，从集成头 `482a45a5` 开出；另一个代理同时改 C、F 部分，之后由合并代理合回集成分支。范围是 Codex 对集成分支评审的 D 全部（int-d.md）、B 第二步和接缝（int-b.md），以及 C 部分第 5 条（市场问答，int-c.md）。处理方式照协调会话定的九条。提交：`f53eecae`（市场侧）、`613404db`（发布侧），这份记录另起一个提交。

### 逐条结论

| 条目 | 结论 | 处理 |
|---|---|---|
| D 阻断 / B 重要 4：首个市场首发后按钮断言失败 | 成立（482a45a5 副本写入 BTC 英语首发台账，`markets/index.html: directory_eth is not a .btn`） | 目录表格里没有单页的行，链接带 `data-directory-link`；`tests/built/button-rules.mjs` 只放过「带这个标记、在市场目录或列表页表格的市场行里、槽位是 `directory_*`、不带 `data-own-page`」的链接，标记放错地方本身报错；其余进终端的链接照常要求 `.btn`。新测试 `tests/market-first-release.test.mjs` 在网站副本里写入首发台账和第一篇博客，做普通构建，再在副本里跑 `buttons`、`markets`、`i18n-site`、`learn-no-fixtures` 四个产物测试 |
| D 重要 1 / C 重要 5：问答文件放错目录、译文锚点不同、未登记市场 | 成立（副本里 `not-btc/en.json` 照样渲染到 BTC，`translatedFrom: 1` 的日语用 `qa-review-different` 照样构建，ATOM 静默消失） | `src/lib/markets/qa.ts` 的 `marketQaProblems`，由 `buildMarketCatalog` 在读进集合后执行：目录名必须是 `market` 的 slug，文件名必须是 `locale` 的语言表文件名，`market` 必须已登记，译文必须有英文问答、`translatedFrom` 不能大于英文 `revision`、等于时锚点集合必须相同（小于时照契约暂留）；每条报出文件位置。`site-qa.ts` 和 `tests/market-qa-files.mjs` 都把集合的 id 和路径带进来。C 的问答夹具原来指向未登记的 `fixture:CALPHA`，挪到 D 的登记夹具 `fixturedex:PENDING`（目录 `fixturedex-pending`），`learn-fixture-build` 里两处路径跟着改 |
| D 重要 2：问答里的取数标记原样显示 | 成立 | 回答和问题按 C 的登记和格式化函数换成登记值（数字类值是参数，`MarketTextParts` 包从左到右隔离），用到的非易变值用 C 的 `valuesHash` 计入 `factsHash`（新字段 `qaValues`）；未登记编号构建失败。没有改 `src/lib/learn/` 的规则 |
| D 重要 3：旧部署方离开快照后迁移说明缺 R1 | 成立 | `src/config/` 里原来没有部署方全称表（`deployers.ts` 只有 Pre-IPO 条款），新增 `DEPLOYER_NAMES`（xyz、para、mkts、io，取 2026-11-28 快照的写法）。部署方在快照里时用快照的名字；离开后迁移说明从这张表取全称和「不审核」声明；表里也没有时配置检查失败；表里的名字和快照不一致也失败。R1 的产物检查（`marketFacts`）读同一张表 |
| D 重要 4：R5 把 `leverage:25X.` 当合约代码遮掉 | 成立（482a45a5 返回空，0f476bc3 报 `R5: "25X"`） | `withoutContractCodes` 只遮快照里真实存在的合约代码，或「已知部署方前缀:代码」；调用方不传时按已提交的快照和迁移 |
| D 重要 5：R4 没守住同区块 | 成立 | 每个区块（`main`、`section`、`header`、`footer`、`article`、`aside`、`nav`、`table`、`dialog`、`details` 和市场行）只读自己的文字（不含内层区块），声称全天候交易的区块自己的文字里必须有休市声明；补「every minute of every day」，模式注明不穷举 |
| D 次要：R10 转义数字和 `.at(-1)` | 成立 | 字符串字面量先按 JavaScript 解码 `\u`、`\u{}`、`\x` 和单字符转义再查；`.at(-1)` 进结构用途名单（只放过 -1） |
| D 次要：`FIXTUREX` 被提供者漏掉 | 成立 | 目录的每个市场记 `fixture`（来自夹具叠加层的 `fixtureCoins`），两个市场提供者按它分，不按编号里的字样 |
| B 重要 1：三处产物检查按 fixture 字样拒绝正式页面 | 成立 | 带夹具的构建在发布目录另写 `fixture-pages.json`（所有 `fixture: true` 的提供者报的页面）；`integration-site` 按这份名单核对普通构建的 `published.json`；`learn-no-fixtures` 改成「learn、glossary 下的文件都是 `published.json` 列出的页面」；`markets.test` 去掉路径字样检查（`/markets/` 下的文件本来就核对成注册接口生成的页面） |
| B 重要 2：第一篇博客被未登记 HTML 检查拒绝 | 成立 | `checkRegisteredHtml` 默认放行 `src/content/blog/` 里非草稿源文件对应的 `blog/<id>/index.html`（id 照 glob 加载器：`slug` 字段或逐段 slug 化的路径）；没有源文件的照样拒绝 |
| B 重要 3：语言首页路由漏了提供者过滤 | 成立 | 路由改用 `languageHomeRoutes()`，只取 `language-home` 提供者的页面 |
| B 重要 5：两个出计划命令并发争用预渲染目录 | 成立（482a45a5 副本并发两轮，四次里两次退出 1，报 `.astro/.prerender/chunks/` 模块缺失） | 每次运行在 `apps/website/.release/plan-build-*/` 下用自己的输出和缓存目录，结束删掉；新测试并发跑普通计划和夹具计划 |
| B 部分关 4：夹具清单只覆盖 B | 部分成立 | 按标志判的一半改了（上面的 `fixture-pages.json`，覆盖 B、C、D 的四个夹具提供者，新的 `fixture: true` 提供者自动进名单）；评审第一个输入 `learn/c-fixture-example` 不是任何提供者报的页面，按标志判不算夹具，现在放行，这是有意的 |
| B 部分关 2：夹具正文写进已登记页面 | 部分成立 | 挪到未登记路径的仍被拒绝；覆盖已登记页面只能靠标记，写进待决 |
| B 次要：页脚两个 Markets | 成立 | 页头页脚共用 `withoutReplacedAnchors()` |
| B 次要：旧站点地图地址失效 | 成立 | 新路由 `/sitemap-0.xml`，内容和 `/sitemap-index.xml` 逐字节相同。选索引而不是英语文件：旧文件当年列的是全站页面，取索引的人能到达每种语言的文件；它不进索引、不被页面链接 |

### 修正前的复现（482a45a5 的副本）

副本用 `git archive` 取出，放在本会话临时目录。直接对比同一组输入：R5 `leverage:25X.` 返回空（0f476bc3 报 `R5: "25X"`）；R4 页头 `Trade 24/7` 和 `every minute of every day` 都返回空；`not-btc/en.json`、`not-btc/de.json`、锚点不同的日语、ATOM 都照样构建；日语回答渲染成 `基礎手数料は {{value:fee.taker.base}} です。`；Zzsyn 离开快照后旧侧 `deployer` 和 `notReviewed` 都是 null，表里没有它也照样构建；`FIXTUREX` 的正式提供者报 0 条；R10 `{"\u0039\u0039\u0039"}` 返回空、`.at(-1)` 报数字 1；旧的集成检查谓词把 `learn/testing-fixture`、`learn/test-fixtures-in-markets` 判成夹具，却放过夹具提供者报的 `learn/withdrawn-note`；语言首页路由只按编号和类型过滤。新的 `market-first-release` 测试在副本上失败三项：`directory_eth is not a .btn`、博客文章未登记、没有 `sitemap-0.xml`，页脚打出 `["/#markets","/markets/"]`。并发出计划见上表。新加的节点测试在副本上因新模块不存在而加载失败。

### 检查结果（Node 24.15.0，`TMPDIR` 指本会话临时目录）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 第一次 502 项 2 失败（两处测试手写的清单数据没有新字段 `fixtures`，`finishBuild` 改成缺省为空），修后 502 项全过，0 跳过 |
| `pnpm --filter @sairn/website build` | 成功，7 页，`published.json` 5 页，`objects.json` 71 个文件（多了 `sitemap-0.xml`） |
| `pnpm --filter @sairn/website test:dist` | 第一次 156 项 1 失败（`integration-site` 的 f 仍按原文比问答，改成比取数后的文字），修后 156 项全过，0 跳过；G-06 这次没有偶发 |
| `pnpm test:brand` | 退出码 0：终端 8 个文件 64 项（`status-motion-surface-contract` 没有偶发）、官网 502 项、`brand-cross-app` 7 项 |
| `tsc --noEmit -p apps/website/tsconfig.json` | 0 个错误（官网没有类型检查命令，手动跑的） |
| 并发出计划（工作树） | 普通加夹具各三轮，六次全部退出 0，`.release/` 下没有残留 |
| `pnpm memory:test` / `pnpm memory:check` | 12 项全过 / 失败，仍是旧记录引用 Git 忽略的 `apps/terminal/public/charting_library/charting_library.js`（ENOENT），和上一轮相同，不是这一轮的文件 |

### 要协调会话改的契约

- 第 5 节：问答文件的目录名、文件名、市场已登记、译文必须有英文问答、`translatedFrom` 不大于英文 `revision` 都由 D 核对，构建失败时报文件位置；问答里的取数标记渲染成登记值，非易变值计入市场页的 `factsHash`（第 6 节市场页指纹多一项）。
- 第 8 节：合法的站点地图文件除十一个之外，保留旧地址 `/sitemap-0.xml`，内容和索引逐字节相同，不列进索引。
- 第 7 节：出计划的临时构建放在 `apps/website/.release/plan-build-*/`（不再是系统临时目录），每次自己的缓存；带夹具的构建在发布目录另写 `fixture-pages.json`，不属于 `published.json`，发布脚本不读。
- 第 11 节（或第 15 节的 D 部分）：`src/config/deployers.ts` 的 `DEPLOYER_NAMES` 是部署方全称的静态登记，迁移说明在部署方离开快照后用它；和快照不一致时构建失败。
- 第 12 节：市场目录表格里没有单页的行的进终端链接不是按钮，带 `data-directory-link`，是按钮规则唯一的例外。

### 待决

- 夹具正文写进已经登记的页面（例如覆盖 `/blog/` 的正文）只能靠夹具路由的标记查出（B 部分关第 2 条），没有结构上的办法。
- `src/config/` 原来没有部署方全称表，`DEPLOYER_NAMES` 是这一轮新加的，名字照抄快照；放在 `deployers.ts` 还是别处、要不要附来源，待定。
- 契约对旧问答译文的暂留（`translatedFrom` 小于英文时用自己的锚点）和第三轮总处理里「旧译文核对不了锚点就不能暂留」不一致，这里照协调会话的指示按契约暂留。
- F 的 `tests/built/page-rules.mjs` 的 `fixtureLeaks()` 仍按 fixture 字样判（现在只有单元测试调用），属于 F，没有动。
- R4 的写法表仍不穷举（上一轮记下的 `Trade 24 hours, every day`、`24時間取引できます` 仍放过），由两模型核查兜底。
- 合并时注意：C 的问答夹具挪了目录（`fixture-c-alpha` → `fixturedex-pending`），`tests/built/learn-fixture-build.test.mjs` 改了两处路径；另一个代理如果也改了这两个文件，合并代理要按新路径合。

## 集成第 1 轮返工：合回集成分支（2026-11-29 深夜到 11-30）

由工作流脚本派给的合并代理执行。工作树 `.claude/worktrees/site-wave2-integration`，分支 `feat/site-wave2-integration`，头 `482a45a5`。临时文件（`git archive` 出的副本、测试的 `TMPDIR`、构建日志）只放在本会话的 `scratchpad/int-r1-merge/` 下。

### 合并

合并前用 `git -C` 核对：集成头 `482a45a5`，`feat/site-wave2-int-fc` 头 `32f6b299`，`feat/site-wave2-int-db` 头 `bac3d744`，和任务给的一致。

| 顺序 | 分支 | 头 | 合并提交 | 冲突 |
|---|---|---|---|---|
| 1 | `feat/site-wave2-int-fc` | `32f6b299` | `d2561f50` | 无 |
| 2 | `feat/site-wave2-int-db` | `bac3d744` | `47471bce` | 只有这份任务记录：两边各在「独立把关」之后加了一节，按时间先后两节都留（先 FC，后 DB），没有改动内容 |

两边都改过、自动合并的文件：`docs/content-format.md`（FC 改第 5.2、6 节的规则，DB 加第 5 节 D 的核对，段落不重叠）、`tests/built/integration-site.test.mjs`（FC 改 j，DB 改 f 和夹具名单）、`tests/built/learn-fixture-build.test.mjs`（FC 改破坏夹具和报错写法，DB 把问答夹具的路径改成 `fixturedex-pending`）。合并后核对过：`learn-fixture-build` 里用的是 DB 的新路径，全树没有 `fixture-c-alpha` 目录的引用了（只剩夹具里的 `group` 编号 `fixture-c-alpha.what_is`，是需求组名，不是路径）。FC 改的夹具 `learn/fixture-c-guide/{en,ja,de}.md` DB 没有碰。

合并头 `47471bce` 上：单元测试 526 项全过（FC 507、DB 502，共同的 483 项），普通构建成功，`test:dist` 159 项全过，都是 0 跳过。没有文本以外的冲突让测试失败。

### 交叉处逐条

| 交叉处 | 结论 | 处理 |
|---|---|---|
| F 禁止原生 HTML 之后，问答的 HTML | **不一致，已修**。FC 让检查器对问答 `q`、`a` 里的标签和注释报 `structure`，文章和术语在构建里也失败；但问答在构建里没有人拒绝：C 的 `marketQaSchema` 只查取数标记，DB 的 `marketQaProblems` 查位置和锚点，`MarketQa.astro` 把文字转义后原样印出，`<b>Bold</b>` 就以尖括号的样子出现在页面上 | 把检查器的写法挪成 `src/lib/learn/html.ts` 的 `RAW_HTML_IN_TEXT`，检查器改为引用它；C 的 `qaText`（问题和回答共用）加一条：有标签或注释时这个文件不合格，内容同步失败，构建失败。`content-format.md` 第 5.2、5.3、8 节和检查器 README 跟着改 |
| 所有数字默认拒绝之后，问答的问题和回答 | 一致，没改。检查器的 `checkQaNumbers` 对 `q` 和 `a` 都用和文章同一个 `scanNumbers`；同样十个输入（`xyz:XYZ100`、`HIP-3`、`0.045%`、取数标记、`NIFTY 50 xyz:NIFTY`、全角和阿拉伯-印度数字、`24/7`、网址里的数字、`0G`、`2Z`）问答和文章报出的数字完全相同。构建对文章和问答都不查写死的数字（按契约归 F），两边口径一致 | 新测试另钉住：夹具构建读的四份问答文件过检查器的 `structure`、`numbers`、`values` 三条（夹具市场不在快照、夹具文字是英文，`contracts` 和语言检查按设计会报，不在这条里） |
| D 渲染问答取数标记，C 的「识别标记只有一份」 | **不一致，已修**。`content-format.md` 第 6.4 节写明识别标记的实现只有 `markdown.ts` 的 `TOKEN`；DB 的 `qaTextParts` 自己写了一份同样的正则。现在两份相同，但以后改一边另一边就漏 | C 的 `markdown.ts` 新增 `splitTokens()`（用 `TOKEN` 切分），`qaTextParts` 改用它；输出逐项不变（英、德、阿三种语言对照过） |
| FC 不读 `style` 属性，DB 的新检查 | 一致。DB 新加的 `button-rules.mjs`、`markets-html-rules.mjs`、`market-pages.mjs` 都不读行内样式；R5 有意连隐藏文字一起读。CSP 前提测试在合并后的产物上照过 | 检查器 README 里「构建产物上的按语言测试」一节还写着行内 `display:none`、`opacity:0`、`visibility:hidden` 算隐藏，是 FC 漏改的旧说法，改成和上文一致 |
| DB 的 `withoutContractCodes` 只遮真实合约代码，F 的数字检查放行合约代码 | 一致：检查器也只放行快照里有的代码（`context.snapshot.coins`）。DB 还放行「已知部署方前缀:代码」，用在构建产物上（迁移后离开快照的市场），检查器只管稿件，没跟 | — |
| DB 的问答夹具挪目录，FC 改 `learn-fixture-build` | 一致，见上节 | — |
| FC 的 valuesHash 和 DB 的 `qaValues` | 两处都调 `src/lib/values/fingerprint.ts` 的 `valuesHash`，签名没变 | — |

### 测试和修正前的复现

新测试 `apps/website/tests/integration-r1-merge.test.mjs`（4 项），放进三个副本跑：

| 副本 | 结果 |
|---|---|
| `482a45a5`（`git archive`） | 2 过 2 败：「schema 拒绝问答里的 HTML」失败（`<b>Bold</b> answer.` 被接受）；「问答渲染用 C 的 `TOKEN`」失败（没有 `splitTokens`）。「schema 和检查器一致」通过，因为那时两边都不拒绝；「夹具问答过 F 的规则」通过，是钉住现状 |
| 合并头 `47471bce` | 1 过 3 败：前两项之外，「一致」也失败（检查器报、schema 不报），`qa.ts` 里有自己的标记正则 |
| 修正后 `984c7dc8` | 4 项全过 |

输入：`<b>Bold</b> answer.`、`An answer with a line<br/>break.`、`An answer <!-- editorial note --> with a comment.`、`An answer that closes a tag</span>.`、`<img src="x" alt="">`、`<a href=/risk/>the risk disclosure</a>`、`<details open>More</details>` 必须被拒绝；`Fees are {{value:fee.taker.base}} of the order value.`、`a < b holds when the mark is below the index.`、`Less than <3 is not a tag.`、`Arrows -> and <- are text.` 必须通过，问题和回答各跑一遍，schema 和检查器的结论逐条相同。

### 检查结果（Node 24.15.0，`TMPDIR` 指本会话临时目录，修正后的代码）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 530 项，530 过，0 失败，0 跳过（含 D 的 `market-pages-build`、B 的 `i18n-site-build` 两套夹具构建） |
| `pnpm --filter @sairn/website build` | 成功，7 页；`published.json` 5 个可索引页面，`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 159 项，159 过，0 失败，0 跳过（含 `learn-fixture-build`、`integration-site` 的全提供者夹具构建和夹具计划构建、`bidi-ar` 的 Chromium 断言、G-06） |
| `pnpm test:brand` | 退出码 0：`brand:check`、`og:check` 通过；终端 vitest 8 个文件 64 项（含 `status-motion-surface-contract`）；官网 530 项；`brand-cross-app` 7 项 |
| `tsc --noEmit -p apps/website/tsconfig.json`（根目录的 tsc 5.7.2，官网没有类型检查命令） | 3 个错误，都不是这一轮的文件：`apps/terminal` 的两个模块别名找不到，`src/lib/publication/navigation.ts` 的 `flatMap` 类型。`482a45a5` 的副本上同样有 navigation.ts 这一条（行号 64），DB 分支 `bac3d744` 的副本上也有，不是合并带来的；DB 记录里写的「0 个错误」这次没有复现 |
| `pnpm memory:test` / `pnpm memory:check` | 12 项全过 / 失败，仍是旧记录引用 Git 忽略的 `apps/terminal/public/charting_library/charting_library.js`（ENOENT），和前几轮相同 |

G-06 和 `status-motion-surface-contract` 这次都没有偶发失败。

### 普通构建的 dist/ 与 482a45a5 的比较

`482a45a5` 的副本做普通构建（发布目录指到临时目录），和修正后的普通构建逐文件比（`diff -rq`）：

- 新增 `sitemap-0.xml`：DB 保留的旧地址，内容和 `sitemap-index.xml` 逐字节相同（`cmp` 核对过）。
- `index.html` 不同：只有两组图标的文件名（`xyz--SKHX`/`SKHY`、`xyz--CL`/`BRENTOIL`）。两组各自内容相同的 SVG 在两次构建之间换名，是已知的旧行为；把四个文件名换成同一个占位后 `index.html` 逐字节相同，对应的 SVG 文件 `cmp` 也相同。
- 其余 HTML、CSS、站点地图逐字节相同。
- 发布目录（不在 `dist/` 里）：`published.json` 只差 `builtAt`、`commit`（副本不是 git 仓库，为 null）和首页的 sha256（同上图标名）；`objects.json` 差图标路径、首页大小和摘要，以及多出的 `sitemap-0.xml`。

普通构建不生成文章、术语和市场页，所以这一轮 FC、DB 对它们的改动和本节的修正都不出现在普通产物里，只在夹具构建上体现（上表的产物测试）。

### 留给协调会话

- 契约要补（研究仓库，不在这个分支的范围）：第 5 节问答「不写 HTML」从只由检查器报，改成「C 的单文件校验让构建失败、检查器报 `structure`，两边一个写法」；第 4.2 节或 content-format 第 6.4 节「识别标记只有一份」把 D 的问答渲染也算进去（`splitTokens()`）。两个修复代理各自列的契约改动照旧有效，合并没有改变它们。
- 数字规则遇到登记表里的市场名：`xyz:SP500`、`xyz:KR200`、`xyz:JP225` 的名称是 `S&P 500`、`Korea 200`、`Japan 225`。F 的放行只有取数标记、登记算例、快照合约代码和 `HIP-1/2/3`，所以这些市场的问答（问题来自词库，比如「what is the s&p 500 perpetual」）写不出市场名，`NIFTY 50` 同理。要不要把登记表里的市场名当作名称放行（像 `HIP-3`），或给市场名一个取数编号，要负责人定；这次没改 F 的规则。
- 问答旧译文的暂留口径：DB 照契约，`translatedFrom` 小于英文 `revision` 时用自己的锚点暂留；FC 对文章新加了 `stale-unverifiable`（核对不了就不能暂留）。问答没有有效期表，现在不报这一条，两边是否要统一待定。
- `navigation.ts` 的类型错误（`482a45a5` 之前就有）没有修，官网也没有类型检查命令；要不要修、要不要加检查，待定。
- 两个修复代理的待决问题照旧（FC 8 条、DB 6 条，见上面两节），合并没有解决也没有加重它们。

## 集成第 1 轮返工：独立把关（2026-11-30）

由工作流脚本派给的把关代理执行，对象是集成分支头 `3689159c`。临时文件、`git archive` 出的副本（`3689159c` 和 `482a45a5` 各一份）、测试的 `TMPDIR` 只放在本会话的 `scratchpad/int-r1-gate/` 下；变异都在副本里做，工作树里只留下面这个修正提交。

### 范围核对

- `git diff --name-only 53a62b6b...HEAD` 的文件只在 `apps/website/`（285 个）和 `docs/work-memory/`（5 个）下；没有 `package.json`、锁文件、`apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/`。
- `git ls-remote --heads origin` 里没有第二波的任何分支。

### 评审输入逐条复验（合并后的代码）

| 评审 | 原输入 | 同类的新输入 | 结论 |
|---|---|---|---|
| B 重要 1 | 名字带 fixture 的正式文章 `learn/testing-fixture` 首发 | 同时首发 BTC 英语、加第一篇博客，跑**全部** `test:dist` | **未全关，已修**：普通构建成功，但 F 的 `locale-page-rules` 仍按 fixture 字样报 `learn/testing-fixture/index.html: named after a fixture`、`learn/index.html`、`sitemap-en.xml`；改名为 `reading-the-taker-rate` 后，C 的 `learn-fixture-build` 目录测试仍失败（夹具构建也构建已发布的正式文章，测试写死了夹具清单） |
| B/D 阻断 | BTC 英语首发后 `directory_eth is not a .btn` | 同上全量产物测试 | 已关：`buttons`、`markets`、`i18n-site`、`integration-site` 全过 |
| C 重要 1 | `id="Nov 28&comma; 2026"` 造重复 ID | 夹具构建 | 已关：原生 HTML，`RawHtmlError` 构建失败 |
| C 重要 4 | `<a href="/blog/?q={{value:brand.name}}">` | 术语稿里的 `<kbd>` | 已关：两者都构建失败 |
| D 重要 1 | 问答在 `not-btc/en.json`；`translatedFrom: 1` 用 `qa-review-different` | `eth/`、`BTC/` 目录，`ko` 文件名为 `ja.json`，锚点子集，未登记的 ATOM，多一层目录 | 已关：`marketQaProblems` 每条都报文件位置 |
| D 重要 4 | `leverage:25X.` | `leverage:25 X.`、`fee x2:40X now` | 已关：都报 R5（另见次要：`xyz:25X` 这种已知部署方前缀加不存在的代码会被遮掉） |
| F 阻断 1 | `<div>N<div hidden>…</div>o KYC</div>`、`<p style="display:none">No KYC</p>` | `N&shy;o KYC`、`No&#x200B;KYC`、`No&#x2060; KYC` | 原输入已关（`structure`）；**新输入放行，已修**：禁用写法没有去掉浏览器不显示的格式字符 |
| F 阻断 2 | `0.045 percent`、`6 months`、`3 standard contracts`、`₹ 500 or 20 euros`、`0.045&nbsp;&nbsp;&percnt;`、`Reading time: 8 minutes…`、`本文介绍了10张合约…` | 全角、阿拉伯-印度、天城文、泰文、数学粗体数字，上标、分数、带圈数字、键帽、`&#50;`、`1e3`、`.045`、表格、链接文字、小节标题；**段落里的 `{#0.5% of 1000 USD}`** | 都报，**只有 `{#…}` 放行，已修**：检查器把任何 `{#…}` 当锚点抹掉，但段落里的 `{#…}` 原样显示在页面上（夹具构建核对过） |

原生 HTML 另外逐个试过（检查器和构建同一个插件）：块级、行内、注释、`<br>`、自闭合 `<img/>`、大写 `<DIV>`、`<details>`、`<script>`、`<style>`、自定义元素、`<svg>`、处理指令、CDATA、`<!DOCTYPE>`、表格单元格、列表、引用、链接文字、标题里、只有闭合标签，全部报 `structure`；行内代码、反斜杠转义、`&lt;b&gt;`、自动链接 `<https://…>`、代码块通过。问答的 `RAW_HTML_IN_TEXT` 放过 `<!DOCTYPE`、`<![CDATA[`、`<?php`，和文章的口径不一，已修。

### 修正（`93f45e34`）

- `scripts/content-rules/checker.mjs`：数字规则不再抹掉 `{#…}`（标题的锚点 `document.mjs` 本来就从文字里去掉了）；禁用写法和功能词按去掉 `\p{Cf}` 的文字查，行号按原文位置换算；`CHECKER_LOGIC_VERSION` 改为 6。
- `src/lib/learn/html.ts`：`RAW_HTML_IN_TEXT` 加上声明、CDATA 和处理指令；顺手把被合并挤开的 `UNSEEN` 注释放回原处。
- `tests/built/page-rules.mjs` 的 `fixtureLeaks()` 多一个可选的 `real`；`locale-page-rules.test.mjs` 从 `published.json` 取正式页面（源目录在 `src/content/` 下的文章、术语，登记表里的市场），这些页面的文件名、地址和市场代码不算 fixture 字样，别处的字样照报。
- `tests/built/learn-fixture-build.test.mjs` 的目录测试去掉来自 `src/content/` 的条目，西语、简中目录页「不存在」的断言只在没有该语言正式文件时成立。
- 文档：`scripts/content-rules/README.md`、`docs/content-format.md` 第 5.2 节。
- 新测试 `tests/integration-r1-gate.test.mjs`（5 项，最后一项在网站副本里首发 BTC 和 `learn/testing-fixture`、普通构建，再跑 `learn-fixture-build`、`locale-page-rules`、`learn-no-fixtures`、`integration-site`、`buttons`、`markets` 六个产物测试）。在 `482a45a5` 和 `3689159c` 的副本上各跑一次：都是 5 项全败（`{#…}` 的数字报 `[]`、`N&shy;o KYC` 报 `[]`、`<!DOCTYPE` 不算 HTML（`482a45a5` 还没有这个模式）、`fixtureLeaks` 报 5 条、产物测试失败）；修正后 5 项全过。

### 检查结果（Node 24.15.0，修正后的代码）

| 命令 | 结果 |
|---|---|
| 修正前 `3689159c`：`test` / `build` / `test:dist` | 530/530、0 跳过 / 退出 0 / 159/159、0 跳过 |
| `pnpm --filter @sairn/website test` | 535 项，535 过，0 失败，0 跳过（含 D、B 的夹具构建和本节的首发副本构建） |
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面，`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 159 项，159 过，0 失败，0 跳过（含 `learn-fixture-build`、`integration-site` 的夹具构建，G-06 通过） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项（`status-motion-surface-contract` 通过），官网 535 项，`brand-cross-app` 7 项 |
| 首发副本（BTC 英语、`learn/testing-fixture`、第一篇博客）全量 `test:dist`，修正前 | 159 项 157 过 2 败（上表 B 重要 1 的两条）；`reading-the-taker-rate` 158 过 1 败 |

G-06 和 `status-motion-surface-contract` 这次都没有偶发失败。

### 留给协调会话

- 契约第 5 节「问答不写 HTML」的写法清单加上声明、CDATA、处理指令。
- 次要，没改：图片的 `alt`、链接的 `title` 里的数字不报（读屏会读）；`withoutContractCodes` 把「已知部署方前缀:不存在的代码」整段遮掉，`up to xyz:25X` 不报 R5；正式文章标题或正文里有 fixture 这个英文词时，F 的夹具检查仍会报。

## 集成第 2 轮返工：F 与 C 部分（2026-11-30）

由工作流脚本派给的 FC 代理执行，工作树 `site-int-fc`，分支 `feat/site-wave2-int-fc`，从集成分支 `d2a2a6a2` 开出；D 和 B 部分由另一个代理在别的工作树并行改，之后由合并代理合回。评审原文读自研究仓库被忽略的 `.automation/drafts/reviews/int2-f.md`、`int2-c.md`，以及 `int2-d.md` 里分给本部分的两条（带数字的登记市场名、引号里的数字）。处理方式照协调会话定的 13 条，只补漏口，不放宽。临时文件、`git archive` 出的 `d2a2a6a2` 副本和测试的临时目录只放在本会话的 `scratchpad/int-r2-fc/` 下。没有改 `src/lib/markets/`、`MarketQa.astro`、`scripts/content-rules/market-pages.mjs`。

### 逐条

| 评审 | 结论 | 处理 |
|---|---|---|
| F 阻断 1、D 重要 2：引号、撇号后的数字，形似取数标记的文字 | 成立 | `numbers.mjs` 的数字写法去掉对前一个字符的限制（只保留「字母或数字后面的 `-`、`+` 是连字符不是正负号」，日期 `2027-03-31` 仍读成三段）；`checker.mjs` 的 `numberView()` 改为先在读者看到的原文上认出合法取数标记、快照里的合约代码和专名，只把这几段空掉，再做 NFKC，所以 `｛｛0.045%｝｝`、`{&#8203;{0.045%}&#8288;}` 照报 |
| F 阻断 2、C 重要 3：H3 的可见后缀；H3 以下的锚点；最终 id | 成立 | 判断哪个 `{#…}` 挪进 id 的逻辑抽成 `structure.ts` 的 `headingAnchor()`，`applyAnchors()` 和 `readRenderedStructure()` 都调它；检查器先调 `applyAnchors()` 再解析 DOM，`document.mjs` 不再自己猜锚点。所有级别的显式锚点按 H2 的同一套规则查（格式、模板保留、`qa-`、唯一）。检查器照构建调 `checkFinalIds()`，模板 id 从 `.astro` 源文读 |
| F 阻断 3：U+034F、U+FE0F 拆词 | 成立 | 禁用写法、功能词和数字前去掉 `Default_Ignorable_Code_Point` 和 `\p{Cf}`；不因这些字符拒稿 |
| F 重要 1：旧译文的 `stale-unverifiable` 太窄；旧表放行新稿 | 成立 | 有效期表任何一条事实（不论关键与否、有没有 `numbers`）锚定的小节在旧译文里没有，或带 `--against` 时译文的 H2 锚点不在英文稿里，报一条 `stale-unverifiable`（列出全部原因）。带 `--facts` 时表的 `revision` 不等于当前英文稿（`--against` 的或检查的就是英文稿）就报用法错误、退出 2；表里没写 `revision`（流水线的完整核查表）时不比，记入待决 |
| F 重要 2、3：外部样式表藏起的风险句；`inert` 的条款链接 | 成立 | 新增 `tests/built/browser-visibility.mjs`、`locale-page-browser.test.mjs`：每个页面在 Chromium 里打开，风险句元素 `checkVisibility()`（含透明度和 `visibility`），受限说明可见，§2.2 链接可见、不在 `inert` 子树、`focus()` 拿得到焦点、中心点命中自己或后代。静态检查保留。测试同时证明 `class="hidden"`、`inert`、整页遮罩静态检查都放行而浏览器检查报出 |
| F 重要 4：es/fr/de 的短英文风险句 | 成立 | `shortTextProblems()`（词典和页脚说明都走它）要求至少两个不同的、英语里不写的本语言虚词（`writing.mjs` 的 `nativeOnlyWords()`、门槛 `minNativeWordsInShortSentence: 2`，计入 `rulesVersion`）。为了让原有的西语正例「Hyperliquid ofrece mercados HIP-3 sobre BTC; …」不误报，三种语言的虚词表各补了一组介词（`sobre`、`entre`、`über`、`chez` 等）；现有九份词典全部通过 |
| F 重要 5、D 重要 1：带数字的指数名；HIP-3 紧挨汉字 | 成立 | 注册表里每个市场带数字的完整显示名（`S&P 500`、`Korea 200`、`Japan 225`、`NIFTY 50`、`XYZ100`，含本地名）由 `numberNames()` 从 `MARKET_REGISTRY` 生成，按完整名整体匹配；`HIP-1/2/3` 仍写在 `numbers.mjs`，README 写明改动走代码评审。专名两边只禁止拉丁字母、数字和下划线，「这是HIP-3的市场」「HIP-3の市場」「HIP-3의 시장」不报。`\b50\s*[×x]` 拦「NIFTY 50 XYZ」没改 |
| F 次要 1：有序列表起始数字 | 成立 | `document.mjs` 把 `<ol start>` 的值作为一行读进正文 |
| F 次要 2：指纹漏掉代码改动 | 成立 | 删掉手工的 `CHECKER_LOGIC_VERSION`；`rulesVersion` 计入 `ruleSourceDigests()`：`scripts/content-rules/` 下所有 `.mjs`、`.json`（含清单）、`markdown-options.mjs`，以及检查器调用的 C 的 `structure.ts`、`markdown.ts`、`html.ts`、`html-entities.json`、`aliases.ts`、`template-ids.ts` 和 `fingerprint.ts` |
| C 重要 1：未生成的相关页改变指纹 | 成立 | `buildContentReport()` 的结果多一个 `settleFingerprints(publication, providerId)`，`learn`、`learn-fixtures` 两个提供者在 `onResolved` 里调它，按 `publication.isGenerated()` 只计本语言最终生成的相关页标题 |
| C 重要 2：自动链接地址里的取数标记 | 成立 | `markdown.ts` 的 `addressTokenProblems()`：`href`、`src` 里原样或百分号编码的标记都报，构建（`checkRenderedHtml()`）和检查器（`values`）同一个函数；`/blog/?q=%7B%7B` 照旧通过 |
| C 重要 4：问答字符引用重复转义；`x <y and …` 误报 | 成立 | `html.ts` 的 `decodeHtml()` 换成完整的 HTML 命名字符引用表（2,231 条，`html-entities.json`，从 `entities` 包的解码树生成、逐条和 jsdom 核对；`&fork;` 一名用 JSON 转义写，免得 `copy-contract` 把它当文案）和浏览器的数字引用规则；`splitTokens()` 的文字段先解码，D 的模板照旧按文字印，只转义一次。原生 HTML 改用 `rawHtmlIn()`：CommonMark 的完整标签定义，问答里标签名、属性名的首字可以是任何文字的字母（`<x-café>` 拒绝）；schema 和检查器都调它，检查器也按解码后的文字查问答 |
| C 重要 5：别名去重口径 | 成立 | 新增 `src/lib/learn/aliases.ts`（去首尾空白、NFC、查重），schema 和检查器同用 |
| C 次要 1：模板扫描器 | 成立 | 属性展开只在标签的属性位置认；对象字面量按顶层逗号拆属性，字符串里的 `id:` 不算，同一对象有两个 `id` 取最后一个 |
| C 次要 2：文档与入口；原生 HTML 行号 | 成立 | `docs/content-format.md`：首段前的注释不再列为可用；下划线写的 H2 照 `##` 处理、要锚点；别名、问答解码、自动链接、H3 锚点照新口径写。`markdown-options.mjs` 的 `RawHtmlError` 按原文件行号报（`bodyLineOffset()` 按 Astro 的 front matter 写法算出正文前的行数） |

评审表里标「部分关」、但不在协调会话 13 条里的两处没改，记入待决：`[Risk][]` 这类未定义引用原有的诊断消失；`esmEntry()` 按固定顺序挑条件、包目录仍从 `require.resolve()` 起步。

### 测试和修正前的复现

- 新测试 `tests/integration-r2-fc.test.mjs`（18 项），评审里的每个具体输入都在里面；新函数在测试内动态导入，文件在旧代码上也能加载。在 `d2a2a6a2` 的 `git archive` 副本（`node_modules` 指向本工作树）上跑：**18 项全败**，都是断言失败或新接口不存在（`ruleSourceDigests`、`settleFingerprints`）；修正后 18 项全过。
- `tests/built/locale-page-browser.test.mjs`（2 项）是新增的浏览器检查本身，旧代码没有对应物；用 `d2a2a6a2` 的静态 `riskSentenceProblems()`、`restrictedNoticeProblems()` 读本次构建的首页、加上 `class="hidden"` 或 `inert` 后，两者都返回 `[]`，证明静态检查看不出。
- 跟着改的旧测试：无。为保留原有正例补了虚词表；`stale-unverifiable` 每篇只报一条，原有两项计数断言照旧成立。

### 检查结果（Node 24.15.0，修正后的代码）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 553 项，553 过，0 失败，0 跳过 |
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面，`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 161 项，161 过，0 失败，0 跳过（含 `learn-fixture-build`、`integration-site`、`bidi-ar` 的夹具构建和新的 Chromium 检查；G-06 通过） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项（`status-motion-surface-contract` 通过），官网 553 项，`brand-cross-app` 7 项 |

G-06 和 `status-motion-surface-contract` 这次都没有偶发失败。

### 留给协调会话

- 契约：第 4.4 节写明检查器带 `--facts` 时要求表的 `revision` 等于当前英文稿；第 4.2 节旧译文暂留的条件改为「小节都还在当前英文稿里」；第 5 节问答的原生 HTML 定义改为 CommonMark 的完整标签、标签名首字可为任何字母，并写明页面按浏览器规则解码字符引用后显示；第 9 节 `rulesVersion` 改为含规则源文件的内容哈希；B 骨架 `onResolved` 的说明加上「提供者可以在这里定下自己页面的指纹」（`src/lib/publication/types.ts` 归 B，本部分没改）。
- 要和 D+B 代理对齐：`splitTokens()` 的文字段现在是解码后的，D 的 `qaTextParts()` 不用改，但最好在 D 的产物测试里加一条 `A &copy; B &amp; C.` 显示成「A © B & C.」；D 自己的问答检查若另有 HTML 判定，改调 `rawHtmlIn(text, { anyLetter: true })`。
- 待负责人：`\b50\s*[×x]` 拦「NIFTY 50 XYZ」；注册表专名的大小写现在不分（`nifty 50` 也放行），要不要改成区分；合约代码在汉字、假名旁边（`xyz:SP500の価格`）认不出、里面的数字照报。
- 待决：表里没写 `revision` 的完整核查表要不要也拒；未定义引用 `[Risk][]` 的诊断；`esmEntry()` 的条件顺序。

## 集成第 2 轮返工：D 和 B 部分（2026-11-30）

由工作流脚本派给的返工代理执行（DB 部分），工作树 `site-int-db`，分支 `feat/site-wave2-int-db`，从集成分支的 `d2a2a6a2` 开出；F、C 的部分由另一个代理在 `site-int-fc` 同时做，之后由合并代理合回。评审原文是协调会话存的 `int2-d.md`、`int2-b.md`。临时文件、`d2a2a6a2` 的 `git archive` 副本只放在本会话的 `scratchpad/int-r2-db/` 下。

### 逐条结论和处理

| 评审 | 结论 | 处理 |
|---|---|---|
| D 重要 1（带数字的登记市场名）、D 重要 2（引号里的数字） | 按代码成立（`numbers.mjs` 的专名表只有 HIP-1/2/3，数字起点的后视排除了 `'` `’`） | 按分工归另一个代理，这边没改 |
| D 重要 3 问答锚点和空问答 | 成立 | `src/lib/markets/qa.ts`：`qaItemIds()`、`QA_BLOCK_IDS` 是模板写的全部问答 id，`MarketQa.astro` 改用它；一页上的 id（含 `-title`）撞了、`q` 或 `a` 去掉 C 的 `UNSEEN` 后没有可见文字（取数标记算可见），都让构建失败，所以进不了 `answers` |
| D 重要 4 R4 | 成立 | `tests/markets-html-rules.mjs` 的 `ownText()` 在 F 的 `BLOCK_ELEMENTS`（`scripts/content-rules/document.mjs`）前后都插入边界 |
| D 重要 5 R5 | 成立 | `scripts/content-rules/market-pages.mjs`：`×` 加数字不论前后是什么都报；字母 `x` 只在词中和数中（`max25`、`0x25`、`25xl`）不算，前面是任何标点都报 |
| D 次要 1 `<x-café>` | 成立 | `marketQaProblems()` 在 C 的 `RAW_HTML_IN_TEXT` 之外再拒 `<` 或 `</` 后紧跟任何文字的字母（`\p{L}`）；C 的共用模式由另一个代理改，两边口径相同，合并后这里的补充可以去掉 |
| D 次要 2 R10 日期 | 成立 | `NUMBER_IN_STRING` 不再因为挨着连字符就放过数字：字母加连字符后的数字（`py-2`）和挨着字母的数字仍算类名；`2028-10-02` 报 |
| B 重要 1 按字样认夹具 | 成立 | 删掉 `fixtureLeaks()`（F 的 `page-rules.mjs`）里的 fixture 字样、`learn-no-fixtures` 的 `fixture-c-` 和标题清单、`markets.test.mjs` 的夹具文字清单；`markets.test.mjs` 改按 D 的夹具提供者的页面路径查全部文件；bidi 页自己的标记照旧 |
| B 重要 2 博客文章页 | 成立 | `astro:build:done` 的 `assets` 里 `/404`、`/blog`、`/blog/[...slug]` 三个路由的产物写进 `published.json` 的新字段 `staticPages`（带 `sha256`）；`checkRegisteredHtml()` 默认读它，`checkStaticPages()` 核对每项在不收录的现有页面上或其下、是 noindex、指纹一致；删掉 `blogPostFiles()` 和 `UNLISTED_STATIC_FILES` |
| B 重要 3 全提供者清单接到文件和对象 | 成立 | `integration-site.test.mjs` 用合并夹具构建的 `fixture-pages.json` 对普通构建跑整套 `checkNoFixtures()`；后半句「已登记博客页上的夹具正文覆盖」由 `staticPages` 的 `sha256` 查出（只改 `objects.json` 时） |
| B 重要 4 两代清单 | 成立 | `finishBuild()` 先查三个目标、先判普通构建的夹具页、先算完三份；`replaceReleaseFiles()` 写临时文件，改名前再查，依次改名，`objects.json` 最后 |
| B 次要 1 按钮豁免 | 成立 | `button-rules.mjs`：只认行的最后一格、槽位等于 `directory_<coinSlot(行的市场)>`，空后缀、别的市场、没有市场代码的行都拒 |
| B 次要 2 出计划 | 成立 | 打印自己的目录，收到 `SIGINT`/`SIGTERM`/`SIGHUP` 时删掉再退出（128 加信号编号）；`.release` 落在 `dist/` 里（`liesInside()`，按设备号和 inode）时退出 1 |
| B 次要 3 站点地图 | 成立（和契约不一致） | 按协调会话的决定保留 `/sitemap-0.xml`，契约第 8 节由协调会话改 |
| B 次要 4 部署方静态表 | 成立 | `catalog.ts` 的 `historicDeployerOf()` 和 `markets-html-rules.mjs` 的 `marketFacts()` 都用 `Object.hasOwn` |

「行内第一格」一句：评审的输入是把 BTC 链接插进 ETH 行的第一格并预期被拒；模板本身把目录链接放在行的最后一格（`MarketGroup.astro`），照「只认第一格」做会拒掉真实的 ETH 链接，所以实现成「只认模板放链接的那一格，即最后一格」，评审的输入照样被拒。

### 修正前的复现（`d2a2a6a2` 的副本）

- 新测试 `tests/market-review-int2.test.mjs` 6 项全败（问答三条的构建都成功、R4 返回空、`leverage:×25.` 不报、`constructor:SYN1` 不报错）；`market-template-source.test.mjs` 新的一项失败（`{"2028-10-02"}` 不报）。
- 新测试 `tests/i18n-review-int2.test.mjs` 8 项全败（注入夹具数组后 `published.json` 已换；`fixture-pages.json` 是目录或链接时清单已换；没有 `replaceReleaseFiles`、`staticPages`；ETH 行第一格的 BTC 链接通过；出计划没有这个行为；`.release` 链到 `dist/` 时出计划成功）。另手工在副本里起一次出计划，目录建好后发 `SIGTERM`，`.release/plan-build-*` 留着。
- 新测试 `tests/integration-r2-release.test.mjs`（网站副本里首发 BTC、三篇标题或编号带 fixture 的正式文章、评审的两篇博客）在副本上失败 3 项：`locale-page-rules` 报四页 `carries the word fixture`，`learn-no-fixtures` 报 `fixture-c-`，`i18n-site` 报 `blog/nested-review/index.html` 未登记。
- 普通 `dist/` 加 `/markets/fixturedex-stocka/probe.txt` 并重算 `objects.json`：原有的 `i18n-site`、`integration-site` 各项照样通过；新加的两项和 `markets.test.mjs` 新的一项报出这个文件（试完删掉，重新构建）。
- `market-pages-build.test.mjs` 新加的三项（夹具内容副本的构建、页面 id 唯一、已构建股票页上的 R4/R5）没有在副本上跑（要两次整站构建）；它们用的检查函数在副本上的失败已由上面的 node 测试证明。

### 检查结果（Node 24.15.0，修正后的代码）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面、`staticPages` 2 项（`/404`、`/blog`），`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 160 项，160 过，0 失败，0 跳过（G-06 通过） |
| `pnpm --filter @sairn/website test` | 554 项，554 过，0 失败，0 跳过（含 D、B 的夹具构建、两次网站副本首发构建） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项（`status-motion-surface-contract` 通过），官网 554 项，`brand-cross-app` 7 项 |

G-06 和 `status-motion-surface-contract` 这次都没有偶发失败。

### 留给协调会话和合并代理

- 契约第 7 节：`published.json` 多一个 `staticPages`（`[{ key, route, file, sha256 }]`）；出计划打印自己的目录、被信号中断时退出码 128 加信号编号、`.release` 落在 `dist/` 里时退出 1。第 5 节：问答模板由锚点派生的 id 一页内唯一、问答要有可见文字、`<` 后紧跟字母即标签。第 12 节：目录链接的豁免只在行的最后一格、槽位 `directory_<coinSlot(市场)>`。第 8 节的站点地图由协调会话改。
- 合并时注意：`tests/built/page-rules.mjs` 和 `tests/built/locale-page-rules.test.mjs` 是 F 的文件，这边只删了 `fixtureLeaks()` 的字样部分；`qa.ts` 的 `LETTER_TAG` 和另一个代理改的 C 的共用模式口径相同，合并后可以只留共用的；C 的 `docs/content-format.md` 第 5.2 节没有改。

## 集成第 2 轮返工：合回集成分支（2026-11-30）

由工作流脚本派给的合并代理执行，工作树 `site-wave2-integration`。临时文件、`git archive` 出的 `d2a2a6a2` 和 `a1bfc40c` 副本（`node_modules` 链到本工作树）、测试的 `TMPDIR` 只放在本会话的 `scratchpad/int-r2-merge/` 下。没有推送、没有开 PR、没有合并到 main。

### 合并

- 合并前用 `git -C` 核对：集成分支头 `d2a2a6a2`，`feat/site-wave2-int-fc` 头 `00e962d1`，`feat/site-wave2-int-db` 头 `b982bebe`，两条分支的分叉点都是 `d2a2a6a2`。
- `28cb569e`：`--no-ff` 合并 F 与 C 部分，没有冲突。（第一次用 `merge:` 开头的提交信息被 commitlint 拒了，改用前几次合并的 `chore(website): merge …` 写法。）
- `a1bfc40c`：`--no-ff` 合并 D 与 B 部分。代码没有文本冲突：两边都改了 `tests/built/page-rules.mjs`，F 与 C 改的是 `shortTextProblems()`（es/fr/de 要两个本语言虚词），D 与 B 删的是 `fixtureLeaks()` 的 fixture 字样和 `real` 参数，改动不在同一处，自动合并；F 与 C 没有在别处用 `real` 参数调 `fixtureLeaks()`。唯一的冲突在这份记录：两边各追加了一节、各自的「检查结果」表和「后续与替代关系」。处理：两节都留，各带自己的检查结果表；「后续与替代关系」合成一段。

### 交叉处逐条

| 交叉处 | 合并后的情况 | 处理 |
|---|---|---|
| 问答的原生 HTML：C 的 schema 和 F 的检查器用 `rawHtmlIn(…, { anyLetter: true })`（CommonMark 完整标签，名字首字可为任何字母），D 的 `qa.ts` 另有 `LETTER_TAG`（`<` 或 `</` 后紧跟字母就算） | 不一致：`x <y and y stays positive.`（C 重要 4 评审点名的误报）schema 和检查器放行，D 的目录检查让构建失败 | `qa.ts` 删掉 `LETTER_TAG`，改用 C 导出的 `RAW_HTML_IN_QA`（就是 `rawHtmlIn` 的 any-letter 模式）。D 的测试里评审的输入（`<x-café>`、`<é>`、`</é>`、`<日本>`、`<b>`、`<br/>`）照样拒，`a < b`、`<3`、`1 <= 2` 照样过 |
| 问答没有可见文字：D 的构建按 `hasVisibleText()` 拒（去掉 C 的 `UNSEEN` 后什么都不剩） | 合并后 `splitTokens()` 先解码（F 与 C 部分），所以 `&#8203;`、`&nbsp;` 这类字符引用也被认作看不见，和页面一致；但检查器只查 `trim()` 后非空，`\u200B`、`&#8203;`、`&nbsp;` 都通过，构建却失败 | 检查器对问答调 D 的 `hasVisibleText()`，报 `structure`，带行号 |
| 问答派生 id：D 的构建拒 `qa-x` 和 `qa-x-title` 同文件（两个 `id="qa-x-title"`） | 检查器只查锚点本身重复，放行 | 检查器调 D 的 `qaItemIds()`、`QA_BLOCK_IDS`，信息和构建的一字不差，报 `structure`。`src/lib/markets/qa.ts` 加进 `ruleSourceDigests()`，计入 `rulesVersion` |
| D 的产物测试「派生 id 撞车、无可见文字、非 ASCII 标签让构建失败」 | 合并后失败：C 的 schema 现在先拒 `<x-café>`（Astro 报 `InvalidContentEntryDataError`），构建走不到 D 的目录检查，测试等的 D 的四条信息都不出现。网站单元测试 18 项失败都是它（另外 17 项是在法律变更副本里重跑市场测试的外层测试） | 拆成两次构建：派生 id 和无可见文字（加一条只有 `&#8203;` 的回答）等 D 的信息；`<x-café>` 等 schema 的信息 |
| F 与 C 代理的待决 1：`splitTokens()` 交给 D 的模板的是解码后的文字 | D 的 `qaTextParts()` 不用改；没有产物测试 | 新增产物测试：夹具股票页的问答加 `A &copy; B &amp; C.` 和 `x <y and y stays positive.`（英文、日文两份都加，免得译文锚点不齐），页面上显示成「A © B & C.」和原文，HTML 里 `&amp;`、`&lt;` 各只转义一次 |
| 所有数字默认拒绝后问答的回答 | 检查器按解码后的问答文字查数字：`The fee is 500 dollars.`、`It is '500'.`、`It is &#53;00 dollars.`、`It is 5\u034F00.` 在问答回答里都报 `numbers`（本次手工核对；引号一项 F 与 C 的测试已覆盖）。构建本来就不按数字拒稿（文章也一样，数字规则是检查器的），没改 | 无 |
| D 与 B 代理的合并提示：`page-rules.mjs`、`locale-page-rules.test.mjs` | 见上「合并」，没有交叉 | 无 |
| D 与 B 代理的待决：C 的 `docs/content-format.md` 第 5.2 节没写新的问答规则 | 原生 HTML 和解码已由 F 与 C 部分写进；派生 id 唯一、要有可见文字没写 | 第 5.2 节补这两条；`scripts/content-rules/README.md` 补检查器的这两条和 `rulesVersion` 的新源文件 |

### 测试和修正前的复现

- 新测试 `tests/integration-r2-merge.test.mjs`（4 项）：16 个问答输入上构建（schema 加 D 的目录检查）和检查器的取舍逐条相同；检查器的信息和构建的相同；D 的目录认作 HTML 的正好是 `rawHtmlIn(…, { anyLetter: true })` 认的（14 个输入）；`rulesVersion` 含 `qa.ts`。在修正前的合并头 `a1bfc40c` 的副本上：**4 项全败**（第一项败在 `x <y` 被构建拒，第二项败在检查器不报派生 id，第三项败在 `x <y`，第四项 `qa.ts` 不在指纹里）。在 `d2a2a6a2` 的副本上整个文件加载失败（没有 `ruleSourceDigests`），算 1 项失败。修正后 4 项全过。
- `tests/market-pages-build.test.mjs`：拆开的两项是测试本身的修正（原来那一项在 `a1bfc40c` 上失败，见上表），在 `a1bfc40c` 副本上两项都过；新加的「解码一次、`<y` 是文字」在 `a1bfc40c` 副本上**失败**（构建报 `the answer of qa-review-less holds HTML ("<y and y stays positive.")`，英文、日文两份），修正后通过。
- 评审里的每个具体输入：问答这几条（`<x-café>`、`qa-review-btc`/`qa-review-btc-title`、U+200B、`x <y and y stays positive.`、`A &copy; B &amp; C.`）都进了上面两个文件。

### 检查结果（Node 24.15.0，`TMPDIR` 指本会话临时目录，修正后的代码）

| 命令 | 结果 |
|---|---|
| 合并后、修正前 `pnpm --filter @sairn/website test` | 572 项，554 过，18 失败，0 跳过（都出自上表 D 的产物测试） |
| `pnpm --filter @sairn/website test` | 578 项，578 过，0 失败，0 跳过（含 D、B 的夹具构建和网站副本构建） |
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面、`staticPages` 2 项，`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 162 项，162 过，0 失败，0 跳过（含 `learn-fixture-build`、`integration-site`、`bidi-ar` 的夹具构建和 Chromium 检查；G-06 通过） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项（`status-motion-surface-contract` 通过），官网 578 项，`brand-cross-app` 7 项 |
| `pnpm memory:test` / `pnpm memory:check` | 12 项全过 / 失败，仍是旧记录引用 Git 忽略的 `apps/terminal/public/charting_library/charting_library.js`（ENOENT），和前几轮相同 |

G-06 和 `status-motion-surface-contract` 这次都没有偶发失败。构建和检查是在修正提交前的工作树上跑的（代码和 `835e8205` 相同），所以 `published.json` 的 `commit` 记的是 `a1bfc40c`。

### 普通构建的 dist/ 与 d2a2a6a2 的比较

`d2a2a6a2` 的 `git archive` 副本上普通构建（不带 `WEBSITE_FIXTURES`），和本次普通构建逐文件比较：

- `dist/` 下只有一处不同：两份内容相同的图标 `xyz--SKHX.CbyBNWDf.svg`、`xyz--SKHY.CbyBNWDf.svg` 这次输出的是后一个名字，`index.html` 里四处 `src` 跟着变。把这两个名字换成同一个占位后 `index.html` 逐字节相同，两个 SVG `cmp` 相同。这是前几节记过的旧行为（内容相同的图标在两次构建之间换名），不是这一轮的改动。
- `.release/published.json`：多了 D 与 B 部分的 `staticPages`（`/404`、`/blog` 两项）；首页的 `sha256` 跟着上面的图标名变；`builtAt` 不同；`commit` 副本里是 `null`（副本不是 git 仓库）。去掉这几项后两份相同。
- `.release/objects.json`：图标的路径和 `index.html` 的 `md5`，原因同上。

### 留给协调会话

- 契约第 5 节（问答）：两份修正的说法要合成一条。F 与 C 部分写的是「原生 HTML 照 CommonMark 的完整标签定义，标签名、属性名首字可为任何文字的字母」；D 与 B 部分写的是「`<` 或 `</` 后紧跟任何字母就是标签」。合并后实现的是前者（`x <y and y stays positive.` 不算），三处（schema、D 的目录检查、检查器）同一个模式。另加：派生 id 唯一、要有可见文字，检查器也报 `structure`。
- 契约第 9 节：`rulesVersion` 的源文件哈希另含 D 的 `src/lib/markets/qa.ts`（检查器现在调它）。
- 两个修复代理的其余待决和契约改动原样转交，见上两节；这次合并没有替它们定。

## 集成第 2 轮返工：独立把关（2026-11-30）

由工作流脚本派给的把关代理执行，对象是集成分支头 `d1fc88a7`。临时文件、`git archive` 出的副本（`d1fc88a7` 两份：一份做变异、一份做首发；`d2a2a6a2` 一份）、测试的 `TMPDIR` 只放在本会话的 `scratchpad/int-r2-gate/` 下；变异都在副本里做，工作树里只留下面这个修正提交。

### 范围核对

- `git diff --name-only 53a62b6b...HEAD` 的文件只在 `apps/website/`（295 个）和 `docs/work-memory/`（5 个）下；没有 `package.json`、锁文件、`apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/`。
- `git ls-remote --heads origin` 只有 `main`，没有第二波的任何分支。

### 评审输入逐条复验（合并后的代码）

| 评审 | 原输入 | 同类的新输入 | 结论 |
|---|---|---|---|
| B 重要 1 | 标题 `Testing fixture` 的正式文章首发 | 再加 slug `jig-and-fixture-c-guide`、BTC 和 ETH 英语写入首发台账、普通构建，跑**全部** `test:dist` | 已关：162/162、0 跳过（slug 以 `fixture-` 开头的正式文章被 C 的构建按规则拒绝，属预期） |
| B 重要 2、3 | `slug: "nested-review" # stable address`；`/markets/fixturedex-stocka/probe.txt` | `slug: 'kept-address'   # stable`；普通 `dist/` 里加 `/learn/fixture-c-expired/probe.txt`、`/markets/fixturedex-pending/notes.json` 并改 `objects.json` | 已关：博客页登记进 `staticPages`；两个文件在 `dist/` 和 `objects.json` 两处都被 `integration-site`、`markets` 报出 |
| C 重要 2 | `<https://example.test/?q={{value:brand.name}}>` | 路径里的标记、小写 `%7b%7b`、图片地址里的标记；`/blog/?q=%7B%7B` 对照 | 已关：都报 `values`，对照通过 |
| C 重要 3、4 | `### Extra {#mark-price}`、`{#UPPER}`；问答 `A &copy; B &amp; C.`、`x <y and …` | H4 重复锚点、H6 `{#Bad_ID}`、H3 `{#trade}`；`Shown as &lt;b&gt; text.` | 已关：锚点都报 `structure`；字符引用和不完整的 `<` 检查器、schema、D 的目录检查都通过 |
| D 重要 1、2 | `What does S&P 500 track?`；`'30'`、`’٣’` | `S&P 5001`、`HIP-31`；`«30»`、`“７”` | 已关：专名通过，多出的数字照报 |
| D 重要 3 | `qa-review-btc` 与 `-title`；只有 U+200B | `qa-x`/`qa-x-title`；U+3164、`&shy;&#x2060;`、问题只有 U+034F；`qa-questions` 对照 | 已关：检查器和构建都报，对照都通过 |
| D 重要 4、5 | `<p>24/7 trading</p>`；`leverage:×25.` | `２４/７`、`٢٤/٧`、`24&#8203;/7`；`×２５`、`×٢٥`、`×&#8203;25` | **新输入放行，已修**：R4、R5 按原文匹配，不做 NFKC、不换数字、不去不可见字符 |
| F 阻断 1、2 | `’999 units`、`｛｛0.045%｝｝`、`{&#8203;{0.045%}&#8288;}`；`### Scope **{#500}**` | `«42»`、`‘12’`、`′88`、`"７"`、`5&#847;00`、`&#53;&#48;`、紧贴取数标记的 `7`、链接文字、表格、`7)` 列表、泰米尔数字；`#### Scope *{#25%}*`；**链接 `title`、图片 `alt` 里的数字** | 其余都报；**`title`、`alt` 放行，已修**（第 1 轮把关已记为次要未改，读屏和悬停提示都显示这些字） |
| F 阻断 3 | `N&#847;o KYC`、`N&#65039;o KYC` | U+3164、U+115F、U+E0020；**全角 `Ｎｏ ＫＹＣ`**；**链接 `title`、图片 `alt` 里的 `No KYC`** | 不可见字符都报；**全角和 `title`/`alt` 放行，已修** |

稿件里的原生 HTML 另外逐个试过（检查器和构建用的同一个处理器）：`<details>`、`<svg>`、无引号属性的 `<img>`/`<a>`、单独的 `</div>`、`<!DOCTYPE>`、处理指令、CDATA、`<br>`、大写 `<SCRIPT>`、自闭合自定义元素、跨行标签、表格单元格、链接文字、标题、列表、引用、注释、带属性的 `<abbr>`，全部报 `structure`，处理器也都找到原生 HTML；行内代码、`&lt;b&gt;`、`a < b > c` 通过；文章里的 `<x-café>` 不是 CommonMark 的 HTML，按文字转义显示，两边一致。

### 修正

- `scripts/content-rules/document.mjs`：链接和图片的 `title`、图片的 `alt` 作为读者看到的文字，在所在块结束后各占一行读进 `prose`（不拆开所在句子，`Guaranteed [profit](… "…")` 仍是一句）。
- `scripts/content-rules/checker.mjs`：`wordingView()` 把 NFKC 和 NFC 不同的兼容字符换成 NFKC 的写法（全角字母、连字），规范形式（天城文带点字母）不动；行号映射跟着改。
- `scripts/content-rules/market-pages.mjs` 新增 `ruleText()`（NFKC、各文字数字换 ASCII、去 `Default_Ignorable_Code_Point` 和 `\p{Cf}`），`tests/markets-html-rules.mjs` 的 R4、R5 先过它再匹配；R4 的休市说明仍按原文比。
- `scripts/content-rules/README.md` 补三处说明。规则源文件的哈希进 `rulesVersion`，所以指纹跟着变。
- 新测试 `tests/integration-r2-gate.test.mjs`（8 项：4 项是修正，4 项把其余新输入固定下来）。在 `d2a2a6a2` 副本上 7 败 1 过，在修正前的 `d1fc88a7` 副本上 4 败 4 过（败的正是 4 项修正）；修正后 8 项全过。

### 检查结果（Node 24.15.0）

| 命令 | 结果 |
|---|---|
| 修正前 `d1fc88a7`：`test` / `build` / `test:dist` / `test:brand` | 578/578、0 跳过 / 退出 0 / 162 项 161 过 1 败（G-06 偶发，单独重跑 1/1 通过）/ 退出 0（终端 8 个文件 64 项，官网 578，`brand-cross-app` 7） |
| 修正前首发副本（BTC、ETH 英语，两篇带 fixture 字样的正式文章，带注释 slug 的博客）普通构建 + 全部 `test:dist` | 退出 0，11 个可索引页面；162/162、0 跳过 |
| `pnpm --filter @sairn/website test` | 586 项，586 过，0 失败，0 跳过 |
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面，`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 162 项，162 过，0 失败，0 跳过（G-06 这次通过） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项（`status-motion-surface-contract` 通过），官网 586 项，`brand-cross-app` 7 项 |
| 修正后的首发副本：普通构建 + 全部 `test:dist` | 退出 0，11 个可索引页面；162/162、0 跳过 |

### 留给协调会话

- 契约第 4.2 节「读者看到的每个数字」写明含链接和图片的 `title`、图片的 `alt`；禁用写法按 NFKC 读兼容字符；第 12 节或 D 的规则写明 R4、R5 按 NFKC、ASCII 数字、去不可见字符后匹配。
- 次要，没改（第 1 轮把关已记）：`withoutContractCodes` 把「已知部署方前缀:不存在的代码」整段遮掉，`up to xyz:25X` 仍不报 R5。

## 集成第 3 轮返工：F 与 C 部分（2026-11-30）

负责人加给的一轮，由工作流脚本派给的 FC 代理执行。工作树 `site-int-fc`，分支 `feat/site-wave2-int-fc`，先 `git merge --ff-only 2fa56023` 快进到集成分支头（工作区干净，快进成功）；D 和 B 部分由另一个代理在 `site-int-db` 并行改。评审原文读自研究仓库被忽略的 `.automation/drafts/reviews/int3-c.md`、`int3-f.md`、`int3-d.md`（`int3-b.md` 只读，不归本部分）。范围是协调会话定的**封闭清单** 10 条，清单外的问题只记不修；规格以协调会话刚改过的契约第 2、3、4.2、4.4、7 节和 F 的「2026-11-30 补充」为准。没有改 `src/lib/markets/`、`Market*.astro`、`scripts/content-rules/market-pages.mjs`、`integrations/`、`tests/i18n-*`；B 的注册接口只在 `src/lib/publication/types.ts` 的原因代号里加了 `stale-unverifiable`。临时文件和 `2fa56023` 的 `git archive` 副本只放在本会话的 `scratchpad/int-r3-fc/` 下。代码提交 `743d05b7`。

### 逐条

| 清单 | 评审条目 | 结论 | 处理 |
|---|---|---|---|
| 1 | C 阻断：代码里的数字 | 成立 | `document.mjs` 不再把 `<pre>`、`<code>`、`<kbd>`、`<samp>` 排除在正文外，`<pre>` 里每行是一行；`visible.mjs` 删掉 `isCode()`。`` `987.65` `` 和围栏里的 `987.65 percent` 都报 `numbers`，代码里的 `No KYC` 报 R12，代码里的快照合约代码照认 |
| 2 | C 重要 1、F 重要 1：旧译文 | 成立（两半都成立） | 新文件 `src/lib/learn/stale.ts` 的 `staleUnverifiableReasons()` 照契约 4.4 逐字实现；检查器 `factsFor()` 和构建 `pages.ts` 都调它。构建把它按被抑制处理，原因 `stale-unverifiable`，原因的先后是 `critical-fact-expired`、`value-changed`、`stale-critical`、`stale-unverifiable`。检查器去掉了「只在 `translatedFrom ≥ criticalChangedInRevision` 时才查」的门槛和「任何事实」的宽口径：只认 H2 锚点不在当前英文稿里（带 `--against`），或带 `numbers` 的关键事实锚定的小节缺了 |
| 3 | C 重要 3：问答的原生 HTML | 成立 | `markdown-options.mjs` 新增 `rawHtmlNodes()`（用 Node 的同步 `require` 载入 Sätteri 的 `satteri` 包，`markdownToMdast()` 加官网的功能开关，找 `html` 节点）；`html.ts` 的 `rawHtmlIn(text)` 改调它，schema 和检查器都调；问答自己的任意字母标签正则删了。`RAW_HTML_IN_QA` 这个名字只为 D 的 `qa.ts` 还能载入而保留，改成 CommonMark 的行内标签写法（`RAW_HTML_IN_TEXT`），等合并时 D 改调 `rawHtmlIn()` 再删 |
| 4 | F 阻断 1：属性里的取数标记 | 成立 | C 的 `addressTokenProblems()` 加上链接和图片的 `title`、图片的 `alt`：检查器报 `values`，构建（`checkRenderedHtml()`）失败；标题里的 `fee.` 标记仍算高风险 |
| 5 | F 阻断 2、D 重要 3：豁免的边界 | 成立 | `exemptSpans()`：以数字结尾的专名或合约代码后面紧跟小数部分或百分号、千分号时，名字末尾的数字不豁免；`numbers.mjs` 的数字写法让 U+2212 总是符号，`numberView()` 先把 U+FE63、U+FF0D 读成 U+2212 再做 NFKC。有效期表缺 `revision` 报用法错误；`condition`、`value` 不再读，形状检查也删了 |
| 6 | D 重要 4：合约代码紧挨汉字 | 成立 | `CONTRACT_CODE_PATTERN` 的边界只看 ASCII 字母、数字和下划线 |
| 7 | F 阻断 3 的一部分 | 部分成立的那一半修了 | `browser-visibility.mjs`：承载元素的 `innerText`（规整空白、不分大小写）要含词典里的整句风险句、整句受限说明；全部页面在 1280×900 和 390×844 各跑一次。`position: fixed` 移出屏幕那一半按协调会话的决定不在这一轮，写进已知局限 |
| 8 | F 重要 2：命中检查误报 | 成立 | 瞬间滚动（`behavior: "instant"`）后等两帧；每个 `getClientRects()` 矩形取中心点；依次试 `block` 的 center、start、end；`display: contents` 的元素按子节点判可见、按所在的盒子读 `innerText`。组里在这个宽度下读者看不见任何终端链接时，不要求这一组的风险句（窄屏把整组连链接一起藏起来的情形） |
| 9 | F 重要 4：西、法、德短句 | 成立 | `writing.mjs` 新增 `NATIVE_LETTERS` 和 `englishLookingProblem()`，替换第 2 轮的「至少两个本语言虚词」门槛（删掉 `minNativeWordsInShortSentence`）；`page-rules.mjs` 的 `shortTextProblems()` 调它 |
| 10 | 已知局限 | — | `scripts/content-rules/README.md` 末尾新增「已知局限」一节，11 条逐条写明写法、为什么这一轮不修、靠什么兜底 |

README 另补了「集成第 3 轮」一段，第 4、7 条和产物测试一节照新口径改；`docs/content-format.md` 补了 `stale-unverifiable` 一行和原因先后、问答的 HTML 判定、标题和替代文字里的标记、代码和专名边界里的数字。

### 改了口径而跟着改的旧测试

都是协调会话这一轮的决定直接改变了预期，没有放宽：

- `tests/check-content.test.mjs`、`tests/check-content-rendered.test.mjs`：代码块、行内代码不再「不算正文」（`rate = 0.125%`、缩进代码块里的 `8`、`No KYC`、代码里的 `<h2>` 的 `2` 现在都报）；有效期表补上 `revision`，算例改用 `numbers` 放行；`translatedFrom` 小于 `criticalChangedInRevision` 的旧译文从报 `facts` 改为报 `stale-unverifiable`。
- `tests/integration-r2-fc.test.mjs`：关键事实 `numbers: []` 时，不带 `--against` 不再报 `stale-unverifiable`（契约只算带 `numbers` 的关键事实），另加一条带 `numbers` 时照报；`<x-café>` 改为放行，删掉 `anyLetter` 的断言。
- `tests/integration-r2-gate.test.mjs`：`<Ω>Note</Ω>` 从拒绝改为放行。
- `tests/integration-r2-merge.test.mjs`：`<x-café>`、`<é>`、`</é>` 从「两边都拒」改为「两边都放」，加上评审的三个新输入。
- D 的 `tests/market-review-int2.test.mjs`（第 2 轮的 D 次要 1）：`<x-café>`、`<é>`、`</é>`、`<ü-x>`、`<日本>` 改为放行，ASCII 标签照拒。D 的 `tests/market-pages-build.test.mjs`：「非 ASCII 标签让构建失败」改成「`<div title==value>` 让构建在 schema 处失败」；问答显示的那条夹具构建加了 `<x-café>`、`<x-東京>`、`x <y ≤ z > w`、`Compare <日本語>.`，断言原样作为文字显示、HTML 里转义、不生成元素（照协调会话的要求，`<x-café>`、`<x-東京>` 按 CommonMark 不算标签）。这两份是 D 的测试，改它们只因为 C 的 schema 和 `RAW_HTML_IN_QA` 的口径变了，合并时要和 D+B 代理的改动对齐。

### 测试和修正前的复现

- 新测试 `tests/integration-r3-fc.test.mjs`（14 项），评审里分给本部分的每个具体输入都在里面（C 重要 1 用和 `fixture-c-other` 同形的合成稿：英文 revision 2 把 `#where` 改成 `#where-now`、日译 `translatedFrom: 1` 留着 `#where`，走 C 的 `buildContentReport()`、注册接口和 `manifestData()`，断言日译 `stale-unverifiable`、不在 `pages`、在 `excluded`）。在 `2fa56023` 的 `git archive` 副本（`node_modules` 指向本工作树）上跑：**14 项全败**，13 项是断言失败，1 项是新模块 `stale.ts` 不存在；修正后 14 项全过。
- `tests/built/locale-page-browser.test.mjs` 新增 6 项（藏掉大半句、只在窄屏藏、平滑滚动、折行链接、固定页头、`display: contents`），全量页面那一项改成两种视口。把新测试文件放进同一个副本、`dist/` 指向本工作树的构建，用旧的 `browser-visibility.mjs` 跑：**6 项新测试全败**，原有 2 项通过。其中「只在窄屏藏」一项在旧代码上失败，只因为断言要求新的 `R6:` 前缀：旧函数在 390 宽下其实也报得出，旧缺口是测试只开 1280 一种视口。另外四项的场景本身在测试里自证：折行时边界框中心落不到链接上、固定页头下居中时链接被盖住、`display: contents` 的元素 `checkVisibility()` 为假。

### 检查结果（Node 24.15.0，修正后的代码）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 600 项，600 过，0 失败，0 跳过 |
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面，`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 168 项，168 过，0 失败，0 跳过（含 `learn-fixture-build`、`integration-site`、`bidi-ar` 的夹具构建，Chromium 两种视口；G-06 这次通过） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项，官网 600 项，`brand-cross-app` 7 项 |

### 留给协调会话和合并代理

- **D 的问答目录检查要改调 `rawHtmlIn()`**：函数在 `apps/website/src/lib/learn/html.ts`，签名 `rawHtmlIn(text: string): string | null`（旧的第二个参数 `{ anyLetter }` 不再有意义，传了也忽略）。D 的 `src/lib/markets/qa.ts` 现在还用 `RAW_HTML_IN_QA` 这个正则（本部分把它改成了 CommonMark 的行内标签写法，所以 `<div title==value>` 这类 HTML 块只有 schema 拦得住，正式构建里 schema 先跑，不漏）。改调之后删掉 `RAW_HTML_IN_QA`，并把 `tests/integration-r2-merge.test.mjs` 里「D 的目录检查和 `rawHtmlIn()` 一致」那项改成直接比 `rawHtmlIn()`。
- 契约：第 4.4 节写明「小节锚点」指 H2 锚点、检查器不带 `--against` 时看不到第一个条件；第 3 节或 C 的文档写明同时成立时原因的先后；第 5 节写明问答的原生 HTML 判定是「Sätteri 解析出 HTML 节点」（和文章同一个）；F 的「2026-11-30 补充」写明「组里这个宽度下没有看得见的终端链接时不要求风险句」，以及浏览器里的整句比较不分大小写（为了 `text-transform`）。B 的 `docs/publication-interface.md` 的原因代号表要加 `stale-unverifiable`（B 的文档，本部分没改）。
- `CONTRACT_CODE_PATTERN` 的边界改了，D 的 `market-pages.mjs` 也引用它，紧挨汉字、假名的合约代码在 D 的产物规则里也会被认作代码。
- 清单外、只记不修：首页在不要求减少动效时，市场目录那块的风险句是滚动进入视口才淡入的（加载时透明度为 0），浏览器检查要是不设 `reducedMotion: "reduce"` 就会报 R6；现在的测试都用减少动效打开页面。,

## 集成分支第 3 轮返工：DB 部分（2026-11-30）

代码提交 `6524f7a5`。负责人在两轮返工熔断后按协调会话的建议加的一轮（交接日志第 8 节），清单是封闭的：只修清单里的条目，清单外的问题只记下。由工作流脚本派给的返工代理执行（DB 部分），工作树 `site-int-db`，分支 `feat/site-wave2-int-db`，先从 `b982bebe` 快进到集成分支头 `2fa56023`；F、C 的部分由另一个代理在 `site-int-fc` 同时做，之后由合并代理合回。评审原文是协调会话存的 `int3-b.md`、`int3-d.md`（`int3-c.md`、`int3-f.md` 只读过，不归这边）。临时文件、`2fa56023` 的 `git archive` 副本（`apps/website`、`apps/terminal/src`，依赖用链接）和测试的 `TMPDIR` 只放在本会话的 `scratchpad/int-r3-db/` 下。

### 逐条结论和处理

| 清单 | 结论 | 处理 |
|---|---|---|
| 1 B 阻断（清单混代） | 成立。`2fa56023` 副本上真发 `SIGKILL`（打补丁的 `renameSync` 改名一次后自杀）：普通构建留下新 `published.json`、旧 `objects.json`、一个待改名的临时文件，旧的 `fixture-pages.json` 已被删掉；夹具构建留下新 `published.json`、旧 `objects.json` 和旧 `fixture-pages.json`、两个临时文件；读取方各自解析单个文件，照常往下走 | `integrations/release-files.mjs`：`newGeneration()`；三份都带同一个 `generation`（`published.json`、`objects.json` 里排第一个）；`replaceReleaseFiles()` 要求每份带这次的 `generation`，写成临时文件后逐个读回核对，改名前再查目标，再按 `published.json`、`fixture-pages.json`、`objects.json` 逐个改名，`afterRename` 钩子给测试模拟中断；`readReleaseFiles()` 是唯一的读法：三份都不在返回 `null`，缺一份、没有 `generation` 或不同代都抛 `RELEASE_MIXED_GENERATION`；`removeStaleTemporaries()` 只删 `.<名字>.<pid>-<12 位十六进制>.tmp`。`integrations/publication.mjs`：普通构建也写 `fixture-pages.json`（`pages: []`），不再删它；新加 `astro:build:start` 钩子（出计划时不动）在构建开始时清临时文件，`finishBuild()` 写之前再清一次。读取方改成经 `readReleaseFiles()`：`tests/i18n-site-checks.mjs` 的 `loadSite()`（多给 `generation`、`fixtures`，`checkManifests()` 核对三份的字段）、`tests/built/page-types.mjs` 的 `readPublished()`、`tests/built/integration-site.test.mjs` 的夹具名单、两个网站副本里的首发测试（`integration-r1-gate`、`integration-r2-release`）；`tests/built/i18n-site.test.mjs` 新加一项核对普通构建三份同代、夹具名单为空。出计划不读这三份（它在自己的目录里构建，只写 `plan.json`），没有可核对的地方，见下面「留给协调会话」 |
| 2 B 重要 1（首篇博客让源码验收失败） | 成立。副本加 `src/content/blog/review-entry.md` 跑 `tests/i18n-site-build.test.mjs`：28 项 27 过 1 败，败在写死的 `["/404 404.html", "/blog blog/index.html"]` | 改成按注册结果判（`checkStaticPageRoutes()`）：`dist/` 里页面和说明页之外的 HTML 正好是 `staticPages`；`/404`、`/blog` 各一条；其余每条都是 `/blog/[...slug]`、键 `blog`、`blog/` 下的 `index.html`。新加一项用登记进 `staticPages` 的 `/blog/review-entry/` 变体跑 `checkManifests`、`checkNoFixtures`，没登记的、键不对的、缺 404 的仍被拒；这一项不假设源码里有没有文章 |
| 3 B 重要 4 + D 重要 2（迁移绕过部署方登记） | 成立。`2fa56023` 上评审的输入都不报错：删掉静态表的 `xyz`，快照里的 `XYZ` 顶上；`fromCategory: null` 在旧合约离开快照后通过；两者同时时副本普通构建退出 0，说明页旧侧没有「不是股份」，产物规则返回空 | `src/lib/markets/catalog.ts`：`historicDeployerOf()` 只读静态表（只认自有属性、去掉空白后非空），迁移的旧合约部署方不在静态表就配置检查失败，快照里有也不行；旧合约离开快照后 `fromCategory` 缺失或为 `null` 都失败（提示分别写 `missing`、`null`）。`src/config/market-migrations.ts`、`deployers.ts` 的说明跟着改。夹具构建的静态表加上夹具部署方（`fixtures.ts` 的 `FIXTURE_DEPLOYER_NAMES`，`site-catalog.ts` 合进 `deployerNames`）。`tests/markets-html-rules.mjs`：`marketFacts()` 给每个迁移的旧合约记 `noticeDeployer`，只取静态表；R1 对说明页旧侧只认它；R2 对离开快照又没有品类的旧合约直接报问题，股票旧侧缺「不是股份、不给所有权」照报。`market-config-copy.mjs` 的 `addMigration()` 在副本里给合成部署方 `zzsyn` 补静态表条目（加迁移的评审提交要做的事） |
| 4 D 重要 5（R4 读入隐藏元素） | 成立。`2fa56023` 上评审的输入返回空 | `tests/markets-html-rules.mjs` 的 `ownText()` 和 R4 的块列表改用 F 的 `scripts/content-rules/visible.mjs`（`ownHiding`、`treeView`、`isClosedDetails`、`shownIn`）：`hidden`、`aria-hidden="true"`、`sr-only`、未打开的 `<dialog>`、`<script>`/`<style>`/`<template>`/`<noscript>` 不算文字，关着的 `<details>` 只读第一个 `<summary>`；看不见的块不算声明也不算披露 |
| 5 已知局限 | 评审的输入在当前代码上都复现了（R5 的五个输入用 `leverageProblems()` 逐个试过） | B 的三条写进 `apps/website/docs/publication-interface.md` 新的第 9 节；D 在 `apps/website/docs/` 下没有自己的开发说明，三条写在下一小节 |
| 6 目录链接格位 | 实现和契约第 12 节（这一行的最后一格）一致 | 原有测试只有「第一格放 BTC 链接」被拒；补了「第一格放本行正确的 `directory_eth` 也被拒、最后一格通过」。这一项在 `2fa56023` 上也通过（实现本来就拒），不是修正 |

另：`tests/i18n-review-int2.test.mjs` 的「出计划被中断两次」在第一次全量测试里偶发失败一次（第二次中断时 `SIGTERM` 落在打印目录和装处理器之间，进程按默认动作退出，状态 `null`），正是清单 5 的 B 次要 1。按已知局限处理，代码不改；测试改成看到目录后等 250 ms 再发信号（它测的是处理器），单独连跑三次都通过。

### D 的已知局限（市场页规则，集成分支第 3 轮评审 `int3-d.md` 的三条次要）

- **R5 的费用系数豁免先于数字归一**。写法：费表格写成 `<td data-fee-factor><bdi>×٠.١</bdi></td>`，部署方对比表写成 `×２`，报 `×0.1`、`×2`；同样的格写 ASCII 数字（`×0.1`）放行。为什么不修：豁免按格里的原文匹配，归一在豁免之后做；现有模板在所有语言（含阿拉伯语、日语夹具页）都输出 ASCII 数字，只有改模板让系数按本地数字输出才会碰到，而且结果是误拦（构建测试失败），不会放过违规。兜底：`market-pages-build.test.mjs` 在各语言的夹具页上跑 R5，模板一改就会报出来；模板改动走代码评审。
- **R5 漏掉 `.5×` 和标记里的倍数**。写法：`Leverage: .5×.` 不报（`0.5×` 报）；概览里 `Leverage <span data-fee-factor><bdi>×25</bdi></span>.` 不报（不带标记的 `×25` 报）。为什么不修：倍数模式要求小数点前有数字；`data-fee-factor` 是豁免标记，只由我们自己的费表模板写。这两种写法只能出现在我们自己写的模板里，问答和稿件里的数字另有内容检查器按来源核对。兜底：模板评审和两模型核验；评审时核对 `data-fee-factor` 只出现在费表的系数格里。
- **R10 漏掉本地化的写死日期**。写法：目录模板里写 `<p>{"２０２８-１０-０２"}</p>` 或 `<p>{"2028年10月02日"}</p>`，`tests/market-template-source.test.mjs` 的字符串数字检查不报（ASCII 的 `{"2028-10-02"}` 报）。为什么不修：检查用 `\d` 只认 ASCII 数字，汉字紧挨数字时又按类名处理；日期应当一律经 `formatDay()` 从配置读，模板里写死日期本来就是评审要拦的写法。兜底：模板评审；`deployers.ts` 的日期另有读取日期和结算日期的规则（`assertMarketStructureCurrent()`）。

### 修正前的复现（`2fa56023` 的副本）

- 新测试 `tests/i18n-review-int3.test.mjs` 7 项里 6 败 1 过：三份同代、每次改名后中断、真 `SIGKILL`、读取方拒绝缺份和无代、改名前读回核对、构建开始清临时文件都败；过的是目录链接第一格的那项（见上表第 6 条）。
- 新测试 `tests/market-review-int3.test.mjs` 6 项全败（含副本普通构建：评审的组合输入构建退出 0）。
- 真 `SIGKILL` 的探针（`scratchpad/int-r3-db/kill-probe.mjs`，改名一次后自杀）：旧代码普通构建留下新 `published.json` + 旧 `objects.json` + 1 个临时文件、`fixture-pages.json` 已删；夹具构建留下新 `published.json` + 旧 `objects.json` + 旧 `fixture-pages.json` + 2 个临时文件。新代码两种模式都留下新 `published.json` 和两份旧文件，`readReleaseFiles()` 报不同代。
- 副本加 `review-entry.md` 跑 `tests/i18n-site-build.test.mjs`：28 项 27 过 1 败（败在写死的静态页名单）。修正后的网站副本加同一篇文章：29/29。

### 检查结果（Node 24.15.0，`TMPDIR` 指本会话临时目录，修正后的代码）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面、`staticPages` 2 项，`objects.json` 71 个文件，`fixture-pages.json` 0 页，三份同一个 `generation` |
| `pnpm --filter @sairn/website test:dist` | 163 项，163 过，0 失败，0 跳过（G-06 首跑通过） |
| `pnpm --filter @sairn/website test` | 600 项，600 过，0 失败，0 跳过（含 B、D 的夹具构建、网站副本里的首发构建和这一轮的副本构建） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项（`status-motion-surface-contract` 通过），官网 600 项，`brand-cross-app` 7 项 |
| 修正后的网站副本加 `review-entry.md`，跑 `tests/i18n-site-build.test.mjs` | 29/29 |

过程中的两次全量 `test`：第一次 600 项 580 过 20 败，败的是还按旧行为断言的老测试（`fromCategory: null` 离开快照后通过、旧报错文案、钩子列表没有 `astro:build:start`、副本测试加迁移时没给合成部署方登记静态表、一个手改 `objects.json` 的变体丢了 `generation`），逐个改了断言或副本助手；第二次 599 过 1 败，是上面说的出计划中断竞争。失败那次留下的 `.release/plan-build-Wki3kd` 已删。

### 留给协调会话和合并代理

- 契约第 7 节：读取方的列举里有「出计划」，但出计划不读这三份文件（它在 `.release/plan-build-*` 里自己构建，只写 `plan.json`），建议改成「产物测试、发布脚本」，或写明出计划不读；`fixture-pages.json` 的格式（`{ generation, pages: [{ key, locale, path, provider }] }`）、`generation` 是 32 位小写十六进制、`published.json` 里 `generation` 排第一个字段、三份的改名顺序、临时文件的名字（`.<名字>.<pid>-<12 位十六进制>.tmp`）和「构建开始时清理」的挂点（`astro:build:start`）可以写进契约；读取方的共用函数是 `integrations/release-files.mjs` 的 `readReleaseFiles()`，工作包 E 的发布脚本也该经它读。
- 合并时注意：`tests/built/page-types.mjs` 是 F 的文件，这边只改了 `readPublished()` 的读法；`tests/built/integration-site.test.mjs`、`tests/integration-r1-gate.test.mjs`、`tests/integration-r2-release.test.mjs` 只改了读清单的一行；`tests/market-catalog.test.mjs` 里 `fromCategory: null` 在旧合约离开快照后从「通过」改成「失败」；B 的原因代号枚举没动；`MarketQa.astro` 的原生 HTML 判定没动（由合并代理接 C 的 CommonMark 函数）。

## 集成第 3 轮返工：合回集成分支（2026-11-30）

由工作流脚本派给的合并代理执行，工作树 `site-wave2-integration`。范围是协调会话这一轮的封闭清单，合并代理只合两份修正、修交叉处，清单外的问题只记不修。临时文件、`git archive` 出的副本（`2fa56023`、合并后修正前的 `15033427`、两份首发副本）和测试的 `TMPDIR` 只放在本会话的 `scratchpad/int-r3-merge/` 下；副本的依赖用链接。没有推送、没有开 PR、没有合并到 `main`、没有运行 `gh` 写操作、没有触发发布；没有改 `package.json`、依赖和锁文件；没碰 `apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/` 和主检出（副本里只读地带上 `legal/`、`brand/` 和终端的链接）。

### 合并

- 合并前用 `git -C` 核对：集成分支头 `2fa56023`，`feat/site-wave2-int-fc` 头 `b477348a`，`feat/site-wave2-int-db` 头 `3d23bf5b`，两条分支的分叉点都是 `2fa56023`。
- `fa2c2b07`：`--no-ff` 合并 F 与 C 部分，没有冲突。
- `15033427`：`--no-ff` 合并 D 与 B 部分。两边都改的三个文件里，`tests/market-pages-build.test.mjs`、`tests/market-review-int2.test.mjs` 自动合并（F 与 C 改的是问答 HTML 的几项，D 与 B 改的是迁移部署方和清单读法，不在同一处）；只有这份记录有文本冲突：`commits`、`sources` 两边都加了条目，正文两边各加了一节，按两边的意图全保留（之后补回冲突处丢掉的一个空行）。合并时 git 把冲突注释写进了提交信息，在本机改写了这个合并提交的信息，只去掉那几行注释（内容和父提交不变）。

### 交叉处逐条

| 交叉处 | 合并后的情况 | 处理 |
|---|---|---|
| 问答的原生 HTML：C 的 schema、F 的检查器已改调 `rawHtmlIn()`（Sätteri 解析出 HTML 节点，和文章同一个）；D 的 `src/lib/markets/qa.ts` 还用 `RAW_HTML_IN_QA`，F 与 C 部分把它改成了 CommonMark 行内标签的正则 | 单跑 D 的目录检查时，评审的 `<div title==value>`（HTML 块）不拒（正式构建里 schema 先跑，所以构建仍失败） | `qa.ts` 改调 `rawHtmlIn()`，报错照旧点名文件和条目，引的是找到的 HTML；删掉 `html.ts` 里只为 D 保留的 `RAW_HTML_IN_QA`。`tests/integration-r2-merge.test.mjs` 那一项改为直接比 `rawHtmlIn()`，加上评审的三个新输入和 `<x-東京>`。`MarketQa.astro` 经 `MarketTextParts` 按文字输出，不用改；F 与 C 部分已在夹具构建里断言 `<x-café>`、`x <y ≤ z > w` 等原样显示、不生成元素。`docs/content-format.md` 补一句 D 也调同一个函数 |
| `stale-unverifiable`：注册接口的类型（F 与 C 加的）、发布清单 `excluded`、出计划、产物测试 | 注册接口、`manifestData()`、出计划都不按白名单过滤原因代号，照传；F 与 C 部分只在单元路径上验过（合成稿走 `buildContentReport` → `resolvePublication` → `manifestData`），没有真跑夹具构建和出计划 | 代码不用改。新产物测试 `tests/built/integration-r3-stale.test.mjs` 用评审的原输入（`fixture-c-other` 英文和有效期表升到 revision 2、`#where` 改 `#where-now`，日译留 `translatedFrom: 1`）真跑一次夹具构建和一次出计划：检查器（带 `--against`、`--facts`）报 `stale-unverifiable`；构建经 `readReleaseFiles()` 读出三份同代，日译不在 `pages`、`excluded` 里记 `stale-unverifiable`，`dist/` 没有这一页，也没有任何页面链到它；出计划里是 `suppressed` / `stale-unverifiable`，英文 `live`。B 的 `docs/publication-interface.md` 在 `ineligibleReason` 的注释里补上提供者可报 `stale-unverifiable`（F 与 C 代理的待决） |
| `generation`：所有读三份清单的地方 | D 与 B 部分已把产物测试的读取方（`i18n-site-checks.mjs` 的 `loadSite()`、F 的 `page-types.mjs` 的 `readPublished()`，也就是 `locale-page-rules`、`locale-page-browser`、`learn-no-fixtures`、`integration-site` 都经它）和两个首发副本测试接到 `readReleaseFiles()`；出计划不读这三份；F 与 C 部分没有新增读取方 | 代码不用改。新测试静态核对 `tests/built/`、`tests/i18n-site-checks.mjs`、`scripts/` 里没有自己 `JSON.parse` 三份清单的地方（`bidi-ar` 只按字节比较普通构建的 `published.json` 没变，不是读取方）；新产物测试本身也经 `readReleaseFiles()` 读 |
| 市场问答的回答照「代码里的数字照查」和新的数字边界 | 检查器的 `checkQaNumbers()` 和文章共用 `scanNumbers()` → `numberView()` → `exemptSpans()`，问答是纯文本，反引号原样显示，读的是解码后的文字，所以 F 与 C 的改动在问答上同样生效 | 代码不用改。新测试把评审的输入写进问答的回答逐条核对：`` `987.65` ``、围栏里的 `987.65 percent` 报 `numbers`，`` `No KYC` `` 报 R12，反引号里的 `xyz:TSM` 仍是代码；`S&P 500.5`、`HIP-3.5`、`xyz:SP500.5`、`Japan 225‰`、`NIFTY 50,5` 报；`USD−500`、`USD﹣500`、`USD－500`、`USD&#8722;500` 都报 `−500`；`HIP-3`、`S&P 500`、`xyz:SP500` 本身放行；紧挨假名、汉字的 `xyz:SP500` 在检查器和 D 的 `withoutContractCodes()` 里都认作代码 |
| F 与 C 代理的待决：`CONTRACT_CODE_PATTERN` 的边界改成只看 ASCII，D 的 `market-pages.mjs` 也引用 | 和契约 4.2「合约代码紧挨汉字、假名、谚文时照样认作代码」一致，D 的 R5 在遮掉合约代码时同样认 | 不改。副作用见「留给协调会话」 |
| 首发场景暴露：`tests/integration-r2-release.test.mjs`（第 2 轮合并加的网站副本首发测试）写死 `staticPages` 只有评审的两篇博客 | 源码里有了第一篇真实博客后，`pnpm test` 失败（`/blog/[...slug] blog/first-post/index.html` 多出来），和 B 重要 1 同一类：D 与 B 部分只改了 `i18n-site-build` 的那一处 | 改成按副本里的博客文件数判：404、`/blog`、评审两篇各一条，其余每条都是 `/blog/[...slug] blog/<slug>/index.html`，条数等于 `src/content/blog` 里的文章数 |

### 测试和修正前的复现

- 新测试 `tests/integration-r3-merge.test.mjs`（6 项）。在合并后、修正前的 `15033427` 副本上 3 败 3 过：D 的目录检查对 `<div title==value>` 不报、`qa.ts` 还引 `RAW_HTML_IN_QA`，静态核对那项败在副本里同时放着的新产物测试（当时它还带一个回退的直接读法，已删；这项不是修正，`15033427` 的产品代码本来就合规，它把 D 与 B 的接法固定下来）；问答数字的三项在 `15033427` 上就通过（F 与 C 的改动已在问答上生效，这三项是把评审输入固定下来）。在 `2fa56023` 副本上 5 败 1 过（只有「代码里的数字」那项过：旧代码本来就不在问答里剥反引号）。
- 新产物测试 `tests/built/integration-r3-stale.test.mjs`（3 项）：在 `15033427` 副本上 3 项全过（F 与 C 的修正已生效，这里补的是真构建和出计划的证据）；在 `2fa56023` 副本上文件载入就失败（没有 `readReleaseFiles()`），另用同一个评审输入在 `2fa56023` 副本上手跑夹具构建和出计划：构建退出 0，日译以 `stale: true` 列在 `pages`，`excluded` 里没有它，`dist/ja/learn/fixture-c-other/` 生成了，出计划里是 `live`。
- `tests/integration-r2-release.test.mjs` 的修正：在 `28a69ff9` 的首发副本里失败（见下），在 `2fa56023` 副本加一篇 `src/content/blog/first-post.md` 后单跑也失败（同一个多出来的条目）；修正后在两份首发副本里都过。

### 首发场景

`scratchpad/int-r3-merge/first-release.mjs`：`git archive` 出 `apps/website`（加只读的 `brand`、`legal`、`packages/hl-react/src`、终端的链接），`node_modules` 是链接组成的目录；加一篇真实文章 `learn/reading-the-taker-rate`（由 C 的夹具文章改写、去掉 fixture 字样，带有效期表）、一篇博客 `src/content/blog/first-post.md`，首发台账写这篇文章和 `markets/btc` 的英语记录；普通构建（不带 `WEBSITE_FIXTURES`），再跑全部源码测试和全部产物测试。

| 副本 | 结果 |
|---|---|
| `28a69ff9`（交叉修正后） | 构建退出 0，`published.json` 10 个可索引页面（含这篇文章、`markets/btc`、`markets`、`markets/category/crypto`），`staticPages` 3 项（含 `blog/first-post/index.html`）；`tests/built/*` 172/172、0 跳过；`tests/*` 620 项 618 过 2 败：`integration-r2-release`（上表最后一行，已修）和 `markets-structure` 的一项（副本漏带 `packages/hl-react/src`，补上后 15/15） |
| `6f14453a`（最终代码） | 构建退出 0，10 个可索引页面、`staticPages` 3 项、`objects.json` 77 个文件、`fixture-pages.json` 0 页，三份同一个 `generation`；`tests/built/*` 172/172、0 跳过；`tests/*` 620/620、0 跳过 |

### 检查结果（Node 24.15.0，`TMPDIR` 指本会话临时目录，`6f14453a`）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 620 项，620 过，0 失败，0 跳过（提交 `28a69ff9` 前的工作树上也跑过一次，代码和 `28a69ff9` 相同，620/620） |
| `pnpm --filter @sairn/website build` | 退出 0，7 页，`published.json` 5 个可索引页面、`staticPages` 2 项，`objects.json` 71 个文件，`fixture-pages.json` 0 页，三份同一个 `generation` |
| `pnpm --filter @sairn/website test:dist` | 172 项，172 过，0 失败，0 跳过（含 `learn-fixture-build`、`integration-site`、`bidi-ar` 和本节新的夹具构建，Chromium 两种视口；两次都没碰到 G-06 偶发失败） |
| `pnpm test:brand` | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项，官网 620 项，`brand-cross-app` 7 项 |
| `pnpm memory:test` / `pnpm memory:check` | 12 项全过 / 失败，仍是旧记录引用 Git 忽略的 `apps/terminal/public/charting_library/charting_library.js`（ENOENT），和前几轮相同 |

### 留给协调会话

- `CONTRACT_CODE_PATTERN` 改成只看 ASCII 边界后，D 的 `withoutContractCodes()` 遮掉紧挨汉字、假名的「已知部署方前缀:任意代码」：`杠杆xyz:25X`、`レバレッジxyz:25X` 在 `2fa56023` 上报 R5，现在不报。这是第 2 轮把关记下的次要问题（`up to xyz:25X` 不报 R5）延伸到不靠空格分词的文字，按封闭清单没改；要修就让 `withoutContractCodes()` 只遮快照里的代码，或遮掉前先查代码后半段是不是倍数。
- 两个修复代理的契约改动原样转交（F 与 C：第 4.4 节「小节锚点」指 H2 锚点、不带 `--against` 时看不到第一个条件；第 3 节原因代号的先后；第 5 节和 4.2 节问答的原生 HTML 判定和文章相同；F 的「2026-11-30 补充」两处解释。D 与 B：第 7 节读取方去掉「出计划」或写明它不读，另写明 `fixture-pages.json` 格式、`generation` 写法、改名顺序、临时文件名、清理挂点、共用的 `readReleaseFiles()`）。B 的原因代号说明已在 `publication-interface.md` 补上，F 与 C 的那条待决可以划掉。
- 两个修复代理的其余待决原样转交：首页不减少动效时市场目录风险句淡入（R6）；D 的已知局限要不要在 `apps/website/docs/` 下另立文档；B 次要 1 的出计划信号竞争；B 次要 3（研究仓库 B 验收第 4 条和契约第 8 节对 `/sitemap-0.xml` 的说法不一致）。

## 第 3 轮

集成第 3 轮返工合回后的独立把关（2026-11-30），由工作流脚本派给的把关代理执行，对象是 `3984082c`。只核这一轮的封闭清单（交接日志第 8 节：F+C 的 1 到 9、D+B 的 1 到 4），清单外的问题只记不修。临时文件、`git archive` 出的副本（`3984082c`、`2fa56023`、首发副本、夹具构建）都在本会话的 `scratchpad/int-r3-gate/` 下，变异只做在副本里；工作树只多了下面一个提交和这份记录。没有推送、没有开 PR、没有合并到 `main`、没有运行 `gh` 写操作、没有触发发布；没有改 `package.json`、依赖和锁文件；没碰 `apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/` 和主检出。

### 范围核对

- `git diff --name-only 53a62b6b...HEAD` 全在 `apps/website/` 和 `docs/work-memory/` 下；没有 `package.json`、锁文件和上述目录（`2fa56023..HEAD` 改了 52 个文件）。
- `git ls-remote --heads origin` 只有 `main` 和 `claude/p43-trade-page-rebaseline`，没有第二波的分支。

### 清单逐条（评审输入加一个同类新输入，在副本上跑，和 `2fa56023` 副本对照）

| 条目 | 评审输入 | 新输入 | 结论 |
|---|---|---|---|
| FC1 代码里的数字和禁用写法（C 阻断） | `` `987.65` ``、围栏里的 `987.65 percent` 报 `numbers`（`2fa56023` 都过） | 缩进代码块的 `321`、双反引号 `` ``fee 4.2`` ``、`` `No KYC` `` 报 R12、`` `xyz:FOO` `` 报 `contracts`、`` `25x` max `` 报 `withdrawn` | 已修 |
| FC2 旧译文一个判定（C 重要 1、F 重要 1） | `fixture-c-guide` 英文 rev 3 改名小节、日译 `translatedFrom: 2` 留旧锚点，带 `--against` 报 `stale-unverifiable`；只加背景小节和非关键事实时不报（`2fa56023` 误报）；`fixture-c-other` 的原输入由合并代理的产物测试真构建 | 英文改名带 `numbers` 的关键事实所在小节：不带 `--against` 也报；夹具构建：改名 `#mark-price` 时日、德、简中三份都进 `excluded`（`stale-unverifiable`），`dist/` 没有；只加背景小节时三份照旧 `stale: true` 在线 | 已修 |
| FC3 问答原生 HTML（C 重要 3） | `<div title==value>` 拒；`x <y ≤ z > w`、`Compare <日本語>.`、`<x-東京>Note</x-東京>` 放行（`2fa56023` 反过来） | `rawHtmlIn()`：`<p class=a>hi`、`a <b> c`、`<!-- c -->`、`<ruby>`、`<DIV>` 拒，`x < y` 放行；`qa.ts`、schema、检查器都调它 | 已修 |
| FC4 属性里的取数标记（F 阻断 1） | 链接标题里的 `{{value:not.a.real.id}}`、`fee.taker.base` 报 `values` | 引用式链接定义的标题、括号标题里用字符引用写的标记、图片 `alt` 和图片标题；普通风险稿标题里的 `fee.` 标记判 `high`；构建路径由 `integration-r3-fc` 钉着 | 已修 |
| FC5 豁免只到名字、负号、有效期表（F 阻断 2、D 重要 3） | `USD−500` 报 `−500`；`S&P 500.5`、`HIP-3.5` 报；问答 `S&P 500%`、`s&p 500 %` 报 500；缺 `revision` 退出 2；`condition`、`value` 不放行 | `EUR﹣500`、`EUR－500`、`EUR&#8722;500` 都报 `−500`；`Japan 225.5`、`Korea 200‰`、`Japan 225 ％`、`S&P 500,5`、`NIFTY 50.25` 报；`S&P 500`、`HIP-3`、`USD-500` 放行；构建的 `factsSchema` 也拒缺 `revision` 的表 | 已修 |
| FC6 合约代码紧挨汉字、假名（D 重要 4） | `xyz:SP500の価格は何ですか。`、`合约xyz:SP500参考什么？` 不报数字 | 文章里的 `指数xyz:SP500の価格。`、问答 `東京xyz:SP500参考。` 不报；`xyz:SP500X` 报 `contracts`、`xyz:SP500.5の` 报 500.5 | 已修 |
| FC7 浏览器按整句、两种视口（F 阻断 3 的一部分） | 由 `locale-page-browser` 钉着（首页 `span.hidden` 半句、只在窄屏藏） | 合并夹具构建（另加一份法语译文）上：日语文章风险句后半截 `visibility: hidden`、西语受限说明正文 `span.hidden` 两种视口都报；法语受限说明只在窄屏藏，390 报、1280 不报 | 已修；零宽 `overflow: hidden` 的盒子不报，属已知局限的「样式手法」一类 |
| FC8 命中检查四种误报（F 重要 2） | 平滑滚动、折行链接、固定页头、`display: contents` 由 `locale-page-browser` 钉着 | 英文文章折行链接、日语页底部固定栏盖住中心、德语受限说明 `display: contents`、法语平滑滚动（不减少动效）都不报；西语整窗覆盖照报 | 已修 |
| FC9 西、法、德只拦像英文的句子（F 重要 4） | `Riesgo de pérdida total.`、`Risque de perte totale.`、`Hebelwirkung kann Verluste verstärken.` 放行，三句英文三种语言都拒 | `Les pertes peuvent dépasser le dépôt.`、`Totalverlust möglich.`、`Pérdidas posibles.` 放行；`Losses can exceed deposits.`、`Risk of total loss.` 三种语言都拒 | 已修（`Perte totale possible.` 被拒，见下） |
| DB1 三份清单同一 `generation`（B 阻断） | 在第 1、第 2 次改名后 `SIGKILL`：`readReleaseFiles()` 报 `RELEASE_MIXED_GENERATION`，`i18n-site`、`locale-page-rules` 载入即失败；下一次构建清掉留下的临时文件，三份同代 | 普通构建写 0 页的 `fixture-pages.json` | 已修 |
| DB2 首篇博客的源码验收（B 重要 1） | 首发副本：一篇文章、`markets/btc` 英语、博客 `first-post` 和评审的 `review-entry` 两篇 | 构建退出 0，10 个可索引页、`staticPages` 4 项；`tests/built/*` 172/172、`tests/*` 620/620，都 0 跳过 | 已修 |
| DB3 迁移说明（B 重要 4、D 重要 2） | 由 `market-review-int3` 钉着（含副本真构建） | `xyz:NVDA → xyz:SNDK` 下架后照建；`io:OAI` 下架、`fromCategory` 缺、`"equities"`、`""` 都拒；股票旧侧缺「不是股份」报 R2 | 已修（旧侧这句放在 `hidden` 里不报，见下） |
| DB4 R4 不读隐藏元素（D 重要 5） | 由 `market-review-int3` 钉着 | 说明放在没有 `open` 的 `<dialog>`、两层 `hidden` 祖先里都报 R4 | 已修 |

### 已知局限的两处文档

交接日志第 8 节列的十四类里，F+C 的十条在 `scripts/content-rules/README.md`「已知局限」，B 的三条在 `docs/publication-interface.md` 第 9 节；**D 的三条（R5 费用系数豁免先于数字归一、R5 的 `.5×` 和标记里的倍数、R10 本地化日期）只写在这份记录里**，两处文档都没有。补进检查器 README 的表（R5 的写法在 `scripts/content-rules/market-pages.mjs`），新测试 `tests/integration-r3-gate.test.mjs` 把清单的每一类钉到它的文档：在 `3984082c` 副本上失败（缺那三条），补上后通过（`c09e7fa2`）。没有清单里要修的条目被写成局限。

### 检查结果（Node 24.15.0）

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test`（`3984082c`） | 620 项，620 过，0 失败，0 跳过 |
| 同上（`c09e7fa2`） | 621 项，621 过，0 失败，0 跳过 |
| `pnpm --filter @sairn/website build` | 退出 0，7 页，5 个可索引页面，`objects.json` 71 个文件 |
| `pnpm --filter @sairn/website test:dist` | 172 项，172 过，0 失败，0 跳过（含 `learn-fixture-build`、`integration-site`、`integration-r3-stale` 的夹具构建；G-06 没有偶发失败） |
| `pnpm test:brand`（两次） | 退出 0：`brand:check`、`og:check` 通过，终端 vitest 8 个文件 64 项，官网 620 / 621 项，`brand-cross-app` 7 项 |
| 合并夹具构建加法语译文，Chromium 1280 和 390 遍历全部页面 | 页面和视口的组合：英 68、日 26、西 6、法 6、德 6 个页面视口组合 0 误报；只有有意不登记的 `ko/fixture-unlisted` 因页面类型未知按英文词典比对报 R7（探针的限制，`integration-site` 另有处理） |

### 清单外，记下不修

- 市场页 D 的其余产物规则（R1、R2 等，`markets-html-rules.mjs` 的 `normalizedText()`）仍读隐藏元素：迁移说明旧侧的「不是股份」放在 `<span hidden>` 里时 `sharesProblems()` 返回空。和 D 重要 5 同类，只出现在我们自己的模板里。
- 法语 `Perte totale possible.` 这类没有虚词、没有法语特有字母的短句被当成英文拒绝；符合 F「2026-11-30 补充」的字面判据，误拦不是漏放。
- 构建在写完 `dist/`、改名之前失败时，`.release/` 里留着上一次构建的同代三份文件；读取方认它们，和新的 `dist/` 对不上靠产物测试的「对象清单等于 `dist/`」抓。
- 合并代理记下的 `杠杆xyz:25X` 不报 R5 照旧转交。

## 后续与替代关系

第 1 轮返工合回并经把关修正后，集成分支的代码头是 `93f45e34`。第 2 轮返工的 F 与 C 部分（`feat/site-wave2-int-fc`，`00e962d1`）和 D 与 B 部分（`feat/site-wave2-int-db`，`b982bebe`）已合回集成分支（`28cb569e`、`a1bfc40c`），交叉处的修正是 `835e8205`（这份记录另起一个提交）；下一步由协调会话安排把关。第 2 轮把关的修正见上一节。第 3 轮返工的 F 与 C 部分（`b477348a`）和 D 与 B 部分（`3d23bf5b`）已合回集成分支（`fa2c2b07`、`15033427`），交叉处的修正是 `28a69ff9`、`6f14453a`（这份记录另起一个提交，见「集成第 3 轮返工：合回集成分支」）；独立把关见「第 3 轮」，修正是 `c09e7fa2`，下一步由协调会话送 Codex 核对。没有替代任何记录。

## 第 3 轮返工的 Codex 核对之后（协调会话自己改，2026-11-30）

四份 Codex 核对（对象 `9e12a435`）都是「改完 (a) 类几条后能作为合并基础」，没有新的阻断（F 把一条数字边界标为阻断）。协调会话直接在集成分支上改了全部 (a) 类：
- B：`i18n-site-build.test.mjs` 的探针博客名避开源码里已有的文章；`integration-r2-release.test.mjs` 按递归的文章数和多段路径认博客。
- C：`rawHtmlIn()` 不读每行开头的空白，问答缩进不再让检查器把原生 HTML 读成代码块；C 的夹具产物断言只把「有 C 夹具页的语言」的目录页算作 C 的页（`cPagesOf()`）。
- D、F：名字和合约代码末尾的数字是否接着读，改用检查器自己的数字扫描在归一后的文字上判断（`numberContinues()`），覆盖 `S&P 500 000`（U+202F）、`S&P 500﹒5`、空白加不可见字符再接 `%`。
- F：链接标题和图片替代文字里错写的取数标记也报 `values`；旧译文判定改为任何关键事实锚定的小节缺失都算（`numbers: []` 也算，契约 4.4 同步改）；拉丁语系的残留英文检查把本语言特有字母当作本语言证据；浏览器检查找风险句的承载元素不分大小写。
- 顺手：市场页 R1、R2 只读看得见的文字（`seenText()`），隐藏的声明不算。
- 已知局限的文档按核对意见改准（兜底的流水线步骤、全角合约代码的原因、未定义引用链接、`data-fee-factor` 的两处用途、坏夹具条目会抛异常），新增 `display: contents` 借组外文字、R4/R1/R2 不读样式表、两个构建共用发布目录、构建中途失败后旧清单和新 `dist/` 对不上。
- 实测：单元 626、构建、产物 174、品牌检查全过，0 失败 0 跳过；新加的测试在 `9e12a435` 的副本上失败（F+C 5 项、D 1 项）。

## Codex 复核之后（协调会话自己改，2026-11-30）

只核上一提交的 Codex 复核（对象 `24b334e3`）报 6 条 (a)、2 条 (b)，都是「宁可拦下」的方向。协调会话全部改了：
- 首篇西语文章：C 的夹具产物测试改按夹具清单的提供者标志（`learn-fixtures`）认 C 的夹具页，目录页只在该语言有 C 的夹具页时算 C 的，其余目录页要有真实内容；出计划断言按「有没有非夹具的在线子页」判目录页的状态；B 的 404 对照两边都去掉语言首页那一组，有非英语首页时普通构建也应有这一组。
- 博客路径里带 `markets`：市场文件筛选只认开头可选的语言前缀加 `markets/`。
- 博客草稿：`integration-r2-release` 的文章计数去掉 `draft: true` 的。
- 问答开头的 U+00A0：`rawHtmlIn()` 去掉每行开头除换行以外的所有空白。
- 西法语组合重音：语言判定先做 NFC。
- 风险句里的 `<br>`：找承载元素时不计空白。
- (b)：市场页 R1、R2 的可见文字也看祖先是否隐藏；数字续接扫描不再有 64 字符上限（读到 64 个可见字符为止）。
