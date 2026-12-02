<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-sw-quota-reconcile",
  "date": "2026-12-01",
  "title": "配额清理后的启动入口补取与离线读取",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "复现配额重试写壳后清单跳过入口正文的问题，改为在新资源缓存中记录空清单，再复用发布切换的补取和核实流程。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/public/sw.js" },
    { "path": "apps/terminal/src/lib/tests/sw-asset-cache.test.ts" },
    { "path": "docs/adr/0052-service-worker-startup-asset-cache.md" }
  ],
  "supersedes": []
}
-->
# 配额清理后的启动入口补取与离线读取

## 背景与范围

本次处理只读审计第二波第 05 条。基线见元数据，未取得可核对的会话 ID，工作区改动留给 Claude 复审并提交。

## 结论与依据

- 在共享 1,000 字节配额的内存 Cache API 中预置 A 壳、入口和懒加载块。普通导航实际返回 A，后台重试写入更大的 B 壳。基线即使再收到相同 B 壳，也读不到 B 入口正文。
- `public/sw.js` 保留原先两条写壳路径和备用副本重试。仅在配额流程实际删掉资源缓存后记一次清理。串行对账在当前资源缓存持久化空清单，随后从实际壳补取并逐项核实。清单读取抛错交回队列结束本轮，避免把存储故障当成首次接管。清理期间另一个导航已成功写壳时，对留下的较新壳补取。
- 扩展现有的 `sw-asset-cache.test.ts`，让不同 Worker 实例共享内存 Cache Storage，离线阶段让所有 fetch 拒绝。该文件已列入 AGENTS.md 的 Startup rendering 分组。ADR 0052 追加更正，记下决策 6.3 适用的清理原因。

## 验证与限制

Node v24.15.0，在上述基线的当前工作区运行。用例加载真实 Worker 脚本，网络、配额、存储和新增用例的时钟均为替身。没有访问交易所、钱包、Privy 或 AWS。未跑连续两个真实构建、浏览器配额耗尽或 iPhone 主屏幕验收。

| 版本或变异 | 失败 | 恢复后 |
| --- | --- | --- |
| 基线，先扩展共享配额、503 后续做、并发写入三个用例 | 3 条，100 条被过滤 | 3 条通过 |
| 第一版修复仍把清单读取异常当成未命中，再让清单匹配抛错 | 1 条，103 条被过滤 | 4 条定向用例通过，100 条被过滤 |
| 保留最终测试，只将整个 `public/sw.js` 临时换成 `git show HEAD:apps/terminal/public/sw.js`，然后恢复修复 | 4 条，100 条被过滤 | 见下列最终检查 |

定向命令如下。第一条在新增清单读取异常用例以前运行，最后一条用于完整还原与恢复的对照。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'origin.s quota is full|continues quota recovery|another shell was stored'
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'manifest lookup temporarily fails' --reporter=dot
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'origin.s quota is full|continues quota recovery|another shell was stored' --reporter=dot
```

完整还原后的失败断言按四条用例顺序摘录原文。

```text
AssertionError: expected undefined to be 'index B' // Object.is equality
AssertionError: expected [ '/assets/index-B.js' ] to not include '/assets/index-B.js'
AssertionError: expected [ '/assets/index-B.js' ] to not include '/assets/index-B.js'
AssertionError: expected undefined to be 'index C' // Object.is equality
 Test Files  1 failed (1)
      Tests  4 failed | 100 skipped (104)
```

Startup rendering 整组命令如下。

```sh
pnpm --dir apps/terminal exec vitest run \
  src/lib/tests/root-startup-fallback.test.tsx \
  src/lib/tests/bootstrap-entry-watchdog.test.tsx \
  src/lib/tests/root-route-transition.test.tsx \
  src/lib/tests/theme-bootstrap.test.ts \
  src/lib/tests/theme-document-sync.test.tsx \
  src/lib/tests/trade-terminal-page-boot.test.tsx \
  src/lib/tests/top-nav.test.tsx \
  src/lib/tests/desktop-nav-layout.test.ts \
  src/lib/tests/mobile-nav-drawer.test.tsx \
  src/lib/tests/mobile-nav-drawer-navigation.test.tsx \
  src/lib/tests/dashboard-frame-view.test.tsx \
  src/lib/tests/client-bootstrap-error.test.ts \
  src/lib/tests/bootstrap-error-page.test.ts \
  src/lib/tests/sw-navigation-cache.test.ts \
  src/lib/tests/sw-asset-cache.test.ts \
  src/lib/tests/chart-asset-cache-policy.test.ts \
  src/lib/tests/root-startup-milestones.test.tsx \
  src/lib/tests/diagnostics-startup-milestones.test.ts \
  src/lib/tests/diagnostics-buffer.test.ts \
  src/lib/tests/diagnostics-recorder.test.ts \
  src/lib/tests/diagnostics-recovery-tracker.test.ts \
  src/lib/tests/startup-font-display-contract.test.ts \
  src/lib/tests/font-readiness.test.ts \
  src/lib/tests/locale-font-subset-contract.test.ts \
  src/lib/tests/language-switcher-font-warm.test.tsx
```

恢复最终修复后的实际输出如下。

| 命令 | 结果 |
| --- | --- |
| 上面的定向命令（`--reporter=dot`） | `Test Files  1 passed (1)`，`Tests  4 passed \| 100 skipped (104)` |
| 上面的 Startup rendering 整组命令 | `Test Files  25 passed (25)`，`Tests  472 passed (472)`，其中资源缓存 104 条、导航缓存 57 条 |
| `pnpm exec biome check apps/terminal/src/lib/tests/sw-asset-cache.test.ts` | `Checked 1 file in 212ms. No fixes applied.` |
| `pnpm --filter @sairn/terminal typecheck` | `tsc --noEmit --pretty false`，退出码 0，无类型错误 |
| `node --check apps/terminal/public/sw.js` | 退出码 0，无输出 |
| `pnpm memory:index` | `Work-memory index updated (local view).` |
| `pnpm memory:check` | `Work-memory records verified.` |
| `pnpm memory:test` | `ℹ tests 12`，`ℹ pass 12`，`ℹ fail 0` |
| `git diff --check` | 退出码 0，无输出 |

整组中 `apps/terminal/src/lib/tests/bootstrap-entry-watchdog.test.tsx:212` 的用例通过，但 React 对带有 `precedence` 的 stylesheet 输出了 `href` 为空的警告。未调查该夹具警告。

## 后续与替代关系

本记录只更正 ADR 0052 决策 6.3 在 Worker 因配额删除缓存时的处理。若 Worker 在资源缓存删除成功后、空清单落盘前就被终止，下一实例仍可能执行首次接管分支。要消除这个区间需跨两个 Cache API 操作保留崩溃恢复状态，本次遵守 v10 写壳顺序，未在重试前增加存储依赖。
