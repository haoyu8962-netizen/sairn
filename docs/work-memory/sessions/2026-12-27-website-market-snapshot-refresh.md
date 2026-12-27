<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-website-market-snapshot-refresh",
  "date": "2026-12-27",
  "title": "官网行情快照刷新（2026-12-27）：新增 11 个 Pre-IPO 市场，各自链接到写明单位的部署方页面",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "hyperliquid-api"],
  "summary": "快照 fetchedAt 2026-12-22T10:09:59Z 将在 2026-12-29 10:09Z 超过 7 天，届时官网构建与碰到官网的 PR 都会失败。本机运行 markets:snapshot 一次成功（fetchedAt 2026-12-27T06:01:45.548Z）：上市市场 379→391（main 177、xyz 147、para 34、mkts 1、io 32），新上市 11 个 Pre-IPO 市场（XYZ 七个、EntropyIO 四个）与 io:LMT、io:BA，APEX 下架，五个 io 市场补上股票分类。当天重新阅读四个部署方页面，确认新 Pre-IPO 市场的单位是每 1 点价格对应 10 亿美元公司价值、不是每股价格，在 PRE_IPO_DOCS 写入 11 项，页面只给文档链接，不显示价格与结算日。图标 25 个，ONDO、xyz:MU、xyz:SOXL、xyz:PLATINUM 因不再渲染而移出，深色图标清单只剩 ETH。markets:snapshot --check、官网源码测试 667 项、构建、构建后测试 185 项、跨应用品牌测试 7 项、memory:check 与 memory:test 在本机通过。已在本地提交，没有推送、开 PR 或部署。",
  "thread": null,
  "baseCommit": "602dae25",
  "commits": [],
  "sources": [
    { "path": "apps/website/src/data/market-structure.json" },
    { "path": "apps/website/src/data/market-icons.json" },
    { "path": "apps/website/src/config/deployers.ts" },
    { "path": "apps/website/tests/market-icons.test.mjs" },
    { "path": "apps/website/tests/market-catalog.test.mjs" },
    { "path": "docs/adr/0056-no-external-requests-from-automation.md" },
    { "path": "docs/work-memory/sessions/2026-12-22-website-market-snapshot-refresh.md" },
    { "url": "https://docs.trade.xyz/perpetuals/specifications-and-schedules/private-markets-specification-index" },
    { "url": "https://docs.trade.xyz/perpetuals/markets/private-market-perpetuals" },
    { "url": "https://docs.entropy.io/market-types/pre-ipo-perpetuals" },
    { "url": "https://docs.entropy.io/asset-directory/pre-ipo-assets" }
  ],
  "supersedes": []
}
-->
# 官网行情快照刷新（2026-12-27）

## 背景与范围

同步记录，2026-12-27，未取得任务标识；任务由另一个 Claude Code 会话的编排工作流派出。`apps/website/src/data/market-structure.json` 的 `fetchedAt` 是 2026-12-22T10:09:59.795Z，到 2026-12-29 10:09Z 就超过 7 天上限，之后官网的 `astro build` 失败，任何触发官网构建的 PR 都会因此失败。按 [ADR 0056](../../adr/0056-no-external-requests-from-automation.md)，刷新是开发者本机的人工动作。

工作树 `.claude/worktrees/website-market-snapshot`，分支 `chore/website-market-snapshot-2026-12-27`，基线 `origin/main` `602dae25`。做法照 [2026-12-22](2026-12-22-website-market-snapshot-refresh.md) 的记录；与那次不同的是这次有新的 Pre-IPO 市场，必须由人阅读部署方页面并改 `deployers.ts`。范围只到工作树里的改动；提交、推送、开 PR 与官网部署不在本任务内。

## 结论与依据

