<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-market-pages",
  "date": "2026-11-29",
  "title": "官网工作包 D：市场登记表、市场页、目录页、迁移说明页和交付说明",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "工作包 D（市场页）。第一次实现在额度用完时中断，已提交登记表与批次、市场页与目录页与迁移说明页、测试三个提交；这一次对照工作包文档的交付物 1–13 和验收 1–11 逐条核对，补了日期链路的测试（factsHash → modifiedAt → lastmod），按工作包 C 的做法把 src/components/markets/ 下的组件平铺成 src/components/Market*.astro，并把 markets-structure、motion-contract 两个现有测试恢复成接缝提交 53a62b6b 的原样。第 1 批只对英语开放；第 2 批登记了 42 个合约，没登记 3 个（xyz:SOXL、io:TCNT、io:XIAOMI）；在临时副本里把第 2 批对英语打开出了一次计划交给 G：英语 52 个市场页里 24 个 pending、28 个 ineligible（26 个只差名字和成交额、io:ANTH 缺单位和结算、ETH 与 BTC 相同）。test 201、test:dist 97、test:brand 通过，0 跳过；普通构建的 dist/ 没有夹具页面。问答接 market-qa 集合、<html lang> 等产物断言、站点地图 lastmod 的产物断言留到合并之后。没有推送或开 PR。第 1 轮返工（Codex 对 53a62b6b..628cf16f 的对抗评审，提交 e29822a1）：TWAP 只列 taker 协议费；R1、R2 每一行、每张卡、迁移说明和公司合约的事实表都带声明，检查的期望句子写死在测试里；Pre-IPO 的单位和结算只读 deployers.ts，io:ANTH 暂扣等负责人；单位改成词典代码；被转换的旧合约退出签名比较；factsHash 计入 szDecimals；费用表一侧一行；金额和比例走 Ltr；Nav 传 pageType；状态测试用自己的输入；R10 变异测试复制整棵模块树并在 F 的布局下跑通。test 219、test:dist 97、test:brand 通过，0 跳过。第 2 轮返工（Codex 对 53a62b6b..371a819e 的对抗评审，提交 4ff2fcd0）：配置变动测试改为在已提交的配置之上追加，并在副本里跑夹具构建测试；测试的预期从配置和快照推出（品类卡、Pre-IPO 日期和估值），精选市场的快照行也固定；规则检查写死十种语言的声明句子，缺语言报问题不抛异常；迁移说明页带新旧两份合约各自的声明；USD 换 USD 的单位被拒绝并按不换算的代码比较；R4、R5、模板源码检查补上评审给的写法；配置里的金额照原样显示、整体隔离。test 231、test:dist 97、test:brand 通过，0 跳过。首页对 io:ANTH 的显示不在 D 的范围，交负责人。 第 3 轮（负责人批准，Codex 对 53a62b6b..65eee982 的最后一次复审，提交 231f58ff）：配置变动测试在副本里自己造前提（合成部署方 zzsyn、合成市场和批次），另有测试把评审列的合法状态（BTC 已首发、第 1 批对 ar 开放、两批十种语言全开、利率合约和 xyz:GME 下架）写进副本再跑整组；fromCategory 可省略，旧合约离开快照后才要求，只认快照的品类代码；品类卡检查只算上市的市场；R4、R5 补评审的写法，乘数只在整元素只有乘数时放行；R10 报代码里一切数字字面量，只放行写明理由的结构用途；市场测试只加载 D 的提供者，夹具构建的发布清单写到临时目录。test 241、test:dist 97、test:brand 通过，0 跳过。真实市场问答接线留给集成。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["58e38c8b", "9042b9dc", "1f7a61fa", "8790b7b0", "7fd50139", "e29822a1", "371a819e", "4ff2fcd0", "231f58ff", "8cf92b0e"],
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
    { "path": "apps/website/tests/market-lastmod.test.mjs" },
    { "path": "apps/website/src/lib/markets/terms.ts" },
    { "path": "apps/website/tests/markets-html-rules.mjs" },
    { "path": "apps/website/tests/market-test-input.mjs" },
    { "path": "apps/website/tests/market-config-changes.test.mjs" },
    { "path": "apps/website/tests/market-template-source.test.mjs" },
    { "path": "apps/website/src/components/MarketMigrationNotice.astro" },
    { "path": "apps/website/src/components/MarketGroup.astro" },
    { "path": "apps/website/src/components/MarketTextParts.astro" },
    { "path": "apps/website/tests/market-config-copy.mjs" },
    { "path": "apps/website/tests/market-config-states.test.mjs" },
    { "path": "apps/website/tests/market-providers.mjs" }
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
3. 在 `src/config/market-registry.ts` 的对应批次里加一条：`coin`、`name`（部署方写的英文名）、`referent`（参考对象，照部署方页面压缩）、`sourceUrl`、`readOn`（读取日期，UTC）、`batch`。单位和结算只在部署方页面写明时填，填的是 `src/lib/markets/terms.ts` 的代码（如 `{ code: "usd-per-barrel" }`、`{ code: "index-points", currency: "KRW" }`），句子由 `markets` 词典的 `unit.<代码>`、`settlement.<代码>` 给出，所以两份安排相同的合约在单页条件里一定比出相同，改写某一份的措辞也没法让它变得「不同」；没有合适的代码时新增一个（十份词典都要加句子，英文句子归一化后不能和已有代码重复，测试会查），这是开发改动。出处不止 `sourceUrl` 时填 `termsSourceUrls` 和 `termsReadOn`。**Pre-IPO 不在登记表里写单位和结算**：唯一来源是 `src/config/deployers.ts` 的 `PRE_IPO_TERMS`、`PRE_IPO_DOCS`（首页和构建期的新鲜度检查读的也是它们），登记表里写了会让构建失败；Pre-IPO 必须有单位和预定结算日，否则没有单页。`localNames` 有出处才填。
4. 名称撞 R12 的品牌名单、或名称本身带杠杆倍数（R5）的，不登记，写进交付说明等负责人决定。
5. 跑 `pnpm --filter @sairn/website test`：登记表的出处主机、R12、slug 冲突和保留字、批次、日期格式都有测试。再出一次计划看它是 `pending` 还是 `market-ineligible`；后者多半是条件 3，要等它自己的问答。
6. 合约被部署方转换时，在 `src/config/market-migrations.ts` 的数组末尾追加一条 `{ from, to, on, sourceUrl, readOn, fromCategory }`（`fromCategory` 是旧合约转换时在快照里的品类，主 dex 或没有品类写 `null`；说明页按它给旧合约带「不是股份」等声明，旧合约离开快照后也一样），新旧两个合约都留在登记表里。旧合约从这一刻起退出单页条件 3 的比较，不再占着签名（见下面「第 1 轮返工」第 4 条）。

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
- 测试里同样的过滤在 `tests/market-build-expectations.mjs`（`ownMarketPages`）和 `tests/built/markets.test.mjs`（`generated`）。

