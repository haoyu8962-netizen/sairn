<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-orderbook-live-l2",
  "date": "2026-12-27",
  "title": "所有订单簿改读增量 l2，修复桌面订单簿十几秒不动和反复空白",
  "kind": "task",
  "status": "recorded",
  "topics": ["orderbook", "hyperliquid-api", "market-recovery"],
  "summary": "主网普通 l2Book 约 18 秒才推一帧，超过 15 秒过期阈值，桌面簿、手机全深度簿和现货兑换反复停住再空白。所有显示的簿改读 20 档增量 l2（五档 fast 备用），兑换改为 REST 轮询；同时修复 l2 首帧增量重复应用、慢握手残留旧分组订阅等问题。未发布，未在真机与 Safari 上验证。",
  "thread": null,
  "baseCommit": "602dae25f",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0003-orderbook-transport-isolation.md" },
    { "path": "docs/adr/0050-websocket-recovery-on-resume.md" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "packages/hl-react/src/hooks/useL2BookSubscription.ts" },
    { "path": "packages/hl-react/src/subscriptions/l2.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-orderbook-feed.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-swap-orderbook.ts" },
    { "path": "apps/terminal/src/lib/tests/use-l2-book-subscription.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/l2-codec.test.ts" },
    { "path": "apps/terminal/src/lib/tests/use-swap-orderbook.test.tsx" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions" }
  ],
  "supersedes": []
}
-->
# 所有订单簿改读增量 l2，修复桌面订单簿十几秒不动和反复空白

## 背景与范围

运营方看过项目审计的五个问题后要求：「研究1 问题是否成立，核对开发文档，确认无误后执行修复任务，确保使用合理的方法完成修复」。问题 1 是桌面订单簿陈旧。范围是终端里显示的所有订单簿、现货兑换的报价簿和它们的订阅层；官网、发布与线上配置不在内。同步记录，分支 `fix/orderbook-live-l2`，基线 `602dae25f`。没有取得任务标识。

## 结论与依据

问题成立。2026-12-27 直连主网实测：普通 `l2Book` 间隔中位数 18.05 秒（最长 18.35 秒），过期阈值 15 秒；`l2` 与 `l2Book` 加 `fast` 都是约 0.53 秒。官方文档的订单簿示例用 `l2`，并规定首帧是快照、之后是增量，`r` 是上一份簿的序号。

采用的做法、理由、没有采用的做法与已知边界写在 [ADR 0003 2026-12-27 补记](../../adr/0003-orderbook-transport-isolation.md)，恢复规则的变化写在 [ADR 0050 补记](../../adr/0050-websocket-recovery-on-resume.md)，兑换的冻结与年龄上限写在 [confirmation-surfaces](../../confirmation-surfaces.md)。过程中另外发现并修复：

| 问题 | 发现方式 | 修复 |
| --- | --- | --- |
| 首帧增量与快照同时刻、内容已在快照里，照样应用会删错档并触发 60 秒五档回退（手机紧凑簿原来就有） | 真实数据页面上偶发回退，再逐帧核对 | 原始快照未被改动时跳过时间不晚于它的增量；快照之前的增量忽略 |
| 共享连接握手超过 5 秒时，已放弃的分组仍会在连接打开后发出订阅 | Codex 评审，核对 SDK 0.33.3 源码 | 连接打开后才发订阅，等待计入 5 秒期限 |
| 心跳应答在等压缩帧解完时，页面离线或隐藏，旧应答会把已过期的簿变回当前 | Codex 评审 | 停止静默检查时让应答作废 |
| 离线前收到、离线后才解完的增量会把已过期的簿变回当前 | Codex 复查 | 离线时在解码队列清空之前不交付 |
| 兑换改用 REST 后，设备时钟回拨会延长 15 秒年龄上限；关闭再打开时沿用的缓存也有同样问题 | Codex 评审与复查 | 同时按单调时钟计算年龄，只认弹窗打开后新收到的簿 |
| 兑换簿的单调时间在渲染时才取，渲染晚于数据到达时年龄少算，叠加时钟回拨会越过 15 秒上限 | Codex 第三次复核 | 把到达到渲染之间的延迟计入年龄 |
| 兑换与市价滑点估算共用查询，但超时不同 | Codex 评审 | 共用同一组轮询参数 |
| 前台恢复的用例没有断言应答到达前的状态；更新日志写成「回来不会空白」 | Codex 评审 | 补断言（隐藏超过 3 秒回来先按过期处理），改正文字 |

