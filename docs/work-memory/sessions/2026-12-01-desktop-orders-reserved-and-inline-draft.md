<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-desktop-orders-reserved-and-inline-draft",
  "date": "2026-12-01",
  "title": "跨模型复核：桌面勾选撤单的待核实反馈与行内改单确认",
  "kind": "task",
  "status": "verified",
  "topics": ["pr-review", "order-entry"],
  "summary": "复现第 6、8 条：勾选撤单跳过已占用的委托并保留未确认反馈，已打开的行内编辑器在目录暂不可判定时保留输入、只禁用确认。",
  "thread": null,
  "baseCommit": "e36674eae25e696fc40e313004b8bc18bd7f3860",
  "commits": [],
  "sources": [
    {"path": "apps/terminal/src/components/trade/positions/orders-tab.tsx"},
    {"path": "apps/terminal/src/components/trade/positions/order-inline-edit.tsx"},
    {"path": "apps/terminal/src/lib/tests/desktop-orders-cancel-all.test.tsx"},
    {"path": "docs/trading-notifications.md"},
    {"path": "docs/mobile-data-presentation.md"}
  ],
  "supersedes": []
}
-->
# 跨模型复核：桌面勾选撤单的待核实反馈与行内改单确认

## 背景与范围

运营方转来 Gemini 4 Neon 对上一批提交的只读复核，本次在干净的 `e36674eae` 上用桌面组件测试核对第 6、8 条。未提供会话 ID。

## 结论与依据

- **6 成立。** 勾选 OID 42 并撤单，回包无法确认时进入 `awaiting`，两次执行守卫通过后断线则进入 `unconfirmed`。两种情形下，原版再次点击 `Cancel selected` 都清除了刚显示的提示。现在按钮和实际提交都取当前筛选中已勾选且可撤的委托。表头选中态与全选操作只计算可操作行，保留被锁定行原有的勾选。处理器取得新撤单的占用记录后才清除旧提示。混合选择里只发送可撤的 OID 43。
- **8 成立。** 数量、限价、触发价编辑器打开后，加载、失败、无数据暂停、部分目录缺少目标四种状态都能复现确认时的市场变化误报。现在 `Confirm` 与 Enter 使用独立于输入框的禁用条件，处理器在建立提交计划前也检查目标市场是否可判定。目录确认缺失时，原有绑定校验继续报告市场变化。手机产品代码及 SDK 边界的执行复核不涉及本次变更。

## 验证与限制

定向命令在未改产品的基线首次运行，15 条失败。首次修复后这 15 条通过，临时还原两个产品文件后，同样的 15 条再次失败。还原时 `git diff --exit-code` 对两个产品文件退出 0。

在还原状态下补入对照用例：部分目录已有目标、资产 ID 确实变化时按 Enter 仍提示；随后目标暂缺，点击外部仍可退出。还原状态下为 15 条失败、1 条通过，恢复修复后为 16 条通过。两次运行均按名称跳过其余 64 条。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/desktop-orders-cancel-all.test.tsx -t 'reserved cancellation|open inline draft'
```

两组回归（`AGENTS.md` 的 Mobile data presentation 与 Confirmation surfaces 去重，`--maxWorkers=4`）107 个文件、2963 条测试通过，其中桌面委托文件全部 80 条通过。三个改动的 TSX 文件通过 Biome，终端类型检查和 `git diff --check` 均退出 0。类型检查时 pnpm 提示 website 要求 Node >=22.23.4，本次使用 v22.15.0。

## 后续与替代关系

本次补充之前撤单在途和改单入口工作的两个后续状态。记录仅覆盖本地 mock 与 jsdom；未访问真实服务、运行生产构建或真机验收。改动留给审核人提交。

范围外线索（仅核对源码）：当所有委托都已有撤单记录时，`orders-tab.tsx` 的 `handleRequestCancelAll` 仍会在打开 `Cancel all` 对话框时清除页内提示，随后确认可在 `handleCancel` 的空目标分支返回。本次仅处理 `Cancel selected` 与表头勾选，未复现或改动该对话框。
