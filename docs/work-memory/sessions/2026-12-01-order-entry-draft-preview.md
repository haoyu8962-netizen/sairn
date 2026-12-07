<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-order-entry-draft-preview",
  "date": "2026-12-01",
  "title": "未连接与零余额下单试填、永续方向按钮",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "双端支持手填试算，保留可用性与执行保护；桌面永续方向显示完整译文，手机仅简繁中文和韩语保留完整译文，其他语言用短译文；手机连接面板将关联桌面钱包移到连接方式末位。修正后的裁切回归仍待浏览器复核。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": [],
  "sources": [
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "apps/terminal/tests/trade-panel-session-resolving.test.tsx" },
    { "path": "apps/terminal/tests/mobile-trade-session-resolving.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/order-entry-account-mode-setup.test.tsx" }
  ],
  "supersedes": []
}
-->
# 未连接与零余额下单试填、永续方向按钮

## 背景与范围

运营方要求桌面和手机支持先填数量、价格再连接钱包或存款，并扩展永续方向按钮的可见名称。以本地分支 `claude/mobile-first-order-ux` 的未提交差异验证。没有可核对的会话 ID。

## 结论与依据

草稿字段按会话解析与已有的下单可用性禁用。提交与确认仍走原有执行路径。未连接时仅运行草稿相关校验，常规执行校验可能因尚待授权提前返回，所以不能用它的返回值决定是否展示价格 tick 提示。会话连接后按既有账户条件校验同一份草稿。协议账户模式为 default 且可用性被阻止的新账户即使出现 Deposit，输入仍锁定。方向文字复用确认按钮已有的带斜线消息。无障碍标签与主按钮各保留原来的文案。

## 验证与限制

基线 `9a1b4e8e`。离线运行运营方指定的九个 Vitest 文件与八个相关回归文件，最终 `Test Files  17 passed (17)`、`Tests  778 passed (778)`。类型检查首轮报告预览校验缺少 TWAP 所需的 markPx，修正后通过。扩展测试期间手机用例错用 aria-invalid 来识别价格提示，并有夹具状态跨用例残留；改核对实际提示并重置夹具后通过。既有账户模式测试仍有 React act 警告。Biome 按仓库配置检查 12 个 src 文件，tests 目录在默认扫描范围外。Lingui 提取成功，语言目录的 git status 为空。

## 后续与替代关系

按分工由 Claude 做窄屏浏览器验收与提交。320px 下方向按钮单个文字空间估计约 60px；需核对西语、俄语及阿语卖出文案的裁切。未做浏览器或真机验收、真实签名或交易。

## 第二轮手机永续方向文字（2026-12-01）

审核人在 320px 实测日、西、葡、法、俄、阿六种语言的完整卖出方向被裁切。按运营方要求，手机永续两侧使用上下文 `phone order side`，这六种语言复制原目录的 Long / Short，其余八种复制 Buy / Long 和 Sell / Short。桌面继续显示完整译文。审核人已恢复杠杆与保证金入口和手机未连接可用余额的原行为，本轮只调整方向文字。

逐目录对比 HEAD，14 份 PO 各仅增加上述两条有效消息。提取和编译成功。提取统计含历史废弃空译文，ar、es、fr、hi 各 35 条，zh 有 3 条，均已在 HEAD 中，无有效消息缺译。Biome、终端类型检查及本轮 6 个 Vitest 文件的 363 项测试通过。Playwright 发现 14 个语言用例，各覆盖 320、375、390px 和两个方向；夹具服务在沙箱绑定 127.0.0.1:4183 时遇到 EPERM，几何断言未执行。

## 第三轮手机方向文字与连接面板（2026-12-01）

审核人在沙箱外运行第二轮版本，55 项通过、6 项失败，均在 320px。以下五项报告 `clipped Sell Short`。

- `keeps every TP/SL field labelled and independently selectable at 320px`
- `renders all real mobile order forms at 320px`
- `aligns TWAP options and isolates every touch target at 320px`
- `retains advanced TWAP prices while disabling them and validates real Scale controls at 320px`
- `keeps USDH return inputs usable at 320px in a builder market`

第六项 `keeps compact header controls independent at 320px` 报告 `[true,true,true,false]`，第四个采样点在控件右边缘内侧 2px 的垂直中点。本地保留的审核 trace 中，前四个控件通过，最后的定位器（nth=3，call@964）解析为显示 Sell / Short 的 Sell Short 标签。六项均指向同一卖出控件，第六项检查的是右缘命中。断言现在直接报告控件名称。

