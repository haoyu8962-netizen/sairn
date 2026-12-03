<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-mobile-trade-page-loading",
  "date": "2026-12-03",
  "title": "手机交易页首份报价与账户快照",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "market-recovery"],
  "summary": "手机行情主价缺失显示 0，盘口骨架对齐真实列，账户设置、授权和订单计数就绪后展示。终端全量测试 13,395 项通过，Chromium 专项 35 项通过。",
  "thread": null,
  "baseCommit": "e52f12298",
  "commits": [],
  "sources": [{"path": "docs/mobile-data-presentation.md"}, {"path": "docs/orderbook-layout.md"}],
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

## 后续与替代关系

截图是用户提供的手机观察。回归使用受控行情和账户夹具，未在用户的 iPhone 或真实账户上执行交易。
