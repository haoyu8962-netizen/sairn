<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-learn-glossary",
  "date": "2026-11-29",
  "title": "官网工作包 C：文章和术语的集合、模板、目录页与取数标记",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "在接缝提交 53a62b6b 上做工作包 C：learn、glossary、facts、market-qa 四个集合和 glossary-pointers，显式锚点与取数标记的处理函数，文章和术语的提供者（资格、valuesHash、跨文件检查、14 天变旧告警），文章、术语和两个目录页的模板与路由，Article/BreadcrumbList/DefinedTerm/CollectionPage 结构化数据，取数标记登记模块和 checkedValues 指纹命令，learn 词典（九种译文是临时的），稿件格式说明。夹具只在 WEBSITE_FIXTURES=1 时读入。官网源码测试 193 项、构建、构建后测试 116 项、test:brand 全部通过；普通构建的 dist/ 与基线相比只差两组同哈希 SVG 的文件名。没有推送、没有开 PR、没有做交叉评审。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["02d0de65"],
  "sources": [
    { "path": "apps/website/docs/content-format.md" },
    { "path": "apps/website/docs/publication-interface.md" },
    { "path": "apps/website/src/content.config.ts" },
    { "path": "apps/website/src/lib/learn/pages.ts" },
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

## 后续与替代关系

本记录不取代其他记录。合并后要补：非英语页面的 `common` 词典接上之后去掉英文回退；市场页（D）接 `market-qa` 并做译文锚点比对；D 的 `src/components/markets/**` 子目录同样会让上面两个既有测试 EISDIR，需要有人改测试或改放法。
