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
  "commits": ["eaf6e206", "676290a2", "0cdbdefc"],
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
    { "path": "apps/website/tests/built/i18n-site.test.mjs" }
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

## 后续与替代关系

- 合并之后要做的（契约第 15 节「留到合并之后的」）：C、D 的路由按 `page.provider` 只取自己的页面（B 的夹具页面 `provider` 是 `fixtures`、`fixtures-site`，只按 `page.type` 过滤会和夹具路由生成同一个网址）；C、D 的模板给 `Nav` 传 `pageType`、给 `Footer` 传 `pageKey`；C、D 页面的 `<html lang>`、互指标注、页头页脚和终端链接的产物测试；F 的按语言检查受限地区说明和风险句；隔离组件的最终样式。
- 正式译文由 Codex 从 `common/en.json` 重新翻译后覆盖九个临时文件，试产时和工作包 G 的术语表对一遍。
- 去掉 `@astrojs/sitemap` 依赖的小 PR：没开，按原规则等负责人逐次同意，从 A 合并之后的 `main` 起步。
- 本记录不替代任何记录；骨架记录 `2026-11-28-website-i18n-foundation-skeleton.md` 仍有效。
