<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-trade-startup-budget-headroom",
  "date": "2026-12-16",
  "title": "首屏包体预算余量：PNL 分享弹窗按需加载",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting", "pr-review"],
  "summary": "trade startup 配对开只剩约 250 字节，同一输入重复构建相差约 180 字节。PNL 分享弹窗改为按需加载后余量约 5,100（开）和 6,107（关），没有改基准或上限。Vault 路由误入首屏的 3.8 KB 留作后备，移出要改两个基准。",
  "thread": null,
  "baseCommit": "4b0b2d40e",
  "commits": ["d51956bd1"],
  "sources": [
    { "path": "docs/terminal-performance-baseline.md" },
    { "path": "apps/terminal/src/components/trade/positions/position-pnl-share-host.tsx" },
    { "path": "apps/terminal/src/lib/tests/position-pnl-share-host.test.tsx" },
    { "path": "apps/terminal/tests/browser/locale-dialogs.pw.ts" },
    { "path": "scripts/check-client-bundle-budget.mjs" }
  ],
  "supersedes": []
}
-->
# 首屏包体预算余量：PNL 分享弹窗按需加载

## 背景与范围

修选币弹窗（PR 108）时发现 `trade startup` 几乎用完 10,000 字节的允许增长。本任务量清余量与构建波动，查增长来源，并优先用低风险办法减下来。任务标识未取得。起点是 `dc3a094dc`，提交前快进到 `4b0b2d40e`（PR 109）。

## 结论与依据

- **余量**：PR 108 报的 +10,005、+9,956 没有说明是否设置 `VITE_MOBILE_PAIRING_ENABLED`。CI 只构建开、关两种状态，最近四次配对开为 +9,721 到 +9,762，剩 238 到 279 字节。
- **波动**：输入相同的两次构建，首屏相差 180 字节（配对开）和 190 字节（配对关）。`vendor-tanstack-router` 的 1,770 个模块有 1,387 个换了位置，原始体积只差 5 字节，gzip 差 145 字节。
- **增长来源**：2026-11-29 重设基准以来，配对开增加约 12.5 KB，其中 3,628 已计入基准。来源分散在手机持仓卡片、TWAP 证据、建造者费授权锁、历史请求节流、数字输入框后缀和样式表，都是首屏要用的功能。逐块数值见[性能基线](../../terminal-performance-baseline.md)。
- **采用的办法**：PNL 分享弹窗只由点击打开，不签名、不动资金，照 `transfer-modal` 的先例改为按需加载。`PositionPnlShareHost` 是唯一能导入它的模块；分享按钮可用时，指针进入、按下或聚焦会预先下载。
- **没有采用**：
  - Vault 详情路由只为一个地址判断导入整个 `vaults.ts`。试移后首屏再减 3,845，但 `vaults-page` 超上限 2,867，桌面运行时增量超 225，要先由运营方同意改这两个基准。
  - 重设 `trade startup` 基准：已经减下来，不需要。

## 验证与限制

对 `d51956bd1` 的干净克隆（macOS，Node 22.15.0，无 `.env.local`）：

- `pnpm build` 配对开完整通过两次，首屏 +4,774 和 +4,924，余量 5,226 和 5,076；配对关通过一次，+3,893，余量 6,107。
- 终端类型检查通过。
- `locale-dialogs.pw.ts` 新增的两项在 Chromium 1440px 与 390px 通过：悬停前不请求弹窗代码，下载被拖住时显示加载外壳，之后能打开、关闭、再打开，代码只请求一次。
- 全量单测：14,282 项通过，1 项跳过。`vite-development-cache.test.ts` 的 1 项在沙盒里因不能监听端口失败（`EPERM`），在沙盒外单独重跑通过。`check-client-bundle-budget.test.mjs` 19 项通过。

没有通过或没有做：

- `locale-dialogs` 的 14 语言用例没有完成。1440px 那条在高负载下（负载 50 以上）碰到 10 分钟总时限，随后中止了整套运行；新增等待之后没有重跑这条。
- 没有真机验收，没有量浏览器启动时间，没有改动后的 Linux 或 CI 读数，没有运行 `perf:startup`。
- 用户可见的变化：网络慢又没有预热时，第一次打开会先看到加载外壳；断网时第一次打开会看到可重试的错误外壳（沿用 `LazyDialogHost`，其行为由 `lazy-dialog-host.test.tsx` 覆盖）。

## 后续与替代关系

- 仍然紧的预算：桌面运行时增量剩 498 到 598 字节，`vaults-page` 约 270，全部客户端总量配对开剩 1,568 到 2,012。
- 首屏再吃紧时，先看上面的 Vault 一项。
- 没有替代旧记录。
