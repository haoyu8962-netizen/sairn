<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-22-website-market-snapshot-refresh",
  "date": "2026-12-22",
  "title": "官网行情快照刷新（2026-12-22）：十个 XYZ 市场补上股票分类，ONDO 换下 XRP 进深色图标清单",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "hyperliquid-api"],
  "summary": "快照 fetchedAt 2026-12-16T13:00:28Z 将在 2026-12-23 13:00Z 超过 7 天，届时官网构建与碰到官网的 PR 都会失败。本机运行 markets:snapshot 一次成功（fetchedAt 2026-12-22T10:09:59.795Z），报告 snapshot and configs are consistent：上市市场 371→379（main 178、xyz 140、para 34、mkts 1、io 26），新上市 9 个股票市场与没有分类注解的 io:MSFT，PNUT 与 para:ANSEM 下架，十个原来没有分类的 XYZ 市场改为 stocks，para:HYPE2 不再只限逐仓；Pre-IPO 仍只有 io:OAI，deployers.ts 与精选市场都不用改，没有重新阅读部署方文档。图标 26 个：ONDO、xyz:PLATINUM 进入页面，XRP 移出；ONDO 是透明底上的纯黑标识，按规则加底板，market-icons.test.mjs 钉住的深色图标清单改为 ETH、ONDO。官网源码测试 642 项、构建、构建后测试 179 项、跨应用品牌测试 7 项、markets:snapshot --check 与 memory:test 在本机通过；memory:check 因 main 上既有的三处问题失败（未取的图表库文件、2026-12-07 记录引用已删除的文件、2026-12-20 记录的未知议题 orderbook），本记录单独校验通过。只在本地提交，没有推送、开 PR 或部署。",
  "thread": null,
  "baseCommit": "a728a177",
  "commits": [],
  "sources": [
    { "path": "apps/website/src/data/market-structure.json" },
    { "path": "apps/website/src/data/market-icons.json" },
    { "path": "apps/website/tests/market-icons.test.mjs" },
    { "path": "apps/website/src/config/deployers.ts" },
    { "path": "docs/adr/0056-no-external-requests-from-automation.md" },
    { "path": "docs/work-memory/sessions/2026-11-20-website-market-snapshot-refresh.md" },
    { "path": "docs/work-memory/sessions/2026-11-28-website-market-snapshot-refresh.md" }
  ],
  "supersedes": []
}
-->
# 官网行情快照刷新（2026-12-22）

## 背景与范围

同步记录，2026-12-22，未取得任务标识；任务由另一个 Claude Code 会话的编排工作流派出。`apps/website/src/data/market-structure.json` 的 `fetchedAt` 是 2026-12-16T13:00:28.638Z，到 2026-12-23 13:00Z 就超过 7 天上限，之后官网的 `astro build` 失败，任何触发官网构建的 PR 都会因此失败。按 [ADR 0056](../../adr/0056-no-external-requests-from-automation.md)，刷新是开发者本机的人工动作，审查 diff 后作为一次提交。

`git fetch origin` 后从 `origin/main` `a728a177` 切出新分支 `chore/website-market-snapshot-2026-12-22`，工作树在主检出旁的独立目录 `sairn-market-snapshot-1222`。做法照 [2026-11-20](2026-11-20-website-market-snapshot-refresh.md) 与 [2026-11-28](2026-11-28-website-market-snapshot-refresh.md) 的记录。范围只到本地提交；推送、开 PR 与官网部署不在本任务内。

## 结论与依据

- `markets:snapshot` 一次成功，`fetchedAt` 2026-12-22T10:09:59.795Z，报告「snapshot and configs are consistent」，随后写出图标（`fetchedAt` 2026-12-22T10:10:15.365Z）。上市市场数 main 178、xyz 140、para 34、mkts 1、io 26（上次 179、133、35、1、23），合计 371→379，HIP-3 部署方仍是 4 家（XYZ、Paragon、Markets By Kinetiq、EntropyIO）。
- 新上市：xyz:IBIDEN、xyz:AMEC、xyz:NU、xyz:MELI、xyz:TENCENT、xyz:ADVANTEST、xyz:U、io:U（显示名 UNITY）、io:TSLA，均为 stocks；io:MSFT 交易所没有给分类注解，按未分类处理，不进品类卡。
- 下架：PNUT（主 dex，crypto）、para:ANSEM（crypto）。两者都不是精选市场，也不在 `market-registry.ts` 里。
- 分类变化：xyz:ACN、xyz:STX、xyz:SNOW、xyz:SMCI、xyz:SOXS、xyz:RBLX、xyz:WULF、xyz:COHR、xyz:APP、xyz:KRE 由未分类改为 stocks，并有了同名的 `displayName`。它们都不是 Pre-IPO 市场、不是精选市场、不在市场页登记表里，所以不用改配置；页面上 Stocks 的计数因此和新上市一起由 147 变为 166。
- 其他字段：para:HYPE2 的 `onlyIsolated` 由 true 变 false。逐个市场比对过：除上面几项外，已有市场的差异只有 24 小时成交额 `dayNtlVlm`；`schemaVersion`、`source`、各 dex 的 `fullName` 和已有市场的排列顺序都没变。
- Pre-IPO：快照里仍只有 io:OAI 是 `preipo`，`PRE_IPO_DOCS` 仍为空，`deployers.ts` 不用改。这次没有 Pre-IPO 转换或新增，所以没有重新阅读部署方文档；EntropyIO 三个来源的 `readOn` 是 2026-10-25，按 90 天规则到 2027-01-23 仍有效。
- 图标：写出 26 个（上次 25 个）。ONDO 与 xyz:PLATINUM 进入页面渲染的市场，XRP 移出（文件删除）；xyz:COPPER 不再在页面上，不再列为字母圆标；xyz:NATGAS、para:2Y、para:10Y、para:30Y 仍没有图标（来源返回 text/html），显示字母圆标。其余 24 个图标的文件与 manifest 记录都没变。
- 深色图标清单：ONDO 是透明底上的纯黑（`#000`）标识，量得透明占比 0.59、深色窗口上可见 0、白色上 0.42，规则给出 `backplate: true`。`market-icons.test.mjs` 钉住的清单因此由 ETH、XRP 变为 ETH、ONDO；按 2026-12-12 XRP 加入时的写法，断言说明补上 XRP 在 2026-12-22 移出、ONDO 同日加入。看图：用 sharp 把 ONDO、xyz:PLATINUM 与 ETH 按 96 px 分别合成到 `#0F1A1F` 与白色上看过一次，ONDO 不加底时在深色窗口上几乎看不见，加底是对的；xyz:PLATINUM 是不透明的方形底图，不需要底板。这不是真实浏览器里的观感。
- 构建产物 `dist/index.html`：首页写「Markets not delisted on Hyperliquid as of 22 Dec 2026 (UTC)」，Perp markets listed 379、HIP-3 deployers 4；市场页签计数 Crypto 178、Stocks 166、Indices 5、Commodities 9、FX 3、Pre-IPO 1、Rates 3；`XRP`、`COPPER`、`PNUT`、`ANSEM` 各出现 0 次，`ONDO`、`PLATINUM` 各出现 9 次。
- 没有写 CHANGELOG，也没有给官网规划加实施修订：例行快照刷新没有新的决定，沿用 11-28 的做法。

