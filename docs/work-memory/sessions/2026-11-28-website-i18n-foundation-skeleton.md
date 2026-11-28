<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-28-website-i18n-foundation-skeleton",
  "date": "2026-11-28",
  "title": "官网多语言底座第一步：接口骨架（语言表、页面注册接口、台账读取、空登记表、词典目录、出计划）",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "工作包 B 第一步：新增语言表、页面注册接口（提供者自动发现、和台账合并算状态、plan 与 build 两种模式、现有页面与语言首页与夹具三个提供者、派生页面声明）、台账读取函数和空台账、空的取数标记登记模块和功能主张登记表、三个界面词典目录、build-steps 挂接点和出计划命令，以及接口说明。没有现有页面导入注册接口，astro build 的 dist/ 与基线逐文件相同；site.test.mjs 的英文断言限定到现有页面。本机测试、构建、构建后测试和 test:brand 通过；没有推送、开 PR 或做 Codex 评审。",
  "thread": null,
  "baseCommit": "6bf37b8c",
  "commits": [],
  "sources": [
    { "path": "apps/website/docs/publication-interface.md" },
    { "path": "apps/website/src/i18n/locales.ts" },
    { "path": "apps/website/src/lib/publication/registry.ts" },
    { "path": "apps/website/src/lib/publication/providers/fixtures.ts" },
    { "path": "apps/website/integrations/publication.mjs" },
    { "path": "apps/website/scripts/publication-plan.mjs" },
    { "path": "apps/website/tests/publication-registry.test.mjs" },
    { "path": "apps/website/tests/built/site.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网多语言底座第一步：接口骨架（2026-11-28）

## 背景与范围

同步记录，2026-11-28，未取得任务标识。工作树 `.claude/worktrees/site-b-i18n-foundation`，分支 `feat/site-b-i18n-foundation`，基线 `origin/main` = `6bf37b8c`（快照刷新 PR #31 合并之后）。任务来自本地研究仓库的开发文档：工作包 B（多语言底座）只做「第一步：接口骨架」，不做第二步（路由、布局、站点地图、发布清单、对象清单、词典译文、页头页脚、语言切换器、语言首页模板、字体、方向组件、终端链接）。约定见那里的共用契约第 1–3、6、7、10 节；官网仓库里的落点和签名写在 [接口说明](../../../apps/website/docs/publication-interface.md)。

授权范围：只在本机提交，不推送、不开 PR、不合并、不发布，不碰 `apps/terminal`、`legal/`、`brand/`、`.github/`，不加依赖。

## 结论与依据

做了六项，文件都在 `apps/website/` 下：

1. 语言表 `src/i18n/locales.ts`：十行，列与契约第 1 节相同（目录、文件名、`lang`、方向、终端 `lang`，德语为 `null`）。
2. 页面注册接口 `src/lib/publication/`：`resolvePublication()` 是纯函数；`site.ts` 在构建里用 `import.meta.glob("./providers/*.ts", { eager: true })` 自动发现提供者、读打包进来的台账和两个环境开关（`WEBSITE_FIXTURES=1`、`WEBSITE_PREFLIGHT=1`）。三个提供者：`existing.ts`（英语首页、四个法律页、`/blog/` 带 `subtree`、404）、`home.ts`（九个语言首页的派生声明，不参与互指）、`fixtures.ts`（`fixture: true`，带自己的台账，覆盖每种状态和每个原因代号，含只有 `withdrawn` 的市场页记录和计划里状态为 `notice` 的迁移说明页）。
3. 台账：`src/lib/publication/ledger.ts` 的 `readLedger` / `parseLedger` 等，`src/data/publish-ledger.json` 是 `{}`。
4. `src/lib/values/registry.ts`、`src/config/feature-claims.ts`：只有类型和读取函数，数组为空。
5. `src/i18n/ui/{common,learn,markets}/en.json`：`common` 有日期标签、风险句、受限地区短句、「法律文件以英文为准」和十种语言的英文名称；另两个是 `{}`。`src/i18n/ui.ts` 有占位符和取文字的函数。
6. 接口说明 `docs/publication-interface.md`。

另外两处挂接：`integrations/publication.mjs` 的 `publication()` 加在 `astro.config.mjs` 集成列表的最后，构建结束时按文件名顺序运行 `build-steps/*.mjs`（现在没有步骤，工作包 E 的版本标记放这里）；`scripts/publication-plan.mjs`（`pnpm --filter @sairn/website publication:plan`）在临时目录里跑一次 `astro build`，只在这次注入 `/publication-plan.json` 路由，由注册接口在 plan 模式下算出计划，填上 `commit` 后写到 `.release/plan.json`（新加进 `.gitignore`），临时目录删掉。

取舍和依据：

- **出计划为什么要跑一次构建**：C 的提供者要读内容集合（`astro:content`），只在 Astro 的构建环境里可用。核对了 Astro 7.4.2 的源码：默认的预渲染器在同一个进程里导入打包产物（`core/build/default-prerenderer.js`），`injectRoute` 接受 `{ pattern, entrypoint, prerender }`（`types/public/internal.d.ts`），编程接口 `build()` 的内联配置里数组和配置文件里的数组拼接（`core/config/merge.js`），`outDir` 可以覆盖。所以用编程接口加一个只在这次生效的集成，正式构建里没有这个路由。代价是页面会在临时目录里渲染一遍。另一条路是用 `getViteConfig` 在 node 里加载模块，要自己处理内容层的同步，没有采用。
- **迁移说明页的信息从哪来**：契约第 3 节的提供者字段里没有迁移目标，而状态取决于台账和新页面是否生成，只有注册接口能算。所以给市场页的提供者加了可选字段 `migratedTo`。现有页面加了可选字段 `subtree`，用来把 `/blog/` 下面的路由登记为不收录。两处都列为和契约不一致的地方，等契约改。
- **英文版不可生成时**译文的原因一律记 `english-unavailable`，优先于译文自己的原因；已撤下的原因代号记 `withdrawn`。
- **site.test.mjs**：只把 `MARKETING_PAGES` 限定到注册接口里类型为现有页面的文件（含 `/blog/` 的子路由），断言本身没改；另加一条测试，确认首页、404、`/blog/` 和以前 Astro 生成的每一页都仍在这个集合里。

## 验证与限制

全部在本机工作树、Node 24.15.0、pnpm 10.21.0 上跑（2026-11-28）。

| 命令 | 基线（改动前） | 改动后 |
|---|---|---|
| `pnpm --filter @sairn/website test` | 102 通过 | 143 通过（新增 41 条） |
| `pnpm --filter @sairn/website build` | 成功，7 页 | 成功，7 页 |
| `pnpm --filter @sairn/website test:dist` | 94 通过 | 95 通过（新增 1 条） |
| `pnpm test:brand` | 未在基线上跑 | 通过（终端 8 个文件 64 条、官网 143 条、跨应用 7 条） |
| `node --test scripts/ci-workflows.test.mjs` | — | 20 通过 |
| 新增的 6 个测试文件用 Node 22.18.0 跑 | — | 41 通过 |

- **产物不变**：基线和改动后各对 `dist/` 的 70 个文件逐个算 MD5 比较，相同。第一次改动后的构建里有两处不同：`_astro/xyz--SKHY.CbyBNWDf.svg` 变成了 `xyz--SKHX.CbyBNWDf.svg`，`index.html` 里的引用随之改变；这两个图标内容相同，Astro 合并时取哪个名字不固定。之后连续构建三次都是 `SKHY`，`index.html` 的 MD5 与基线相同，再比一次 70 个文件全部相同。这一处不确定是现有的行为，和本次改动无关。
- **出计划**：不带夹具输出 16 条（7 个现有页面、9 个语言首页都是 `suppressed` / `no-children`），`commit` 为 `6bf37b8c…`，仓库里的 `dist/index.html` 前后 MD5 相同。`--fixtures` 输出 60 条，`live` 22、`suppressed` 27、`pending` 4、`withdrawn` 2、`ineligible` 3、`notice` 2。把台账临时改成非法内容时退出码为 1、不写输出文件，随后改回 `{}`。`--bogus` 退出码为 2。
- 出计划的第一版有两个问题，已改：从仓库根目录运行时，Astro 把预渲染产物写到当前目录的 `.astro/`，从那里找不到 `big.js`，构建失败；失败后进程没有退出（Fonts API 的本地服务还开着），挂了 10 分钟被手动结束。现在脚本先切到 `apps/website`，结束时显式退出。那次在仓库根留下的 `.astro/` 已删除。
- `tsc -p apps/website/tsconfig.json --noEmit`（仓库根的 TypeScript 5.7.2）只报两条已有的错误，都在官网测试会引到的 `apps/terminal` 文件里（`@/` 别名）；新文件没有报错。官网没有 `astro check`。
- `pnpm memory:test`：12 条通过。`pnpm memory:check` 和 `pnpm memory:index` 都以退出码 1 失败：`ENOENT … apps/terminal/public/charting_library/charting_library.js`。这是已知问题：旧记录引用了 Git 忽略的图表库文件，新工作树里没有它，与本记录无关，没有为它改别的文件。本记录的元数据另用脚本核对过：JSON 能解析，`sources` 的 8 个路径都存在，四个必需的标题都在，议题 ID 在 `topics.json` 里，基线提交能解析。`git diff --check` 无输出。
- **没有做**：交叉评审（Codex 只读评审）没做，推送之前要做；第二步全部内容；约 4,300 页的规模构建（第二步的验收项）。

## 独立核验后的修正（2026-11-28）

另一个会话对照工作包文档核验了骨架提交，改了三处，另起一个提交：

- `ledgerTypeOfKey("markets/deployers")` 原来返回 `market`：共用契约第 2 节的部署方对比页编号就是 `markets/deployers`，按原来的代码 D 声明它会被注册接口拒绝（「the key belongs to a ledger type」），台账却接受这个编号的记录。现在 `markets/category`、`markets/deployers` 不算有台账的编号，两边各加了测试。
- 契约第 3 节「已经发布过的市场页所在的批次被关掉，构建失败」：提供者不读台账，只有注册接口能发现，原来静默记成 `suppressed`。现在有 `publishedAt`、没撤下的市场页报 `batch-closed` 时抛错，已撤下的照旧记 `withdrawn`。
- `tests/built/site.test.mjs` 和 `tests/publication-registry.test.mjs` 原来用 `loadProviders()` 加载整个提供者目录：C、D 的提供者一旦导入 `astro:content`，node 加载不了，两份测试在顶层就失败；注册测试还钉死了目录里只有三个文件。现在两份测试按名字导入 B 的提供者，接口说明写明了 `loadProviders()` 的限制。
- 重跑：`test` 145 通过；`build` 成功；`test:dist` 第一次 94 通过 1 失败（`tabs-browser.test.mjs` 的 G-06 浏览器用例 30 秒超时，和本次改动无关），再跑两次都是 95 通过；`pnpm test:brand` 通过。基线和改动后各自重复构建时，`_astro/` 里内容相同的图标（`SKHX`/`SKHY`、`CL`/`BRENTOIL`）取名不固定，基线自己两次构建之间也会不同，是现有行为；成对构建里有一次 70 个文件全部相同。

## 后续与替代关系

- 第二步：路由、布局、站点地图（去掉 `@astrojs/sitemap`）、发布清单和对象清单（写在 `build-steps` 之后）、`common` 词典的九种译文、页头页脚、语言切换器、语言首页模板、字体回退、从左到右隔离显示的小组件、`terminalUrl` 的语言参数、404 的语言首页链接、规模构建。
- 契约要跟着改的地方：提供者字段加 `migratedTo`（市场页）和 `subtree`（现有页面）；已撤下的原因代号 `withdrawn`；现有页面的编号和 404 的路径 `/404.html`；各模块的实际路径；出计划的做法和命令。
- 待负责人决定：契约要求「只有不收录页面的语言没有站点地图文件」，但按现在的规则，一种语言只要有页面生成，它的语言首页就生成而且可收录，这种语言不可能只有不收录的页面；契约第 12 节要求骨架的接口说明写出从左到右小组件的导入路径，而工作包 B 文档把这个组件放在第二步。
- 下一次先读接口说明和 `tests/publication-registry.test.mjs`。