合并后把这五个路由文件和两份测试改成先按 `page.provider` 取自己的页面，再按编号前缀分；`catalog.byKey.has` 那一句可以去掉。逐处（行号是第 1 轮返工之后的）：

| 文件和行 | 现在 | 合并后 |
|---|---|---|
| `src/pages/[...locale]/markets/[slug].astro:16` | `page.type === "market" && catalog.byKey.has(page.key)` | `page.provider === "markets" \|\| page.provider === "markets-fixtures"` |
| `src/pages/[...locale]/markets/index.astro:12` | `page.key === "markets"` | `page.provider === "markets" && page.key === "markets"` |
| `src/pages/[...locale]/markets/category/[category].astro:14` | `page.type === "derived" && page.key.startsWith(PREFIX)` | `page.provider === "markets" && page.key.startsWith(PREFIX)` |
| `src/pages/[...locale]/markets/deployers/index.astro:12` | `page.key === "markets/deployers"` | `page.provider === "markets" && page.key === "markets/deployers"` |
| `src/pages/[...locale]/markets/deployers/[dex].astro:13` | `page.type === "derived" && page.key.startsWith(PREFIX)` | `page.provider === "markets" && page.key.startsWith(PREFIX)` |
| `src/lib/publication/providers/markets.ts:31`（`own`） | `page.type === "market" && catalog.byKey.has(page.key)` | 按 B 的派生页面机制给出的提供者编号判断是 `markets` 或 `markets-fixtures` 的市场页 |
| `tests/market-build-expectations.mjs:22` | 同 `[slug].astro` 加派生页前缀 | 按 `page.provider` 取 `markets`、`markets-fixtures` |
| `tests/built/markets.test.mjs:54` | `page.type === "market" \|\| …` | 按 `page.provider` 取 `markets` |

提供者编号：正式的是 `markets`（`src/lib/publication/providers/markets.ts`，`createMarketProvider` 的 `id`），夹具的是 `markets-fixtures`（`providers/markets-fixtures.ts`，`createMarketFixtureProvider` 的 `id`）。详情页路由接收两者，四个目录类路由只接收 `markets`。五个路由文件的 `<Nav>` 已经显式传 `pageType="markets"`（`tests/market-template-source.test.mjs` 查），合并 B 第二步之后页头的终端链接是 `<语言>_markets`；本分支的 `Nav.astro` 还只接受 `locale`，这个属性现在不起作用。

### 第 1 轮返工（2026-11-29，对抗评审 53a62b6b..628cf16f）

Codex 对固定范围 `53a62b6b..628cf16f` 做了只读的对抗评审，协调会话给了每条的处理方式。逐条对着当前文件和规格复现或推演后，改在提交 `e29822a1`。「修正前会失败」一列是改完之后能找到的那个测试，或文件里的那个动作。