- `markets:snapshot` 一次成功，`fetchedAt` 2026-12-27T06:01:45.548Z，报告「snapshot and configs are consistent」，随后写出图标（`fetchedAt` 2026-12-27T06:01:59.946Z）。上市市场数 main 177、xyz 147、para 34、mkts 1、io 32（上次 178、140、34、1、26），合计 379→391，HIP-3 部署方仍是 4 家。
- 新上市：xyz:OPENAI、xyz:ANDURIL、xyz:STRIPE、xyz:RAMP、xyz:KALSHI、xyz:POLY、xyz:KRAKEN、io:ANDURIL、io:KRAK、io:KLSH、io:POLY，均为 `preipo`；io:LMT、io:BA 为 `stocks`。下架：APEX（主 dex），不是精选市场。
- 分类变化：io:EWY、io:AMD、io:SOXS、io:SOXL、io:MSFT 由未分类改为 `stocks`，并有了同名的 `displayName`；没有分类的市场只剩 mkts:BVIV。
- 逐个市场比对过：除上面几项外，已有市场的差异只有 24 小时成交额 `dayNtlVlm`；`schemaVersion`、`source`、各 dex 的 `fullName` 和已有市场的排列顺序都没变。

### Pre-IPO 市场的单位

2026-12-27 用 WebFetch 读了四个页面，并取各页的 Markdown 原文逐字核对引文：

| 页面 | 写明单位的原文 | 点名的公司 |
| --- | --- | --- |
| XYZ Private Markets Specification Index | 「Initial prices are quoted in billions of USD.」；两行分别写「referencing the implied market capitalization of OpenAI Group PBC, quoted in billions of USD」与「references the implied market capitalization of Anduril Industries, Inc., quoted in billions of USD」 | OPENAI、ANDURIL |
| XYZ Private Market Perpetuals | 「Prices are quoted in billions of USD. A one-point price change represents $1 billion in implied market capitalization. For example, a price of 1,500 implies a valuation of $1.5 trillion.」 | 没有 |
| EntropyIO Pre-IPO Perpetuals | 「pre-IPO perpetuals are quoted in market cap: a price of $1 represents $1B of the company’s fully diluted valuation」 | 只以 Anthropic 举例 |
| EntropyIO Pre-IPO Assets | 没有写单位，只列参数 | OAI、ANDURIL |

- XYZ 的 STRIPE、RAMP、KALSHI、POLY、KRAKEN 在这几页里都没有点名，而 XYZ 另有一类按每股报价的 Pre-IPO 市场，所以另找了两处旁证：XYZ 的 Pre-IPO 规格索引（每股报价）当天没有这五个市场；交易所公开的 `perpAnnotation` 对这五个市场都写「quoted in billions of USD」与「is a Private Market Perpetual, not a per-share market」。
- EntropyIO 的 KRAK、KLSH、POLY 只有类型页的通用说法：资产页没有这三个市场，交易所注解的 `description` 为空。旁证是标记价与 XYZ 同公司的市场接近（KRAK 17.28 对 18.27，KLSH 41.00 对 42.23，POLY 22.04 对 22.01，ANDURIL 226.92 对 224.93），这是推断，不是部署方的逐市场说明。
- 按此在 `PRE_IPO_DOCS` 写入 11 项，`quotedPerShare` 都是 `false`：OPENAI、ANDURIL 链到 XYZ 的索引页，另外五个链到 XYZ 的类型页，四个 io 市场沿用 `ENTROPY_UNIT`。XYZ 两页的 `readOn` 是 2026-12-27。没有给它们写 `PRE_IPO_TERMS`，所以这 11 行不显示价格、隐含估值或结算日，只写「Isolated margin only」与文档链接。
- EntropyIO 三个来源的 `readOn` 保持 2026-10-25：这次重读了其中两页，内容与 io:OAI 的配置一致（单位 10 亿美元、No-IPO 结算日 2028-09-02），但没有重读第三页（no-ipo-resolution），而且单改结算来源的日期会让 `markets-structure.test.mjs` 的固定日期用例失败。三页按 90 天规则到 2027-01-23 仍有效。

### 图标与固定值