手机下单列在 320px 下很窄，建设者市场、Scale 等状态更挤，只有 CJK 短文字能稳定放下完整文字。手机仅 zh、zh-TW、ko 显示完整译文，其余十一种语言逐目录复制 Long / Short。保留 14 种语言 × 3 种宽度 × 2 个方向的裁切检查与原有布局阈值。运营方另决定手机连接面板优先显示登录或重新连接，关联桌面钱包列在连接方式末位，见 [ADR 0015](../../adr/0015-link-device-alignment.md)。本轮 Playwright 等待审核人在沙箱外复跑。

本轮工作树本地验证：逐项核对 14 份 PO 与浏览器预期一致；Lingui 提取与编译通过。Biome 按仓库配置检查 12 个文件，终端类型检查通过。指定六个 Vitest 文件共 372 项通过，QR 对话框测试输出 React act 警告。首次类型检查发现浏览器断言的诊断标签可为 null，改为字符串后复跑通过。

## 审核与复核（Claude，2026-12-01）

- **分工**：实现由 Codex（`gpt-6.2-astra`，推理强度 medium，`codex exec -s workspace-write`）分三轮完成。Claude 负责写任务书、逐行审核、撤回越界改动、在沙箱外运行浏览器测试和全量测试，最后提交。任务书和三轮报告都在 Git 忽略的 `.worklog/2026-12-01/codex-impl/` 目录里。
- **第一轮撤回的越界改动**：
  - 未连接时禁用了杠杆和保证金模式入口，并删掉了手机的 `onMarginLeverageClick`。已恢复原有行为。
  - 手机「可用」在未连接时显示 `—`，和桌面的 `0.00` 不一致。已恢复为 `0.00`。
  - 删除了配套新增的测试和文档句子。
- **浏览器实测与修正**：
  - 第一版手机方向按钮在 14 种语言里全部用完整文字。实测 320px 时 ja、es、pt、fr、ru、ar 卖出一侧被裁；375px 时 ar、pt 仍被裁；桌面最窄的 1001px（面板 282px）下 14 种语言都放得下。
  - 第二轮改为按语言决定。随后在沙箱外跑 `mobile-trade-all-orders.playwright.config.ts`，结果是 55 项通过、6 项失败：在 320px 的建设者市场、Scale、TP/SL 等状态下，连英文的「Sell / Short」都被裁掉。
  - 第三轮把手机完整文字收窄到 zh、zh-TW、ko。之后同一套件 **61 项全部通过（7.3 分钟）**，其中包含 14 种语言 × 320/375/390px 的方向文字检查。
- **契约测试同步**：`mobile-order-risk-summary-contract.test.ts` 用源码文本固定了强平价的 `dataReady` 条件和「Margin Req.」的取值写法。这次有意加了「未连接时不预估」，两条正则已同步更新，6 项通过。
- **全量单测**：`pnpm --filter @sairn/terminal test` 结果是 826 个文件中 813 个通过、1 个跳过、12 个失败。当时机器的平均负载在 70 到 180 之间（另有会话在跑测试和浏览器）。逐个核对结果如下：
  - `mobile-order-risk-summary-contract`：真实失败，已按上一条修复；
  - `deposit-modal-warm`：单独重跑 4 项全部通过；
  - 其余 10 个文件：单独重跑时有的通过，有的仍然超时；
  - `mobile-agent-sync-modal`：在同样负载下对照 `origin/main` 的未修改代码，同样 29/29 失败，说明是负载导致的，与本次改动无关。
  - 本机没能在低负载下重跑完整套件，最终结论以 PR 的 CI 为准。
- **其他检查**：`typecheck` 退出码 0；`pnpm lint` 检查了 1889 个文件，无问题；`memory:check` 通过；`git diff --check` 通过。
- **没有做的**：开发服务器在高负载下一直停在启动空白页，所以没有截取最终效果图；没有真机测试，也没有用真实钱包连接和签名。
- **后续可以做**：fr 和 ar 现有的「Long / Short」译文其实是「Achat / Vente」「شراء / بيع」（买 / 卖），手机按钮沿用了这两个译文，是否改成「多 / 空」的说法待定。