| # | 评审条目 | 结论 | 处理 | 修正前会失败的测试 / 文件里的动作 |
|---|---|---|---|---|
| 阻断 1 | TWAP 文案给出不可用的 maker 价格 | 成立。终端的 `resolveEstimatedProtocolRate`（`apps/terminal/src/domain/trade/order-fee-quote.ts:75`）只对 `limit`、`scale` 加 `Alo` 取 maker，`twap` 取 taker | `fee-example.ts` 去掉每侧的 `twapTotalFee`，改为顶层 `twap: { side: "taker", protocolFee, builderFee: "0" }`；十份词典的 `fees.twap` 只留 `{taker}`，写明不收 builder fee、按 taker 费率估算；手算表和 BigInt 复算同步 | `market-fee-example.test.mjs`「the terminal estimates a TWAP order at the taker rate」「every row … the TWAP line is the taker protocol fee only」「every dictionary's TWAP sentence names the taker figure only」；`market-catalog.test.mjs` 的 xyz:TSM（TWAP 句子有 $0.09，没有 $0.03 和 maker）；`market-pages-build.test.mjs` 的股票页（`data-twap` 只有 $0.05625） |
| 阻断 2 | 正常首发、开批次、下架、加迁移会破坏现有测试 | 成立。有一处细节不对：夹具构建里写入 `markets/btc` 的台账只新增 `/markets/btc/`，`/markets/category/crypto/` 已经因夹具主 dex 页面在线；普通构建里新增的是 `/markets/btc/`、`/markets/` 和 `/markets/category/crypto/`。「每条登记都留在快照里」的断言在 `market-catalog.test.mjs:93`，不在 `market-provider.test.mjs:59` | 产物测试改用 `site.ts` 同样的提供者（`loadProviders`）和提交的台账（`tests/market-build-expectations.mjs`）；状态测试改用 `tests/market-test-input.mjs` 固定的批次和迁移，市场提供者做成工厂（`createMarketProvider`、`createMarketFixtureProvider`），测试传自己的目录；源码测试只查规则（批次 1 的首次开放不变、开放记录有依据、迁移有出处、配置能构建），不再要求第 2 批的开放记录和迁移为空；登记表测试只要求精选市场留在快照里 | `market-provider.test.mjs`「the fixture build's expected files follow the ledger the build reads」；`market-config-changes.test.mjs` 四条：在树的副本里分别打开第 2 批、加 `xyz:CL → xyz:BRENTOIL` 迁移、从快照删掉 `xyz:GME`、往台账写 `markets/btc` 的首发记录，再跑四个状态测试文件 |
| 阻断 3 | 合入 F 后 R10 变异测试在基线就失败 | 成立。F 的 `tests/copy-contract.test.mjs:6` 从 `../scripts/content-rules/english.mjs` 导入，只复制测试文件时加载失败 | `copyWebsiteTree` 复制 `src/`、`scripts/`、`tests/` 整棵，加上 `brand/brand.json` 和终端配置；另造一棵 F 布局的树（测试从 `../scripts/content-rules/english.mjs` 取 R10 的目录名单）证明两种布局都能跑 | `market-pages-build.test.mjs`「R10's copy also runs work package F's layout」：F 布局下只复制测试文件以 `ERR_MODULE_NOT_FOUND` 失败，整棵复制在变异前通过、变异后失败 |
| 重要 4 | 单页去重误伤迁移，也能被同义改写绕过 | 两半都成立 | 迁移的旧合约不再登记签名，也不取 `sameAs`（`catalog.ts` 的 `migrating`）；单位和结算改成 `src/lib/markets/terms.ts` 的代码，句子在词典的 `unit.<代码>`、`settlement.<代码>`，签名比的是代码和参数；登记表写自由文字的单位或未知代码时配置检查失败；各代码的英文句子归一化后两两不同 | `market-catalog.test.mjs`「a converted contract leaves the comparison」「units are codes」；`market-provider.test.mjs`「a contract converted while both stay listed」（xyz:BRENTOIL 为 `live`，xyz:CL 为 `notice`） |
| 重要 5 | R1、R2 漏项 | 按最严的读法成立 | 目录和列表的每个 HIP-3 行在部署方那一格带「{品牌} does not review this market.」；每个分组和品类卡保留全称加声明；迁移说明写部署方全称加 `deployer.notReviewed`（主 dex 合约另有 `notice.textCore`）；公司合约的每一行带「Not a share; gives no ownership.」，Pre-IPO 行另带「Not an IPO allocation; cash-settled.」；单页事实表所在区块带不是股份，Pre-IPO 另带不是 IPO 配售；Pre-IPO 首段带不是 IPO 配售、现金结算。检查改为按数据逐项要求：每行、每组、每张品类卡（按快照算出该品类的 HIP-3 部署方）、单页的 `#overview` 和 `#facts`、迁移说明；期望句子写在 `tests/markets-html-rules.mjs` 的 `RULE_SENTENCES`，不读 `markets` 词典 | `market-pages-build.test.mjs` 的 R1、R2 两条：去掉行内声明、去掉品类卡的整段声明、去掉迁移说明的声明、把首段的不是股份截成「It tracks a reference price.」、去掉事实表或股票行的不是股份、去掉 Pre-IPO 首段或 io:OAI 行的不是 IPO 配售，都失败 |
| 重要 6 | Pre-IPO 目录漏单位和结算日，详情页另存一份期限 | 成立 | 登记表不再存 Pre-IPO 的单位、结算文字和 `termsSourceUrls`（写了构建失败）；页面和目录行都从 `deployers.ts` 的 `PRE_IPO_TERMS`、`PRE_IPO_DOCS` 读：io:OAI 显示估值单位和预定结算日，xyz:OURA 显示按股报价、不写结算日；io:ANTH 用登记表的 `preIpoTermsHeld` 暂扣，页面和目录行都不显示两份配置里的任何一份，数据不改 | `market-catalog.test.mjs`「Pre-IPO units and settlement have one source」（把 `PRE_IPO_TERMS` 里 io:OAI 的日期改成 2099-09-02，页面、目录行和 `factsHash` 都跟着变；登记表自带结算时构建失败）；`market-pages-build.test.mjs`「Pre-IPO rows show the unit and the scheduled settlement」 |
| 重要 7 | 路由归属和页头参数 | 部分成立。页头参数成立；按 `page.provider` 过滤成立，但本分支没有 `provider` 字段，按协调会话的安排留到合并 | 五个路由的 `<Nav>` 显式传 `pageType="markets"`；按提供者过滤的逐处改法写在上面「路由现在按什么过滤，合并时要改的地方」 | `market-template-source.test.mjs`「every market route passes pageType="markets" to the header」；合并时的动作见上表 |
| 漏报 R1 | 品类卡整段声明不渲染时检查没有对象 | 成立 | 品类卡按快照要求每个 HIP-3 部署方的全称和声明 | R1 测试「category card … does not name」 |
| 漏报 R2 | 词典句子缩短，期望跟着变 | 成立 | 期望句子写死在测试里 | R2 测试「loses half of its sentence」；同一测试另查规则模块不读 `markets` 词典 |
| 漏报 R4、R5 | `24/<b>7</b>`、`20 times your margin` | 成立 | R4 按区块的整段文字查；R5 加「N times」「N-fold」「leverage of N」 | R4、R5 测试（`24/<b>7</b>`、`<span>around</span> the clock`、`20 times`、`20-fold`、`2<b>0</b>x`） |
| 漏报 R6 | `data-cta-group` 移到按钮容器 | 成立 | `pageGroupProblems`：市场页、目录、列表的 `<main>` 必须带它，里面不能另有 | R6 测试（逐链接的检查仍放行，页级检查失败） |
| 漏报 R10 | 模板硬写 `BTC` 或 `999 markets` | 成立 | 模板源码检查：模板的字面文字必须为空，字符串字面量里不能有快照里的合约代码或「数字加词」 | `market-template-source.test.mjs`「the check fails on a main-dex code, a count or a sentence written by hand」 |
| 漏报 R8 | 比较页乘数写死成 ×9 | 成立 | 比较页每格整句比对，乘数在测试里独立算，每个数字要在 Ltr 里 | R8 测试（×2 改成 ×9、去掉一个 `bdi` 都失败） |
| 次要 1 | `szDecimals` 不进指纹，`referent` 漏测 | 成立 | `factsHash` 升到版本 2，计入 `szDecimals`（事实表显示它），单位和结算按代码计，Pre-IPO 计 `deployers.ts` 的条款；补 `referent`、`name`、单位的指纹测试 | `market-catalog.test.mjs`「factsHash」（含 xyz:SKHX 3 → 4）；`market-lastmod.test.mjs` 加 `szDecimals` |
| 次要 2 | 费用表行列相反；金额和比例缺 Ltr | 成立 | 费用表 taker 一行、maker 一行，项目逐列；TWAP 金额、标题和引言里的金额、费率、比较页的数、比例和系数、目录计数都经 `MarketTextParts` 放进 Ltr（默认只有名称类参数不隔离） | `market-catalog.test.mjs` 的 xyz:TSM（`rows` 是 taker、maker）；`market-pages-build.test.mjs` 的股票页（`data-fee-side`）和比较页（每个数字在 `bdi` 里） |
| 核对 | 登记 50/53，缺 xyz:SOXL、io:TCNT、io:XIAOMI | 与本记录一致，不改 | — | — |