- 图标 25 个（上次 26 个）。新增 XMR、xyz:KORU、xyz:EWY；移出 ONDO、xyz:MU、xyz:SOXL、xyz:PLATINUM。核对过页面渲染的 41 个市场：25 个有图标、16 个是字母圆标，移出的四个都不在渲染清单里，没有误删；其余 22 个图标的 manifest 记录与文件都没变。11 个新 Pre-IPO 市场与 xyz:COPPER 的来源返回 text/html，显示字母圆标。
- 看图：把三个新图标与 ETH 按 96 px 合成到 `#0F1A1F` 与白色上看过，三个都是不透明底图，不需要底板。
- `market-icons.test.mjs` 钉住的深色图标清单由 ETH、ONDO 变为 ETH，断言说明补上 ONDO 在 2026-12-27 移出。
- `market-catalog.test.mjs` 用 io:EWY 作「没有分类的市场」的例子，它现在有分类，改用 mkts:BVIV。
- 构建产物 `dist/index.html`：首页写「Markets not delisted on Hyperliquid as of 27 Dec 2026 (UTC)」，Perp markets listed 391、HIP-3 deployers 4；市场页签计数 Crypto 177、Stocks 173、Indices 5、Commodities 9、FX 3、Pre-IPO 12、Rates 3。
- Pre-IPO 说明卡由 1 行变为 12 行。用 Chromium 在本机打开构建产物（拦截外部请求），1440 与 390 px 下 12 行都没有横向溢出，链接目标与配置一致。这是脚本截图，不是真机观感。
- 没有写 CHANGELOG，也没有给官网规划加实施修订：配置规则没有变，新的来源与依据写在 `deployers.ts` 的注释和本记录里。

## 验证与限制

本机读数（Node 24.15.0，pnpm 10.21.0），2026-12-27。机器同时在跑别的测试，耗时只供参考。

| 命令 | 结果 |
| --- | --- |
| `pnpm --filter @sairn/website markets:snapshot` | 一次成功，退出码 0 |
| 三个市场测试文件，只换数据、不改配置与测试 | 各 1 项失败：`market-icons`（深色图标清单）、`market-catalog`（io:EWY 不再缺分类）、`markets-structure`（11 个 Pre-IPO 市场没有文档条目） |
| 同上，改配置与测试后 | 17、22、18 项全部通过 |
| `pnpm --filter @sairn/website markets:snapshot --check` | `markets:snapshot --check passed`，退出码 0 |
| 官网源码测试，74 个文件逐个用 `package.json` 里 `test` 的同样参数运行、分组并行 | 667 项全部通过，没有跳过；最慢的 `market-config-states.test.mjs` 用时 518 秒 |
| `pnpm --filter @sairn/website build` | 退出码 0，7 个页面；警告是 `blog` 目录不存在、四个内容集合为空与一处 Vite 动态导入 |
| 构建后测试（`test:dist` 的同样参数，并发限为 4） | 185 项全部通过 |
| `node --test tests/brand-cross-app.test.mjs` | 7 项全部通过 |
| `pnpm memory:check`、`pnpm memory:test` | 通过；13 项全部通过 |
| `pnpm exec biome check <改动的官网文件>` | 没有检查任何文件：`biome.json` 忽略 `apps/website` |

没有验证的：完整的 `pnpm test:brand`（只跑了跨应用品牌测试）；WebKit 与真机里的页面观感；CI（未推送）；官网部署。没有新增测试。

## 后续与替代关系

本记录不取代其他记录。

1. 提交、推送、开 PR 进 `main` 与合并要运营方同意，而且要在 2026-12-29T10:09Z 之前合入，否则 `main` 上的旧快照先到期。
2. 新快照在 2027-01-03T06:01Z 之后又超过 7 天。旧快照是否应当继续拦住无关的 PR，等运营方决定（ADR 0056）。
3. EntropyIO 的三个来源从 2027-01-24（UTC）起超过 90 天，XYZ 的两页从 2027-03-28 起超过 90 天，在那之前要重新阅读并更新 `readOn`。
4. 部署方页面落后于上市：XYZ 的索引补上另外五个市场、EntropyIO 的资产页补上 KRAK、KLSH、POLY 之后，把对应条目改为链接到更具体的页面。
5. EntropyIO 的资产页写了 io:ANDURIL 的 No-IPO 结算日 2028-12-23，这次没有写进 `PRE_IPO_TERMS`：那要改 `markets-structure.test.mjs` 的固定用例并多核对几项事实，另开改动做。
6. FAQ 里「Units differ between deployers」一句是通用提醒；现在有单位说明的两家部署方对这类市场用的是同一单位，是否改写由运营方决定。
