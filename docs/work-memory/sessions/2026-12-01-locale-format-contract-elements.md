<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-locale-format-contract-elements",
  "date": "2026-12-01",
  "title": "P2-09：逐元素检查小数输入的规范化",
  "kind": "task",
  "status": "recorded",
  "topics": ["i18n-runtime", "pr-review"],
  "summary": "locale-format-contract 按 JSX 元素解析本地处理函数和 helper 导入；布局后备输入为唯一登记例外。运行时回归覆盖手机改单三个值和手机价格输入的透传链。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": [],
  "sources": [
    { "path": "docs/number-format-setting.md" },
    { "path": "apps/terminal/src/lib/tests/locale-format-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/decimal-input-normalization.test.tsx" }
  ],
  "supersedes": []
}
-->
# P2-09：逐元素检查小数输入的规范化

## 背景与范围

本地审计分支 `claude/deep-audit-2026-11-29` 的 P2-09 针对 `5da0eb3c`。本次在 `9a1b4e8e` 工作树核对输入组件和实际调用方，限于终端小数输入的契约、回归用例和文档。

## 结论与依据

旧扫描器在同文件只要见到一次 helper 调用就放行其余元素。新扫描器用 TypeScript 的局部符号绑定确定处理函数和导入来源，报告元素起始行。未解析的处理函数直接报错。唯一按路径、行和标签登记的例外是 `trade-input-frame-view.tsx:47` 的布局后备输入，原有整文件豁免已移除。Across 金额框的 `onInput` 清除 Max 选择，真正处理数值的是 `onChange={handleUsdChange}`。现行 10 个 TSX 文件共有 15 处显式可切到小数模式的 JSX：10 个直接处理数值的元素，3 个封装组件调用点，1 个 NumberInput 内部 BaseInput，以及 1 个后备占位。没有发现需要修改的产品输入框。

## 验证与限制

在当前工作树使用 Node 24.15.0。先把旧判断原样抽出，运行 `pnpm --dir apps/terminal exec vitest run src/lib/tests/locale-format-contract.test.ts`。14 条中 6 条失败、8 条通过，旧代码都误报为零条违规：

```text
× checks one raw sibling
× checks shadowed handler
× checks different handler
× checks nested function
× checks conditional mode
× checks forwarded mode
```

换成 AST 后，同一命令 14 条通过。扩充后第一次联合运行两个测试文件有 2 条夹具/契约失败，27 条通过。用 `-t 'normalizes the typed'` 单独复跑源码检查也报出同一个 Across 元素。初版把清除 Max 选择的辅助 `onInput` 当作数值入口，已改为优先查 `onChange`。手机弹窗依赖的 jsdom 媒体查询也已补桩。两个测试文件分别复跑为 24/24 和 7/7。

```text
+   "components/trade/tradebox/bridge/amount-entry-screen.tsx:103 <input>",
TypeError: window.matchMedia is not a function
```

真实变异只动 `mobile-order-modification-modal.tsx:168` 的限价处理，从 `onLimitPriceChange(normalizeDecimalInputEvent(event).target.value)` 改成 `onLimitPriceChange(event.target.value)`，触发价和数量仍调用 helper。运行：

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/locale-format-contract.test.ts src/lib/tests/decimal-input-normalization.test.tsx
```

```text
+   "components/trade/mobile/mobile-order-modification-modal.tsx:156 <input>",
AssertionError: expected "vi.fn()" to be called once with arguments: [ '2.5' ]
-   "2.5",
+   "2,5",
      Tests  2 failed | 29 passed (31)
```

恢复后 `git diff --exit-code -- apps/terminal/src/components/trade/mobile/mobile-order-modification-modal.tsx` 退出 0，无输出。组件用例沿用原测试的 `getResolvedFormatLocale` 桩并调用真实 helper，未测试设置持久化与输入组件的联动。没有使用真实接口、运行浏览器或执行签名。

以下命令在工作树根目录执行。分组从 AGENTS.md 当时列出的 36 个路径取值。

```sh
export VITEST_MAX_WORKERS=3
pnpm --dir apps/terminal exec vitest run $(sed -n '/^# Number and date formatting$/,/^$/s/^  \(src\/[^ ]*\).*/\1/p' AGENTS.md)
```

```text
 Test Files  36 passed (36)
      Tests  749 passed (749)