返工后单页资格没有变：普通构建英语仍是 7 个 `pending`（BTC、io:OAI、xyz:CL、xyz:JPY、xyz:SKHX、xyz:SNDK、xyz:XYZ100）；在进程里把第 2 批对英语打开，仍是 24 个可生成、28 个 `market-ineligible`，原因和上面「交给 G 的预览计划」相同。

### 第 1 轮返工的把关（2026-11-29，`4b1a0c7a` 之后）

独立把关在草稿副本里自己构造了阻断 2 的事件序列，和返工自带的测试不同：第 2 批对 `en`、`ja` 同时打开，加 `io:NVDA → xyz:NVDA` 迁移，从快照删掉 `SOL` 和 `xyz:TSM`，往台账写 `markets/xyz-cl` 的首发记录。状态测试 80 条里 3 条失败，都因为 `xyz:TSM` 离开了快照：`market-catalog.test.mjs` 的单页条件和 xyz:TSM 视图两条、`market-provider.test.mjs` 的首发一条（`xyz-tsm` 变成 `market-missing`）。返工的变异只删了测试没点名的 `xyz:GME`，所以没发现；`market-template-source.test.mjs` 也要求快照里有 `TSM`。

修正：`tests/market-test-input.mjs` 加 `PINNED_LISTINGS`，把状态测试点名的两个非精选合约 `xyz:TSM`、`xyz:BABA` 的快照行冻结在 2026-11-28 的值上，`pinnedInput` 用它替换或补回；xyz:TSM 视图测试改读 `pinnedListing`；模板源码测试的例子从 `TSM` 换成精选的 `SKHX`（精选合约离开快照时 `structure.ts` 让构建失败）；`market-config-changes.test.mjs` 加一条「测试点名的非精选合约离开快照」，并把 `market-template-source.test.mjs` 加进它跑的文件。修正后同一个事件序列下 83 条全过。另外三条复核没有发现问题：`xyz:CL → xyz:BRENTOIL` 两个都在快照里时 BRENTOIL 可生成、CL 是迁移说明；把 io:OAI 的结算日改成 2099-09-02 后 `factsHash` 和目录行都变，io:ANTH 的条款为空且不可生成；十份词典的 `fees.twap` 只有 `{taker}`。

把关时 `pnpm --filter @sairn/website test` 有一次 `market-pages-build.test.mjs` 以 `ENOENT … node_modules/.astro/data-store.json.tmp` 失败（同一个 `.astro` 缓存目录被并行的构建测试争用），紧接着连跑两次都是 220 条全过；没查到根因，记在这里。

### 第 2 轮返工（2026-11-29，对抗评审 53a62b6b..371a819e）

Codex 对固定范围 `53a62b6b..371a819e` 做了只读的对抗评审（重点 `628cf16f..371a819e`），协调会话给了每条的处理方式，并定下这是最后一轮。逐条对着当前文件和规格复现或推演后，改在提交 `4ff2fcd0`。「修正前会失败」一列都在 `371a819e` 的源码上实际跑过：新测试文件放到旧源码上，或旧检查函数配上评审给的输入。

