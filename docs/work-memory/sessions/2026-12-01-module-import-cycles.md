<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-module-import-cycles",
  "date": "2026-12-01",
  "title": "深度审计 P2-15：拆分行情 context，扩大导入环检查范围",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review"],
  "summary": "拆掉 MarketsInfoProvider 与 useMarketsInfo 的值导入环。扩展模块图后，hl-react 和 ui 没有既有值导入环，packages 下也没有检出导入应用的边。两份例外清单都为空。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/lib/tests/module-import-cycle-contract.test.ts" },
    { "path": "apps/terminal/src/lib/hyperliquid/hooks/markets-info-context.ts" },
    { "path": "docs/work-memory/sessions/2026-11-29-deep-audit-batch-1.md" }
  ],
  "supersedes": []
}
-->

## 背景与范围

在基线上的两条值导入边构成闭环。下列路径均相对于仓库根目录。

```text
apps/terminal/src/lib/hyperliquid/hooks/MarketsInfoProvider.tsx
  -> apps/terminal/src/lib/hyperliquid/hooks/useMarketsInfo.ts
  -> apps/terminal/src/lib/hyperliquid/hooks/MarketsInfoProvider.tsx
```

## 结论与依据

把唯一的 context 实例及其读取 hook 移到 markets-info-context.ts，以类型导入复用原有推导的返回类型。Provider 在原路径继续转出读取 hook，保留挂载位置与订阅选项。模块环契约沿用 Batch 1 对生产 TS/TSX 静态值导入、转出的定义，将三个源码目录放入同一张图。包到应用的边界检查另扫 packages 下的 TS/JS 文件（含测试与脚本），涵盖相对路径与终端别名，包括类型导入。

## 验证与限制

验证对象为上述基线加本工作树未提交改动。扩大扫描并移除环 (b) 登记后，原实现只令模块环用例失败（1 失败、2 通过）。拆分后契约 3 项通过。随后为包边界增加 JSX 对照用例，采用 TypeScript 语法树避免把展示文本误识别为导入。四用例版本逐项复跑下表变异，均为 1 失败、3 通过。

| 变异 | 失败断言 |
| --- | --- |
| useMarketsInfo 再从 Provider 导入读取 hook | 发现原两模块组成的环 |
| ui/src/config.ts 以 @/ 引入应用类型 | 发现包到应用的边 |
| 同一文件以相对路径副作用导入应用 | 发现同一条边 |
| 同一文件导入自身 | 发现包内自环 |
| 登记已移除的包内自环 | 实际清单为空，与登记不符 |
| 包边界改回 ts.preProcessFile 扫描 | 把 JSX 文本里的 import 也计为依赖，对照用例失败 |

本地变异日志在 Git 忽略的 `.worklog/2026-12-01/import-cycles/`。模块环扫描沿用既有排除规则，动态加载与类型依赖不构成静态求值边。完整终端 Vitest、真实接口与浏览器交互未验证。

### 检查命令与读数

下列命令在工作树根目录运行，花括号由 zsh 展开。

```sh
pnpm exec biome check apps/terminal/src/lib/hyperliquid/hooks/{MarketsInfoProvider.tsx,markets-info-context.ts,useMarketsInfo.ts} apps/terminal/src/lib/tests/module-import-cycle-contract.test.ts
pnpm typecheck
pnpm --filter @sairn/terminal typecheck
pnpm --dir apps/terminal exec vitest run src/lib/tests/{module-import-cycle-contract.test.ts,use-markets-info-subscriptions.test.tsx,markets-info-fast-price-fallback.test.tsx,market-ctxs-fallback.test.ts,fast-asset-ctxs-decode-failures.test.ts,trade-terminal-page-boot.test.tsx,orderbook-boot.test.ts,root-route-transition.test.tsx}
pnpm --dir apps/terminal exec vitest run src/lib/tests/{ws-transport-monitor.test.ts,store-resume.test.ts,store-transport-status.test.ts,api-status-transport.test.tsx,store-visibility-pause.test.ts,visibility.test.ts,l2-book-transport-pool.test.ts,l2-book-transport-pool-resume.test.ts,websocket-half-open-reconnect.test.ts,hl-batched-updater.test.ts,hl-frame-receipt.test.ts,hl-historical-order-freshness.test.ts,hl-receipt-age.test.ts,hl-reconnect-backoff.test.ts,hl-subscription-identity.test.ts,compact-asset-ctxs.test.ts}
PATH="$HOME/.nvm/versions/node/v22.15.0/bin:$PATH" pnpm --dir apps/terminal exec vitest run src/lib/tests/module-import-cycle-contract.test.ts
git diff --check
```

Biome 检查 4 个文件通过，两项 typecheck 均退出 0，diff 无空白错误。第一组 Vitest 8 个文件 108 项通过（增加 JSX 对照前为 107 项）；其余 WebSocket 分组 16 个文件 190 项通过。与生产构建并发时，Node 22.15.0 的模块环用例首次报 `Error: Test timed out in 5000ms.`，同文件另外 3 项通过。参照仓库其他全树扫描的用例给这一条 30 秒上限后，Node 22.15.0 复跑 4 项通过，环用例耗时 613 ms。

```sh
PATH="$HOME/.nvm/versions/node/v22.15.0/bin:$PATH" SAIRN_BUILD_SHA=9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea SAIRN_RELEASE_ID=startup-guardrail-baseline SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server VITE_MOBILE_PAIRING_ENABLED=true pnpm build
$HOME/.nvm/versions/node/v22.15.0/bin/node scripts/check-client-chunk-cycles.mjs apps/terminal/.output/public/assets
$HOME/.nvm/versions/node/v22.15.0/bin/node scripts/check-client-bundle-budget.mjs apps/terminal/.output/public/assets
```

构建生成客户端资产后在预渲染阶段退出 1。本地监听探针也失败。以下是两次失败的原文。

```text
error during build:
Error: Failed to start the Vite preview server for prerendering

listen EPERM: operation not permitted 127.0.0.1
```

在同一产物上独立运行两项检查均退出 0。交易页静态预算上限 1,696,176 字节，余 9,025 字节。读数只适用于本次 pairing 开启的构建，没有与未改动工作树成对测量。

```text
Verified 467 client chunks: no circular static imports.
Client bundle budget: index-BRVzclkp-CRG6FmIP.js 1414290 raw / 411421 gzip; total 3719726 gzip bytes (+4724 from baseline).
- trade startup: 107 static-closure assets from 6 route preloads, 1 runtime scripts, and 4 semantic entries / 1687151 gzip bytes (+975 from baseline)
```

## 后续与替代关系

本记录完成 Batch 1 留给 Batch 2 的 P2-15 范围。待 Claude 逐行审查、复跑并提交。未取得会话标识。