Codex 还指出桌面切换市场会清空退避记录，没有改，理由见 ADR 的已知边界。

## 验证与限制

实测脚本在会话临时目录，没有入库，读数如下（主网公开数据，2026-12-27，macOS 上的 Chrome 无头模式；页面是临时挂载真实 `OrderbookPanel` 与 `MobileBookView` 的页面，不含 Privy，因为规则不允许把 `.env.local` 复制进工作树）：

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| BTC 桌面簿 45 秒 | 变 4 次，间隔中位数 12.9 秒、最长 16.9 秒，整本空白 1 次 | 变 84 次，中位数 0.55 秒、最长 0.75 秒，无空白 |
| 安静的 GAS 45 秒 | 未记录 | 6 秒后簿不变，由心跳保持当前，无空白 |
| 首帧增量规则，与同时刻 fast 五档核对 | 1029 次错 16 次，序号越界 14 次 | 0 次 |
| 改后解码器，502 次订阅、1,354 份簿 | 不适用 | 核对 533 次，0 错，0 报错 |
| 流程：换分组、切成交再切回、隐藏 8 秒再回来、换市场、手机紧凑与全深度互切 | 不适用 | 全部留在 `l2`，0 次 `l2Book` 发送，换分组与换市场空白约 0.2–0.5 秒 |
| 行情连接慢 6.5 秒、其间切换分组（页面脚本拖慢真实连接） | 没有在页面上测；单测（真实 SDK，桩 WebSocket，慢 6 秒）撤掉修复会发出两个分组 | 只发出当前分组 |

自动检查见下（同一工作树，提交前）：

| 检查 | 结果 |
| --- | --- |
| 终端全部单元测试，分两份（`vitest run --shard=1/2` 与 `2/2`） | 898 个文件、14,998 项通过，1 个文件（1 项）跳过，0 失败 |
| 订单簿浏览器用例（`playwright.config.ts` 的 layout、hover、scale、level-pulse、mobile-orderbook-cls） | 100 项通过。夹具模拟了数据源，只证明显示，不证明订阅 |
| 翻译弹窗浏览器用例（`locale-dialogs.playwright.config.ts`，命令行加 `--workers=4 --fully-parallel`） | 21 项通过。更早一次有 3 项失败（1440 与 390px 全语言扫描、1440px 盈亏分享），弹窗在扫描途中消失；当时同一工作树正在改源码，开发服务器会重载，这是推测的原因，没有单独证实 |
| 终端与 hl-react 类型检查、改动文件的 Biome | 通过 |
| 逐条撤掉评审后加的修复，对应用例必须失败 | 都失败，源码随后还原 |
| 实时页面在最后一轮修复后重跑（主网公开数据）：上表的流程，外加断网 6 秒再恢复、连续断续两次 | 全部留在 `l2`，0 次 `l2Book` 发送，无报错；恢复网络后约 0.8 秒回到当前。断网由脚本派发 `offline` / `online` 事件模拟 |

Codex（gpt-6.3-astra）只读评审三次。第三次认为第二轮的五点里四点已解决，剩下兑换簿的接收时间一点（见前面的问题表），修复后没有再送审，由先失败后通过的用例覆盖。

没有验证：真机、Safari 与 Firefox；带 Privy 的完整交易页；真实账户下的兑换提交；操作系统真正挂起后的恢复（隐藏与返回由脚本改 `visibilityState` 模拟）；生产构建与包体。没有发布。

## 后续与替代关系

- 发布时确认 `VITE_COMPACT_ORDERBOOK_L2_ENABLED` 不是 `false`；它现在管所有订单簿，设为 `false` 时全部只有五档。本次没有读取线上配置。
- 官网首页的演示订单簿（`apps/website/src/scripts/open-book.ts`）也读普通 `l2Book`，并要求帧龄不超过 12 秒，按现在的间隔很可能一直不能保持实时；未改。
- 心跳只能证明连接，不能证明服务器仍保留某一条订阅；观察到这种情况时按 ADR 0003 已知边界里的做法补。
- 替代 ADR 0003 正文里「全深度订单簿用公共完整深度」、2026-09-14 的预热与手机订单簿隐藏后保留 10 秒订阅；原文保留。