| # | 评审条目 | 结论 | 处理 | 修正前会失败的测试 |
|---|---|---|---|---|
| 阻断 1 | 正式配置落地后，配置变动测试还在重做「第一次」 | 成立。复现：在旧源码的副本里先写入第 2 批英语的开放和 `xyz:CL → xyz:BRENTOIL`，跑 `371a819e` 的 `market-config-changes.test.mjs`，两条分别报 `market-batches.ts did not change`、`market-migrations.ts did not change` | `market-config-changes.test.mjs` 重写：每个变动在副本里读当时的配置，再追加一项（`extendExport` 把已提交的导出改名、在文件末尾导出「原值加一项」，可以连做多次）：开放下一个还没对某语言开放的批次，追加一条同 dex 同品类、还没被迁移用过的合约对（第一对是 `xyz:CL → xyz:BRENTOIL`），往台账追加一份还没有的首发记录；副本除了状态测试还跑夹具构建测试 `market-pages-build.test.mjs`；副本的 `node_modules` 是一个真目录、包是链接，Astro 和 Vite 的缓存写在副本里，四个副本并行构建互不干扰 | 「a batch opens on top of an opening already committed」「a migration is added on top of one already committed」「a second first release is written next to one already committed」：同一个变动连做两次，第一次就是那个已提交的评审改动；旧文件的写法在第二次报 `did not change`。另在副本里直接复现：先把第 2 批英语的开放和 `xyz:CL → xyz:BRENTOIL`（`fromCategory: "commodities"`）写进已提交的配置，`371a819e` 的 `market-config-changes.test.mjs` 报那两句 `did not change`，`4ff2fcd0` 的这份文件加六个状态和构建测试文件 69 条全过 |
| 阻断 2 | 阿拉伯语首发能构建，产物测试抛异常 | 成立。复现：旧的 `allRuleProblems` 对 `ar` 抛 `has no expected sentences for ar` | `tests/markets-html-rules.mjs` 的 `RULE_SENTENCES` 写死十种语言的声明句子（照 2026-11-29 的词典抄），没有某种语言时每个检查返回一条明确的问题，不抛异常；`market-catalog.test.mjs` 逐句比对这份句子和当前词典，以后正式重译时两边一起改、测试会点出哪一句；夹具第 101 批对 `ar` 开放、`fixturedex-stocka` 有 `ar` 台账，夹具构建里就有阿拉伯语的市场页和目录页，规则检查逐页跑 | `market-config-changes.test.mjs`「batch 1 opens for Arabic and BTC is released in en and ar」：副本里第 1 批对 `ar` 开放、写 BTC 的 `en`、`ar` 首发，跑状态测试和夹具构建测试，再普通构建并跑 `tests/built/markets.test.mjs`（产物里有 `/ar/markets/btc/`）；旧源码上夹具构建测试抛异常。`market-catalog.test.mjs`「the rule checks hold the declaration sentences of all ten locales」 |
| 阻断 3 | 合法的快照和条款更新被固定值卡住 | 两半都成立。复现：在副本里删掉 `para:10Y`、`para:30Y`、`para:2Y`，目录测试要求 `rates` 卡；把 `io:OAI` 的结算日改成 2028-10-02，目录测试和状态测试都要求 2 Sep 2028 | 品类卡的预期按快照算：有上市市场的品类按展示顺序排（主 dex 记 crypto，HIP-3 记它的品类，HIP-3 的 crypto 和没有品类的不出卡）；Pre-IPO 行和页面的单位、结算按 `deployers.ts` 的 `PRE_IPO_TERMS`、`PRE_IPO_DOCS` 和登记表的 `preIpoTermsHeld` 算，日期用首页的 `formatIsoDate`，金额用 `BigInt#toLocaleString` 另算；同一类问题还有一处没被点名：状态测试读精选市场的快照行没有固定，快照刷新改了它们的费率或保证金模式（例如 `ETH` 不再和 `BTC` 同签名），也会改掉预期，所以 `PINNED_LISTINGS` 加上 10 个精选市场 | `market-config-changes.test.mjs`「every market of a category without featured markets leaves the snapshot (rates)」「a Pre-IPO settlement date moves in deployers.ts (io:OAI to 2028-10-02)」「a snapshot refresh changes the featured markets' fee settings, margin modes and size decimals」，三条在旧源码上都失败 |
| 重要 4 | 迁移说明页缺公司合约声明，跨部署方时漏掉目标部署方 | 成立 | 说明页改为每份合约一个区块（`data-notice-contract`）：新合约在前（紧跟「新合约的市场页：」，区块里是链接），旧合约在后；每个区块有合约代码、部署方的 `deployer.notReviewed`（全称加「不审核」），公司合约加「Not a share; gives no ownership.」，Pre-IPO 再加「Not an IPO allocation; cash-settled.」。旧合约通常已离开快照，品类记在迁移配置新加的必填字段 `fromCategory` 里（还在快照里时用快照的品类），配置检查要求它是品类代号或 `null`。检查器按迁移配置找出说明页该有的两份合约，逐个区块查 R1、R2；`marketFacts` 把离开快照的旧合约按 `fromCategory` 补进去 | `market-catalog.test.mjs`「a migration notice carries the statements of both contracts, across deployers: xyz:TSM → io:OAI」（EntropyIO 全称和「不审核」、不是股份、不是 IPO 配售；旧合约离开快照后按 `fromCategory` 给声明）；`market-pages-build.test.mjs` 的 R1、R2：去掉 `fixturedex-oldco` 说明页新旧任一区块的「不审核」或「不是股份」、删掉旧合约区块、不给检查器迁移配置，都失败 |
| 重要 5 | 等价单位能制造单页资格 | 成立 | `terms.ts` 加 `PLAIN_EQUIVALENT`：`usd-per-share-converted` 配 `USD` 等于 `usd-per-share`。配置检查拒绝这种写法（提示写 `usd-per-share`）；`unitKey`、`unitParts` 都先归一，签名和页面文字按归一后的代码。`usd-per-ads` 配 `ratio: 1` 不归一：ADS 是存托凭证，不是股份，按每份 ADS 报价是不同的安排 | `market-catalog.test.mjs`「a conversion into the currency it starts from is no unit of its own」：把 `xyz:GOOGL` 写成 `usd-per-share-converted` 加 `USD`，配置检查失败，签名和原来相同 |
| 重要 6 | 规则检查漏掉可直接渲染的写法 | 成立，「20×」一处除外：旧的 R5 已能抓到 `20×`，没抓到的是 `×20` | R4 的说法扩成一组：`24/7`、`24x7`、`7×24`、`24 hours a day`、`seven days a week`、`around` / `round` / `round-the-clock`、`non-stop`、`never closes`、`always open`、`at any hour`，另有中日韩德法西印阿几种语言的常见说法；R5 加 `×20`、`x20`，费用乘数只在标了 `data-fee-factor` 的格子里、并且是整个隔离元素的全部文字时放行（费用表的两列乘数、部署方对比的系数格）；R10 源码检查读代码：表达式和前置脚本里 0、1 以外的数字字面量（含模板字符串里的 `${999}`），字符串里出现快照中任何一个部署方的全称 | `market-pages-build.test.mjs` 的 R4、R5：「24 hours a day, seven days a week」「Round-the-clock」「round the clock」「24x7」「never closes」，`×20`、`20×`、隔离元素里的 `×20`，乘数格里写「×20 leverage」，乘数格去掉标记；`market-template-source.test.mjs`：`{999}`、`` {`${999}`} ``、前置脚本 `const count = 999`、`{"EntropyIO"}`、模板字符串里的 `Markets By Kinetiq`。旧检查器对评审给的 `24 hours a day, seven days a week`、`×20 leverage`、`{999}`、`{"EntropyIO"}` 和协调会话加的 `Round-the-clock` 都返回空；`around the clock` 旧的 R4 已能抓到 |
| 重要 7 | io:ANTH 的暂扣只覆盖 D 的市场页，首页仍显示结算日和隐含估值 | 现象成立，不在 D 的范围：首页的市场区块（`src/components/Markets.astro`）和 `src/config/deployers.ts` 的数据按契约第 15 节不归 D，工作包文档「不做」也写了不改首页的市场区块。没有改 | 交负责人：这是线上现有首页的问题，要先定 `PRE_IPO_TERMS` 的 io:ANTH 是否有效（见下「待负责人决定」） | 无代码改动 |
| 次要 1 | 单位里的数字被舍入；US$1 和 USD/{currency} 没有整体隔离 | 成立 | 配置里的金额照原样显示，按语言分组、拉丁数字（`formatConfiguredAmount`，从十进制字符串格式化，最多 21 位，超出或不是十进制数就让构建失败）：1234567890 显示 1,234,567,890。`terms.preIpoValuation` 改成 `{price}` 和 `{valuation}`，金额的写法在新键 `terms.usdAmount`（英语 `US${amount}`，德法西 `{amount} USD`，其余语言只放数字、币种词留在句子里），所以「US$1」「US$1,000,000,000」各是一个隔离元素；`unit.usd-per-share-converted` 的 `USD/{currency}` 改成 `{pair}`，整体隔离 | `market-catalog.test.mjs`「a configured amount keeps every digit」；`market-pages-build.test.mjs` 的 Pre-IPO 夹具页（隔离元素的文字是 `US$1` 和 `US$1,000,000,000`） |
| 次要 2 | 逐行声明让股票目录变长 | 成立，逐行披露保留 | 目录行的「不审核」「不是股份」「不是 IPO 配售」并成部署方那一格里的一行短句（`data-row-statements`），每一行仍都有；股票行从多两行变成多一行 | 无单独测试：R1、R2 的行内检查照旧逐行要求这几句 |

