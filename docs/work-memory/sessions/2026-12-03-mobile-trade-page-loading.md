<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-mobile-trade-page-loading",
  "date": "2026-12-03",
  "title": "手机交易页首份报价与账户快照",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "market-recovery"],
  "summary": "手机行情主价缺失显示 0，盘口骨架对齐真实列，账户设置、授权和订单计数就绪后展示。提交前的工作区终端全量测试 13,395 项通过（之后只改了缓存测试并单独复跑），Chromium 专项 35 项通过；提交 604a2f39c 的 CI 浏览器回归仍有提交 e52f12298 带来的 9 项失败，授权按钮的后台复查语义已由 2026-12-03-pr67-review-fixes 按运营方决定改回。",
  "thread": null,
  "baseCommit": "e52f12298",
  "commits": [],
  "sources": [{"path": "docs/mobile-data-presentation.md"}, {"path": "docs/orderbook-layout.md"}, {"path": "docs/work-memory/sessions/2026-12-03-pr67-review-fixes.md"}],
  "supersedes": []
}
-->
# 手机交易页首份报价与账户快照

## 背景与范围

用户的截图显示，手机交易页恢复时盘口行仍在加载，页头未收到报价。用生产组件的 Chromium 夹具对照后发现，紧凑卖盘的价格骨架起点与实际文字相差约 39 px，买盘数量的末端相差约 42 px。用户指定页头在报价未就绪时显示一个 `0`，有效报价恢复后按交易对精度显示。

## 结论与依据

修复范围包括紧凑与分栏盘口的列、无选项的分组菜单、行情主价格、账户杠杆和保证金模式、授权按钮，以及委托与 TWAP 页签的首次快照。截图中的可用余额与数量输入沿用各自已有的占位约定。盘口中价、提交用价格、可用资金和签名条件继续由原有数据源决定。

沿表单入口复查时，发现手机抽屉也会将初始默认值标为当前值。另一个边界是授权查询在后台复查时保留上次的否定响应。抽屉的初始化与草稿、授权证据的读取状态都纳入回归范围。

## 验证与限制

在基线 `e52f12298` 上，Chromium 的 `orderbook-layout` 和 `mobile-orderbook-cls` 两套共 27 项通过，包括 390 px 英文和 320 px 阿拉伯语。紧凑及分栏两列从占位到报价的对齐边偏差均小于 1 px。加载、行情数量变化、价位变化三组布局偏移（CLS）读数均为 0。行情栏验证包含首份报价、报价失效与恢复、数字格式设置和闪色基准。订单计数验证包含两路订阅先后送达真实空列表或非空列表，然后过期。

`mobile-trade-all-orders` 的 8 项 Chromium 用例通过，覆盖三个手机宽度的头部控件、未连接的草稿、行情恢复、语言切换，以及从占位按钮进入抽屉后收到逐仓设置、编辑、过期和恢复。真实查询缓存回归覆盖未授权的缓存结果、复查中、失败、暂停和后续成功。一次全量运行中，新缓存测试在异步渲染完成前读取状态，已改为等待实际观察值。该文件随后单独运行 16 项通过。

- Node 24.15.0、pnpm 10.21.0。终端 `vitest run --maxWorkers=5 --testTimeout=15000` 共 13,395 项通过，按配置跳过一项 WebSocket 长时间压力测试。随后只调整了缓存测试对 React 异步更新的等待方式，单独复跑该文件。
- `pnpm typecheck` 覆盖终端、UI 及 Hyperliquid React 包。受 Biome 管理的改动文件通过检查，`git diff --check` 通过。工作记录使用 `pnpm memory:index`、`pnpm memory:check` 和 `pnpm memory:test` 验证。
- 显式将 `VITE_MOBILE_PAIRING_ENABLED` 分别设为 `false` 和 `true`，各运行一次 `pnpm --filter @sairn/terminal build`。两次均通过预渲染、分包循环和体积检查。两个构建分别有 472 和 473 个客户端 JS 分包，手机运行时增量预算各余 57、68 gzip 字节。

### 2026-12-03 更正（PR #67 评审）

- 摘要和上文的 13,395 项是提交前工作区上的全量运行；之后只改了 `use-agent-status-cache.test.tsx` 的等待方式并单独复跑 16 项，没有在提交 `604a2f39c` 上重跑全量。正文第一段提到的「一次全量运行中缓存测试提前读取状态」与 13,395 项那次是否为同一次运行，现有证据无法判定。
- 提交 `604a2f39c` 的 CI（run 47022011235）在浏览器回归分片 2 第 13 步失败：`position-close-all.pw.ts` 9 项失败、31 项通过，与提交 `e52f12298` 的 run 47008834628 失败项相同，起因是那次提交的手机顶部回执遮挡夹具控件，不是本记录的改动；分片 2 第 14–16 步因此跳过。本记录的 Chromium 专项（`orderbook-layout`、`mobile-orderbook-cls`、`mobile-trade-all-orders`）不包含该套件。

## 后续与替代关系

截图是用户提供的手机观察。回归使用受控行情和账户夹具，未在用户的 iPhone 或真实账户上执行交易。

2026-12-03 补记：本记录中授权按钮的语义（hl-react 新增 `isAgentApprovalRequired` / `isBuilderFeeApprovalRequired`，查询在后台复查、失败或暂停时把 Enable Trading 收回为禁用的方向文字）与 `docs/trading-onboarding.md` 原有的「后台复查不得反复禁用 Enable Trading」相冲突。运营方决定按原契约执行，[PR #67 评审修复记录](2026-12-03-pr67-review-fixes.md) 删除了这两个标志，手机按钮改为与桌面同一公式，只在首次授权查询进行中保持惰性，查询失败时保留可点击的恢复入口；上文「真实查询缓存回归覆盖未授权的缓存结果、复查中、失败、暂停和后续成功」验证的是已删除的两个标志，该缓存测试已改写为只把首次查询算作加载，以修复记录为准。行情主价、盘口骨架、账户设置和订单计数的结论不受影响。
