<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-market-pages",
  "date": "2026-11-29",
  "title": "官网工作包 D：市场登记表、市场页、目录页、迁移说明页和交付说明",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "工作包 D（市场页）。第一次实现在额度用完时中断，已提交登记表与批次、市场页与目录页与迁移说明页、测试三个提交；这一次对照工作包文档的交付物 1–13 和验收 1–11 逐条核对，补了日期链路的测试（factsHash → modifiedAt → lastmod），按工作包 C 的做法把 src/components/markets/ 下的组件平铺成 src/components/Market*.astro，并把 markets-structure、motion-contract 两个现有测试恢复成接缝提交 53a62b6b 的原样。第 1 批只对英语开放；第 2 批登记了 42 个合约，没登记 3 个（xyz:SOXL、io:TCNT、io:XIAOMI）；在临时副本里把第 2 批对英语打开出了一次计划交给 G：英语 52 个市场页里 24 个 pending、28 个 ineligible（26 个只差名字和成交额、io:ANTH 缺单位和结算、ETH 与 BTC 相同）。test 201、test:dist 97、test:brand 通过，0 跳过；普通构建的 dist/ 没有夹具页面。问答接 market-qa 集合、<html lang> 等产物断言、站点地图 lastmod 的产物断言留到合并之后。没有推送或开 PR。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["58e38c8b", "9042b9dc", "1f7a61fa", "8790b7b0", "7fd50139"],
  "sources": [
    { "path": "apps/website/src/config/market-registry.ts" },
    { "path": "apps/website/src/config/market-batches.ts" },
    { "path": "apps/website/src/config/market-migrations.ts" },
    { "path": "apps/website/src/lib/markets/catalog.ts" },
    { "path": "apps/website/src/lib/markets/intents.ts" },
    { "path": "apps/website/src/lib/markets/fee-example.ts" },
    { "path": "apps/website/src/lib/markets/views.ts" },
    { "path": "apps/website/src/lib/publication/providers/markets.ts" },
    { "path": "apps/website/tests/market-catalog.test.mjs" },
    { "path": "apps/website/tests/market-pages-build.test.mjs" },
    { "path": "apps/website/tests/market-provider.test.mjs" },
    { "path": "apps/website/tests/market-lastmod.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网工作包 D：市场页（2026-11-29）

## 背景与范围

同步记录，2026-11-29，未取得任务标识。工作树 `.claude/worktrees/site-d-markets`，分支 `feat/site-d-market-pages`，基线是第二波接缝提交 `53a62b6b`。任务来自本地研究仓库的开发文档：工作包 D（市场页）全文，共用契约第 2、3、5、6、7、11、12、13、15 节，官网规划第 4.2 节和第 9 节（R1–R14），B 的[接口说明](../../../apps/website/docs/publication-interface.md)。

协调会话给的范围：第 1 批 10 个精选市场复用现有配置；第 2 批候选取自研究仓库的 `editorial/market-candidates.json`，名称和参考对象只能取自 `editorial/sources.json` 列的三个主机（`hyperliquid.gitbook.io`、`docs.trade.xyz`、`docs.entropy.io`）和仓库里已有的配置；问答区块按契约第 5 节接受 `items` 作参数，接 `market-qa` 集合、`factsHash` 计入问答 `revision` 留到合并之后；`<html lang>`、互指标注、页头页脚本地化的产物断言留到合并之后；费用算例用 Big.js、手工对照表加独立复算；只开放第 1 批；九种译文先写临时译文。

授权范围：只在本机提交，不推送、不开 PR、不合并、不发布；不改契约第 15 节归给别的工作包的文件和 B 的公共接口；不加依赖、不改 `package.json` 和锁文件；不碰 `apps/terminal`、`legal/`、`brand/`、`.github/`、`deploy/`、`docs/adr/`。

经过：第一次实现提交了 `58e38c8b`（登记表、批次、迁移配置、市场目录的纯函数、费用算例、意图清单、词典）、`9042b9dc`（提供者、路由、组件、结构化数据）、`1f7a61fa`（测试），之后额度用完，没有写任务记录，也没有跑完最后的自测。这一次接着做：逐条核对，补缺，处理两件已知情况，跑全部检查，写这份记录。

## 结论与依据

### 交付物逐条

| # | 交付物 | 状态 | 落点 |
|---|---|---|---|
| 1 | 登记表和批次配置 | 做完。第 1 批 10 个直接取 `FEATURED_MARKETS`，登记表只补参考对象和读取日期；第 2 批登记 42 个，3 个不登记（见下面「第 2 批里没登记的合约」）；第 2 批的预览计划已出（见「交给 G 的预览计划」） | `src/config/market-registry.ts`、`market-batches.ts` |
| 2 | 单页条件 | 做完：名称、参考对象和出处（条件 1），事实表必填项、Pre-IPO 另要单位和结算（条件 2），签名（部署方、品类、growth mode、部署方系数、只能逐仓、单位、结算）和更早登记的市场相同时要有本语言的问答（条件 3） | `src/lib/markets/catalog.ts` |
| 3 | 市场页模板 | 做完。区块按合约类别出现，和工作包文档的表一致；表里没定的类别见下面「区块表要补的三类」 | `src/components/MarketPage.astro`、`src/lib/markets/views.ts` |
| 4 | 费用算例 | 做完：1,000 美元、基础档、taker 和 maker 各一行，逐项列协议费、growth mode 折扣、部署方系数、builder fee，注明 TWAP 不收 builder fee；Big.js，不在组件里算 | `src/lib/markets/fee-example.ts` |
| 5 | 问答 | 部分：组件按契约第 5 节接受 `items`，有就渲染成带 `id` 的小节、不输出 `FAQPage`；接 C 的 `market-qa` 集合留到合并之后，现在 `site-catalog.ts` 的 `qa` 一律返回 `null` | `src/components/MarketQa.astro`、`src/lib/markets/site-catalog.ts` |
| 6 | 意图清单 | 做完，见下面「市场页回答的意图」 | `src/lib/markets/intents.ts` |
| 7 | 市场目录 | 做完：快照里全部市场，按品类卡和部署方分组；有单页的链到单页（只看 `isGenerated`），其余深链到终端；HIP-3 的每一行、每个分组、每张品类卡写部署方全称和「不审核」 | `src/components/MarketDirectory.astro`、`MarketGroup.astro` |
| 8 | 品类目录、部署方页、部署方对比页 | 做完，数字全由快照算出 | `MarketListing.astro`、`MarketDeployerComparison.astro` |
| 9 | 提供者 | 做完：每种语言报登记表里的全部合约，带资格、`factsHash`、`coin`、声明的 `intents`、必报的 `batchOpen`，已迁移的旧合约报 `migratedTo`；不读台账；目录页用 B 的派生页面机制声明在同一个提供者文件里 | `src/lib/publication/providers/markets.ts`、`markets-fixtures.ts` |
| 10 | 日期 | 做完：市场页不写发布日期，写「数据截至」加快照时间 | `views.ts` |
| 11 | 结构化数据 | 做完：市场页 `WebPage` + `BreadcrumbList`；目录页 `CollectionPage` + `ItemList` + `BreadcrumbList` | `src/lib/markets/structured-data.ts` |
| 12 | 界面词典 `markets` | 英文做完；九种语言是临时译文（94 个键齐全，没走流水线的翻译和检查） | `src/i18n/ui/markets/*.json` |
| 13 | 市场变动 | 做完：非精选、非 Pre-IPO 的市场从快照消失记 `market-missing` 自动抑制；精选或 Pre-IPO 下架、换品类时构建失败；迁移配置加说明页，先后照契约第 2 节 | `catalog.ts`、`src/config/market-migrations.ts`（现在是空表） |

### 验收逐条

| # | 验收 | 状态 | 测它的测试 |
|---|---|---|---|
| 1 | 规划里的例子 | 通过。`xyz:TSM` 在第 2 批，正式构建不生成，所以用打开第 2 批的目录测视图；产物用夹具股票页测 | `market-catalog.test.mjs` 的 xyz:TSM、BTC、Pre-IPO 三条；`market-pages-build.test.mjs` 的 stock page、main-dex 两条 |
| 2 | 单页条件 | 通过：只差名字和成交额的夹具不生成单页，只在目录里 | `market-catalog.test.mjs`「differs from an earlier one only in name and volume」；`market-pages-build.test.mjs` 第一条 |
| 3 | 费用算例 | 通过：手工表逐行比对（有无 growth mode、不同系数、主 dex），BigInt 独立复算 | `market-fee-example.test.mjs` |
| 4 | slug | 通过：同 slug、保留字 `category` 和 `deployers` 都失败 | `market-catalog.test.mjs`「two contracts with one slug」 |
| 5 | 批次和首发 | 通过：没开放不生成；没登记不生成；没台账是 `pending`；只有 `withdrawn` 的是 `withdrawn`；关掉已发布页面的批次，出计划和正式构建都失败 | `market-provider.test.mjs` 前四条，`market-catalog.test.mjs`「single-page conditions」 |
| 6 | 部署方对比页 | 通过：每个数字等于重新统计 | `market-pages-build.test.mjs`「every number of the deployer comparison」 |
| 7 | 规则变异 | 通过：七类变异都让检查失败（目录行去掉部署方；目录分组、品类卡、市场页各去掉一次「不审核」；「不是股份」挪到费用区块；加「24/7」；加杠杆倍数和「cross margin」；去掉风险句；模板手写 `xyz:TSM`） | `market-pages-build.test.mjs` 的 R1、R2、R4/R5/R6、R10 四条 |
| 8 | 日期 | 通过到注册接口为止：成交额变了 `factsHash` 不变，`modifiedAt` 和 `lastmod` 不变；结算、growth mode、费率系数、只能逐仓、问答各变一次 `factsHash` 都变，下一次发布 `modifiedAt` 和 `lastmod` 跟着变；只改日语问答，英文页不变。站点地图文件本身的断言要等 B 第二步的站点地图（现在还是 `@astrojs/sitemap`，不写 `lastmod`） | `market-catalog.test.mjs`「factsHash」；本次新增 `market-lastmod.test.mjs` 三条 |
| 9 | 覆盖 | 通过：模板条目 `{ intent, anchor }`，意图都在 `groups.jsonl` 的取值里（2026-11-29 重新数过，19 个取值，和测试里的表一致）；问答条目 `{ group, anchor }`；价格走势的意图不算回答；计划里的 `intents` 和清单一致；去掉费用区块就没有 `fees`；每个锚点在产物里存在且有内容 | `market-catalog.test.mjs`「intents list」「answers list」；`market-pages-build.test.mjs`「every answer's anchor」；`market-provider.test.mjs` 第一条 |
| 10 | 迁移说明页 | 通过：200、`noindex`、链到新合约页、不在 `pages`、在 `notices`、计划里是 `notice`；旧网址撤下不出说明页；新合约页在某语言不可生成时该语言不出，原因 `migration-target-unavailable` | `market-provider.test.mjs`「fixture markets」；`market-pages-build.test.mjs`「migration notice」和第一条 |
| 11 | 现有测试全部通过 | 通过，两个被改过的现有测试已恢复原样 | 全套 |

### 这一次改的

1. **组件平铺**（`8790b7b0`）：`src/components/markets/` 下的 9 个组件改成 `src/components/MarketBreadcrumbs.astro`、`MarketDeployerComparison.astro`、`MarketDirectory.astro`、`MarketGroup.astro`、`MarketListing.astro`、`MarketMigrationNotice.astro`、`MarketPage.astro`、`MarketQa.astro`、`MarketTextParts.astro`，和工作包 C 的 `Learn*.astro` 一样；路由的导入和 R10 变异测试里的路径跟着改。`tests/markets-structure.test.mjs`、`tests/motion-contract.test.mjs` 用 `git checkout 53a62b6b --` 恢复，平铺后照常通过（两份测试本来就扫 `src/components/` 一层）。契约第 15 节的归属表写的是 `src/components/markets/**`，合并时请协调会话把 D 那一行改成 `src/components/Market*.astro`（`MarketIcon.astro`、`Markets.astro` 是首页现有的，不归 D）。
2. **日期链路的测试**（`7fd50139`）：`tests/market-lastmod.test.mjs`。发布脚本「指纹变了才写 `modifiedAt`」和站点地图「`lastmod` 取 `modifiedAt`，没有取 `publishedAt`」两条规则分属 E 和 B 第二步，测试里按契约第 6 节照写，从提供者经注册接口的出计划和正式构建串起来测。
3. 登记表和批次配置的注释原来指向不存在的 `apps/website/docs/market-pages.md`，改为指向这份记录。

### 市场页回答的意图

代号取自产品词库 `groups.jsonl` 的 `intent` 字段。

| 意图 | 区块和锚点 | 回答什么 | 成立的类别 |
|---|---|---|---|
| `head` | 标题与首段 `#overview` | 标的、合约代码、谁部署、什么合约 | 全部 |
| `what_is` | 这份合约是什么和不是什么 `#what-it-is` | 参考对象；不是股份、不是 IPO 配售（适用时） | 全部 |
| `fees` | 费用算例 `#fees` | 1,000 美元订单在基础档的 taker、maker 费用，逐项 | 全部 |
| `how_it_works` | 单位、结算与休市定价 `#how-it-works` | 部署方写明的单位和结算、休市时谁定价 | 股票、Pre-IPO、指数商品外汇（区块不渲染时不进 `answers`） |

`price_market_data`、`how_to_trade`、`versus` 等不在清单里：点名了标的的这类需求组，模板不算回答了它。

### 区块表要补的三类

工作包文档第 3 条要求「其余类别开工时对照部署方文档定，写回这张表」。研究仓库不在本任务的可改范围，写在这里，由协调会话写回：

| 区块 | HIP-3 的加密合约（`para`、`io` 各有） | 利率（`para` 3 个） | 没有品类的市场（`xyz`、`io`、`mkts` 各 1 个） |
|---|---|---|---|
| 部署方全称和「不审核」 | 出现 | 出现 | 出现 |
| 不是股份、不给所有权 | 不出现 | 不出现 | 不出现 |
| 不是 IPO 配售、现金结算 | 不出现 | 不出现 | 不出现 |
| 休市定价 | 不出现 | 不出现 | 不出现 |
| 报价单位与结算 | 只在登记表里有时出现 | 同左 | 同左 |

代码里这三类都是 `other`。没有品类的市场缺事实表的必填项「品类」，不会有单页；另两类现在登记表里没有，第 3 批登记时先对部署方文档，需要时再细分。

### 交给 G 的预览计划

契约第 7、13 节要求在临时工作树里把第 2 批打开出一次计划。做法：`git archive 7fd50139` 解到会话的临时目录，链上本工作树的 `node_modules`，只改临时副本里 `market-batches.ts` 一处（第 2 批 `{ locales: ["en"], on: "2026-11-29" }`），跑 `node apps/website/scripts/publication-plan.mjs --out <临时文件>`。副本不是 git 仓库，所以文件里的 `commit` 是 `null`；代码就是 `7fd50139` 加上那一处改动。快照是 `apps/website/src/data/market-structure.json`，`fetchedAt` 为 `2026-11-28T09:58:01.885Z`，SHA-256 `629bee0156f1cdca72b063b8dbd6775cd33060c21ae57a24940dc65cf5619ff0`，最后由 `beec26fa` 改过。计划文件留在会话的临时目录里，没有提交；结果如下（英语；其他语言都是 `ineligible`）：

- **`pending`（24 个）**：`BTC`、`io:OAI`、`io:AAPL`、`io:NBIS`、`xyz:AMD`、`xyz:BABA`、`xyz:CL`、`xyz:COPPER`、`xyz:EUR`、`xyz:GOLD`、`xyz:HYUNDAI`、`xyz:JP225`、`xyz:JPY`、`xyz:KIOXIA`、`xyz:KR200`、`xyz:MSTR`、`xyz:NATGAS`、`xyz:NIFTY`、`xyz:PLATINUM`、`xyz:SILVER`、`xyz:SKHX`、`xyz:SNDK`、`xyz:TSM`、`xyz:XYZ100`。
- **`ineligible` / `market-ineligible`（28 个）**：`io:ANTH` 缺单位和结算（Pre-IPO 的条件 2）；其余 27 个只差名字和成交额（条件 3），括号里是和它相同的那一个：`ETH`（BTC）、`SOL`（BTC）、`xyz:BRENTOIL`（xyz:CL）、`xyz:GOOGL` `xyz:AMZN` `xyz:AAPL` `xyz:CRCL` `xyz:INTC` `xyz:MU` `xyz:MSFT` `xyz:NVDA` `xyz:SPCX` `xyz:TSLA`（xyz:SNDK）、`xyz:CRWV` `xyz:GME` `xyz:MRVL` `xyz:NBIS` `xyz:PLTR`（xyz:AMD）、`xyz:SMSN`（xyz:HYUNDAI）、`xyz:SOFTBANK`（xyz:KIOXIA）、`xyz:SP500`（xyz:XYZ100）、`xyz:PALLADIUM`（xyz:PLATINUM）、`io:CRCL` `io:INTC`（io:AAPL）、`io:NVDA` `io:SNDK` `io:SKHX`（io:NBIS）。这些合约有了本语言自己的问答就满足条件 3。
- 声明的意图：主 dex 的合约 `head`、`what_is`、`fees`；其余都另加 `how_it_works`。
- 派生页面：`/markets/`、六个品类目录（利率除外，`no-children`）、部署方对比、`xyz` 和 `io` 两个部署方页是 `live`；`para`、`mkts` 的部署方页 `no-children`。

不打开第 2 批时（本分支的头），英语 `pending` 7 个：`BTC`、`io:OAI`、`xyz:CL`、`xyz:JPY`、`xyz:SKHX`、`xyz:SNDK`、`xyz:XYZ100`；`ETH`、`xyz:BRENTOIL`、`io:ANTH` 是 `market-ineligible`。

### 第 2 批里没登记的合约

候选 46 个标的、53 个合约，其中 8 个就是第 1 批。登记了 42 个，没登记 3 个：

| 合约 | 原因 |
|---|---|
| `xyz:SOXL` | 标的是一只名字里带杠杆倍数的基金，页面标题和首段必须写名字，撞 R5「不写杠杆倍数」，等负责人决定 |
| `io:TCNT` | 部署方页面只给交易所代码，没有公司名称，名称和参考对象核实不了 |
| `io:XIAOMI` | 同上 |

没有标的名称撞上 R12 的品牌名单（`market-catalog.test.mjs` 对登记表里每个名称和参考对象都查一遍）。第 2 批各条的名称、参考对象和单位是第一次实现在 2026-11-28 从 `docs.trade.xyz` 的规格索引和 `docs.entropy.io` 的资产目录读的，`readOn` 记的是那一天；这一次没有重新打开出处。

### 交付说明：登记一个新合约

1. 确认合约在提交的快照里（`src/data/market-structure.json`），记下 dex 和品类。
2. 找出处：HIP-3 合约读部署方的规格页（XYZ 是 `https://docs.trade.xyz/consolidated-resources/specification-index`，EntropyIO 是 `https://docs.entropy.io/asset-directory/equity-assets` 和 `pre-ipo-assets`；部署方文档的入口在 `apps/terminal/src/config/hip3-deployers.ts`）；主 dex 的加密合约没有部署方文档，名称用资产名，`sourceUrl` 写 `MAIN_DEX_SOURCE`。只用研究仓库 `editorial/sources.json` 列的主机；要加主机先改那份名单。
3. 在 `src/config/market-registry.ts` 的对应批次里加一条：`coin`、`name`（部署方写的英文名）、`referent`（参考对象，照部署方页面压缩）、`sourceUrl`、`readOn`（读取日期，UTC）、`batch`。单位和结算只在部署方页面写明时填，不写参考对象的名字（这样两份安排相同的合约在单页条件里能比出相同）；出处不止 `sourceUrl` 时填 `termsSourceUrls` 和 `termsReadOn`。Pre-IPO 必须有单位和结算，否则没有单页。`localNames` 有出处才填。
4. 名称撞 R12 的品牌名单、或名称本身带杠杆倍数（R5）的，不登记，写进交付说明等负责人决定。
5. 跑 `pnpm --filter @sairn/website test`：登记表的出处主机、R12、slug 冲突和保留字、批次、日期格式都有测试。再出一次计划看它是 `pending` 还是 `market-ineligible`；后者多半是条件 3，要等它自己的问答。
6. 合约被部署方转换时，在 `src/config/market-migrations.ts` 加一条 `{ from, to, on, sourceUrl, readOn }`，新旧两个合约都留在登记表里。

### 交付说明：开放下一批

1. 放行条件，**按语言分别看**：上一批在这种语言里上线至少 14 天；搜索引擎已经发现并抓取了上一批的页面，选的规范网址是页面自己（看搜索平台的网址检查或覆盖率报告）。英语之外的语言另要 `markets` 词典的译文走过流水线的翻译和检查（现在九种都是临时译文），以及 B 第二步的页头页脚本地化已经合并。
2. 在 `src/config/market-batches.ts` 那一批的 `openings` 里追加一条 `{ locales, on, basis }`：`on` 是开放日期（UTC），`basis` 写满足了哪几条放行条件、看的是哪份报告。只追加，不删、不改已有的开放记录：注册接口在已发布页面所在的批次关闭时让出计划和正式构建都失败。
3. 出一次计划，确认这一批在这些语言里是 `pending`，再交给发布脚本。要让已发布的页面下线，走撤下清单，不关批次。

### 路由现在按什么过滤，合并时要改的地方

B 第二步给 `ResolvedPage` 加了 `provider` 字段，本分支还没有。现在的过滤：

- `src/pages/[...locale]/markets/[slug].astro`：`page.type === "market" && catalog.byKey.has(page.key)`（`catalog` 是本次构建的市场目录，带不带夹具跟着开关走）。B 的夹具提供者也报 `type: "market"` 的页面，靠 `byKey` 排除。
- `markets/index.astro`：`page.key === "markets"`。
- `markets/category/[category].astro`：`page.type === "derived" && page.key.startsWith("markets/category/")`。
- `markets/deployers/index.astro`：`page.key === "markets/deployers"`。
- `markets/deployers/[dex].astro`：`page.type === "derived" && page.key.startsWith("markets/deployers/")`。
- 测试里同样的过滤在 `tests/market-pages-build.test.mjs`（`OWN`）和 `tests/built/markets.test.mjs`（`generated`）。

合并后把这五个路由文件和两份测试改成先按 `page.provider` 取 `markets`（`[slug].astro` 另加 `markets-fixtures`），再按编号前缀分；`catalog.byKey.has` 那一句可以去掉。`src/lib/publication/providers/markets.ts` 的派生页面判断「是不是自己的市场页」现在也靠 `catalog.byKey`，可以一起换成 `provider`。

## 验证与限制

全部在本机工作树、Node 24.15.0 上跑（2026-11-29）。

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test`（接手时，`1f7a61fa`） | 198 通过，0 失败，0 跳过 |
| `pnpm --filter @sairn/website test`（平铺和恢复之后） | 198 通过，0 失败，0 跳过 |
| `pnpm --filter @sairn/website test`（`7fd50139`，加 `market-lastmod.test.mjs`） | 201 通过，0 失败，0 跳过 |
| `pnpm --filter @sairn/website build`（不设 `WEBSITE_FIXTURES`） | 成功，7 页；`dist/` 里没有 `/markets/` 页面（台账为空，第 1 批 7 个都是 `pending`），没有带 fixture 的文件名或文字 |
| `pnpm --filter @sairn/website test:dist` | 97 通过，0 失败，0 跳过 |
| `pnpm test:brand` | 通过，0 失败，0 跳过（品牌检查、OG 检查、终端 8 个文件 64 条、官网 201 条、跨应用 7 条） |
| `node apps/website/scripts/publication-plan.mjs --out <临时文件>` | 666 条，`commit` 为 `7fd50139…`；市场页英语 7 个 `pending` |
| `tsc -p apps/website/tsconfig.json --noEmit` | 只有两条已有的错误（`apps/terminal` 的 `@/` 别名），新文件没有报错 |

- `pnpm memory:test`：12 条通过。`pnpm memory:check` 以退出码 1 失败：`ENOENT … apps/terminal/public/charting_library/charting_library.js`。这是已知问题：旧记录引用了 Git 忽略的图表库文件，新工作树里没有它，与本记录无关。另用 `scripts/work-memory.mjs` 的 `parseRecord` 单独解析了这份记录，元数据、四个小节、主题和来源路径都通过。
- 表里 201 条那一行出自 `pnpm test:brand` 内部的那次官网测试；提交这份记录之后又单独跑了一次 `pnpm --filter @sairn/website test`。
- 普通构建里没有市场页，是因为台账为空：第 1 批要等发布脚本写首发台账后才生成。产物层面的规则检查在夹具构建（`market-pages-build.test.mjs`，`WEBSITE_FIXTURES=1`，输出到 `.astro/` 下的临时目录）里跑。
- 没有重新打开第 2 批的出处页面；没有做交叉评审。

## 后续与替代关系

- **留到合并之后**：问答区块接 C 的 `market-qa` 集合，`site-catalog.ts` 的 `qa` 换成读集合；`factsHash` 计入本语言问答的 `revision`（计算已写好、已测，只差数据源）；`<html lang>`、互指标注、页头页脚本地化和进终端链接语言参数的产物断言；站点地图 `lastmod` 的产物断言（B 第二步换掉 `@astrojs/sitemap` 之后）；路由按 `page.provider` 过滤（见上）。
- **待负责人决定**：(1) `xyz:SOXL` 登不登记（R5）。(2) 条件 3 按登记顺序判「和更早的一个相同」：第 1 批的 `ETH`、`xyz:BRENTOIL` 和第 2 批 26 个高需求的股票、指数、贵金属（`xyz:NVDA`、`xyz:TSLA`、`xyz:SP500` 等）在有自己的问答之前都没有单页。这是工作包文档的字面要求；如果想让需求更高的那一个先有页面，要改登记顺序或条件的写法。(3) `io:ANTH` 已转为按股价报价，交易所仍归为 Pre-IPO，单位和结算等复核后再填。
- **契约要跟着改**：第 15 节 D 的文件改成 `src/components/Market*.astro`；工作包文档第 3 条的区块表补上面三类。
- **译文**：九种 `markets` 词典是临时译文，开放下一种语言之前走一次流水线的翻译和检查。
- 下一次先读这份记录、`src/lib/markets/catalog.ts` 和 `tests/market-provider.test.mjs`。