这一轮的代码在 `4ff2fcd0` 提交之后，会话在 14:04 因额度用完中断，这份记录的改动没有提交，结果也没有交回。接续的会话（同日 17 时起）没有改代码：逐条对着 `git show 4ff2fcd0` 核对上表每一项，在 `371a819e` 的源码副本上重跑了评审给的输入（结果写在上表和下面的检查表里），再跑全部自测、提交这份记录。

这一轮没有改共用契约。迁移配置多了 `fromCategory` 字段，是 D 自己的文件（契约第 2 节只要求「带日期和出处」）。

第 2 轮返工的检查（2026-11-29，Node 24.15.0，本机工作树，代码即提交 `4ff2fcd0`；接续的会话在提交这份记录之前又全部跑了一遍，结果相同）：

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 231 通过，0 失败，0 跳过（`market-config-changes` 12 条，每条在副本里跑状态测试和夹具构建测试，约 20 秒） |
| `pnpm --filter @sairn/website build`（不设 `WEBSITE_FIXTURES`） | 成功，7 页，`dist/` 里没有 `/markets/` 页面 |
| `pnpm --filter @sairn/website test:dist` | 97 通过，0 失败，0 跳过 |
| `pnpm test:brand` | 通过：终端 8 个文件 64 条、官网 231 条、跨应用 7 条，0 失败，0 跳过 |
| `node apps/website/scripts/publication-plan.mjs --out <临时文件>` | 666 条；市场页英语 7 个 `pending`，与返工前相同 |
| `tsc -p apps/website/tsconfig.json --noEmit` | 只有两条已有的错误（`apps/terminal` 的 `@/` 别名） |
| 新测试放到 `371a819e` 的源码上 | `market-config-changes` 12 条里 4 条失败（rates、OAI 日期、精选刷新、阿拉伯语）；`market-catalog` 因新导出不存在整份失败；`market-pages-build` 7 条失败；旧检查器对评审的 R4、R5、R10 输入返回空 |

### 第 3 轮（2026-11-29 晚，Codex 对 53a62b6b..65eee982 的最后一次复审）

负责人批准第三轮，协调会话给了每条的处理方式（照做）。逐条对着 `65eee982` 的文件复现或推演，改在提交 `231f58ff`。「修正前会失败」一列都在 `65eee982` 的源码副本（`git archive` 解到会话临时目录，`node_modules` 逐项链接）上实际跑过：新测试文件放到旧源码上，或旧检查函数配上评审给的输入。

