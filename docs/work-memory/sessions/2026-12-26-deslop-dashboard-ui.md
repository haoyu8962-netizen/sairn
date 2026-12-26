<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-deslop-dashboard-ui",
  "date": "2026-12-26",
  "title": "清理看板页的嵌套边框与冗余文案",
  "kind": "task",
  "status": "verified",
  "topics": ["docs-governance"],
  "summary": "看板页去掉页面白底内的二次描边、重复文案和装饰图标，手机列表改为分隔行；只删文案、不新增译文，交互与无障碍属性未减少。交易页只改标签大小写，布局与风险披露未动。",
  "thread": null,
  "baseCommit": "c4e5e9c710945474201b285b050331b3d8b675e1",
  "commits": ["df4f4d1e2b001066911263ec5f6c7aee2a494bc7"],
  "sources": [
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "apps/terminal/src/lib/tests/dashboard-nested-border-contract.test.ts" },
    { "path": "docs/leaderboard-vaults-staking-redesign-notes.md" },
    { "path": "docs/api-wallet-redesign-notes.md" },
    { "path": "docs/funding-comparison.md" }
  ],
  "supersedes": []
}
-->
# 清理看板页的嵌套边框与冗余文案

## 背景与范围

负责人要求用 `deslop-ui` 技能审查最新 `main` 的前端界面，去掉多余边框和冗余文案，不影响功能，并提供截图对比。范围是 `apps/terminal` 的看板页、设置与少量标签样式，以及 `packages/ui` 的 `Alert`；官网未改。

## 结论与依据

- 页面白底已有圆角和投影，里面的卡片不再描边；手机列表改为分隔行。涉及质押、金库、排行榜、资金费率对比、API 钱包、推荐、Earn、AI Trading 与 404。
- 文案只删不改，因此没有新增待翻译的消息。目录抽取后少 23 条、多 0 条。
- 质押概览两块合为一块；「Delegated」与「Your delegated stake」重复，删前者。奖励自动复投的说明移到「Staking rewards」页签。没有关联质押账户时，不再显示「Permanent staking link」说明；有关联时仍显示。
- `Alert` 去掉左侧色条。正常状态（Active、已验证）改为普通文字，徽标只留给异常状态。
- 保留：金库风险清单与解锁说明、私钥一次性展示框、排行榜数据来源说明、资金费率页脚说明。
- 质押概览的转出排队说明改为只在有待转出时显示；页头说明和转出弹窗仍写明七天排队。
- 交易页没有改布局，因为它对照官方终端并有几何契约测试；只去掉了标签的全大写和字距。共享 `FieldLabel` 影响下单区止盈止损、仓位止盈止损弹窗、现货兑换弹窗和带标签的 `NumberInput`；另直接改了划转、账户模式、保证金模式弹窗、资金费率提示、页脚、设置和手机 Transfers 标题。
- 推荐页原契约要求「卡片描边」，与本次要求相反，已改为要求区块平铺。

## 验证与限制

2026-12-26 在工作区（基线 `c4e5e9c71`）上本机运行，当时其他会话也在占用机器。

- 全量终端单测（默认时限）：14937 项通过，7 项用例失败，8 项跳过；失败分布在 5 个文件。其中 4 个文件依赖本机没有的私有图表库（`build-meta`、`chart-build-assets`、`chart-library-loader-handshake`、`chart-library-loader-handshake-contract`）；另一个 `positions-panel-preload` 是冷加载超过 30 秒，单独运行通过。
- 类型检查：113 处错误，都在图表相关文件，原因同样是缺图表库；改动过的文件没有错误。Biome、`brand:check`、`memory:check`、`memory:test` 通过；官网测试 667 项通过。
- 浏览器套件：默认配置的 `vaults-list`、`referral-code-card`、`order-entry-stability`、`desktop-order-entry-layout` 共 55 项，`low-risk-layout` 75 项，全部通过。`account-actions` 109 项通过、1 项超时，复跑通过。`portfolio-overview`（4 项中 3 项）、`account-control-stability`（50 项中 2 项）、`locale-dialogs`（21 项中 4 项）首轮超时或等不到弹窗；复跑后通过，其中 `portfolio-overview` 3 项、`account-control-stability` 2 项和 `locale-dialogs` 2 项用的是放宽总时限和等待时限的临时配置，断言未改。
- 新契约做过反证：给 `agents-view.tsx` 加回描边后测试失败，还原后通过。
- 对改动逐行比对：按钮、链接、`onClick`、`disabled`、`aria-label`、`role` 没有减少，只少了 3 个装饰图标的 `aria-hidden`。
- 截图 46 组（桌面 1440、手机 390，主要页面含深浅两色），为 Chromium 读数，存放在不入库的 `.worklog/deslop-ui-2026-12-26/`。
- `test:brand` 通过。
- 另用脚本查看 8 个页面在 1100px 与 320px、英文与阿拉伯语下的浅色界面，没有页面横向溢出。其间发现并修复本次改动引入的一处间距错误：阿拉伯语下「750 HYPE」与「1/5」贴在一起，因为 `ms-2` 按元素自身的 `dir="ltr"` 计算；已改为父级 `gap`，由 `staking-view.test.tsx` 检查。此修复在全量单测之后，之后只重跑了质押目录（134 项通过）。
- PR 133 由独立的 Opus 5.6 子代理评审：无阻断，7 条意见经核对全部属实并已修复。其中两条是本次改动造成的退化：金库图表按钮的键盘焦点环被裁掉一边；推荐页进度对读屏丢失当前步骤，改用 `aria-current`。其余是文档措辞、契约漏检、排行榜链接高度、API 钱包手机分隔线和遗留的无效类。Chromium 实测：1440、390、320px 下图表按钮焦点环不再被裁，链接高 24px，分隔线等宽。评审后只重跑了相关的 26 个测试文件，没有重跑全量。
- 未覆盖：真实钱包登录后的页面（用开发夹具代替）、推荐页的奖励与活动列表截图、WebKit / Firefox、真机、图表区。

## 后续与替代关系

- 替代 `referral-ui-contract` 中 2026-12-26 之前的「structural cards outlined」要求。
- 规则归 `.claude/rules/style-ui-guide.md`（Dashboard page gutters），由 `dashboard-nested-border-contract.test.ts` 检查。
- 没有已知的未完成项；合并与发布由负责人决定。