```

其中，恢复后的契约 24 条、组件 7 条通过。此版本的终端类型检查退出 0。完整分组输出在本地忽略目录 `.worklog/2026-12-01/locale-format-contract-elements/number-and-date.log`。

- `pnpm exec biome check apps/terminal/src/lib/tests/locale-format-contract.test.ts apps/terminal/src/lib/tests/decimal-input-normalization.test.tsx` 输出 `Checked 2 files in 1677ms. No fixes applied.`。
- `pnpm memory:index` 生成本地索引，`pnpm memory:test` 输出 `ℹ pass 12`、`ℹ fail 0`。

复核导入判定时增加一个样例：从无法解析的 `"lib/format"` 导入同名函数，本次初版的路径拼接会错误放行。命令 `pnpm --dir apps/terminal exec vitest run src/lib/tests/locale-format-contract.test.ts -t 'unresolved import resembling'` 输出 `AssertionError: expected [] to deeply equal [ 3 ]`，`Tests  1 failed | 24 skipped (25)`。改为使用 `ts.resolveModuleName` 解析实际源文件，并将解析结果和导出名一起与登记项比较。

最终代码重跑相同的格式分组，输出如下（仓库外通讯由现有 Vitest setup 禁止）。完整本地日志为 `.worklog/2026-12-01/locale-format-contract-elements/number-and-date-final.log`。

```text
 Test Files  36 passed (36)
      Tests  750 passed (750)
```

再只去掉 `number-input.tsx:230` 的 `normalizeDecimalInputEvent(e)`，改读 `e.target.value`，保留同文件按键处理中的字符串 helper。用同一条双文件 Vitest 命令得到了下列失败，完整本地日志为 `.worklog/2026-12-01/locale-format-contract-elements/number-input-mutant.log`。

```text
+   "components/ui/number-input.tsx:251 <BaseInput>",
AssertionError: expected "vi.fn()" to be called once, but got 0 times
AssertionError: expected "vi.fn()" to be called once with arguments: [ '1.5' ]
      Tests  3 failed | 29 passed (32)
```

恢复后同一命令输出 `Test Files  2 passed (2)`、`Tests  32 passed (32)`。两个变异文件的 `git diff --exit-code -- apps/terminal/src/components/ui/number-input.tsx apps/terminal/src/components/trade/mobile/mobile-order-modification-modal.tsx` 退出 0。最终 `pnpm exec biome check apps/terminal/src/lib/tests/locale-format-contract.test.ts apps/terminal/src/lib/tests/decimal-input-normalization.test.tsx` 输出 `Checked 2 files in 85ms. No fixes applied.`。

最终工作树的 `pnpm --filter @sairn/terminal typecheck`（`tsc --noEmit --pretty false`）退出 0，无诊断。`git diff --check` 退出 0，无输出。

## 后续与替代关系

核对当前契约可见范围时，以数字格式规范的规则 6 为准。此记录补充 P2-09 的工作树证据，交由审核人复跑和提交。

### 独立复核第 4 项跟进

本轮从审核人提交的 `70148e65c168fc51abccdcb9aa378e456f91ef3d` 开始。先在原检查器中加入复核的两个反例。运行 `pnpm --dir apps/terminal exec vitest run src/lib/tests/locale-format-contract.test.ts`，结果为 `2 failed | 25 passed (27)`。带 React 类型注解的 props 展开漏掉第 8 行，提取的数字键盘模式常量误报第 1 行。

扫描器沿词法绑定读取同文件常量的初始化器，解开括号与断言，按源顺序合并 JSX 和对象的属性。初始化器无法确定属性时沿用类型查询。另加一条包含四个输入元素的样例，交换展开和显式属性的顺序，确认只报告最终采用裸处理函数的小数输入。

保留全部用例，把扫描器实现临时替换成上述提交的版本，复跑同一命令，三个新增用例均失败：

```text
AssertionError: expected [] to deeply equal [ { line: 8, tag: 'input' } ]
AssertionError: expected [ { line: 1, tag: 'input' } ] to deeply equal []
AssertionError: expected [ 10 ] to deeply equal [ 8, 10 ]
      Tests  3 failed | 25 passed (28)
```

恢复修复后 28/28 通过，现行产品源码只命中原登记的占位框。没有修改产品文件或增加例外。检查边界见数字格式规范规则 6，此轮没有运行浏览器、真机或真实接口。

本轮格式分组使用上文相同的命令与 `VITEST_MAX_WORKERS=3`，最终输出 `Test Files  36 passed (36)`、`Tests  753 passed (753)`。本地日志为 `.worklog/2026-12-01/locale-format-contract-elements/local-const-review.log`。`pnpm exec biome check apps/terminal/src/lib/tests/locale-format-contract.test.ts` 输出 `Checked 1 file in 66ms. No fixes applied.`；`pnpm --filter @sairn/terminal typecheck` 和 `git diff --check` 均退出 0。