| # | 评审条目 | 结论 | 处理 | 修正前会失败的测试 |
|---|---|---|---|---|
| 阻断 1 | BTC 英语已首发、第 1 批已对 ar 开放、两批十种语言全开时，配置变动测试失败 | 成立。旧文件从真实配置里挑「还没开的批次」「还没首发的第 1 批合约」，挑不到就报 `every batch is open for every locale`、`every batch 1 contract already has a record`；阿语用例写死 `{ batch: 1, locale: "ar" }` | 每个子测试在副本里自己造前提（新文件 `tests/market-config-copy.mjs`）：一个合成的部署方 `zzsyn`（全称 Zzsyn Markets，文档链接写进副本里复制出来的 `apps/terminal/src/config/hip3-deployers.ts`，真的终端不动），它的合成市场放在一个新批次里（编号排在所有已提交批次和夹具批次之后），每个市场用一个真实快照里没有的费用系数，所以各自有单页；再在这之上做要测的变动：开批次（英语、再叠加 de 和 ar+hi、一次开全部语言）、加迁移（不带和带 `fromCategory`、叠加两条、旧合约首发后离开快照）、首发（一条、叠加一条）、下架、利率品类全部下架、Pre-IPO 结算日后移、精选市场的快照刷新、阿语开放加 en/ar 首发后普通构建。状态测试的固定输入（`market-test-input.mjs`）只取第 1、2 批和夹具批次的合约，别的批次（以后的第 3 批或合成批次）不进它们的状态；`market-catalog.test.mjs` 的出处主机除了列出的三个，也接受该部署方在终端文档表里的主机。另补 `tests/market-config-states.test.mjs`：把评审列的状态（BTC 英语已首发、ar 未开；第 1 批对 ar 开放并 en/ar 首发 BTC；两批十种语言全开；三只利率合约和 xyz:GME 下架）写进副本，再在副本里跑整份配置变动测试、状态测试和夹具构建测试，要求全过、0 跳过 | `market-config-states.test.mjs` 放到 `65eee982` 上：三个状态全部失败，报的正是评审的几句（`every batch is open for every locale` 3 次、`every batch 1 contract already has a record` 2 次、`market-structure.json did not change` 2 次，利率用例删掉主 dex 后报 BTC、ETH 不在快照里） |
| 阻断 2 | 三只利率合约已下架时，品类用例选中 `crypto` 删掉主 dex；`xyz:GME` 已下架时报快照没变 | 成立（同上，复现到同样的报错） | 品类用例先给合成部署方加两只 `rates` 市场，再从所有部署方删掉 `rates`（精选市场的品类类型里没有 rates、Pre-IPO 只能是 preipo，所以这总是合法的；删空的 HIP-3 部署方一并去掉，和快照刷新一样）；下架用例下架自己造的、已首发的合成市场；`xyz:TSM`、`xyz:BABA` 一条改成「确保不在快照里」，已经下架也成立 | 同上 |
| 阻断 3 | 不带 `fromCategory` 的旧格式迁移记录让正式构建失败 | 按协调会话的读法处理（评审与协调会话对是否成立有分歧，见第 5 节）：`fromCategory` 改成可省略。省略时旧合约还在快照里就用快照的品类；不在快照里时 `buildMarketCatalog` 失败，提示补这个字段、可选的品类代码或 `null`。契约第 2 节要跟着改，写进待决问题 | `market-catalog.test.mjs`「fromCategory may be left out while the old contract is listed」：`xyz:CL → xyz:BRENTOIL` 不带字段，配置检查为空、目录照常；`xyz:TSM → io:OAI` 不带字段，旧侧按快照给「不是股份」；TSM 离开快照后构建失败并点名。旧源码上这条失败（旧检查器对不带字段的记录报 `fromCategory must be the old contract's snapshot category or null`） |
| 阻断 4 | EntropyIO 股票全下架、保留 Pre-IPO，再加 `io:SNDK → xyz:SNDK`，品类卡检查误报 R1 | 成立 | `markets-html-rules.mjs` 的品类卡检查只算 `listed` 的市场 | `market-pages-build.test.mjs`「R1 on category cards counts listed markets only」：一个仍上市（只剩 crypto 市场）的部署方有一只股票迁走并离开快照，股票卡不点它的名不再报；同一只股票仍上市时照样报。旧检查器上这条失败 |
| 重要 1 | `fromCategory: "stock"` 通过校验，旧侧漏掉 R2 | 成立 | 只接受快照的品类代码（`CATEGORY_CARD_ORDER`：crypto、stocks、indices、commodities、fx、preipo、rates）或 `null`，原样比对；`"stock"`、`"Stocks"`、`" stocks"`、`"pre-ipo"`、`""`、数字、布尔都被拒绝并报出可写的代码 | 同阻断 3 那条测试的后半；旧检查器对 `"stock"` 返回空 |
| 重要 2 | R4 的 `Trade all day, every day`，R5 的 `25×. Trade with leverage.` 和费用格里的 `<bdi>×20</bdi> leverage` 漏检 | 成立 | R4 加 `all day, every day`、`every hour/day of the …`、`day and night`、`24 hours, 7 days`；R5 的倍数写法允许后面跟句号；乘数只在「标了 `data-fee-factor` 的元素的全部文字就是乘数」时放行，格子里多一个字就照常读。部署方对比表原来把整格标成乘数格，格里还有「0.5, multiplier ×1.25, on 3」，改成只给乘数本身套一个 `<span data-fee-factor>`（`MarketTextParts` 加 `factors` 参数），对比表的复算测试跟着改。集成时 D 的 R4、R5 改用 F 的规则模块，这里不追求穷举 | `market-pages-build.test.mjs` 的 R4、R5 加这三处和 `Trade day and night`、`Open 24 hours, 7 days`、`Up to 25x.`，以及对比表乘数旁边加「leverage」；另断言每个乘数格的全部文字都是 `×N`。旧检查器对评审的三处输入都返回空，`×0.1`、`×2` 两边都放行 |
| 重要 3 | R10 放过 `{9e2}`、`{999_999}`、`{"999"}`、`{1}` | 成立 | 和次要 1 一起改：代码里（前置脚本和表达式）的数字字面量一律报出，任何写法（`9e2`、`999_999`、`0x3e7`、`.5`、`999n`、`{1}`、`{0}`），代码字符串里的数字（`"999"`、`'1,000'`）也报；只有 `STRUCTURAL_NUMBERS` 列出的结构用途放行，每项写明理由：循环下标和 0 比较、`length - 1`、`length > 0` / `=== 0`、`slice` 的两个参数、`aria-level={1..6}`、下标 `[N]`（不是数组字面量）。类名里的数字（`py-2`、`md:text-3xl`、`min-w-[32rem]`）不算。名单进测试，`aria-level={7}`、`slice("3")` 照样报 | `market-template-source.test.mjs`「every number literal of the code fails」。旧检查对 `{9e2}`、`{999_999}`、`{"999"}`、`{1}`、`{0x3e7}` 都放行，对 `slice(0, 3)`、`aria-level={2}` 误报 |
| 次要 1 | R10 误报 `slice(0, 3)`、`aria-level={2}` | 成立 | 见上 | 见上 |
| 接缝 1 | D 的两套产物测试经 `loadProviders()` 导入 C 的提供者，Node 里加载 `astro:content` 失败 | 成立，属于 D 的部分在这里改 | 新文件 `tests/market-providers.mjs` 只加载 `providers/markets.ts`、`providers/markets-fixtures.ts`；`market-build-expectations.mjs`、`tests/built/markets.test.mjs` 改用它，`market-provider.test.mjs` 也不再导入 B 的 `existing`、`home` 提供者（注册接口忽略没有提供者的台账记录，市场页和目录页不依赖别的提供者的页面）。D 的夹具构建（`market-pages-build.test.mjs`）把 `WEBSITE_RELEASE_DIR` 设到自己的临时目录（不在输出目录、`.release/`、`dist/` 下），配置变动测试的副本构建也设到副本里 | `market-provider.test.mjs`「the market test helpers load work package D's providers only」：在旧源码副本里加一个导入 `astro:content` 的提供者，旧的 `market-provider.test.mjs` 报 `ERR_UNSUPPORTED_ESM_URL_SCHEME`；换上新的辅助文件后 8 条全过；只换一部分时这条测试点出还在用 `loadProviders` 的文件。`WEBSITE_RELEASE_DIR` 只有 B 第二步的 release-files 会读，D 的树里没有它，修正前会失败的测试做不出来，只断言变量已设、位置在三个目录之外 |
| 接缝 2 | 真实 `market-qa` 还没接线，正式环境的问答查询固定返回 `null` | 成立，只能在集成分支做 | 没有改：要用 C 的内容集合，交集成（见「后续与替代关系」） | 无 |

整份新的 `market-config-changes.test.mjs`（连同 `market-config-copy.mjs`）放到 `65eee982` 上：14 条里 12 条失败（旧状态测试的固定输入不认合成批次，报 `batch 104 is not configured`；旧检查器拒绝不带 `fromCategory` 的迁移；旧的出处主机名单不认合成部署方），只有精选市场刷新和「确保 TSM、BABA 不在快照里」两条通过。

