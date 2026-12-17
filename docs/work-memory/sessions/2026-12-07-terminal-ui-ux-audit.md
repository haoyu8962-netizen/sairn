<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-terminal-ui-ux-audit",
  "date": "2026-12-07",
  "title": "终端只读 UI/UX 全量审查（五类高危盲区与常规八大维度）",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "market-recovery", "account-funding", "i18n-runtime", "brand-identity"],
  "summary": "基于 35cb02cbd 对 apps/terminal 与 packages/ui 开展全量只读 UI/UX 审查，覆盖五类曾漏检问题（A 布局位移 102 项、B 浮层遮挡 90 项、C 超长真实数据 125 项、D 隔离表面 51 项、E 触控与窄矮屏 156 项）及常规八大维度，并辅以 65 个契约测试与多套 Chrome Playwright 套件/定点探针取证。完整问题清单、契约异议、未验证矩阵与测试缺口已落盘至 docs/terminal-ui-ux-audit-2026-12-07.md；本次仅写文档，未修改业务代码且未在共享 main 检出提交。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": "docs/terminal-ui-ux-audit-2026-12-07.md" },
    { "path": "docs/README.md" }
  ],
  "supersedes": []
}
-->
# 终端只读 UI/UX 全量审查（五类高危盲区与常规八大维度）

## 背景与范围

同步记录，未取得外部任务标识（`thread: null`），基线提交为 `35cb02cbd8aaca44ff22d46b3b3552255a29dc3d`（`main`）。运营方先要求以只读 UI/UX 审查者身份，在不修改代码、不登录钱包、不触碰 `.env*` 与 `3005` 端口的前提下，对 `apps/terminal` 与 `packages/ui` 执行全量（无抽样）五类高危问题排查（A 临时元素布局位移、B 浮层互相遮挡、C 超长真实数据、D 不继承应用样式的表面、E 触摸目标与窄矮屏）及常规八大维度审查；审查报告完成后，运营方要求将全部发现写入仓库文档。

本次仅新增审查报告 [docs/terminal-ui-ux-audit-2026-12-07.md](../../terminal-ui-ux-audit-2026-12-07.md)、更新 [docs/README.md](../../README.md) 导航并补记本工作记录，未改动任何业务源码、样式、依赖或测试，保留原有未提交的工作记忆文件未动。

## 结论与依据

完整逐项清单、两两浮层组合矩阵、严重度分级、8 项对契约的异议与 13 类测试缺口见 [docs/terminal-ui-ux-audit-2026-12-07.md](../../terminal-ui-ux-audit-2026-12-07.md)。核心已核实的高优先级发现：

- **数据截断与方向反转（Critical）**：手机下单可用余额（`mobile-trade-available-view.tsx:12-26`）因 `inline-flex justify-end truncate` 静默硬裁左侧高位数字且无省略号；阿拉伯语 + `fr-FR` 空格千分位（`lib/format.ts:618-632`）未调用 `isolateSpacedNumber` 导致数字倒序；375/390px 手机单行持仓卡（`mobile-position-card.tsx:54-58`）在长数据下硬裁 PnL 与操作图标；桌面/手机成交与盘口价格截断或跨列重叠；输入框固定 `pr-*`（`position-close-sizing-controls.tsx`、`number-input.tsx`、`withdraw-form.tsx`）令输入金额钻到后缀/`Max:` 底下。
- **高危浮层与布局位移（Critical / Major）**：Chrome 实测手机底栈通知（`z-1200`，含不可关闭 `FundsRecoveryNotification`）在 `390/375/320/667×375/568×320` 双主题均直接压盖底部抽屉（`z-50`）；Chrome 实测 `PortfolioPerformanceChart` 非 Portal `z-1100` 提示位于根层叠上下文且失焦不消，穿透页头/菜单/弹窗；`MobileNavDrawer` 打开时 `320px` 顶栈被双规则挤窄至 `176px` 且未同步 `--offset-top` 致双栈满高互撞 34px；桌面右下通知 `bottom: 24px` 恒定压盖 `FooterBar` 8px；`OfflineBanner` 3 秒自动卸载、`disabledReason`/实时 `markPx`、抽屉异步 PWA 按钮与 `MobileAgentSyncModal` 造成显著位移。
- **隔离表面与层叠击穿（Critical / Major）**：Chrome 实测 `styles.css:4` 未分层 `@import "react-grid-layout/css/styles.css"` 覆盖 `@layer components`，双主题拖拽占位呈亮红 `rgb(255, 0, 0)`、暗色缩放手柄呈 `rgba(0, 0, 0, 0.4)`；TradingView 亮色开关、指标提示条、Firefox `--themed-color-scroll-bg`、激活列表项存在 1:1–1.7:1 不可见/不可读故障；亮色禁用态交易主按钮对比度 1.48:1–1.59:1；Privy Stripe Onramp 硬编码亮色主题、导出私钥 iframe 切主题不跟随。
- **移动端死路、触控与缩放失效（Critical / Major）**：手机现货页在 `default`（manual）账户模式下无切换入口且无提示；Chrome `pointer: coarse` 实测全局 `@layer base` 16px 防缩放规则被 Tailwind `@layer utilities` 覆盖（`Vaults` 搜索框为 `12px`）；Chrome 实测 `PositionPnlShareModal` 在 `568×320` 横屏按钮 `bottom: 322 > 320` 越界不可滚、`320px` 俄语按钮截断（`sw:146 > cw:140`）；`MobileHeader` Settings 热区重叠 Language 4px、`Leaderboard`/`FundingComparison` 分页热区重叠 10px。
- **流程与一致性缺陷（Major）**：反手确认弹窗空翻多仍配红色；手机 6 类订单摘要缺 `Fees`、桌面摘要硬编码 `$`；静默建钱包期间 `Deposit` 点击被门禁吞掉；Referrals `unconfirmed` 未知警告 3 秒消失违背常驻契约；`VaultActionModal` 未知态把 `Close` 放主按钮位；`LazyDialogLoadingFallback`/`UserMenuModalLoadingFallback` 双壳重建；跨 `1000px ↔ 1001px` 重挂载丢失改单与草稿。

