<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-sw-quota-write-failures",
  "date": "2026-12-01",
  "title": "备用壳超额与空清单写失败后的离线入口恢复",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "备用壳写失败后补回实际留下的旧壳入口。空清单写失败并重启后，普通和语言链接导航都在首次恢复导航中补回入口。",
  "thread": null,
  "baseCommit": "f3c00e106cd897aec45fd8eab30587abd38dfcd2",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/public/sw.js" },
    { "path": "apps/terminal/src/lib/tests/sw-asset-cache.test.ts" },
    { "path": "apps/terminal/tests/browser/sw-release-switch-probe.mjs" },
    { "path": "docs/adr/0052-service-worker-startup-asset-cache.md" },
    { "path": "docs/work-memory/sessions/2026-12-01-sw-quota-reconcile.md" }
  ],
  "supersedes": []
}
-->
# 备用壳超额与空清单写失败后的离线入口恢复

## 背景与范围

独立复核指出上次修复遗漏两条写入失败路径。本次在提交 `f3c00e10` 的当前工作区复现。未取得可核实的会话 ID。只改启动缓存、回归用例、对应探针断言与文档，留给审核人提交。

## 结论与依据

- **备用壳也放不下。** 共享 1,000 字节配额下，实际缓存的 A 壳和 A 入口本来均可读取。B 的正文大于总配额。基线删除资源缓存后保留 A 壳，A 入口消失。现在只要实际删除过资源缓存，备用写入抛错也会为当时留下的壳排入对账。断开 mock 网络后能取出原 A 壳和完整 A 入口，B 入口的请求数为零。
- **只有空清单写不下。** 内存 Cache Storage 确实拒绝了写入 `[]`，第一次补取时入口返回 503。待本轮后台工作结束才更换 Worker 实例，保留存储，再放行写入和下载。只导航一次就能取到完整 B 入口和完整清单，普通路由与 `?lang=ja` 均验证。区分依据是导航开始时的缓存壳。普通导航复用已有匹配，语言链接收到可缓存响应时在写壳旁发起匹配，两条路径都在写入之后才消费首次接管的判定。
- 首次接管仍只记首次看到的列表。配额删除在途或确已删除时，较早观察到「没有壳」的导航也要核实资源。删除返回 false 或抛错会撤销本次计数，因此空设备首次写壳重试成功也不会额外预取。已有壳而资源缓存被启动失败页主动清理时也会补取。浏览器探针的 F 版本有一个不可缓存的 vendor，因此断言改为入口恢复且清单仍未前移。
- `sw-asset-cache.test.ts` 已列在 AGENTS.md 的 Startup rendering 分组。本次没有新增测试文件。行为更正在 ADR 0052 追加，未编辑禁改清单里的文件。

## 验证与限制

Node v24.15.0，Vitest v4.0.16。基线是上面的完整提交号，绿测针对其上的未提交改动。定向与变异命令如下。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'spare shell also exceeds quota|empty manifest write fails' --reporter=dot
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'there was no asset cache to clear|quota cleanup overtakes' --reporter=dot
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'quota cleanup overtakes' --reporter=dot
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'spare shell also exceeds quota|empty manifest write fails|quota cleanup overtakes|there was no asset cache to clear' --reporter=dot
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts src/lib/tests/sw-navigation-cache.test.ts --reporter=dot
```

| 产品代码与故障注入 | 红 | 绿 |
| --- | --- | --- |
| 首次在基线添加 (a)、(b) 两条测试 | 2 failed，104 skipped | 首轮修复 2 passed，104 skipped |
| 保留最终测试，只把 `sw.js` 临时换为 `git show HEAD:apps/terminal/public/sw.js` | (a) 1 条，(b) 普通导航、语言链接 2 条。合计 `3 failed \| 107 skipped (110)` | 恢复后，含两个并发与首次接管边界，`5 passed \| 105 skipped (110)` |
| 移除首次登记条件中的 `quotaCleanups === 0`，让悬挂的首次对账在较晚清理后误记 A | `1 failed \| 109 skipped (110)` | 恢复后的上述 5 条通过 |
| 中间版本对从未存在的资产缓存也永久标记为已清理 | `1 failed \| 1 passed \| 108 skipped (110)` | 撤销未删除的计数并保留首次判定后，上述 5 条通过 |

还原和各次变异的失败断言原文（(b) 的两种导航共享同一断言）。

```text
AssertionError: expected undefined to be '/assets/index-A.js' // Object.is equality
AssertionError: expected undefined to be 'index B' // Object.is equality
AssertionError: expected undefined to be 'index A' // Object.is equality
AssertionError: expected 1 to be +0 // Object.is equality
```

中间版本曾运行两个 SW 文件，得到 `2 failed | 161 passed (163)`。读清单抛错时尚无清单，旧断言对 `undefined` 使用 `toContain`。主动清资源时实际未能下载 A 的夹具仍期待完整清单。前者改为精确检查清单不存在，后者增加 A 的合格响应并检查正文。修订后两个文件阶段性得到 `165 passed (165)`，最终完整分组包含下述 110 条资源缓存用例和 57 条导航缓存用例。两条中间失败的断言原文如下。

```text
AssertionError: the given combination of arguments (undefined and string) is invalid for this assertion. You can use an array, a map, an object, a set, a string, or a weakset instead of a string
AssertionError: expected [] to deeply equal [ '/assets/index-A.js' ]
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

| 命令 | 实际结果 |
| --- | --- |
| 上述整组命令 | `Test Files  25 passed (25)`，`Tests  478 passed (478)` |
| `pnpm exec biome check apps/terminal/src/lib/tests/sw-asset-cache.test.ts` | `Checked 1 file in 96ms. No fixes applied.` |
| `pnpm --filter @sairn/terminal typecheck` | `tsc --noEmit --pretty false`，退出码 0 |
| `node --check apps/terminal/public/sw.js` | 退出码 0，无输出 |
| `node --check apps/terminal/tests/browser/sw-release-switch-probe.mjs` | 退出码 0，无输出 |
| `pnpm memory:index` | `Work-memory index updated (local view).` |
| `pnpm memory:check` | `Work-memory records verified.` |
| `pnpm memory:test` | `ℹ tests 12`，`ℹ pass 12`，`ℹ fail 0` |
| `git diff --check` | 退出码 0，无输出 |

未跑 Playwright 浏览器探针、真实连续发布或 iPhone 配额耗尽验收。本次按要求使用内存网络与 Cache API 替身和假时钟。整组中 `bootstrap-entry-watchdog.test.tsx:212` 仍打印 stylesheet 的空 `href` 警告，该用例通过。

## 后续与替代关系

这次续正覆盖上一份记录所述的「资源缓存已删但空清单还没有落盘」窗口。网络和存储恢复后，有壳、无清单即可在当次对账核实资源。基线版本若早已把一个缺入口的壳误记为完整清单，同壳仍走 `sameAssets` 快速返回。本次没有迁移旧清单或在普通回访中增加逐资源复查。
