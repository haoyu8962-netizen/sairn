<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-i18n-foundation-step2",
  "date": "2026-11-29",
  "title": "官网多语言底座第二步：布局、页头页脚、语言切换器、语言首页、站点地图、发布清单和对象清单",
  "kind": "task",
  "status": "recorded",
  "topics": ["i18n-runtime", "jurisdiction-marketing"],
  "summary": "工作包 B 第二步（交付物第 1 到 13 条，第 9 条只做去掉集成、自己生成站点地图）：Base 按页面语言输出 html lang dir、og:locale、规范网址和互指标注；页头页脚按语言显示，页脚带按语言的受限地区说明和语言切换器；语言首页和 404 的语言链接只对已生成的语言出现；站点地图改成读注册接口的两个端点；构建写出 .release/published.json，最后写 .release/objects.json；common 词典十种语言（九种是临时译文）；按 :lang() 的系统字体回退；夹具只在 WEBSITE_FIXTURES=1 时由注入的路由渲染。现有英文页面除页脚空白、dir=ltr 和 -ms-2 外与基线相同。website test 200 条、test:dist 100 条、test:brand 全部通过，约 4,300 页的规模构建 7.9 秒。没有推送、开 PR 或做 Codex 评审。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["eaf6e206", "676290a2", "0cdbdefc", "1c0fac44", "14e39171", "bd9819c2", "3819fcf0"],
  "sources": [
    { "path": "apps/website/docs/publication-interface.md" },
    { "path": "apps/website/src/layouts/Base.astro" },
    { "path": "apps/website/src/components/Footer.astro" },
    { "path": "apps/website/src/components/Nav.astro" },
    { "path": "apps/website/src/lib/publication/sitemap.ts" },
    { "path": "apps/website/src/lib/publication/navigation.ts" },
    { "path": "apps/website/integrations/publication.mjs" },
    { "path": "apps/website/integrations/release-files.mjs" },
    { "path": "apps/website/src/i18n/common.ts" },
    { "path": "apps/website/tests/i18n-site-build.test.mjs" },
    { "path": "apps/website/tests/sitemap.test.mjs" },
    { "path": "apps/website/tests/built/i18n-site.test.mjs" },
    { "path": "apps/website/src/lib/publication/indexing.ts" },
    { "path": "apps/website/src/lib/publication/source.ts" },
    { "path": "apps/website/tests/i18n-indexing.test.mjs" },
    { "path": "apps/website/tests/i18n-review-2.test.mjs" },
    { "path": "apps/website/tests/i18n-site-checks.mjs" },
    { "path": "apps/website/tests/fixture-inventory.mjs" },
    { "path": "apps/website/tests/i18n-review-3.test.mjs" },
    { "path": "apps/website/tests/publication-plan.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网多语言底座第二步（2026-11-29）

## 背景与范围

同步记录，2026-11-29，未取得任务标识。第二波并行开发里的一个工作包（另有 C、D、E、F 在各自的工作树里同时做）。工作树 `.claude/worktrees/site-b2-i18n`，分支 `feat/site-b-i18n-step2`，基线是协调会话的接缝提交 `53a62b6b`（分支 `feat/site-wave2-seams`，在 B 骨架 `f06c000e` 之上）。任务来自本地研究仓库的开发文档：工作包 B 的「第二步：交付物」第 1 到 13 条，第 9 条只做第 1 个改动；共用契约第 1、2、3、7、8、10、12、15 节。

授权范围：只在本机工作树里提交，不推送、不开 PR、不合并、不发布；不加依赖、不改锁文件、不往 `package.json` 加命令；不碰 `apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/` 和主检出；不改契约第 15 节归给别的工作包的文件。负责人 2026-11-29 已定：开发文档 README 里列的保守取舍全部锁定执行，本轮不启动自动发布。

**接缝提交 `53a62b6b` 的内容**（协调会话写，也算本任务的范围）：`Base.astro` 接受 `locale` 和 `pageKey`，`Nav.astro`、`Footer.astro` 接受 `locale`（当时只接受不使用）；`terminalUrl(path, slot, { locale, pageType })` 和 `terminalTradeUrl` 按契约第 12 节实现，不传第三个参数的旧调用输出不变（`tests/terminal-links-locale.test.mjs`）；新增 `src/components/Ltr.astro`（`<bdi dir="ltr">`）；页脚加了带 `data-restricted-notice` 的英文受限地区说明，链到 `/terms/#22-restricted-persons`。本任务实现了前三个组件的行为，`terminalUrl` 没有重做，`Ltr.astro` 的路径、属性和内部实现都没改。

## 结论与依据

按交付物编号：

1. **路由**：核对了已安装的 Astro 7.4.2（`node_modules/astro/dist/core/config/schemas/base.js` 的 `i18n` 选项和 `dist/i18n/`）：自带的多语言路由有 `fallback`（拿别的语言顶替缺失的译文）、`redirectToDefaultLocale` 和按请求的中间件，和契约第 1 节「不跳转、没有译文不生成」冲突，路由文件本身也还要按语言目录或动态参数写。所以照接缝的约定用动态路由参数，没有配置 `i18n`。九个语言首页在 `src/pages/[locale]/index.astro`，页面集合从 `getPublication()` 取。
2. **布局**：`Base.astro` 的 `<html lang dir>`、`og:locale`（`src/lib/seo.ts` 的 `OG_LOCALES`，英语仍是 `en_US`）按页面语言；给了 `pageKey` 时页面必须在这种语言里生成（否则构建失败），网址取注册接口的 `path`，可收录的页面规范网址指向自己并列出互指标注（含自己，`x-default` 指英语版），注册接口里不收录的页面一律 `noindex`、没有规范网址。不给 `pageKey` 的现有页面照旧。`tests/platform-contract.test.mjs` 里钉 `<html lang="en">` 的源码断言改成钉 `<html lang={language.lang} dir={language.direction}>`，按页面的断言在新的产物测试里（每页的 `lang` 等于所在目录的语言，`dir="rtl"` 当且仅当阿拉伯语）。
3. **发布清单和对象清单**：构建里注入一个只在构建中存在的 `/publication-manifest.json`（`src/lib/publication/manifest-endpoint.ts`），`astro:build:done` 钩子读出并删掉它 → 运行 `build-steps/*.mjs` → 写 `.release/published.json`（按落盘后的文件算 `sha256`，文件缺失就失败）→ 最后写 `.release/objects.json`。挂接点没变。出计划的那次构建不注入、不写。`WEBSITE_RELEASE_DIR` 可以把两份清单写到别处（测试用）。
4. **界面词典 `common`**：英文 49 个键（导航、页脚、按钮、面包屑、日期标签、风险句、受限地区说明和带链接的页脚句、「法律文件以英文为准」、语言名称、语言首页的几句）。**九种译文是临时译文**，由本会话写，只为让带夹具的构建和测试能跑，没有经过母语核对，也没有和工作包 G 的术语表对过；正式译文由 Codex 从英文重新翻译后覆盖。临时译文守住了现有源码测试的全部规则（品牌名用 `{brand}` 占位符）。
5. **页头页脚**：文字按语言；英语保留首页各区块的锚点；每种语言加上本语言已生成的目录页（`NAV_DIRECTORIES` 里的 `learn`、`glossary`、`markets`，`/markets/` 生成后取代英语的 `#markets` 锚点，免得出现两个 Markets）；Logo 链到本语言首页。页脚的受限地区说明按语言，链接在句子里；非英语页面的法律链接仍指英文页（带 `hreflang="en"`），并多一句「法律文件以英文为准」。`Nav` 新增可选属性 `pageType`，`Footer` 新增可选属性 `pageKey`（不给时按网址在注册接口里找）；两个属性都不给时进终端的链接和以前逐字相同。
6. **语言切换器**（`LanguageLinks.astro`，在页脚里）：别的每种语言，有同组的对等版本就链它，否则链那种语言的首页，连首页都没有就不显示。纯链接，组件里没有脚本，不写 Cookie、不用浏览器存储。英语首页上的那组语言首页链接就是它。
7. **语言首页**：内容取英语首页已有的句子（Hero 的眉题「Independent trading terminal for Hyperliquid」、账户区块的「Your funds stay in your own Hyperliquid account. … non-custodial and never takes custody of them.」和「… is the interface; Hyperliquid matches and settles every trade.」，测试核对这三句在首页源码里），加本语言的目录入口、进终端的按钮（`utm_campaign=<语言>_home`，带 `lang`）和本语言的风险句（同在 `data-cta-group` 里）。只有自己的规范网址，没有互指标注。
8. **派生页面的机制**：骨架里已实现，没改规则。注册接口给每个解析后的页面加了 `provider` 和 `fixture` 两个字段（扩展，不破坏）。
9. **站点地图**：`astro.config.mjs` 去掉了 `@astrojs/sitemap` 集成；`src/lib/publication/sitemap.ts` 从「生成并且可收录」的集合写出 `/sitemap-index.xml` 和 `/sitemap-<文件名>.xml`，由 `src/pages/sitemap-index.xml.ts`、`src/pages/sitemap-[file].xml.ts` 两个静态端点输出（Astro 7.4.2 的端点抛错让构建失败），所以对象清单自然在它们落盘之后生成。不在主域、没有尾斜线、带查询或片段、重复、超过 45,000 条或 50 MB 都抛错。依赖、锁文件、`platform-contract` 钉版本的断言、README 的 Platform 一节和官网规划都没动（第 2 个改动，没开）。
10. **进终端的链接**：接缝已实现，没有重做；新页面和语言首页按 `{ locale, pageType }` 调用，产物测试核对每种语言的 `lang`（德语没有页面，单元测试里核对过不带）。
11. **字体回退**：`src/styles/locale-fonts.css`（`Base.astro` 引入）按 `:lang()` 给简繁中文、日、韩、阿拉伯、天城文写系统字体顺序，不下载字体，不改内容安全策略。限制见下一节。
12. **方向**：新写和改动的共用布局文件只用逻辑方向的类名（页脚原来的 `-ml-2` 改成 `-ms-2`），`tests/i18n-layout.test.mjs` 扫描这些文件，变异成 `-ml-2` 时失败。首页现有组件没动。`Ltr.astro` 不变。
13. **404**：仍是英文页、不收录、没有互指标注，正文只多一组已生成的语言首页的链接（`LanguageHomeLinks.astro`）。

**夹具**：骨架的 `providers/fixtures.ts` 没改（测试逐条钉着）。新增 `providers/fixtures-site.ts`（`fixture: true`）：英语和阿拉伯语都可生成的术语（从右到左的页面），一页生成了但不收录、也不算子页的韩语页面（「只有不收录页面的语言」），以及 `WEBSITE_FIXTURE_SCALE=<n>` 的规模页面。夹具页面由 `src/lib/publication/fixture-page.astro` 渲染，这个路由只在 `WEBSITE_FIXTURES=1` 时由 `publication()` 注入，普通构建里没有。`WEBSITE_FIXTURE_SITEMAP_FAULT` 只在夹具开关打开时生效，给站点地图注入四种错误。`tests/site-build.mjs` 把官网构建到 `apps/website/` 里的别的目录，用独立的 `cacheDir`，测试并行时不共用缓存。

**现有页面的产物**：改动前后各构建一次，把空白折叠、去掉 `dir="ltr"`、`-ms-2`/`-ml-2`、CSS 文件名哈希、CSP 哈希和「Built」日期之后比较：`404.html`、`blog/index.html` 和四个法律页相同；`index.html` 只差 `xyz--SKHX`/`xyz--SKHY` 两个内容相同的图标的文件名（Astro 取名不固定，骨架记录里已记过，是现有行为）。`sitemap-0.xml` 换成 `sitemap-en.xml`，条目相同（5 个可收录页面）。

## 验证与限制

全部在本机工作树、Node 24.15.0、pnpm 10.21.0 上跑（2026-11-29），命令和真实输出：

| 命令 | 基线 `53a62b6b` | 改动后 |
|---|---|---|
| `pnpm --filter @sairn/website test` | tests 162，pass 162，fail 0，skipped 0 | tests 200，pass 200，fail 0，cancelled 0，skipped 0，todo 0 |
| `pnpm --filter @sairn/website build` | 成功，7 页 | 成功，7 页；「5 indexable page(s) in published.json, 70 file(s) in objects.json」 |
| `pnpm --filter @sairn/website test:dist` | tests 95，pass 95，fail 0，skipped 0 | tests 100，pass 100，fail 0，cancelled 0，skipped 0，todo 0 |
| `pnpm test:brand` | 未在基线上跑 | 退出码 0：Brand check passed；og:check 通过；终端 Test Files 8 passed，Tests 64 passed；官网 tests 200 pass 200；跨应用 tests 7 pass 7，skipped 0 |
| `node --test … tests/i18n-site-build.test.mjs`（新，`pnpm test` 里也跑） | — | tests 16，pass 16，fail 0；8 次构建共约 11.5 秒 |

- 新测试：`tests/sitemap.test.mjs`（11 条）、`tests/i18n-layout.test.mjs`（10 条）、`tests/i18n-site-build.test.mjs`（16 条，带夹具的真实构建：语言和方向、互指标注、规范网址、语言首页、受限地区说明、站点地图文件集合和格式、`lastmod`、两次构建逐字节相同、四种错误各让构建以非零退出码失败、没有页面的语言哪里都不出现、内链、两份清单、终端链接、隔离组件、不开开关时没有任何夹具），`tests/built/i18n-site.test.mjs`（5 条，普通构建）。改的旧测试：`platform-contract`（`<html>` 断言）、`publication-build-steps`（钩子现在有三个，新增「没有清单数据就失败」）。
- 变异核对（改完跑、再改回）：页脚改回 `-ml-2` → `i18n-layout` 1 条失败；去掉站点地图的重复检查 → `sitemap` 2 条失败；`lastmod` 改成只取 `publishedAt` → 1 条失败；语言切换器在没有首页时也给链接 → `i18n-layout` 1 条失败。
- **规模**（验收第 11 条）：`WEBSITE_FIXTURES=1 WEBSITE_FIXTURE_SCALE=4300 node tests/site-build.mjs …`，生成 4,329 个 HTML 页面（published.json 里 4,325 个可收录页面、29 条 `excluded`），`/usr/bin/time -l` 读数：实耗 7.87 秒（user 5.54、sys 2.11），最大常驻内存 738,213,888 字节；`dist/` 共 4,401 个文件、139,481,518 字节（`du` 142,628 KB，其中 `_astro/` 1,360 KB）；11 个站点地图文件，各语言 45,949–48,919 字节，索引 752 字节。产物目录用完删除。
- **字体回退的限制**：Fonts API 生成的 `--font-plex-sans` 末尾已有 `ui-sans-serif`、`system-ui`、`sans-serif` 等通用族，`:lang()` 的名单只能接在它们后面，所以只在系统字体没有这种文字的字形时起作用（Windows、Linux 上多见），macOS 上通常由 `system-ui` 按 `lang` 选字。要让名单排在通用族之前，要改 `astro.config.mjs` 的 `fonts` 回退列表，不在本轮文件范围里，写进了待决问题。没有在真机或浏览器里看过各语言的渲染。
- 阿拉伯语页面里按钮的箭头图标（`ButtonChip`）没有随方向翻转，没处理。
- Biome 的配置忽略 `apps/website`，`pnpm exec biome check` 对这些文件不处理任何文件；官网没有 `astro check`，类型只靠构建时的类型剥离，没有做类型检查。
- `pnpm memory:test`：tests 12，pass 12，fail 0，skipped 0。`pnpm memory:check` 以退出码 1 失败：`ENOENT … apps/terminal/public/charting_library/charting_library.js`。这是已知问题（旧记录引用了 Git 忽略的图表库文件，新工作树里没有它），与本记录无关，没有为它改别的文件。本记录的元数据另用脚本核对过：JSON 能解析，`sources` 的 12 个路径都存在，四个必需的标题都在，议题 ID 在 `topics.json` 里，基线提交能解析。
- **没有做**：Codex 只读评审（开发约定要求推送前做；本轮不推送）；第 9 条的第 2 个改动（删依赖、锁文件、钉版本的断言、README Platform 一节、官网规划，没开）；九种语言的正式译文；真实浏览器里各语言的版面检查。

## 第 1 轮返工（2026-11-29，Codex 对抗评审之后）

Codex 对 `f06c000e..004db42c` 做了只读的对抗评审（阻断 1 条、重要 4 条、次要 3 条），协调会话定了处理方式，规则是最多两轮，这是第 1 轮。返工提交 `1c0fac44`（代码、测试和接口说明）。上一次返工因额度用完中断，工作树里留着 16 个文件的改动和新文件 `indexing.ts`，没有提交，也没有测试：逐个看过，第 2、4、5、6、7 条和第 3 条的 `Nav` 部分方向对，保留并补完；`sitemap.test.mjs` 因为它删掉的导出 `SITE_FIXTURE_LEDGER` 跑不起来，改成调 `siteFixtureLedger({})`；它的 `WEBSITE_FIXTURE_PROVIDERS` 只限制夹具提供者，不够（见第 1 条），改了；`WEBSITE_FIXTURE_LAYOUT_FAULT` 改名为 `WEBSITE_FIXTURE_CASE`，多一种 `english-noindex`；发布目录检查里 `startsWith("..")` 会把 `dist/..release` 当成在外面，改成按 `..` 加分隔符判断。

逐条结论（文件和行号指改动后）：

1. **阻断：C、D 加夹具或正式页面后 B 的测试会失败。成立。** 推演：旧测试取「路径含 fixture 的全部页面」和固定的 13 页比，C 的 `learn/fixture-c-example` 一出来就失败；普通构建钉了七页和 `sitemap-en.xml` 一个语言文件。不止这两处：语言首页的集合、404 的链接、站点地图的文件集合、`de` 和 `ko` 没有文件、切换器的链接、第 9 条按语言统计的集合，都假设整站只有 B 的页面，C 的夹具只要有一种新语言就会让它们失败。处理：B 的固定页面列表按夹具路由写在 `<main>` 上的 `data-fixture-provider` 取（`tests/i18n-site-build.test.mjs` 的 `bFixturePaths`）；整站性质的断言放在只跑 B 四个提供者的构建上，开关是 `WEBSITE_FIXTURE_PROVIDERS`（`source.ts` 的 `selectProviders()`，只在 `WEBSITE_FIXTURES=1` 时读，夹具的和正式的提供者都算，所以 C、D 以后的正式页面也不会改动这些断言）；另一次不设它的夹具构建跑全部提供者，做整站的一致性检查（语言和方向、互指、规范网址、站点地图 = 发布清单 = 可收录页面、对象清单 = `dist/`、内链、受限地区说明），并核对 B 的页面和隔离构建里一样；普通构建只要求现有七页都在、没有夹具、有 `sitemap-en.xml` 和索引，不再钉死页数。会失败的测试：在构建出的站点上加一页由别的模板渲染的 `/learn/fixture-c-example/`，B 的列表不变，而旧的按路径过滤会把它算进去；普通构建的检查函数在多一篇日语文章和 `sitemap-ja.xml` 的站点上照样通过。限制：现在仓库里没有 C、D 的提供者，所以两次夹具构建的产物相同，真正的共存要等集成分支上再看一次。
2. **重要：收录有两个来源。成立，两种序列都能到。** 推演：旧 `alternates()` 取同组里生成了的全部版本，不看 `indexable`，`Base` 只在自己不收录时不输出互指，所以英语版报成不收录时，简中和西语照样列它和 `x-default`；`Base` 用 `noIndex === true || !indexable`，模板传 `noIndex` 能把注册接口里可收录的页面压成 `noindex`，两份清单却照样收录。处理（按协调会话定的）：`registry.ts` 的 `alternates()` 只取生成并且可收录的版本，不收录的版本自己返回空，也不出现在别人的结果里；布局的 hreflang 和 `x-default`、发布清单的 `alternates` 都只从它取；切换器改用新的 `groupVersions()`（同组生成了的全部版本），读者仍能切到不收录的版本。`Base` 给了 `pageKey` 时 `noIndex` 只能重复注册接口，矛盾就抛错（`src/lib/publication/indexing.ts`）。会失败的测试：`english-noindex` 构建（简中和西语只列 `zh-Hans`、`es`，没有 `x-default`；英语页 `noindex`、不在清单里；切换器仍链英语版），`noindex-conflict` 构建以非零退出码失败，`tests/i18n-indexing.test.mjs` 的注册接口和 `registryNoIndex` 单元测试。退回旧实现各自失败（见下面的变异核对）。
3. **重要：示例会让 C、D 重复认领 B 的夹具网址，注释会漏掉自己的夹具，`Nav` 只传 `locale` 得到 `<locale>_home`。成立。** 推演：接口说明第 2.2 节的示例按 `type === "learn"` 和英语过滤，开夹具时和 B 的夹具路由都产出 `/learn/fixture-partial/`；核对了 Astro 7.4.2 的 `node_modules/astro/dist/core/config/schemas/defaults.js` 第 56 行，`prerenderConflictBehavior` 默认是 `"warn"`，所以构建只告警。处理：示例改成按 `page.provider` 列出这个路由负责的提供者（含自己的夹具提供者），第 2.2 节写明不按 `type`、不按 `fixture` 过滤及原因，`ResolvedPage.fixture` 的注释、`navigation.ts` 的 `B_FIXTURE_PROVIDERS` 注释同步；`Nav` 给了 `locale` 而没给 `pageType` 时构建失败（`terminal-links.ts` 的 `headerTerminalUrl()`），接口说明第 8.2 节写明 C 传 `learn` / `glossary`、D 传 `markets`、语言首页传 `home`。会失败的测试：`nav-without-page-type` 构建失败；`headerTerminalUrl` 单元测试；接口说明里不再有旧示例和 `pageType ?? "home"`。没有把 `prerenderConflictBehavior` 设成 `"error"`：那是 `astro.config.mjs` 顶层的选项，不在第 15 节给 B 的两段里，列为待负责人决定。
4. **重要：发布目录设进 `dist/` 时对象清单不完整。成立。** 推演：`published.json` 先写进 `dist/.release/`，对象清单扫描时把它列为上传对象，最后写的 `objects.json` 不在清单里。处理：`finishBuild()` 一开始调 `assertOutsideDist()`，发布目录是 `dist/` 或在它下面就失败，什么都不写。会失败的测试：`WEBSITE_RELEASE_DIR=<dist>/.release` 的真实构建以非零退出码失败、目录没有建出来；`finishBuild` 和 `assertOutsideDist` 的单元测试（含 `dist/..release` 和 `..dist` 两个边界）。
5. **重要：按语言的字体排在通用族之后。成立。** 推演：Fonts API 把 `fallbacks` 写进 `--font-plex-sans`，展开后是 Plex、`ui-sans-serif`、`system-ui`、`-apple-system`、`"Segoe UI"`、`sans-serif`，`:lang()` 的名单只能接在后面。处理（协调会话把 `fonts` 段归给 B 第二步，只动了这一段，没碰 `markdown` 段）：Plex Sans 的 `fallbacks` 只留 `"IBM Plex Sans"`；`locale-fonts.css` 写整站的 `--font-sans`，英语是 Plex 加原来那串通用族，各语言是 Plex、本语言的系统字体、再通用族。构建出的 CSS 里 `@theme` 那句在 `@layer theme` 里，新规则不在层里，靠层序胜出。会失败的测试：`tests/i18n-indexing.test.mjs` 核对配置和样式表的顺序，`tests/built/i18n-site.test.mjs` 核对构建出的 CSS；把 `fallbacks` 改回原样时失败。`tests/built/home-layout.test.mjs`（现有的产物测试）里钉 `--font-plex-sans` 值的那条断言随之改写，另加一条钉英语的 `--font-sans`，英语实际的字体顺序和以前相同。没有在真机或浏览器里看过各语言的渲染。
6. **次要：普通构建会处理夹具专用输入。成立。** 推演：`site.ts` 的 `import.meta.glob(..., { eager: true })` 在普通构建里也加载 `fixtures-site.ts`，它的模块顶层调 `scaleCount()`，`WEBSITE_FIXTURE_SCALE=invalid` 就抛错。处理：规模页面改成在 `pages()` 和 `ledger`（取值器）被注册接口调用时才算，注册接口只对运行的提供者读这两样。会失败的测试：不开夹具、设四个夹具专用变量（含非法的规模和不存在的提供者编号）的构建成功；开夹具时非法规模照样失败；子进程里带非法规模导入这个模块不抛错。
7. **次要：404 多一行可见正文。成立。** 处理：去掉 `This site in other languages` 那一行，组名只作 `<nav>` 的 `aria-label`。会失败的测试：夹具构建的 404 正文去掉语言链接那组之后等于普通构建的 404 正文，那组的文字等于链接文字。
8. **次要：三处变异能绕过验收。成立。** 处理：`checkLanguageAndDirection` 按测试里自己写的一张表核对每页的 `og:locale`；`checkManifests` 逐页核对发布清单的 `alternates` 等于这页 HTML 的 hreflang（`x-default` 除外）；`checkHreflang` 另要求每个被列出的版本可收录；第 9 条按页面本身（语言首页、夹具页的编号）定出应有的页面类型，逐个链接核对 `utm_campaign`，页头必须有终端链接。三个变异各跑了一次，都有测试失败（见下）。

**变异核对**（改完跑、再改回，用临时脚本逐个替换源码）：评审的三个变异——阿拉伯语 `og:locale` 改成 `en_US` → 2 条失败；`manifestData()` 滤掉 `ar` → 3 条失败；`Nav` 的新调用固定 `"home"` → 2 条失败。退回本轮的修正——`alternates()` 改回不看 `indexable` → 2 条失败；`Base` 改回 `noIndex === true || !indexable` → 1 条失败；`Nav` 改回默认 `home` → 2 条失败；去掉发布目录检查 → 2 条失败；规模改回在模块顶层读 → 2 条失败；404 加回标题行 → 1 条失败；字体回退改回原样 → 1 条失败。

**现有页面的产物**：把 `004db42c` 的 `apps/website`、`brand`、`legal`、`apps/terminal/src` 用 `git archive` 取到草稿目录、借用本工作树的依赖构建一次，和本轮的构建比较七个现有页面：去掉 CSS 文件名哈希、CSP 哈希、字体名哈希和 `--font-plex-sans` 的值之后逐字相同；`--font-plex-sans` 从 Plex 加通用族变成只有 Plex，通用族挪进 `--font-sans`。`sitemap-en.xml`、`sitemap-index.xml`、`robots.txt` 逐字相同。

**命令和真实结果**（Node 24.15.0、pnpm 10.21.0，2026-11-29）：

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | tests 215，pass 215，fail 0，cancelled 0，skipped 0，todo 0 |
| `pnpm --filter @sairn/website build` | 成功，7 页；「5 indexable page(s) in published.json, 70 file(s) in objects.json」 |
| `pnpm --filter @sairn/website test:dist` | tests 101，pass 101，fail 0，cancelled 0，skipped 0，todo 0 |
| `pnpm test:brand` | 退出码 0：Brand check passed；og:check 两张图逐像素相同；终端 Test Files 8 passed，Tests 64 passed；官网 tests 215 pass 215；跨应用 tests 7 pass 7，skipped 0 |
| `tests/i18n-site-build.test.mjs`（`pnpm test` 里也跑） | tests 22，pass 22，fail 0；14 次构建，约 21 秒 |
| 规模构建 `WEBSITE_FIXTURES=1 WEBSITE_FIXTURE_SCALE=4300 node tests/site-build.mjs …`，`/usr/bin/time -l` | 退出码 0；实耗 6.10 秒（user 5.73、sys 1.84），最大常驻内存 732,282,880 字节；4,329 个 HTML、`dist/` 共 4,401 个文件、`du` 142,632 KB；published.json 4,325 页、29 条 `excluded`；各语言站点地图 45,949–48,919 字节，索引 752 字节。产物目录用完删除 |

**需要负责人或协调会话定的**：

- 共用契约第 8 节和工作包 B 验收第 2 条写的是「同组里可生成的语言」，本轮按协调会话的裁定收窄成「可生成并且可收录」；契约在研究仓库里，本工作包不改，要由协调会话改文字。切换器仍链不收录的版本（交付物第 6 条说的是「可生成」）。
- 是否在 `astro.config.mjs` 顶层设 `prerenderConflictBehavior: "error"`，让两个路由产出同一个网址时构建失败，而不是只告警。不在 B 的两段里，没有动。
- `WEBSITE_FIXTURE_PROVIDERS`、`WEBSITE_FIXTURE_CASE` 是新的测试开关，只在 `WEBSITE_FIXTURES=1` 时读；契约第 3 节「夹具只在开关打开时参与」不受影响，要不要写进契约由协调会话定。

**其余待决**：两次夹具构建现在产物相同，B 的断言和 C、D 共存的实效要在集成分支上再跑一次；各语言字体的真实渲染没有看过；第 2 轮评审没有做。

**把关复核**（独立会话，2026-11-29）：在草稿副本里加了一个假的 C 提供者和路由（`/learn/c-example/` 的 en、de、ja），`tests/i18n-site-build.test.mjs` 仍 22 条全过；把隔离构建的 `WEBSITE_FIXTURE_PROVIDERS` 去掉后 7 条失败，说明 B 的断言确实只靠隔离构建成立。同一个提供者改成正式提供者、写进台账做普通构建，`test:dist` 101 条全过。另发现发布目录检查只按字面路径比较：经过一个指向 `dist/` 的符号链接设置 `WEBSITE_RELEASE_DIR`，真实构建退出码 0，`published.json` 写进了 `dist/`。修正为比较前先解析已存在部分的符号链接（`integrations/release-files.mjs` 的 `assertOutsideDist`），`tests/i18n-indexing.test.mjs` 第 4 条补了符号链接的情形；修正前这条失败，修正后同样的真实构建退出码 1、`dist/` 里没有清单。修正后 `test` 215/215、`build` 7 页、`test:dist` 101/101、`pnpm test:brand` 退出码 0，均无跳过。

## 第 2 轮返工（2026-11-29，Codex 复审之后）

Codex 对固定范围 `f06c000e..14e39171` 做了只读复审（阻断 1 条，不是 B 的缺陷；重要 3 条；次要 2 条）。这是第 2 轮，也是规则允许的最后一轮。协调会话定的处理：只改重要 1 到 3，次要 4、5 不改，改完在临时副本里试合并 C 和 D。返工提交 `bd9819c2`（代码、测试和接口说明第 8.2、8.6、8.7、8.9 节）。

逐条结论（文件和行号指 `bd9819c2`）：

- **阻断：D 的 `628cf16f` 和新版 `Nav` 不能一起构建。成立，不是 B 的缺陷，B 没改。** D 的分支现在是 `4b1a0c7a`（其后的 `e29822a1` 补上了 `pageType`），工作树干净；试合并的副本里 `src/` 下没带 `pageType` 的 `<Nav>` 只剩七个现有页面（`<Nav />`，不传 `locale`，照旧）和夹具路由里故意的那一处。用这个头试合并，带夹具和不带夹具的构建都成功（见下面的试合并）。
- **重要 1：清单文件是符号链接时能绕过发布目录检查。成立。** 推演：`assertOutsideDist()` 只看发布目录本身；`writeFileSync()` 写已存在的符号链接时跟着链接写，所以 `published.json` 和 `objects.json` 链到 `dist/leaked-*.json`，两份清单都落进 `dist/`；对象清单是在写 `objects.json` 之前扫描的，所以列了 `leaked-published.json`，没列 `leaked-objects.json`，和评审说的一致。处理：`integrations/release-files.mjs` 第 61 行的 `assertReleaseTarget()`：清单路径已存在而且是符号链接（不论指向哪里），或不是普通文件，或真实路径落在 `dist/` 里，就抛错；`finishBuild()`（`integrations/publication.mjs` 第 87 行）在读清单数据、跑构建步骤之前把两个路径都查一遍，所以只有 `objects.json` 是链接时 `published.json` 也不会写。写入改用第 82 行的 `writeReleaseFile()`：再查一次，删掉旧文件，以 `flag: "wx"`（`O_CREAT | O_EXCL`）新建，不跟随链接；指向 `dist/` 里文件的硬链接也只是被解除，不会被写穿。没用的 `writeJson()` 删了。会失败的测试：`tests/i18n-site-build.test.mjs` 的「7: a manifest path that is a symbolic link into dist/ …」用评审的输入做真实构建，要求非零退出码、`dist/` 里没有两个 `leaked-*.json`、链接原样留着；`tests/i18n-review-2.test.mjs` 的三条单元测试（两个链接、只有一个链接、链到 `dist/` 外的链接、目录、经过链到 `dist/` 的目录、硬链接）。
- **重要 2：已注册的现有页面能绕过收录冲突检查。成立。** 推演：旧 `Base.astro` 第 31、32 行只在有 `pageKey` 时取注册页，现有页面都不传 `pageKey`，所以 `/terms/` 加 `noIndex` 后 HTML 是 `noindex`，`published.json` 和 `sitemap-en.xml` 照样收录。处理：`src/lib/publication/indexing.ts` 第 26 行的 `governingPage()`：先按网址找已生成的注册页（和页脚用的 `pageAtPath()` 是同一个查法，带不带尾斜线、`/404` 都认），找不到就取网址所在的子树页（`/blog/<文章>/` 归 `/blog/`，评审没提，但它也是现有页面，否则一篇文章去掉 `noIndex` 就会可收录却不进站点地图）。`Base.astro` 第 39、45 行：没给 `pageKey` 时用它，找到了就走同一个 `registryNoIndex()`，矛盾就让构建失败；规范网址和互指标注照旧，所以七个现有页面的产物不变（改动前后各构建一次，全部 HTML、XML、TXT 逐字节相同，文件集合相同）。会失败的测试：`noindex-without-key` 构建（`WEBSITE_FIXTURE_CASE` 新增的一种：夹具路由给 `learn/fixture-partial` 英语版传 `noIndex`、不传 `pageKey`）以非零退出码失败；`tests/i18n-review-2.test.mjs` 里 `/terms/` 加 `noIndex={true}` 抛出「page terms en is indexable in the registry」，`EXISTING_PAGES` 的每一页都能按 Astro 给的网址找到，`/blog/<文章>/` 找到 `blog`，`/blogroll/` 不算 `/blog/` 的子树，404 和 `/blog/` 现在传的 `noIndex` 与注册接口一致。`terms.astro` 本身不能放测试开关，所以 `/terms/` 这一条是在注册接口和 `registryNoIndex()` 上测的，`Base` 的接线由夹具构建那一条证明。
- **重要 3：普通构建的夹具检查会误伤正文里写了 fixture 的合法页面。成立。** 推演：`tests/built/i18n-site.test.mjs` 旧第 30 到 35 行、`tests/i18n-site-build.test.mjs` 旧第 446、454、456 行对文件名、全部 HTML/XML/TXT/JSON 和两份清单搜 `/fixture/i`，描述里一句 testing fixture 就失败。处理：`tests/i18n-site-checks.mjs` 第 331 行的 `checkNoFixtures()` 按结构判断：没有一页带夹具路由的 `data-fixture-provider` / `data-fixture-page`；`dist/` 的文件、`objects.json` 的对象、站点地图的网址不在夹具页面的路径上或路径下；`published.json` 的 `pages`、`excluded`、`notices` 里没有夹具页面的编号加语言，也没有它们的网址。夹具页面的名单由 `tests/fixture-inventory.mjs` 在 node 里用 B 的提供者解析注册接口得到（49 条，含 `fixture-learn`、`fixture-empty` 这些夹具目录页，各种状态都算）。两处旧检查都换成它。会失败的测试：在普通构建的副本里加评审的 `/review-glossary/`（描述含 testing fixture，进 `dist/`、`sitemap-en.xml` 和两份清单），旧检查会失败（测试先断言这个词在文件里），新检查通过；另在副本里各泄漏一次：B 的夹具页放在它的路径、去掉标记后放在它的路径、带标记放在别的路径、夹具目录下的一个文件、`published.json` 多一条夹具的 `excluded`、`sitemap-en.xml` 多一个夹具网址，六种都失败。**限制**：C、D 的夹具提供者要读内容集合，node 里解析不了，名单只有 B 的夹具；它们的夹具泄漏由各自的测试查（C 有 `learn-no-fixtures.test.mjs`）。试合并时这项检查实际抓到了一次真泄漏，见下面。
- **次要 4：契约第 8 节和 B 验收第 2 条的措辞。不由 B 改。** 核对了研究仓库当前文件：`contracts.md` 第 336、337 行已写「可生成并且可收录」并说明英语版不收录时其他版本照常互指，找不到「参与互指标注的页面总有英语版」；`wp-b-i18n-foundation.md` 验收第 2 条（第 71 行）也已是「可生成并且可收录」。看起来协调会话已改，请它确认。
- **次要 5：两个字节相同的图标文件名不固定。成立，是已有行为，没改。** 骨架记录和本记录的验证一节都记过；这次改动前后的两次构建碰巧取了同一个名字。

**试合并**（草稿目录里 `git clone --shared` 本工作树，在 `bd9819c2` 上依次合并 C 的 `cc0ccc93`（`6e22d0c4` 之后的头）和 D 的 `4b1a0c7a`，都没有冲突；依赖从本工作树复制，不是链接）：

| 检查 | 结果 |
|---|---|
| B 的测试文件（`i18n-*`、`sitemap`、`terminal-links-locale`、`publication-*`、`platform-contract`） | tests 116，pass 116，fail 0，skipped 0；其中两次夹具构建跑着 C、D 的夹具提供者 |
| 全部 `tests/*.test.mjs` | tests 317，pass 311，fail 6：`market-config-changes` 4 条、`market-provider` 1 条、`market-pages-build` 整个文件，都是 `ERR_UNSUPPORTED_ESM_URL_SCHEME … 'astro:'`。D 的 `tests/publication-providers.mjs` 在 node 里导入全部提供者，C 的 `learn-fixtures.ts` 用到内容集合。不含 B 第二步、只合并 C 和 D 时同样这 5 条失败（另起分支核对过），是 C、D 之间的问题 |
| `astro build` | 成功，7 页；5 个可收录页面、70 个文件 |
| 全部 `tests/built/*.test.mjs` | tests 133，pass 132，fail 1：D 的 `markets.test.mjs` 同一个 `astro:` 错误；B 的 `i18n-site.test.mjs` 6 条全过 |

试合并里另发现一件事：C 的 `tests/built/learn-fixture-build.test.mjs` 开着夹具做构建，没有设 `WEBSITE_RELEASE_DIR`，所以把 `apps/website/.release/` 的两份清单换成了夹具构建的（`published.json` 里 51 处 `fixture-c-`）。之后单独再跑 B 的 `tests/built/i18n-site.test.mjs`，`checkNoFixtures()` 和清单一致性那几条失败，读到的正是这份夹具清单。`test:dist` 里两个文件并行跑，B 的测试先读到清单就通过，所以结果取决于先后。这要 C 的测试改（B 的测试构建都设了 `WEBSITE_RELEASE_DIR`），写进了待决。

第一次试合并时把 `apps/website/node_modules` 链接到本工作树，C 的那个测试把构建目录建在 `node_modules/` 下，于是写进了本工作树的 `node_modules/`（Git 忽略）；草稿副本里的文件在那次 `test:dist` 中被删光，原因没有查清。本工作树核对过：`git status` 干净，依赖都在，留下的 `node_modules/.learn-build-*` 已删除。第二次改成复制依赖，副本完好，上面的数字都来自第二次。

**命令和真实结果**（本工作树，Node 24.15.0，2026-11-29，`bd9819c2`）：

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | tests 224，pass 224，fail 0，cancelled 0，skipped 0，todo 0（约 26 秒） |
| `pnpm --filter @sairn/website build` | 成功，7 页；「5 indexable page(s) in published.json, 70 file(s) in objects.json」 |
| `pnpm --filter @sairn/website test:dist` | tests 101，pass 101，fail 0，cancelled 0，skipped 0，todo 0 |
| `pnpm test:brand` | 退出码 0：Brand check passed；og:check 两张图逐像素相同；终端 Test Files 8 passed，Tests 64 passed；官网 tests 224 pass 224；跨应用 tests 7 pass 7，skipped 0 |
| 修正前核对：源码退回 `14e39171`、保留新测试 | `tests/i18n-site-build.test.mjs` 恰好新增的两条失败（符号链接那条、不带 `pageKey` 那条）；`tests/i18n-review-2.test.mjs` 因缺少新导出无法加载 |
| 现有页面的产物 | `Base.astro` 退回 `14e39171` 和本轮各构建一次：全部 HTML、XML、TXT 逐字节相同，文件集合相同 |

**需要负责人或协调会话定的**：

- C 的 `learn-fixture-build.test.mjs` 做夹具构建时不设 `WEBSITE_RELEASE_DIR`，会覆盖 `apps/website/.release/` 里普通构建的两份清单，合并后 `test:dist` 的结果取决于先后。是要 C 给它的构建设 `WEBSITE_RELEASE_DIR`，还是由 B 让夹具构建在默认发布目录上失败？后者会让 C、D 现在的测试失败，本轮没有做。D 的 `market-pages-build.test.mjs` 是否也这样，没有核对（它在试合并里因 `astro:` 错误提前失败）。
- C、D 之间的 `astro:` 导入失败（D 的测试在 node 里导入全部提供者，C 的提供者用内容集合），不是 B 的问题，要 C 或 D 改。
- 次要 4 的契约措辞请协调会话确认是否已改完。

**其余待决**：普通构建的夹具检查只认得 B 的夹具名单；`governingPage()` 只管 `Base`，`Footer` 仍用 `pageAtPath()`（只用于语言切换器，子树页不需要）；按规则这是最后一轮返工，再有阻断或重要问题就暂停这个工作包。

## 第 3 轮（2026-11-29 晚，负责人批准的第三轮）

Codex 对 `f06c000e..15951431` 的最后一次评审：阻断 1 条、重要 1 条、次要 1 条、合并时的接缝 2 条。处理方式由协调会话定（见研究仓库 `docs/dev/handoff-wave2.md` 第 6 节）。修正提交 `3819fcf0`（代码、测试和接口说明第 8.6、8.7 节及文末「第三轮」）。行号指 `3819fcf0`。

- **阻断：发布目录写成大小写别名 `…/DIST` 能绕过检查。成立。** 在本机 APFS 上复现：旧 `insideDist()` 用 `relative(realpathSync(dist), realpathSync(path))` 比字符串，Node 的 `realpathSync` 不改大小写，`…/site/DIST`、`…/site/DIST/.release`、`via/DIST`（`via` 链到 `site`）、`VIA/Dist/sub`、`Site/dist` 五种写法都被放行。处理：`integrations/release-files.mjs` 第 48 行的 `insideDist()` 改成按设备号加 inode 判断：取路径里最近的已存在部分的真实路径，它和它的每一级父目录逐个与 `dist/` 的 `dev:ino` 比，命中就算在 `dist/` 里；`dist/` 不存在时直接报错。`assertOutsideDist()`、`assertReleaseTarget()` 都走它。会失败的测试：`tests/i18n-review-3.test.mjs` 两条（评审的输入走 `finishBuild()`；经符号链接的父目录加大小写别名、其下的清单路径），`tests/i18n-site-build.test.mjs` 第 624 行一条真实构建（`WEBSITE_RELEASE_DIR=…/DIST` 和 `…/via/Dist/.release`，要求非零退出码、`dist/` 里没有两份清单）。测试按文件系统的实际情况断言：大小写敏感的文件系统上 `…/DIST` 是另一个目录，构建应当成功，所以在那种机器上也不跳过。`tests/i18n-indexing.test.mjs` 原来用不存在的 `/site/dist` 做纯字符串的例子，改成真实目录。
- **重要：去掉两个标记、挪到 `/blog/` 下的 B 夹具页，泄漏检查发现不了。成立。** 推演：旧 `checkNoFixtures()` 只看夹具路由的两个属性和夹具页面的路径，`/blog/review-note/` 两样都不沾，而 `/blog/` 本来就不收录，站点地图和清单检查也不管它。处理：`tests/i18n-site-checks.mjs` 第 335 行新增 `checkRegisteredHtml()`，`checkNoFixtures()` 第一步就调它：`dist/` 里每个 HTML 都必须是 `published.json` 的 `pages` 或 `notices` 里的页面，或者是第 327 行明确列出的 `UNLISTED_STATIC_FILES`（`404.html`、`blog/index.html`，即注册接口里不收录的两个现有页面；`/blog/` 的子树不在名单里），多出来的一律报错；另外每个条目的 `file` 必须是它网址对应的文件，不能替别的文件作保。会失败的测试：`tests/i18n-site-build.test.mjs` 第 581 行，在普通构建的副本里按评审的做法造 `/blog/review-note/`（夹具 `<main>`、去标记、保留 `noindex`、重算 `objects.json`），再加两个同类输入（`/support/old/`、`/404/`），三种都要求检查失败，另有一条改 `published.json` 让 `terms` 的 `file` 指向挪来的文件；`tests/i18n-review-3.test.mjs` 核对名单等于 `EXISTING_PAGES` 里不收录的页面。普通构建本身照常通过。
- **次要：首页跨次构建的字节一致性受图标文件名影响。现象成立，不是 B 改出来的，也不在 B 的文件里，没改。** 核对：`src/assets/coins/xyz--BRENTOIL.svg` 与 `xyz--CL.svg`、`xyz--SKHX.svg` 与 `xyz--SKHY.svg` 两两字节相同，Vite 对同内容的资源只出一个文件，取哪个基名看模块处理的先后。评审也说两版都能复现。能改的地方是 `MarketIcon.astro`、`src/assets/coins/` 或 `scripts/market-icons.mjs`，契约第 15 节都没归给 B（D 的条目明确说现有的 `MarketIcon.astro` 不算 D 的）。站点地图不受影响，验收里「同样的输入构建两次，站点地图逐字节相同」照样成立。写进了待决。
- **接缝 1：B 的清单只覆盖 B 的提供者。留到集成。** 这一轮的 `checkRegisteredHtml()` 不看提供者，C、D 的夹具页只要以 HTML 漏进普通构建就会失败；剩下的缺口是只出现在 `published.json` 的 `excluded` 里的条目（评审注入的 `learn/c-fixture-example`），要 C、D 的夹具名单，而它们的提供者只能在 Astro 构建里解析。
- **接缝 2：出计划的测试用 `key.includes("fixture")` 判夹具。成立，已改。** `tests/fixture-inventory.mjs` 第 28 行的 `bFixtureIds()` 在 node 里解析 B 的提供者，取注册接口记的 `page.fixture`（来自提供者自己的 `fixture: true`），第 39 行的 `fixturePlanEntries()` 按它挑计划条目；`tests/publication-plan.test.mjs` 两条测试都换成它。会失败的测试：在旧头的副本里加一个模拟 C 正式文章 `learn/testing-fixture` 的提供者，旧测试第一条失败（列出的正是这条 `pending`），新测试两条都通过；`tests/i18n-review-3.test.mjs` 另用合成的计划钉住这一点。
- **接缝 2 的另一半：Tailwind 的 `@source`。没做，留到集成。** 契约第 15 节 B 的条目里没有 `src/styles/global.css`，按协调会话的安排写进集成清单。

**修正前核对**：在草稿目录里用 `git archive 15951431` 取出旧头（`apps/website`、`apps/terminal/src`、`brand`、`legal` 和根目录的配置，依赖用链接指向本工作树），放进新测试：`tests/i18n-review-3.test.mjs` 的两条阻断测试失败（「Missing expected rejection」「Missing expected exception」），`tests/i18n-indexing.test.mjs` 的第 4 条因新加的「dist/ 不存在要报错」失败；`tests/i18n-site-build.test.mjs` 只跑新加的两条（检查文件用旧的，只补上名单常量）：挪到 `/blog/review-note/` 的那条报「Missing expected exception: blog-review-note」，大小写别名那条构建退出 0；出计划的两份测试结果见上一段。

**命令和真实结果**（本工作树，Node 24.15.0，`3819fcf0` 的文件，提交前跑）：

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | tests 230，pass 230，fail 0，cancelled 0，skipped 0（约 28 秒） |
| `pnpm --filter @sairn/website build` | 成功，7 页；「5 indexable page(s) in published.json, 70 file(s) in objects.json」 |
| `pnpm --filter @sairn/website test:dist` | tests 101，pass 101，fail 0，cancelled 0，skipped 0，todo 0 |
| `pnpm test:brand` | 退出码 0：Brand check passed；og:check 两张图逐像素相同；终端 Test Files 8 passed、Tests 64 passed；官网 tests 230 pass 230；跨应用 tests 7 pass 7，skipped 0 |

`tabs-browser` 的 G-06 和终端的 `status-motion-surface-contract` 这一轮都没有偶发失败。

**留给集成的**：C、D 各自核对关掉夹具开关后自己的夹具不进 `published.json`（含 `excluded`）；C、D 若有生成但不收录、又不是迁移说明页的正式页面，要列进 `UNLISTED_STATIC_FILES`，否则 `checkRegisteredHtml()` 失败；在 `src/styles/global.css` 用 `@source` 把 Tailwind 的扫描范围收窄到 `src/`；C、D 的出计划测试也按提供者的夹具标志挑条目。

**待决**：同内容图标的文件名谁来固定（`MarketIcon.astro` 和图标资源不在任何一个第二波工作包的文件里）；以后要是有正式的博客文章，`/blog/<文章>/` 会被 `checkRegisteredHtml()` 拦下，到时要么进名单，要么让博客页按注册页报；有人把夹具正文直接写进 `blog/index.html` 这类名单里的文件，HTML 层的核对认不出，只靠标记和路径两项检查。

## 后续与替代关系

- 合并之后要做的（契约第 15 节「留到合并之后的」）：C、D 的路由按 `page.provider` 只取自己的页面（B 的夹具页面 `provider` 是 `fixtures`、`fixtures-site`，只按 `page.type` 过滤会和夹具路由生成同一个网址）；C、D 的模板给 `Nav` 传 `pageType`、给 `Footer` 传 `pageKey`；C、D 页面的 `<html lang>`、互指标注、页头页脚和终端链接的产物测试；F 的按语言检查受限地区说明和风险句；隔离组件的最终样式。
- 正式译文由 Codex 从 `common/en.json` 重新翻译后覆盖九个临时文件，试产时和工作包 G 的术语表对一遍。
- 去掉 `@astrojs/sitemap` 依赖的小 PR：没开，按原规则等负责人逐次同意，从 A 合并之后的 `main` 起步。
- 本记录不替代任何记录；骨架记录 `2026-11-28-website-i18n-foundation-skeleton.md` 仍有效。
