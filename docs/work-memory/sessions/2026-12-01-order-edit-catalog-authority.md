<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-order-edit-catalog-authority",
  "date": "2026-12-01",
  "title": "桌面和手机改单只在目录能确认缺失时提示",
  "kind": "task",
  "status": "verified",
  "topics": ["pr-review", "order-entry"],
  "summary": "独立复核发现上轮改单入口在查询暂停、目录部分可用时仍误报市场缺失。双端复用目录的 canResolveNotFound，手机已打开抽屉也按目标市场决定是否提示。",
  "thread": null,
  "baseCommit": "aeb03494dfb2e60ff01dd2b9e47d5319d566da6a",
  "commits": [],
  "sources": [
    {"path": "docs/work-memory/sessions/2026-12-01-desktop-orders-cancel-edit.md"},
    {"path": "docs/mobile-data-presentation.md"},
    {"path": "apps/terminal/src/lib/hyperliquid/markets/market-catalog-state.ts"},
    {"path": "apps/terminal/src/domain/trade/open-order-modification.ts"},
    {"path": "apps/terminal/src/lib/tests/desktop-orders-cancel-all.test.tsx"},
    {"path": "apps/terminal/src/lib/tests/mobile-order-modification.test.tsx"}
  ],
  "supersedes": []
}
-->
# 桌面和手机改单只在目录能确认缺失时提示

## 背景与范围

工作树开始时干净。运营方要求在上轮已提交的修复上验证独立复核第 3 条，并对齐两端。未提供会话 ID。

## 结论与依据

双端入口首先检查目录加载与错误。通过检查后，查到当前委托的市场即可进入编辑；查不到时读取 `catalogState.canResolveNotFound`，只有它为真才允许点击后提示缺失。部分目录已收录目标时仍可打开编辑器。手机已打开抽屉在目标市场暂缺时保留草稿，等目录能确认缺失才显示提示。提交按钮仍读取原始计划，执行时仍复核绑定。

## 验证与限制

在基线、首次修复、临时还原四个产品文件后依次运行下列命令。基线与还原的输出都是 `5 failed | 92 skipped (97)`，修复后为 `5 passed | 92 skipped (97)`。还原时对四个产品文件执行 `git diff --exit-code`，退出 0。上述 92 条由名称过滤跳过。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/desktop-orders-cancel-all.test.tsx src/lib/tests/mobile-order-modification.test.tsx -t 'missing edit market'
```

| 场景 | 基线及还原后的失败 | 首次修复通过 |
| --- | --- | --- |
| 桌面入口，暂停与部分目录暂缺目标 | 2 条，各收到一次市场变化 toast | 2 条 |
| 手机入口，相同两种状态 | 2 条，点击后出现市场变化提示行 | 2 条 |
| 手机已打开抽屉，从已绑定变为暂缺目标 | 1 条，草稿自动显示市场变化提示 | 1 条 |

目录状态由 `createMarketCatalogState` 从内存查询计算。暂停样例的三个查询都为无数据的 `pending/paused`。部分目录样例的三个查询为 `success/idle`，有 BTC 永续市场，但现货快照缺少其抵押代币。组件的目标市场查找与交易方法使用 mock。两端还在 `canResolveNotFound` 仍为假时补回目标市场，验证编辑器恢复。

恢复补丁后，在工作树根目录运行两个指定分组（Node 22.15.0，pnpm 10.21.0）。输出 `Test Files  107 passed (107)`、`Tests  2947 passed (2947)`，包括桌面委托 64 条、手机改单 33 条、手机委托卡片 35 条。新增的五条均在这次运行中再次通过。本地日志保存在 Git 忽略的 `.worklog/order-catalog-{baseline,green,reverted,groups}.log`。

```sh
sed -n '/^# Mobile data presentation$/,/^$/p; /^# Confirmation surfaces/,/^$/p' AGENTS.md |
  awk '$1 ~ /\.test\.tsx?$/ && !seen[$1]++ { print $1 }' |
  xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=4 > .worklog/order-catalog-groups.log 2>&1
```

- `pnpm exec biome check apps/terminal/src/components/trade/mobile/mobile-orders-tab.tsx apps/terminal/src/components/trade/positions/orders-tab.tsx apps/terminal/src/domain/trade/open-order-modification-form.ts apps/terminal/src/domain/trade/open-order-modification.ts apps/terminal/src/lib/tests/desktop-orders-cancel-all.test.tsx apps/terminal/src/lib/tests/mobile-order-modification.test.tsx apps/terminal/src/lib/tests/mobile-orders-card.test.tsx apps/terminal/src/lib/tests/fixtures/order-edit-market-catalog.ts` 输出 `Checked 8 files in 93ms. No fixes applied.`。
- `pnpm --filter @sairn/terminal typecheck` 退出 0，无类型错误。pnpm 提示 `apps/website` 要求 Node >=22.23.4。
- `git diff --check` 退出 0，无输出。

## 后续与替代关系

此记录补充上轮 07 未覆盖的目录状态。上轮撤单结论独立有效。未运行生产构建、全量终端 Vitest、真实浏览器或真机验收，未访问真实服务，工作树交审核人提交。

另一个文案来源是手机 outcome 委托。币种以 `#` 开头时，订单能力判断直接返回 `invalid-market-binding`，展开卡片会把对应文案放在按钮标题里。这来自已有的订单类型限制，本次没有改它的文案，也没有在暂停目录下单独验证 outcome 的标题。
