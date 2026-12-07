<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-desktop-orders-cancel-edit",
  "date": "2026-12-01",
  "title": "桌面委托页签的勾选撤单与改单入口",
  "kind": "task",
  "status": "verified",
  "topics": ["pr-review", "order-entry"],
  "summary": "复现第二波只读审计的 01 与 07：行内撤单在途时禁用勾选撤单，市场目录暂不可用时禁用桌面改单入口。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    {"path": "apps/terminal/src/components/trade/positions/orders-tab.tsx"},
    {"path": "apps/terminal/src/lib/tests/desktop-orders-cancel-all.test.tsx"},
    {"path": "apps/terminal/src/lib/tests/mobile-order-modification.test.tsx"},
    {"path": "docs/confirmation-surfaces.md"},
    {"path": "docs/mobile-data-presentation.md"}
  ],
  "supersedes": []
}
-->
# 桌面委托页签的勾选撤单与改单入口

## 背景与范围

运营方指定复核基线 `9a1b4e8e` 上第二波审计的 01、07。工作树开始时干净，未提供会话 ID。两个修复都在桌面 `OrdersTab`，组件测试共用已有的桌面委托夹具。

## 结论与依据

- **01**　勾选 OID 43 后挂起 OID 42 的行内撤单，原版工具栏的 `Cancel selected` 仍可用。改为在任一撤单请求在途时禁用，与 `Cancel all` 采用同一判据。按钮保留静态名称与同步防连点守卫。收到 42 的成功响应后，可继续对 43 提交一次撤单。这一行为已由《确认面契约》第 6 条的撤单段规定，该文档由另一会话维护。
- **07**　目录加载或失败时，原版桌面编辑按钮会在点击时报市场变化。三个字段的编辑入口与点击处理现在都检查目录就绪状态。目录就绪但目标市场缺失时，点击仍给原提示。已有草稿与提交时的绑定复核沿用原路径。《移动端数据展示》补录桌面入口，Verification 的对应分组列出两端的测试文件。

## 验证与限制

首次在原版上运行四条桌面用例，三条失败。01 失败在 `expected false to be true`；07 的加载和失败用例各收到一次 `Market metadata changed. Refresh and try again.`。目录就绪但市场缺失的对照通过。

在基线加本次工作树改动上验证。定向命令如下，三次分别运行在原版、首次修复、临时还原的产品文件上。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/desktop-orders-cancel-all.test.tsx -t 'disables Cancel selected|gates edit entry'
```

| 条目 | 临时还原的内容 | 原版失败 | 首次修复通过 | 还原后失败 | 恢复后通过 |
| --- | --- | --- | --- | --- | --- |
| 01 | `disableCancelSelected` 恢复检查 `pendingScopes.has("selected")` | 1 | 1 | 1 | 1 |
| 07 | 去掉编辑入口的目录就绪条件，市场绑定函数恢复原判定 | 2 | 3 | 2 | 3 |

临时还原时 `git diff --exit-code -- apps/terminal/src/components/trade/positions/orders-tab.tsx` 退出 0。两轮红测都输出 `3 failed | 1 passed | 58 skipped (62)`，首次修复输出 `4 passed | 58 skipped (62)`。58 条均因名称过滤而跳过。恢复补丁后，完整桌面文件 62 条、手机改单文件 30 条都在下列分组通过。

以下命令在当前工作树根目录执行。两个分组合并、按文件去重，文件列表来自此次修改后的 AGENTS.md。

```sh
sed -n '/^# Mobile data presentation$/,/^$/p; /^# Confirmation surfaces/,/^$/p' AGENTS.md |
  awk '$1 ~ /\.test\.tsx?$/ && !seen[$1]++ { print $1 }' |
  xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=4 > .worklog/desktop-orders-groups.log 2>&1
```

- Vitest 输出 `Test Files  107 passed (107)`、`Tests  2942 passed (2942)`。日志含其他夹具的 stderr（包括 React `act(...)` 提示），没有失败用例。
- `pnpm exec biome check apps/terminal/src/components/trade/positions/orders-tab.tsx apps/terminal/src/lib/tests/desktop-orders-cancel-all.test.tsx` 输出 `Checked 2 files in 1229ms. No fixes applied.`。
- `pnpm --filter @sairn/terminal typecheck` 退出 0，最终恢复产品文件后又完整运行一次，退出 0。Node 22.15.0、pnpm 10.21.0；pnpm 提示 `apps/website` 要求 Node >=22.23.4。
- `git diff --check` 退出 0，无输出。`pnpm memory:index` 生成本地索引，`pnpm memory:check` 通过，`pnpm memory:test` 12 条通过。

用例通过 jsdom 按钮与可控的 mock 撤单响应推进，不等待真实时间，不连接交易所。未运行分组以外的终端 Vitest、生产构建、浏览器套件或 CI。

## 后续与替代关系

运营方指定由另一位审核人复查并拆分提交。未取得真实接口、真实浏览器、钱包或真机验收证据。