## 验证与限制

全部验证均在 2026-12-07 于 macOS 主检出（基线 `35cb02cbd`）只读执行：

- **Vitest 契约测试**：`cd apps/terminal && pnpm exec vitest run src/lib/tests/*contract*.test.ts* src/lib/tests/design-token-ratchet.test.ts` — 64/65 通过，1 超时（`status-motion-surface-contract.test.ts` 并行负载下 5000ms 超时，单跑 17/17 通过，合计 65/65 文件通过）。
- **Playwright 浏览器套件（macOS Chrome，脚本注入输入）**：`brand-surfaces` 2/2、`mobile-history-cards` 7/7、`account-actions` 36/36、`top-nav-connected` 21/21、`mobile-trade-all-orders` 82/82、`orderbook-layout`/`orderbook-hover`/`orderbook-level-pulse`/`mobile-orderbook-cls` 80/80、`user-menu-recovery` 10/10、`portfolio-overview` 4/4 全部通过；共享套件子集 84/86 通过（`drawer-interactions.pw.ts:55` 单跑 4/4 通过；`trade-panel-layout.pw.ts:229` 稳定失败，系辅助函数 `wheelOver` 取未裁切子节点中心点落到面板外）；`notifications.pw.ts` 28/32 通过、4 失败（系本机 `node_modules/sonner` 为 11 月 13 日旧版本，未应用 12 月 4 日 `patches/sonner@2.0.7.patch`）。
- **只读 Chrome 定点探针（3 轮）**：针对 `notifications.html`、`locale-dialogs.html`、`desktop-grid-layout.html`、`vaults-list.html`、`portfolio-overview.html` 在 `1440/1100/1001/390/375/320/667×375/568×320` 与暗/亮主题、`en/zh/ar/ru` 实测并验证上述核心缺陷（未覆盖格子已在报告第 5.1 节明确标为「未测」）。
- **工作记忆与文档检查**：`pnpm memory:check` 通过（`Work-memory records verified.`）、`pnpm memory:test` 通过（12/12）、`git diff --check` 无告警，3 份新增/改动文档内的站内相对 Markdown 链接校验均为 0 失效。
- **限制**：未登录钱包、未执行真实交易或资金操作；未在真实浏览器打开完整应用的 `Earn`/`Staking`/`Referrals`/`Leaderboard`/`FundingComparison`/`API Wallet`/`Vault Detail`/独立历史页与实时 TradingView/Privy/Stripe/Turnstile iframe；未测 Safari/WebKit、Firefox、真机物理触摸拖拽与软键盘；A-099 ~ A-102 与 C-087 ~ C-089、C-110、C-125 在收口前未逐行复核。

## 后续与替代关系

- 本记录不替代任何既有专题规范或历史记录；报告中的 8 项「对契约的异议」需运营方逐项拍板后再改契约与测试。
- 后续按优先级拆独立工作树 PR 推进修复，并按报告第 6 节补齐对应自动化断言（尤其先同步本机 `sonner` 依赖补丁与修复 `trade-panel-layout.pw.ts:229` 的 `wheelOver` 坐标计算）。
- 下次接手直接从 [docs/terminal-ui-ux-audit-2026-12-07.md](../../terminal-ui-ux-audit-2026-12-07.md) 开始即可。

### 2026-12-17 补记

- 本记录和报告写成后一直留在共享 `main` 检出里没有提交，2026-12-17 随文档 PR 入库，原文未改。
- 修复后来分批进行，第 1–7、12–15、19 批由 PR #88（`bd77ec515`，2026-12-12）合入 `main`：[1 数字双向显示](2026-12-07-ui-audit-b1-number-bidi.md)、[2 下单区稳定](2026-12-07-ui-audit-b2-order-form-stability.md)、[3 样式层与令牌](2026-12-07-ui-audit-b3-style-layers.md)、[4 持仓卡与反手](2026-12-07-ui-audit-b4-position-card-reverse.md)、[5 资金输入框](2026-12-07-ui-audit-b5-funds-inputs.md)、[6 低风险布局](2026-12-08-ui-audit-b6-low-risk-layout.md)、[7 订单摘要](2026-12-08-ui-audit-b7-order-summary.md)、[12 窄订单簿](2026-12-08-ui-audit-b12-orderbook-narrow.md)、[13 行情栏与选币](2026-12-08-ui-audit-b13-market-bar-token-selector.md)、[14 连接弹窗位移](2026-12-08-ui-audit-b14-connection-dialog-shift.md)、[15 账户面板表格](2026-12-08-ui-audit-b15-account-panel-tables.md)、[19 静态兜底页主题](2026-12-08-ui-audit-b19-static-fallback-theme.md)；合并过程见[集成记录](2026-12-08-ui-audit-integration.md)。各批记录里写明停下待决的条目仍然待决。
- 第 8–11、16–18 批在 `main@35009f493` 没有任务记录、提交或批次定义。报告第 4 节的 8 项契约异议没有查到逐项决定。
- 「后续」中的 `trade-panel-layout.pw.ts` 滚轮落点已由第 6 批修复。
