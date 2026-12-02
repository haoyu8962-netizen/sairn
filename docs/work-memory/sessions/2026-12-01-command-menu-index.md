<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-command-menu-index",
  "date": "2026-12-01",
  "title": "⌘K 命令菜单按市场目录复用搜索索引",
  "kind": "task",
  "status": "recorded",
  "topics": ["market-recovery"],
  "summary": "命令菜单和代币选择器共用按目录缓存的实现，各自保留搜索配置。模拟三个价格帧，命令菜单索引构造从四次降到一次，命中行逐帧显示新价格。",
  "thread": null,
  "baseCommit": "8ef26dd0",
  "commits": [],
  "sources": [
    {"path": "docs/spot-market-names.md"},
    {"path": "apps/terminal/src/lib/tests/command-menu.test.tsx"},
    {"path": "docs/work-memory/sessions/2026-12-01-selector-index.md"}
  ],
  "supersedes": []
}
-->

# ⌘K 命令菜单按市场目录复用搜索索引

## 背景与范围

在 `8ef26dd0` 上复现。选择器已有 `5a835af8` 的目录缓存，独立的命令菜单仍按实时数组构造索引。审计 P2-11 针对 `5da0eb3c` 的选择器，本次处理审核人指出的命令菜单同类问题。

## 结论与依据

两个入口的基础权重和模糊匹配参数均来自 `marketSearchConfig`。只有选择器索引永续注解的显示名（1.8）和关键词（1），并按分类、收藏和表格排序展示。两个入口都保留全部匹配项。每个入口持有自己的 WeakMap，以目录数组引用为键，语言变化后重新构造。选择器还比较注解引用。

命令菜单沿用搜索器的得分降序与同分时的输入顺序。目录与行情均按永续、现货、HIP-3 的顺序拼接。命中项用协议市场名查当前帧的 `getMarketByName`，清空查询后直接显示 `markets`。报价新鲜度与精度仍由原有展示函数判断。

## 验证与限制

同一工作树内先加入测试，再改产品代码。命令均从工作树根目录执行。

- `pnpm --dir apps/terminal exec vitest run src/lib/tests/command-menu.test.tsx`：原有 6 项通过。添加 3 项用例后，产品仍在基线，2 项失败、7 项通过。连续三帧均显示新价格，构造断言报 `AssertionError: expected "vi.fn()" to be called 1 times, but got 4 times`。目录变化可搜到新名称，接着切换语言的构造断言报 `AssertionError: expected "vi.fn()" to be called 3 times, but got 2 times`。排序与清空查询用例在基线上通过。固定测试时钟并加入基础配置断言后，将命令菜单产品文件临时还原到 HEAD，原样复现这两条失败（7 项通过）。恢复后 9 项全部通过。
- `pnpm --dir apps/terminal exec vitest run --maxWorkers=1 src/lib/tests/command-menu.test.tsx src/lib/tests/command-menu-keyboard.test.tsx src/lib/tests/token-selector-wiring.test.tsx src/lib/tests/search-fold.test.ts src/lib/tests/i18n-reactivity-contract.test.ts src/lib/tests/spot-token-display-names-contract.test.ts`：6 个文件、318 项通过，其中命令菜单 9 项、键盘 1 项。
- `pnpm exec biome check apps/terminal/src/components/trade/components/command-menu.tsx apps/terminal/src/lib/search/market-selector.ts apps/terminal/src/lib/tests/command-menu.test.tsx apps/terminal/src/lib/tests/command-menu-keyboard.test.tsx`：`Checked 4 files in 38ms. No fixes applied.`
- `pnpm --filter @sairn/terminal typecheck` 与 `git diff --check` 均退出 0。

- 固定测试时钟前，运行 AGENTS.md 的移动端数据展示、运行时翻译、现货市场名称三个完整分组。67 个文件、1,684 项通过。随后在最终工作树复跑上述 6 个文件。三个分组的原命令如下。

```sh
awk 'NR >= 285 && NR < 325 || NR >= 583 && NR < 619 { if ($1 ~ /\.test\.tsx?$/) print $1 }' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2
```

## 后续与替代关系

分组回归时，三个范围外的测试报告 React 的 `act(...)` 警告。用例位置包括 `mobile-fill-filter-backfill.test.tsx:328`、`mobile-order-funding-filter-backfill.test.tsx:342` 和 `account-transfers-session-resolving.test.tsx:142`，均通过。

交给 Claude 复核、提交。测试用模拟行情验证索引构造次数和界面行为。未做设备性能测量、真实接口验证或发布。