## 验证与限制

本机读数（Node 24.15.0，满足官网 `>=22.23.4`；pnpm 10.21.0；`pnpm install --frozen-lockfile` 通过）。时间为 2026-12-22。

| 命令 | 结果 |
| --- | --- |
| `pnpm --filter @sairn/website markets:snapshot` | 一次成功，退出码 0，写出快照与 26 个图标 |
| `pnpm --filter @sairn/website markets:snapshot --check` | `markets:snapshot --check passed`，退出码 0 |
| `pnpm --filter @sairn/website test`（改测试前） | 642 项中 641 通过、1 失败：`the manifest records each icon's measurement…`，实际 `["ETH","ONDO"]`、期望 `["ETH","XRP"]` |
| 同上（改测试后） | 642 项全部通过，耗时约 35 分钟（改前一次约 24 分钟） |
| `pnpm --filter @sairn/website build` | 退出码 0，7 个页面；只有既有警告（`markdown-options.mjs` 的动态导入 Vite 无法分析，`blog`、`glossary`、`glossary-pointers`、`market-qa` 集合为空） |
| `pnpm --filter @sairn/website test:dist` | 179 项全部通过 |
| `node --test tests/brand-cross-app.test.mjs` | 7 项全部通过 |
| `pnpm memory:test` | 12 项全部通过 |
| `pnpm memory:check` | 失败，退出码 1，原因都在本记录之外，见下 |

`pnpm memory:check` 在 `origin/main` `a728a177` 上本来就过不了，它在第一个错误处停下，依次是三处：

1. `apps/terminal/public/charting_library/charting_library.js` 不存在（ENOENT）：2026-10-08 的 WebKit 图表记录把这个 Git 忽略、要 `pnpm chart:fetch` 取的文件列为来源，本工作树没有取图表库。与 11-28 的情况相同。
2. 临时放一个空文件跳过第 1 处后，报 `apps/website/scripts/content-rules/protocol-use.mjs` 不存在：[2026-12-07 的记录](2026-12-07-website-wave2-main-sync.md)把它列为来源，而 `4a9d304d6`（`feat(website): stop refusing product words in the content checker`）已在 `main` 上删除了这个文件。
3. 再临时放一个空文件跳过第 2 处后，报「2026-12-20-p47-orderbook-webkit: unknown topic orderbook」：`53c5c2243` 加的这份记录（`b9894514f` 后来改过它）用了 `topics.json` 里没有的议题。

两个临时空文件随即删除，没有提交。逐份扫过全部记录，来源缺失与未知议题只有上面三处。本记录单独用检查器自己的 `parseRecord`、`verifyCommits` 与 `renderIndex` 校验通过（议题存在、7 个来源都在、`baseCommit` 可解析）。第 2、3 处不属于这次刷新，没有改。

没有验证的：真实浏览器里的页面与新图标观感；完整的 `pnpm test:brand`（`og:check` 与终端的品牌 Vitest 子集；11-20、11-28 的刷新也只跑了跨应用品牌测试）；部署方文档没有重新阅读；CI（未推送）；官网部署。

## 后续与替代关系

本记录不取代其他记录。

1. 推送分支、开 PR 进 `main` 要运营方同意。新快照在 2026-12-29T10:09:59Z 之后又超过 7 天，在那之前合入并发布才不用再刷新；之后的官网构建与触发官网构建的 PR 又会失败。
2. EntropyIO 的三个来源（io:OAI 的单位、预定结算日与提前结算）`readOn` 都是 2026-10-25，从 2027-01-24（UTC）起超过 90 天，`markets:snapshot` 与官网构建会失败。在那之前要重新阅读这三页并更新 `deployers.ts` 的 `readOn`。
3. `pnpm memory:check` 在 `main` 上失败的两处（2026-12-07 记录的来源被删、2026-12-20 记录的未知议题 `orderbook`）要另开改动修：给前者的来源换成仍存在的文件或补一句失效说明，给后者换成已有议题或在 `topics.json` 里登记 `orderbook`。
4. 本机跑官网源码测试要 24–35 分钟（`market-config-states.test.mjs` 等文件在多个状态下嵌套重跑构建），刷新时要留出时间。