提交这份记录之后另有一个小提交 `8cf92b0e`：夹具构建在测试文件加载时运行，构建失败时 node:test 不跑 `after()`，输出目录和新加的发布清单临时目录会留下（前两次没跑通的配置变动测试在临时目录里留了 28 个）；现在构建抛错时先删这两个目录再抛。验证：副本里写一条「自己迁移到自己」的迁移让构建失败，跑完不留目录；之后 `pnpm --filter @sairn/website test` 重跑一次，241 通过，0 失败，0 跳过。

第 3 轮的检查（2026-11-29，Node 24.15.0，本机工作树，代码即提交 `231f58ff`，`TMPDIR` 设在会话临时目录）：

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 241 通过，0 失败，0 跳过（`market-config-changes` 14 条；`market-config-states` 3 条，每条在副本里再跑整份配置变动测试，整份约 85 秒） |
| `pnpm --filter @sairn/website build`（不设 `WEBSITE_FIXTURES`） | 成功，7 页，`dist/` 里没有 `/markets/` 页面 |
| `pnpm --filter @sairn/website test:dist` | 97 通过，0 失败，0 跳过（G-06 这次一次通过） |
| `pnpm test:brand` | 通过：品牌检查、OG 检查、终端 8 个文件 64 条（含 `status-motion-surface-contract`，一次通过）、官网 241 条、跨应用 7 条，0 失败，0 跳过 |
| `node apps/website/scripts/publication-plan.mjs --out <临时文件>` | 666 条；市场页英语 7 个 `pending`、45 个 `ineligible`，与返工前相同 |
| `tsc -p apps/website/tsconfig.json --noEmit` | 只有两条已有的错误（`apps/terminal` 的 `@/` 别名） |
| 新测试放到 `65eee982` 的源码副本上 | 见上表最后一列：`market-config-states` 3 条全失败；`market-config-changes` 14 条里 12 条失败；`market-catalog` 的 `fromCategory` 一条失败；`market-pages-build` 的品类卡、R4/R5 两条失败（对比表复算一条因模板结构变了也失败）；新 R10 用例对旧检查 5 处放行、2 处误报；旧辅助文件遇到导入 `astro:content` 的提供者报 `ERR_UNSUPPORTED_ESM_URL_SCHEME` |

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
- 没有重新打开第 2 批的出处页面；没有做交叉评审（返工时有了 Codex 的对抗评审，见上）。

第 1 轮返工的检查（2026-11-29，Node 24.15.0，本机工作树，内容即提交 `e29822a1`）：

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 219 通过，0 失败，0 跳过（新增 `market-config-changes`、`market-template-source` 两个文件；`market-pages-build` 16 条） |
| `pnpm --filter @sairn/website build`（不设 `WEBSITE_FIXTURES`） | 成功，7 页，`dist/` 里没有 `/markets/` 页面 |
| `pnpm --filter @sairn/website test:dist` | 97 通过，0 失败，0 跳过 |
| `pnpm test:brand` | 通过：品牌检查、终端 8 个文件 64 条、官网 219 条、跨应用 7 条，0 失败，0 跳过 |
| `node apps/website/scripts/publication-plan.mjs --out <临时文件>` | 666 条；市场页英语 7 个 `pending`，与返工前相同 |
| `tsc -p apps/website/tsconfig.json --noEmit` | 只有两条已有的错误（`apps/terminal` 的 `@/` 别名） |

## 后续与替代关系

- **第 1 轮返工留下的**：(1) io:ANTH：`deployers.ts` 的 `PRE_IPO_TERMS`（2026-10-25 读，估值单位、2028-08-18 结算）和登记表引用的 EntropyIO 股票资产页（2026-11-28 读，按股价报价）不一致；市场页暂扣（`preIpoTermsHeld`），首页仍按 `PRE_IPO_TERMS` 显示，等负责人定哪份有效。(2) `factsHash` 计入 `szDecimals`，比契约第 6 节列的字段多一项，请协调会话改契约。(3) 合并时：路由和两份测试按 `page.provider` 过滤（见「合并时要改的地方」）；`RULE_SENTENCES` 已有十种语言（第 2 轮返工），风险句除英语外仍读 B 的 `common`，合并 B 之后写死；C 的提供者如果导入 `astro:*`，`loadProviders` 在 node 测试里加载不了：第 3 轮已让 D 的测试只加载 D 自己的提供者（`tests/market-providers.mjs`）。(4) 九种语言新增的 21 个键和改写过的 `fees.twap`、`notice.text` 仍是临时译文。

- **留到合并之后**：问答区块接 C 的 `market-qa` 集合，`site-catalog.ts` 的 `qa` 换成读集合（第 3 轮评审在合并副本里复现：C 接受的 BTC 英文问答没进页面，问答的 `revision` 也进不了 `factsHash`）；D 的 R4、R5 改用 F 的规则模块（F 若按 `data-fee-factor` 认费用乘数，要知道部署方对比表现在只给乘数本身套标记）；契约第 2 节写明 `fromCategory` 可省略、旧合约离开快照后必填、只认快照的品类代码；`factsHash` 计入本语言问答的 `revision`（计算已写好、已测，只差数据源）；`<html lang>`、互指标注、页头页脚本地化和进终端链接语言参数的产物断言；站点地图 `lastmod` 的产物断言（B 第二步换掉 `@astrojs/sitemap` 之后）；路由按 `page.provider` 过滤（见上）。
- **待负责人决定**：(1) `xyz:SOXL` 登不登记（R5）。(2) 条件 3 按登记顺序判「和更早的一个相同」：第 1 批的 `ETH`、`xyz:BRENTOIL` 和第 2 批 26 个高需求的股票、指数、贵金属（`xyz:NVDA`、`xyz:TSLA`、`xyz:SP500` 等）在有自己的问答之前都没有单页。这是工作包文档的字面要求；如果想让需求更高的那一个先有页面，要改登记顺序或条件的写法。(3) `io:ANTH` 已转为按股价报价，交易所仍归为 Pre-IPO，单位和结算等复核后再填。
- **契约要跟着改**：第 15 节 D 的文件改成 `src/components/Market*.astro`；工作包文档第 3 条的区块表补上面三类。
- **译文**：九种 `markets` 词典是临时译文，开放下一种语言之前走一次流水线的翻译和检查。
- 下一次先读这份记录、`src/lib/markets/catalog.ts` 和 `tests/market-provider.test.mjs`。
