# 终端 UI/UX 全面审查报告（2026-12-07）

状态：只读审查已记录；缺陷修复、契约异议与测试补齐待实施与决策。本轮审查未修改任何业务代码、样式、依赖或测试。

> **状态补记（2026-12-17）**：上一行和正文都是 2026-12-07 的原文，行号与结论只对应基线 `35cb02cbd`。此后修复按批次实施，第 1–7、12–15、19 批由 PR #88（`bd77ec515`，2026-12-12）合入 `main`。修了什么、哪些条目停下待决，以各批记录为准：[1 数字双向显示](work-memory/sessions/2026-12-07-ui-audit-b1-number-bidi.md)、[2 下单区稳定](work-memory/sessions/2026-12-07-ui-audit-b2-order-form-stability.md)、[3 样式层与令牌](work-memory/sessions/2026-12-07-ui-audit-b3-style-layers.md)、[4 持仓卡与反手](work-memory/sessions/2026-12-07-ui-audit-b4-position-card-reverse.md)、[5 资金输入框](work-memory/sessions/2026-12-07-ui-audit-b5-funds-inputs.md)、[6 低风险布局](work-memory/sessions/2026-12-08-ui-audit-b6-low-risk-layout.md)、[7 订单摘要](work-memory/sessions/2026-12-08-ui-audit-b7-order-summary.md)、[12 窄订单簿](work-memory/sessions/2026-12-08-ui-audit-b12-orderbook-narrow.md)、[13 行情栏与选币](work-memory/sessions/2026-12-08-ui-audit-b13-market-bar-token-selector.md)、[14 连接弹窗位移](work-memory/sessions/2026-12-08-ui-audit-b14-connection-dialog-shift.md)、[15 账户面板表格](work-memory/sessions/2026-12-08-ui-audit-b15-account-panel-tables.md)、[19 静态兜底页主题](work-memory/sessions/2026-12-08-ui-audit-b19-static-fallback-theme.md)；合并过程见[集成记录](work-memory/sessions/2026-12-08-ui-audit-integration.md)。第 8–11、16–18 批在 `main@35009f493` 没有任务记录、提交或批次定义（集成记录的「批 1–6、8–15、19 一次通过」与它自己的合并表不符，不能当作第 8–11 批的记录），所以这里不能说明它们对应哪些条目或是否做过。第 4 节的 8 项契约异议没有查到逐项决定。使用任何一条之前，先在当前代码上复核。

日期：2026-12-07。源码基线：`35cb02cbd8aaca44ff22d46b3b3552255a29dc3d`（`main`）。范围：`apps/terminal`、`packages/ui`、静态主题/兜底页及已锁定依赖（`charting_library`、`@privy-io/react-auth`、`sonner`、`react-grid-layout`）的实际渲染样式；只看未连接状态与仓库自带浏览器夹具能渲染的状态，不涉及登录、签名、下单或真实资金操作。

> **去重口径**：本报告在开工前先提取了所有契约测试（`design-token-ratchet`、`dialog-notice-radius-contract`、`dialog-dismiss-control-contract`、`positions-table-visual-contract`、`modal-surface-contract`、`tradingview-theme-accent-contract`、`mobile-data-presentation-registry` 等）、浏览器套件（`account-tables.pw.ts` 的 `*_PENDING` 等）与近期 `docs/work-memory/sessions/` 中的已知待处理/例外清单。清单中已有且无更严重新证据的项不重复列为主缺陷，仅在各类总数统计中交代归属。
>
> **证据口径**：每条结论均标注依据类型——`读源码`、`跑了测试/脚本`、`浏览器实测` 或 `推断，未验证`。所有浏览器实测均在 macOS 本地 Chrome 通过 Playwright 脚本注入完成，**脚本派发指针事件不能证明真机物理触摸与手势拖拽行为**。

---

## 1. 总体结论

Sairn 终端在核心交易安全边界（精确 owner 签名、单壳 Deposit 懒加载、订单簿 CLS 控制、被动数据防抖、14 语言 `.po` 完整度）上已建有较密的契约测试网（本次运行 65 个 Vitest 契约文件全通过；多套 Playwright 夹具套件合计 250+ 用例通过），但仍存在**若干可直接导致金额/方向误判、关键流程受阻或控件被彻底遮挡的 Critical / Major 级真实缺陷**。最核心的问题集中在五处系统性盲区：

1. **数据截断与方向反转**：手机端下单区可用余额因 `inline-flex justify-end truncate` 静默硬裁切左侧高位数字且无省略号；阿拉伯语搭配 `fr-FR` 空格千分位格式缺少双向隔离导致数字倒序（`10 000` 显示为 `000 10`）；375/390px 手机单行持仓卡在长数据下硬裁切 PnL 与操作图标；反手确认弹窗空翻多仍配红色按钮。
2. **高危浮层与布局位移**：手机底栈通知（`z-1200`，含不可关闭恢复通知）对所有底部抽屉（`z-50`）零避让且已在 Chrome 实测压盖抽屉操作区；`PortfolioPerformanceChart` 非 Portal `z-1100` 提示在根层叠上下文中穿透页头/菜单/弹窗且失焦不消；桌面与手机下单 CTA 及底部抽屉在实时行情/异步状态到达时频繁跳位。
3. **隔离表面与 CSS 层叠击穿**：`react-grid-layout/css/styles.css` 未分层导入压过 `@layer components`（Chrome 实测双主题拖拽占位呈亮红 `rgb(255, 0, 0)`、暗色缩放手柄呈 `rgba(0, 0, 0, 0.4)`）；TradingView 亮色主题开关/指标提示/滚动条/激活项出现多处 1:1–1.7:1 不可见或不可读对比度；亮色禁用态交易主按钮对比度仅 1.48:1–1.59:1。
4. **移动端入口死路与触控/缩放失效**：手机现货页在 `default`（manual）账户模式下无切换入口且无提示；全局 `@media (pointer: coarse)` 16px 防缩放规则写在 `@layer base` 中被 Tailwind v4 `@layer utilities` 覆盖（Chrome 实测 `Vaults` 搜索框为 `12px`）；PNL 分享弹窗在 `568×320` 横屏下按钮越出视口且不可滚动、`320px` 俄语按钮文字截断。
5. **既有测试环境与辅助缺陷**：`trade-panel-layout.pw.ts:229` 因 `wheelOver` 取未裁切盒子中心落到盘口导致稳定失败；本机 `apps/terminal/node_modules/sonner` 停留在 11 月 13 日（未应用 12 月 4 日 `patches/sonner@2.0.7.patch`）致 `notifications.pw.ts` 4/32 失败（属本地依赖未同步，非源码缺陷）。

### 本次实际执行的只读验证基线

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `cd apps/terminal && pnpm exec vitest run src/lib/tests/*contract*.test.ts* src/lib/tests/design-token-ratchet.test.ts` | 64/65 通过，1 超时；单跑 `status-motion-surface-contract.test.ts` 17/17 通过 | 合计 65/65 契约测试文件通过 |
| `pnpm --dir apps/terminal test:browser:brand-surfaces` | 2/2 通过（20.3s） | macOS Chrome |
| `pnpm --dir apps/terminal test:browser:mobile-history-cards` | 7/7 通过（49.3s） | macOS Chrome |
| `pnpm --dir apps/terminal exec playwright test --config tests/browser/account-actions.playwright.config.ts` | 36/36 通过（2.2m） | macOS Chrome |
| `pnpm --dir apps/terminal test:browser:top-nav-connected` | 21/21 通过（2.6m） | macOS Chrome |
| `pnpm --dir apps/terminal exec playwright test --config tests/browser/mobile-trade-all-orders.playwright.config.ts` | 82/82 通过（5.1m） | macOS Chrome |
| `pnpm --dir apps/terminal exec playwright test --config tests/browser/playwright.config.ts tests/browser/orderbook-layout.pw.ts tests/browser/orderbook-hover.pw.ts tests/browser/orderbook-level-pulse.pw.ts tests/browser/mobile-orderbook-cls.pw.ts` | 80/80 通过（5.9m） | macOS Chrome（`Mobile orderbook CLS: control=0.001975, init/size/rank=0.000000`） |
| `pnpm --dir apps/terminal exec playwright test --config tests/browser/user-menu-recovery.playwright.config.ts` | 10/10 通过（26.0s） | macOS Chrome |
| `pnpm --dir apps/terminal exec playwright test --config tests/browser/portfolio-overview.playwright.config.ts` | 4/4 通过（4.6m） | macOS Chrome（1440/1100/390/320 全 14 语） |
| `pnpm --dir apps/terminal exec playwright test --config tests/browser/playwright.config.ts tests/browser/layout-integrity.pw.ts tests/browser/vaults-list.pw.ts tests/browser/referral-code-card.pw.ts tests/browser/drawer-interactions.pw.ts tests/browser/mobile-trade-height.pw.ts tests/browser/desktop-grid-layout.pw.ts tests/browser/trade-panel-layout.pw.ts` | 84/86 通过，2 失败；单跑 `drawer-interactions.pw.ts:55` 4/4 通过，`trade-panel-layout.pw.ts:229` 稳定失败 | `trade-panel-layout.pw.ts:229` 系测试辅助 `wheelOver` 取未裁切中心坐标落出面板外 |
| `pnpm --dir apps/terminal exec playwright test --config tests/browser/notifications.playwright.config.ts` | 28/32 通过，4 失败（L377/420/436/476） | 本机 `node_modules/sonner` 为 11 月 13 日旧安装，缺少 12 月 4 日补丁 `hotkeyFocus` 等改动 |
| 3 轮只读内联 Chrome 探针（针对 `notifications.html`、`locale-dialogs.html`、`desktop-grid-layout.html`、`vaults-list.html`、`portfolio-overview.html`，临时端口 4189/4195/4196/4197，结束即清理） | 全部成功返回计算样式与几何测量 | 实证 B/C/D/E 类多项核心缺陷（详见下文各表） |

---

## 2. 第一部分：五类已漏掉问题的全量排查

### A 类：临时元素导致布局位移（Layout Shift）

> **容器几何放大效应**：桌面端 `ModalPopup` 垂直居中，高度变化 `Δh` 令上方控件上移 `Δh/2`、下方按钮下移 `Δh/2`；移动端 `Drawer` 锚定屏幕底部（`fixed bottom-0`），任何 `Δh` 都会将插入点**上方全部输入框与选项向上跳移完整 `Δh`**。

| 位置（文件:行） | 状态与视口 | 现象 | 依据类型 | 严重度 | 建议 |
| --- | --- | --- | --- | --- | --- |
| `apps/terminal/src/components/trade/geo/geo-restriction-banner.tsx:8-36`（挂载于 `desktop-terminal-surface.tsx:34`、`mobile-terminal.tsx:39`） | 异步 `useGeoRestriction()` 返回受限；全视口 | 文档流内 `shrink-0` 挂载，桌面将整个工作区下推 50–100px+，手机在 `data-mobile-header-region` 内将工作区下推 150–220px，正在点击的市场选择器/下单栏移位 | 读源码 | Major | 采用首屏稳定槽位或非占位浮层，或由边缘响应在首帧同步决定高度 |
| `apps/terminal/src/components/trade/mobile/offline-banner.tsx:11-94` | 断网及恢复联网 3000ms 后自动卸载；手机 `<=1000px` | 断网下推整个手机工作区 ~44px；恢复联网显示 `"Back online"` 后 **3 秒无交互自动消失致整页瞬间上跳 ~44px**，极易在点击下单/平仓/导航时误触 | 读源码 | Major | 改为脱离文档流的浮层通知（归口至顶部通知栈），不再在文档流内占位 |
| `apps/terminal/src/components/trade/tradebox/trade-panel.tsx:652,1009-1012,1035-1037` | 授权报错 5s 自动消失、校验报错（含异步 OI 提示）、异步 `disabledReason`；桌面 `>=1001px` | `disabledReason` 位于底部吸底区 `TradeCtaView` **下方**，显隐时把主下单按钮直接向上顶起或向下坠落 20–40px；`approvalError` 到时自动消失同样位移 CTA | 读源码 | Major | 为错误/不可用说明预留定高槽位或外置非占位通知，锁定主 CTA 垂直坐标 |
| `apps/terminal/src/components/trade/mobile/mobile-trade-view.tsx:988-994,1254-1283` | 校验报错（最多 3 行异步 OI 提示）、异步 `disabledReason`、独立页异步 `change24h`；手机 `<=1000px` | CTA 上方错误条与下方 `disabledReason` 显隐会直接上推 CTA 或下推 `MobilePositionsView` 24–60px 并跳动滚动位置；独立页异步 `change24h` 下推整个表单 ~18px | 读源码 | Major | 独立页 `change24h` 使用 `invisible` 占位；报错与不可用原因改用稳定预留槽位 |
| `apps/terminal/src/components/trade/tradebox/tp-sl-section.tsx:376-405,476-480`、`trade-form-twap.tsx:207-211,277-298`、`twap-order-summary.tsx:62-75` | 市价/TWAP 填写中**实时 `markPx` 扫过触发价**；全视口 | 无需用户操作，实时行情跳动即自动挂载/卸载 TP/SL `displayError` 与 TWAP `triggerHint`，上下抖动下方输入框与 CTA；窄列 `estimatedPnl` 折行跳动 ~16px；TWAP 条件摘要行在桌面吸底区反推上方 CTA 20–40px | 读源码 | Major | 为行情派生提示预留单行 `min-h` 占位，摘要固定渲染带 `—` 占位行 |
| `apps/terminal/src/components/trade/tradebox/trade-form-fields.tsx:257-270,404-416` | 键盘改量/切方向/行情跳动触发 `sizeError`、异步挂载 `Swap`；桌面 | `sizeError` 仅在滑杆拖动期间锁高，非拖动时直接增删 ≥24px 推移滑杆与复选框；`Swap` 按钮 `min-h-6` 撑高余额行 ~7.5px | 读源码 | Minor | 余额行固定 `min-h-6`；`sizeError` 扩展高度预留至非拖动重算态 |
| `apps/terminal/src/components/trade/components/wallet-modal.tsx:271-303`、`mobile-agent-qr-scanner.tsx:213-221` | `beforeinstallprompt` 异步触发、扫码失败；手机底部抽屉 | 底部抽屉底端异步插入 64px（`h-13`+间距）PWA 安装钮，将上方 `Log in with Email`/`WalletConnect`/`Link Desktop Wallet` **整体上推 64px**；扫码失败提示（~60–80px）剧烈跳动相机预览区 | 读源码 | Major | 抽屉打开期间锁定 `canOfferPwa` 快照，下次打开生效；扫码反馈改为叠加或固定高度槽位 |
| `apps/terminal/src/components/trade/components/mobile-agent-sync-modal.tsx:294-320,530` | 异步 `info.extraAgents()` 返回、异步 `import("qrcode")`；桌面/手机 | `NamedSlotsFullNotice`（~150–220px）插在 `Approve mobile trading key` 正上方剧烈位移主按钮；`<canvas className="h-auto w-80">` 在加载前呈默认 300×150（~160px），加载后突跳至 320×320（+160px） | 读源码 | Major | `<canvas>` 加 `aspect-square w-80` 固定几何；命名槽位提示置于按钮下方或固定预留区 |
| `apps/terminal/src/components/trade/positions/position-tpsl-modal.tsx:1436-1650`、`position-market-close-modal.tsx:293-316`、`position-limit-close-modal.tsx:412-422`、`position-reverse-confirmation-modal.tsx:104-113`、`position-isolated-margin-modal.tsx:481-568`、`mobile/mobile-order-modification-modal.tsx:201-205` | 弹窗打开期间**实时仓位变动**、异步滑点警告到达或失焦报错；全视口 | `showSlippageWarning`（3–4 行）、`guardMessage`、`showPositionSizeChanged`、`visibleError`、`supportsTargetLeverage` 分段控件直接插在确认按钮正上方；在手机底部抽屉内将上方整个输入区向上推挤完整 `Δh` | 读源码 | Major | 将实时变动/滑点警告放入底部固定槽位或独立可滚提示区，避免推移确认按钮与手指目标 |
| `apps/terminal/src/components/trade/components/spot-swap-modal.tsx:560-615` | **实时 `l2Book` 流动性波动**触发 `partialFill`/`quoteUnavailable`；全视口 | 6 处条件警告框位于 `Swap` 按钮正上方，盘口深度抖动直接令 `Swap` 按钮上下跳移 | 读源码 | Major | 合并为单一固定最小高度状态槽位或置入 `Swap` 按钮下方 |
| `apps/terminal/src/components/trade/tradebox/leverage-editor.tsx:144-148`、`leverage-position-limit-row.tsx:21`、`margin-mode-modal.tsx:496-559`、`account-mode-modal.tsx:205-251`、`establish-connection-modal.tsx:187-240`、`legal-acceptance-modal.tsx:255-281` | 松手跨 10x、异步就绪/失败；全视口 | 手机底部抽屉松手跨 10x 弹出 ~56px 高杠杆警告上推滑杆；`EstablishConnectionModal` 失败时在主按钮上方插入报错+`h-10` 重置钮易误点重置；`MarginModeModal` 未就绪前高 0px→满高；`AccountModeForm` 异步提示推移 `Confirm` | 读源码 | Major | 高杠杆提示固定预留槽位；`Reset trading connection` 移至主按钮下方；未就绪态设匹配高度 |
| `apps/terminal/src/components/trade/tradebox/deposit/deposit-form.tsx:338-452`、`withdraw-form.tsx:141-305`、`deposit-method-chooser.tsx:69-77`、`bridge/asset-selection-screen.tsx:106-131`、`bridge/confirmation-screen.tsx:267-306`、`bridge/executing-screen.tsx:92-135`、`deposit-modal.tsx:1605-1625`、`positions/send-modal.tsx:768-798`、`positions/transfer-modal.tsx:334-412`、`funds-action/funds-action-recovery-host.tsx:110-245` | 异步报价/倒计时过期/激活费/路由/恢复历史匹配到达；全视口 | Bridge 报价过期瞬间在 `Confirm` 正上方插入提示框；手机 `DepositMethodChooser` 异步 `notice` 上推所有方式卡片；`DepositForm` 报错折叠地址详情造成大幅高度回缩；`TransferModal` 就绪前表单未展开 | 读源码 | Major | 保持底栏确认区固定，异步通知块置入中部滚动区或定高状态栏 |
| `packages/ui/src/{text-input,number-input,textarea,select,combobox,search-input,autocomplete,checkboxes}.tsx`（下游：`earn-action-modal.tsx:435-532`、`vault-action-modal.tsx:114-176`、`staking-action-modal.tsx:120-122`、`api-wallet-action-modal.tsx:170-174`、`api-wallet-credential-box.tsx:63-77`） | 失焦/提交触发 `error` prop、展开私钥；全视口 | `@sairn/ui` 8 个基础表单原语均未预留错误行高度，`{error && ...}` 挂载即撑开 32–36px（`size={24}` 图标+`py-1`），系统性推移所有弹窗确认按钮 | 读源码 | Minor | 在基础表单原语中支持 `reserveErrorSpace` 并在 Modal/Drawer 表单默认启用 |
| `apps/terminal/src/components/ui/lazy-dialog-boundary.tsx:14-44`、`apps/terminal/src/components/trade/header/user-menu-modal-boundary.tsx:19-47` | 懒加载弹窗 chunk 到达瞬间；全视口 | Suspense fallback 自建独立 `<AdaptiveModal size="sm">`（`min-h-24`），chunk 到达后卸载占位弹窗并重建不同尺寸真实弹窗，遮罩与尺寸二次跳变（违背单壳契约） | 读源码 | Major | 参照 `DepositModalHost` 将外壳提升至宿主，Suspense 仅包裹弹窗正文 |
| `apps/terminal/src/components/trade/header/top-nav.tsx:151,166-227`、`user-menu.tsx:126-155,230-235`、`favorites-strip.tsx`、`mobile/mobile-nav-drawer.tsx:290-318`、`chart/token-selector-content.tsx:369-407,473`、`components/global-settings-modal.tsx:241-254`、`components/market-asset-info.tsx:374-452`、`market-overview-view.tsx` | 异步按钮/菜单项/收藏条/子分类到达；桌面/手机 | `UserMenu` 展开期间 30s 到期在菜单顶部插入 `Reload page` 下推下方菜单项 ~38px；`FavoritesStrip` 水合后挂载 `h-8` 推移整页 32px；`TokenSelector` 子分类行推移 38–44px 且桌面列表用 `max-h-[432px]` 非定高；`TopNav` 右侧懒加载 `UserMenu`/条件按钮引起工具栏水平跳动 | 读源码 | Minor | `Reload page` 固定在菜单底部；`TokenSelector` 桌面列表用固定 `h-[432px]`；顶栏懒加载区固定占位宽 |
| `apps/terminal/src/components/trade/tradebox/account-panel.tsx:194-277`、`mobile/mobile-account-view.tsx:181-303` | 会话/地区/账户模式异步解析；桌面与手机 | `Perps ⇄ Spot`、`Bridge`、`depositNotice` 动态增删；手机端在 `mt-auto` 吸底容器内将 **`Deposit`/`Withdraw` 主按钮上下推移 52–104px** | 读源码 | Major | 解析完成前保留稳定按钮组高度或将条件二级入口置于固定次级区 |
| `apps/terminal/src/components/trade/positions/{positions-panel,orders-tab,balances-tab,twap-tab,twap-history-table,twap-fill-history-table,orders-history-tab,history-tab,funding-tab}.tsx`、`mobile/{mobile-positions-view,mobile-orders-tab,mobile-history-tab,mobile-funding-tab,mobile-orders-history-tab,mobile-balances-tab,mobile-twap-tab,mobile-account-transfers-tab}.tsx` | 账户页签加载→就绪、报错键入消失、勾选批量撤单；桌面/手机 | 手机 4 个页签（Orders/History/Funding/OrdersHistory）加载态漏渲染 36–40px 筛选条，就绪瞬间卡片下跳；桌面 `OrdersTab` 报错在键入首字时卸载令编辑行上跳 ~24px、勾选批量栏左推筛选器 ~150px；`Transfers` 导出钮加载后从底跳顶；连接后 4 个 `min-w-[3ch]` 计数槽令页签右移 ~104px；`TwapTab` 降级重试条下推表格与 `Terminate` 钮 32px | 读源码 | Major | 参照 `MobilePositionsTab` 在全部手机页签加载态保留 `h-9` 筛选栏；表格操作报错改用浮层/定高条；导出按钮固定置顶 |
| `apps/terminal/src/components/earn/earn-view.tsx:92-191,612-668`、`staking/staking-view.tsx:162-169,221,275-308,423-489`、`vaults/vault-detail-view.tsx:141-226`、`vaults/vaults-list.tsx:110-114`、`portfolio/portfolio-page.tsx:241-279`、`portfolio/portfolio-overview.tsx:165-178`、`funding-comparison/funding-comparison-view.tsx:343-370`、`leaderboard/leaderboard-view.tsx:157-176`、`referrals/referral-dashboard.tsx:172-273`、`referrals/referral-activity.tsx:68-83` | 各 Dashboard 异步数据/降级到达；全视口 | 异步卡片/横幅在中上部插队导致大幅位移：`Earn` 300–600px、`Staking` 顶部 Alert 72–88px + 账户卡 200px+、`VaultDetail` 锁定期卡 ~110px、`Portfolio` 不可用组 32–80px + `h-24` 跳变、`FundingComparison` 手机骨架缺 `Sort by` 栏（~56px）、`Leaderboard` 横幅 64–80px、`Referrals` 陈旧 `Retry` 条 40px 与异步 `sticky` 领奖栏 | 读源码 | Major | 骨架阶段保留工具栏与最小高度，降级横幅改非插队位置或浮层提示 |
| `apps/terminal/src/components/api-wallet/{api-wallet-page,api-wallet-view,api-wallet-form,api-wallet-list}.tsx`、`referrals/{referral-claim-history,referral-legacy-history,referral-empty-state}.tsx`、`routes/{fundingHistory.$address,historicalOrders.$address,tradeHistory.$address,join.$code,join.$,docs,support,$}.tsx`（A-099 ~ A-102） | 静态路由与部分子页 | **未能判断**：在并行扫描阶段按收口节点停止，未逐行完成布局位移核查 | 推断，未验证 | — | 后续补查这些路由的异步插块与 `<Suspense>` 占位高度 |

- **A 类候选统计**：候选清单总数 **102 项**｜`有问题` **72 项**｜`没问题` **26 项**（`TestnetBanner`、所有固定 Toast 宿主、`FooterBar`、`MobileBottomNav` 绝对角标、`Hip3DeployerDisclaimer`、`mobile-agent-sync` iOS 说明、`MobileHeader` 自身、TWAP 用户主动 `advancedEnabled`、手机分栏 `MobileTradeOrderSplitView`、`OrderInlineEdit` 绝对定位错误、`CancelAllOrdersModal`、`PositionCloseAllModal`、`PositionPnlShareModal`、`DepositModalHost` 单壳、`MaxSlippageModal`、`OrderConfirmationModal`、`CommandMenu` 定高列表、`ReferralActionModal`、`MobilePositionsTab` 筛选条、`TradingViewChart` 绝对遮罩、桌面/手机盘口、`PortfolioPerformanceChart`、`VaultPerformanceChart`、`ReferralCodeCard`/`RewardsCard`/`ReferredTraders`）｜`未能判断` **4 项**（A-099 ~ A-102）。

---

### B 类：浮层互相遮挡（Overlay Occlusion & Stacking Collisions）

#### 浮层层级阶梯与关键 Stacking Context
- **全局令牌**（`packages/ui/src/globals.css:96-101`）：`--z-sticky: 40` < `--z-overlay: 50` < `--z-dropdown: 1000` < `--z-tooltip: 1100` < `--z-toast: 1200` < `--z-blocking-overlay: 1300`。
- **全仓实测阶梯**：局部层（`z-0..20`，含 `.react-resizable-handle: 20`） < 根层 `z-40`（`TopNav`、`FooterBar`、`MobileHeader`、默认 `Modal` 幕布） < 根层 `z-50`（`TestnetBanner`、默认 `Modal` 弹窗、`Drawer` 幕布与弹窗、`Popover`、`GlobalModalLoadingFallback`、`MobileBottomNav` [受限于 `.mobile-terminal` 独立层叠上下文]） < 手机全屏 `TokenSelectorPopup` (`z-[90]`，幕布 `z-10 bg-transparent`) < `Dropdown`/`Select`/`Combobox`/`Autocomplete` (`1000`) < Portal `Tooltip` & **非 Portal `PortfolioPerformanceChart` 提示** (`1100`) < `Toaster` (`1200`) < 7 个 `layer="blocking"` 弹窗 (`1300`) < Privy `#privy-dialog` (`999999`) < Privy `FiatOnrampScreen` Combobox (`2147483647`)。

#### 两两组合矩阵（全量 36 组 P01–P36）

| 组合编号 | 浮层 A × 浮层 B | 能否共存 | 层级与层叠上下文 | 是否遮挡关键控件 / 现象 | 结论 |
| --- | --- | --- | --- | --- | --- |
| P01 | 桌面右下通知 × 桌面默认居中弹窗 | 能 | A `1200` > B 弹窗 `50` / 幕布 `40` | **是**：`1001–1200px` 矮视口下重叠 27–91px，直接压盖右对齐 `ModalFooter` 主提交/确认按钮 | 有问题 |
| P02 | 桌面右下通知 × `FooterBar` | 能 | A `1200` > B `40` | **是**：通知 `bottom: 24px` < `FooterBar` 高 `32px`，固定重叠 8px 压盖右侧链接与时钟 | 有问题 |
| P03 | 桌面右下通知 × 右下交易 CTA / `AccountPanel` | 能 | A `1200` > B `auto` | **是**：720–900px 笔记本屏高下压盖下单提交 CTA 或 `Deposit`/`Withdraw`/`Transfer` | 有问题 |
| P04 | 手机顶栈通知 × 13 类手机底部抽屉 | 能 | A `1200` > B `50` | 避开左右角按钮，但高抽屉（`top: 16px`）下压盖拖拽把手、居中标题与顶部表单 | 有问题 |
| P05 | 手机底栈通知（含不可关 `FundsRecoveryNotification`）× 13 类手机底部抽屉 | 能 | A `1200` > B `50` | **是**：`sonner.css` 对底栈零避让，`bottom: 68px+sab` 直接盖死确认/取消/提交按钮（Chrome 5 视口实测 `botToastCoversDrawer: true`） | 有问题 |
| P06–P07 | 手机顶栈/底栈通知 × 6 个手机居中 `<Modal>`（`GlobalSettings`/`SpotSwap`/`Send`/`Transfer`/`PnlShare`/`CommandMenu`） | 能 | A `1200` > B `50` | **是**：不含 `data-slot="drawer-popup"`，顶栈不缩宽直接盖右上关闭 `X` 按钮；底栈直接盖底部操作栏 | 有问题 |
| P08–P10 | 手机顶栈 × `MobileNavDrawer` × 手机底栈（含横屏 `<600px`） | 能 | 通知 `1200` > 抽屉 `50` | **是**：`sonner.css:114` 下移顶栈 `3rem` 未同步 `--offset-top` 致双栈满高在中部固定互撞 **34px**，且 `320px` 下被双规则挤至 `176px` 宽（Chrome 实测）；单底栈缺 `max-height`；底栈压盖抽屉底部 `Deposit` 钮；`100dvh<=132px` 时 `OrderToast` 滚区坍塌至 `0px` | 有问题 |
| P11 | 手机顶/底栈通知 × 手机 `TokenSelectorPopup` | 能 | A `1200` > B `90` | **是**：顶栈压盖顶栏搜索框（`y=14..54px`），底栈盖列表项 | 有问题 |
| P13 | 手机底栈通知 × `ReferralDashboard` 粘性底栏 | 能 | A `1200` > B `20` | **是**：底栏高 ≥76px+sab，与 `bottom: 68px+sab` 底栈重叠 ≥8px 压盖 `Claim rewards` | 有问题 |
| P14 | 通知栈 × 7 个 `layer="blocking"` 阻塞弹窗 | 能 | B `1300` > A `1200` | **是**：吞掉 `ApiWalletActionModal` 复制凭证提示与 `LegalAcceptanceModal` 断连报错提示 | 有问题 |
| P15 | 软键盘弹出（`interactive-widget=resizes-content`）下底部抽屉 × 底栈通知 × `MobileBottomNav` | 能 | 通知 `1200` > 抽屉 `50` > 底栏 | **是**：Android 视口压至 300–450px 时 `bottom: 68px` 底栈悬在屏幕中央盖死聚焦输入框与提交钮；iOS 忽略 `resizes-content` 易落入键盘下 | 有问题 |
| P16 | 默认居中弹窗幕布 × `TestnetBanner` | 能 | B `50` > A 幕布 `40` | 明黄测试网横幅穿透 `z-40` 幕布保持高亮不变暗 | 有问题 |
| P18, P20, P23–P24 | `CommandMenu` (`Cmd+K`) × 并发 `z-50` 弹窗 / `Popover`（`TokenSelector` 960px / `DesktopUtilitiesMenu` / `PositionMarketFilter`） | 能 | 并发浮层 `50` > `CommandMenu` 幕布 `40` | `global-modals.tsx:261` 未检局部弹窗与 `PositionDialogHost` 导致双弹窗叠压，且未关闭的 `z-50` Popover 浮在幕布上不变暗 | 有问题 |
| P21 | 桌面 `TokenSelector` Popover × `Tooltip` / 通知栈 | 能 | `1100`/`1200` > `50` | 通知与页面 Tooltip 浮盖在 960px 市场列表之上 | 有问题 |
| P25 | `FundsModalShell` 返回/关闭按钮 × 粘性标题带 | 能 | 按钮 `10` > 标题带 `1` | `WithdrawForm` 缺 `pe-*`、`DepositForm` 标题与副标题缺 `px-*`，静止或吸顶时按钮压盖文字 | 有问题 |
| P27 | 桌面面板内容/粘性列 × `.react-resizable-handle` | 能 | 手柄 `20` > 内容 `1..10` | `20×20px` 缩放手柄压盖面板边缘滚动条与贴边控件 | 有问题 |
| P29 | `PortfolioPerformanceChart` 非 Portal 提示 × `TopNav`/`TestnetBanner`/`MobileHeader`/`Modal`/`Drawer`/`Select`/`Dropdown` | 能 | A **根层 `1100`** > B `40`/`50`/`1000` | **是（高危）**：无父级 stacking context 且无 `onBlur`（Chrome 实测 `stackingAncestors: []`, `persistsAfterBlur: 1`），穿透压盖页头、横幅、下拉菜单与弹窗 | 有问题 |
| P32 | Privy 主弹窗 × 应用通知栈 | 能 | Privy `999999` >> 通知 `1200` | **是**：Privy 打开期间吞掉后台自动存款、成交与错误通知 | 有问题 |
| P35 | 手机 `TokenSelectorPopup` × `MobileHeader` / `MobileBottomNav` | 能 | 弹窗 `90`；幕布 `10 bg-transparent` | 横屏刘海安全区（`--sal`/`--sar`）未被弹窗覆盖，透明幕布露出底层页头与底栏边带 | 有问题 |
| P12, P17, P19, P22, P26, P28, P30–P31, P33–P34（10 组） | 正常组合：手机通知×页头/底栏、默认弹窗×`TopNav`/`FooterBar`、弹窗内嵌 Portal 下拉/Tooltip、`TokenSelector`×`Dropdown`、持仓表粘性列×Portal、委托行内编辑×Portal、盘口/行情气泡、Privy×应用弹窗互斥、TradingView iframe×应用浮层 | 能 | 顺序自洽 | 无意外遮挡或穿透 | 没问题 |
| P36 | Stripe Embedded Crypto Onramp 远端 iframe 内部弹层 | 能 | 运行于 Privy `999999` 内 | 远端脚本与 3DS 弹窗不在仓库内 | 未能判断 |

#### B 类问题汇总表

| 位置（文件:行） | 状态与视口 | 现象 | 依据类型 | 严重度 | 建议 |
| --- | --- | --- | --- | --- | --- |
| `apps/terminal/src/components/ui/sonner.tsx:21-22,47-52,69`、`sonner.css:45-117`、`funds-action/funds-recovery-notification.tsx:25-29` | 手机打开底部抽屉/`MobileNavDrawer` 且存在底栈通知；`390`/`375`/`320`/`667×375`/`568×320` 暗/亮 | 手机底栈 `z-1200` 压盖所有 `z-50` 抽屉确认区（实测 5 视口双主题 `botToastCoversDrawer: true`）；不可关闭恢复条常驻；`MobileNavDrawer` 打开时 `320px` 顶栈被双规则挤至 `176px` 宽且未同步 `--offset-top` 致双栈满高互撞 34px；单底栈缺 `max-height` | 读源码 + 浏览器实测（Chrome、5 移动视口暗/亮、脚本点击） | Critical | 抽屉/弹窗打开时对底栈施加避让或暂隐（恢复条收拢为顶栏芯片）；同步 `--offset-top` 并给单底栈加 `max-height` |
| `apps/terminal/src/components/portfolio/portfolio-performance-chart.tsx:279,300,318,446-459` | `/portfolio` 键盘方向键或触控选中点后滚动/开菜单弹窗；`1440`/`390` | 非 Portal `absolute z-[var(--z-tooltip)]` (`1100`) 位于根层叠上下文（实测 `zIndex: "1100"`, `stackingAncestors: []`）且失焦不消失（实测 `persistsAfterBlur: 1`），穿透压盖 `TopNav`/`TestnetBanner`/`Select`/`Modal` | 读源码 + 浏览器实测（Chrome、`1440×900`、脚本键盘触发） | Major | 给 `<section>`/`plotRef` 加 `isolate`（或降为 `z-10` 局部层）并补 `onBlur` 清理 |
| `apps/terminal/src/components/trade/components/{global-settings-modal,spot-swap-modal,command-menu}.tsx`、`positions/{send-modal,transfer-modal,position-pnl-share-modal}.tsx`、`tradebox/leverage-modal.tsx` | 手机 `<=1000px` 打开居中 `<Modal>` 且有通知到达 | 使用 `Dialog.Popup` 无 `data-slot="drawer-popup"`（实测 `Transfer`/`Send`/`Leverage`/`PnlShare` 均为 `isDrawer: false`），不受 `sonner.css:99` 避让，顶栈盖关闭 `X`、底栈盖操作钮 | 读源码 + 浏览器实测（Chrome、`320×568`/`568×320`、脚本点击） | Major | 统一迁至 `AdaptiveModal presentation={isMobile ? "drawer" : "modal"}` 并在 `sonner.css:99` 同时匹配 `[role="dialog"]` |
| `apps/terminal/src/components/ui/sonner.tsx:43`、`trade/footer/footer-bar-view.tsx:45-46` | 桌面右下通知；`1440`/`1100`/`1001×640` | `bottom: max(24px, sab)` < `FooterBar` 高 `32px`（实测 `1440×900` `b:887`、`1001×640` `b:627`），恒定压盖底栏 8px；窄桌面矮屏压盖居中弹窗右对齐提交钮与右下 CTA | 读源码 + 浏览器实测（Chrome、`1440`/`1100`/`1001`、脚本点击） | Major | 桌面 `bottom` 提至 `calc(2rem + 12px)`（44px）完整避开底栏 |
| `packages/ui/src/modal.tsx:92`、`apps/terminal/src/components/trade/testnet-banner.tsx:19`、`components/ui/popover.tsx:45-66`、`components/trade/components/global-modals.tsx:257-267` | 测试网桌面开弹窗、开 `Popover`/局部弹窗后按 `Cmd+K`；桌面 | 默认 `Modal` 幕布仅 `z-40`，致 `TestnetBanner` (`z-50`)、`Popover` (`z-50`，含 `960px` `TokenSelector`) 及 `Cmd+K` 叠加的已有 `z-50` 弹窗全部浮在幕布之上不变暗 | 读源码 | Major | 幕布升至 `z-50`（或降 `TestnetBanner` 至 `z-40`、`Popover` 接入 `--z-dropdown`）；`Cmd+K` 打开前关闭已有浮层 |
| `apps/terminal/src/components/api-wallet/api-wallet-action-modal.tsx:386`、`trade/components/legal-acceptance-modal.tsx:69,293`、`providers/client-root.tsx:126` | `layer="blocking"`（`z-1300`）与 Privy（`z-999999`）打开期间触发 toast；全视口 | 阻塞弹窗与 Privy 弹窗高于 `z-toast (1200)`，吞掉复制凭证/断连报错/自动存款等反馈 | 读源码 | Major | 阻塞弹窗内改用内联反馈替代全局 toast；Privy 关闭后重放高危未读通知 |
| `apps/terminal/src/lib/ui/funds-modal-scroll.ts:20-21`、`deposit/deposit-form.tsx:318-325,420-436`、`deposit/withdraw-form.tsx:130-138` | `Deposit`/`Withdraw` 滚动吸顶或窄屏长译文；全视口 | `z-10` 返回/关闭按钮压盖缺少 `px-*`/`pe-*` 的 `z-1` 粘性标题与费用副标题 | 读源码 | Major | 给粘性标题带统一增加 `px-12`（或 `ps-12 pe-12`）避开头部两侧按钮 |
| `apps/terminal/src/components/trade/chart/token-selector-popup.tsx:105-111`、`referrals/referral-dashboard.tsx:256`、`styles.css:1397-1401` | 横屏刘海选币、Referrals 领奖、桌面面板边角 | 手机全屏选币器透明幕布在安全区露出底层栏；Referrals 粘性底栏被底栈重叠 ≥8px；桌面 `.react-resizable-handle` `z-20` 拦截贴边控件 | 读源码 | Minor | 选币器铺满 `inset-0` 内部留安全区 padding；桌面手柄收窄碰撞区 |
| `apps/terminal/src/components/trade/tradebox/privy-fiat-funding-host.tsx:28`（Stripe Embedded Onramp） | 卡片买币流程 | **未能判断**：远端 Stripe iframe 内部弹层与 3DS 弹窗不在仓库内 | 推断，未验证 | — | 需在真实桌面与手机浏览器实测 |

- **B 类候选统计**：12 类浮层清点 **54 项**（`有问题` **28** / `没问题` **25** / `未能判断` **1**）；两两组合 **36 组**（`有问题` **25** / `没问题` **10** / `未能判断` **1**）；**合计 90 项**（`有问题` **53** / `没问题` **35** / `未能判断` **2**）。

---

### C 类：真实数据比夹具长（Long Real Data & Translations）

> **维护语言集核查**：`apps/terminal/src/locales/` 实际维护 **14 种语言**（`ar`/`en`/`es`/`fr`/`hi`/`id`/`ja`/`ko`/`pt`/`ru`/`tr`/`vi`/`zh`/`zh-TW`），**无德语 `de`**。`formatUSD` 默认 `compact: true`（`>=10_000` 缩写），而 `formatPrice`/`formatToken`/`formatNumber`/`formatQuoteAmount`/`formatPercent` 默认 `compact: false`，非 USDC 成交 PnL 亦走 `compact: false` + 币种后缀。

| 位置（文件:行） | 状态与视口 | 现象 | 依据类型 | 严重度 | 建议 |
| --- | --- | --- | --- | --- | --- |
| `apps/terminal/src/components/trade/mobile/mobile-trade-available-view.tsx:12-26` | 手机下单区大额余额或长标签（`tr` `Kullanılabilir`）；`320`/`375px` | 右侧用 `inline-flex justify-end truncate` 包裹 `{value}` `{token}`；CSS 中 `text-overflow: ellipsis` 对 `inline-flex` 无效，配合 `justify-end` **静默硬裁切可用余额左侧高位数字且无省略号**（如 `123,456,789.12 USDC` 切去首位数字，不可截断信息！） | 读源码 | Critical | 取消 `inline-flex` 上的 `truncate`，改为可折行两行展示或单文本节点配缩字号完整呈现余额 |
| `apps/terminal/src/components/trade/tradebox/trade-form-fields.tsx:236-288`、`trade-available-row-view.tsx:11-26` | 桌面端同时有大持仓与余额；`1440px` (`242px` 内宽) | 右侧 `Position +1,234.5678 BTC` 设 `shrink-0 whitespace-nowrap`（~149px），把左侧可用余额挤到 14–27px **截断可用余额（不可截断信息！）** | 读源码 | Critical | 允许可用余额与持仓在窄宽下 `flex-wrap` 分行显示 |
| `apps/terminal/src/components/trade/mobile/mobile-position-card.tsx:54-58,386-468` | 375/390px 手机单行持仓卡（`@position-card-one-row >= 310px`）遇到长 HIP-3 名 + 大仓位 + 9 位数 PnL | 3 列 `minmax(min-content,...)` + `whitespace-nowrap` 合计 ~342px > 245–292px，被 `overflow-hidden` **硬裁切右侧未实现盈亏 PnL、分享图标与展开箭头（不可截断信息！）** | 读源码 | Critical | 超宽时自动回退两行排布或动态缩字号，禁止裁切 PnL 与操作按钮 |
| `apps/terminal/src/components/trade/orderbook/trade-row.tsx:51-74`、`orderbook-row.tsx:115-139`、`orderbook-panel-view.tsx:40-58`、`mobile/mobile-book-chrome-view.tsx:9,51-70,90-103`、`mobile/mobile-book-view.tsx:64,382-405,1099-1164` | 8 位小数现货价（`0.00000123`）/ 高位价（`$1,234,567.89`）/ 9 位数成交量；`1100`/`1440`/`320px` | `RecentTrades` 对价量加 `truncate`，`320px`（`59.2px`）与 `1100px`（`56.6px`）**直接截断成交价与大成交量**；桌面 `OrderBook` `1100px` 价列 `56.6px` 向右溢出压住 `Size`；手机紧凑盘口父级 `overflow-hidden` **硬裁中间价**，行价与量重叠 ~7.5px；分栏盘口未压缩 `totalText` 溢出压住 `Price`，表头截断币种单位 | 读源码 | Critical | 价格列改 `minmax(max-content, 1fr)` 或自适应字号并移除价格 `truncate`；大额数量/累计启用紧凑显示 |
| `apps/terminal/src/components/trade/mobile/mobile-market-bar-view.tsx:8-13,56-72`、`mobile-token-selector-view.tsx:5-8,26`、`chart/token-selector-row.tsx:206-354`、`token-selector-content.tsx:185-207,478-495`、`components/market-asset-info.tsx:334-365` | 手机行情栏、选币器与资产资料弹窗；`320`/`375px` 及桌面 | `MobileMarketBar` 市场名 `shrink-0 whitespace-nowrap` 溢出盖住实时价，实时价又用 `text-ellipsis` **截断 `"1,234,567.89"`**；手机选币器 `320px` 市场列仅剩 `47px`（截断 `BTC-USDC`），价格列 `72px/84px` **截断 `"0.00000123"` 末尾有效位**；桌面选币器 `24h Change`/`Spot Market Cap` 跨列溢出；`320px` 选币底栏 `es` 溢出；资产信息标题截断 HIP-3 名 | 读源码 | Critical | `MobileMarketBar` 改为左 `minmax(0,1fr)` 截市场名、右 `auto` 完整保留实时价；手机选币器增大价格列并取消价格 `truncate` |
| `apps/terminal/src/components/trade/positions/position-close-sizing-controls.tsx:126-142`、`position-isolated-margin-modal.tsx:502-514`、`ui/number-input.tsx:262,287-311`、`deposit/withdraw-form.tsx:178-208,235-245` | 输入大额数量/保证金/提现额配 `SMALL2000`/`USDT0` 或 9 位数 `Max:`；全视口 | `pr-12`（48px）< `SMALL2000`（84px）、默认 `pr-7`（28px）< `USDT0`（46px）、`pr-[7.75rem]`（124px）< `Max: 123,456,789.12`（147px），**用户输入金额直接钻到后缀/`Max:` 文字底下重叠遮挡**；`WithdrawForm` 错误 `<p>` 固定 `h-4`（16px）折行撞击下方标签；`NumberInput` 顶栏无 `gap` | 读源码 | Critical | 改用 Flex 并排输入容器（`flex-1 min-w-0` + `shrink-0` 后缀/`Max`）替代固定 `pr-*`；错误行改为 `min-h-4` |
| `apps/terminal/src/lib/trade/position-pnl-share.ts:249-261,307-351`、`positions/position-pnl-share-modal.tsx:200-339` | PNL 分享卡 DOM 与导出 PNG；`320`/`375`/`1440px`、`ru`/`ar`/`fr`/`es` | Canvas `drawDirectionBadge` 硬限 `65px` **截断 `ar`/`pt`/`fr` 方向与杠杆**；Chrome 实测 `320×568` 俄语 `"Сохранить изображение"` 按钮 **`sw:146 > cw:140` 截断**（桌面 3 列按钮亦碰撞）；极端 ROI 溢出 DOM/截断 Canvas；`320px` Testnet 顶栏微溢（双长价格截断属既有记录，此处补报方向/杠杆/按钮/ROI） | 读源码 + 浏览器实测（Chrome、`320×568` `ru`、脚本点击） | Major | 取消 `65px` 硬上限改为按测宽绘徽章；窄屏按钮允许换行或缩内边距；极端 ROE 动态缩字号 |
| `apps/terminal/src/routes/mobile-agent-sync.tsx:331`、`funds-action/funds-action-recovery-host.tsx:61-78,197-213,257-266`、`api-wallet/{api-wallet-list,api-wallet-action-modal,api-wallet-credential-box,api-wallet-form}.tsx` | 42 位地址、待恢复资金 Toast、API Wallet 表单与表格；`320px`/`1001px` | `mobile-agent-sync` 成功页 `truncate` **截断 42 位 `agentAddress` 且无 `title`/复制钮**；恢复 Toast `truncate` **截断待恢复金额与币种**且引用未定义变量 `--funds-action-value-max`；API Wallet 桌表 `table-fixed overflow-visible` 截断名称与地址，表单桌面按钮固定 `h-10` 在 `fr`/`ru` 折行溢出 | 读源码 | Major | `agentAddress` 改用同页 `break-all`；恢复 Toast 允许换行展示完整金额并补定义 CSS 变量；API Wallet 表格加 `overflow-x-auto`、按钮改 `min-h-10` |
| `apps/terminal/src/components/portfolio/portfolio-performance-chart.tsx:86,91,367-375,446-459` | 法语负大额 Y 轴与长西语日期 Tooltip；全视口 | SVG Y 轴 `PLOT_PADDING_LEFT = 60`（`x=53`）**左裁切法语 `"-123,46 M $US"` 负号与首位数字**；Tooltip 固定 `h-8` (32px) + `176px` 在长日期+9 位数 PnL 下折 3 行（36px）垂直裁切 | 读源码 | Major | 动态测量 Y 轴标签宽度计算左侧留白；Tooltip 改为 `min-h-8 h-auto py-1` |
| `apps/terminal/src/components/trade/positions/{orders-tab,positions-tab,balances-tab,history-tab,funding-tab,orders-history-tab,twap-tab,twap-history-table,twap-fill-history-table,account-transfers-tab,position-market-filter}.tsx`、`{trade-history,funding-history,historical-orders}/*-page.tsx`、`packages/ui/src/table.tsx` | 9 位数金额、HIP-3 后缀、多语长表头；桌面 `1001`/`1100`/`1440` 与独立页 `320px` | 超出 `account-tables.pw.ts` `*_PENDING` 的大面积新缺口：`OrdersTab` `Side`(60px)/`Size`(80px)/`Orig Size`(84px) **直接截断方向与委托量**；`Balances`/`TWAP`/`Transfers` 及 3 个独立历史页（均未进 `*_PENDING`）大面积跨列溢出（`Transfers` 英文表头 `Account Value Change` 即溢出，3 个独立历史页手机 `320px` 顶行均 ~303px > 288px 溢出）；`TableHead` 全局 `whitespace-nowrap` 是系统性根因 | 读源码 | Major | 放宽 `table-fixed` 或增大最小列宽，禁止对 `Side`/`Size`/`Price`/`PNL` 使用 `truncate`，3 个独立历史页手机顶行允许折行 |
| `apps/terminal/src/components/trade/tradebox/{trade-form-twap,tp-sl-section,twap-order-summary,trade-input-frame-view,scale-field}.tsx`、`mobile/{mobile-trade-price-field,mobile-trade-summary-view,mobile-trade-view}.tsx`、`components/summary-row-view.tsx` | `320px` 手机与 `1440px` 窄交易列；`es`/`fr`/`tr`/`pt`/`ru` | `320px` 下 TWAP `es` `Minutos` 仅留 `14.75px`（放不下 `"59"`）；TP/SL 价格格仅 `55px`、收益格仅 `32px`；TWAP 子单大小 ~185px > 173.5px 撞进左侧盘口；桌面 `fr` `Trigger Price` 仅给输入框留 `49px` | 读源码 | Major | 窄列下将标签/单位改上置（label-above-input），TWAP 子单摘要允许折行 |
| `apps/terminal/src/components/trade/footer/footer-bar-view.tsx:43-90`、`testnet-banner.tsx:16-33`、`header/user-menu.tsx:130-153,280-292`、`positions/{position-market-close-modal,position-limit-close-modal,position-close-all-targets}.tsx`、`tradebox/{order-confirmation-modal,leverage-position-limit-row}.tsx`、`bridge/amount-entry-screen.tsx:13`、`components/{spot-swap-modal,wallet-modal}.tsx` | `1001`/`1100px` 底栏与 `320px` 弹窗；`fr`/`ru`/`pt`/`tr`/`vi`/`ar` | `FooterBar` `fr`/`ru`/`es` 链接在 `1001`/`1100px` 撞击居中 `⌘K`（`fr` 重叠 ~103px）；`TestnetBanner` `ru` 冲出 `h-5`/`h-8`；平仓弹窗手机标题固定 `h-6`+双重右留白在 `tr`/`vi` 压扁币种或纵溢；`"Don't show..."` `whitespace-nowrap` 在 `320px` `ru`/`pt`（38 字）溢出；Bridge USD 输入限死 `w-36` 仅容 6.5 字符；`SpotSwap` 固定 `h-7`；`WalletModal` 固定 `h-13` | 读源码 | Minor / Major | `FooterBar` 改三列 grid；去掉 `whitespace-nowrap` 与固定 `h-6`/`h-7`/`h-13` 改 `min-h-*`；Bridge 金额框改 `w-full max-w-xs` |
| `apps/terminal/src/components/earn/earn-view.tsx:117-144,331-341`、`staking/{staking-view,staking-action-modal}.tsx`、`portfolio/portfolio-overview.tsx:62-90,184-211`、`mobile/{mobile-orders-tab,mobile-account-view}.tsx`、`leaderboard/leaderboard-view.tsx:376-406`、`funding-comparison/funding-comparison-view.tsx:106-125`、`packages/ui/src/{select,segmented-controls,tabs}.tsx` | 仪表盘手机卡片、步进条与基础原语；`320px`/`1001px` | `Earn`/`Staking` `320px` 2 列卡片大额值无 `break-words` 撞入第 2 列；`StakingActionModal` 5 步条在 `320px` 截断英文 `Submitted`；`MobileOrdersTab` 筛选条无横滚在 `ru` 溢出；`MobileAccountView`/`Leaderboard` 法语空格数字在数字内部断行；`SegmentedControls` 静默裁切超宽选项；`Select` `<Field.Root>` 缺 `min-w-0` | 读源码 | Minor | 手机数值卡片加 `min-w-0 break-words` 或 `320px` 退单列；法语数值容器加 `whitespace-nowrap`；`MobileOrdersTab` 筛选条加 `overflow-x-auto`；`Select` 补 `min-w-0` |
| `bridge/confirmation-screen.tsx:254-263`、`deposit/deposit-form.tsx:170-179`、`hip3-deployer-disclaimer.tsx:113-134`、`referrals/referral-claim-history.tsx:16-34`、`packages/ui/src/{text-input,search-input,card,breadcrumbs,number-input}.tsx`（C-087~089, C-110, C-125） | `320px` 极端数据与剩余 5 个底层原语 | **未能判断**：按收口节点停止，未逐行复核 `lib/bridge/format.ts`、3 条特定 `.po` 译文字长与上述 5 个底层原语 | 推断，未验证 | — | 补测上述 5 处在 `320px` + 亿级数值 + `ru`/`fr`/`ar` 下的表现 |

- **C 类候选统计**：候选清单总数 **125 项**｜`有问题` **72 项**（其中 15 类直接截断/硬裁切金额、价格、PnL、方向、杠杆、地址或 ROI 等不可截断信息）｜`没问题` **48 项**（`TopNav`、`MobileHeader`/`BottomNav`/`NavDrawer`、`MarketOverview`、`FavoritesBar`、`OrderbookHoverTooltip`、`AccountPanel`、手机余额/历史/资金费/TWAP/划转卡片、平仓摘要/反手/TP-SL/改单/杠杆/账户模式/滑点主体、`Deposit`/`Bridge`/`Transfer`/`Send`/`Settings`/`Legal` 主体、`Vaults`/`Referrals`/`OrderToast` 等）｜`未能判断` **5 项**（C-087 ~ C-089、C-110、C-125）。

---

### D 类：不继承应用样式的表面（Non-Tokenized / Isolated Surfaces）

| 位置（文件:行） | 状态与视口 | 现象 | 依据类型 | 严重度 | 建议 |
| --- | --- | --- | --- | --- | --- |
| `apps/terminal/src/styles.css:4,1378-1412` + `node_modules/react-grid-layout/css/styles.css:32-64` | 桌面拖拽/缩放面板；亮色、暗色及切主题 | `@import "react-grid-layout/css/styles.css"` **未包裹 `@layer`**，CSS 级联层下无条件覆盖 `@layer components`！Chrome 实测双主题 `.react-grid-placeholder` 均为**库默认亮红 `rgb(255, 0, 0)`（opacity 0.2、无边框）**，`.react-resizable-handle::after` 均为 **`rgba(0, 0, 0, 0.4)`**（暗色 `#0F1A1F` 上近乎隐形且 `opacity: 1` 恒显） | 读源码 + 浏览器实测（Chrome、`1440×900` 暗/亮、脚本拖拽） | Major | 改为 `@import "react-grid-layout/css/styles.css" layer(base);` 使令牌覆盖生效并跟随主题切换 |
| `apps/terminal/public/tradingview-theme-light.css:7,66,131-132,150,210-218` + `tradingview-theme-dark.css:67,132-133,151,211-219,341,406-407,425,485-493` + `public/charting_library/bundles/{61,9978,4959,2153,1398,3114,9662}.*.css` | TradingView iframe 弹窗/开关/菜单/控制栏/滚动条；亮色、暗色及切主题 | ① 亮色指标提示条 `--themed-color-indicators-hint-background: #ffffff` 配库写死白字 `#fff` = **1:1 完全不可见**；② 亮色开关未勾选轨道 `#ffffff` 配白滑块 = **1:1 完全隐形**，勾选态 15% 灰配白滑块仅 **1.36:1**，暗/亮禁用态轨道与滑块同色 **1:1 零对比**，焦点环写死库蓝 `#2962ff`；③ 激活列表项 `--themed-color-item-active-bg`（15% tint）配反色 `--themed-color-item-active-text` 导致**亮色 1.36:1 / 暗色 1.7:1 不可读**；④ 浮动控制栏按钮悬停前景读 15% 透明 tint 近乎消失；⑤ Firefox `--themed-color-scroll-bg` 实为滑块色而非轨道色，被误设为亮 `#ffffff`（**1:1 隐形**）/ 暗 `#1d1e26`（1.07:1）；⑥ 亮色 `--tv-muted-fg: #000933` 丢了 `a6` 透明度致次要/占位文字与主字无区分，且暗转亮未重置 `--tv-app-bg`/`--tv-dialog-bg`；⑦ 暗色 `.tv-control-input:-webkit-autofill` 闪纯白，多处未定义库变量回退默认蓝灰（触控搜索胶囊暗色已有记录，亮色白底白胶囊隐形更重） | 读源码（逐一核查 `charting_library/bundles/*.css` 与两份样式表） | Major | 修正 `item-active-text` 为常规前景（或 `item-active-bg` 改实心 `--action`）；给亮色 `indicators-hint-background`、`container-fill-primary-neutral`、`scroll-bg` 赋高对比中性色；恢复亮色 `--tv-muted-fg: #000933a6` 并重置暗转亮变量；覆写 `.tv-control-input:-webkit-autofill` |
| `apps/terminal/src/lib/chart/theme-colors.ts:66-80,257-280`、`components/trade/chart/tradingview-chart.tsx:1433`、`lib/chart/tradingview-overlays.ts:237-291` | 图表画布坐标轴、成交量柱、持仓叠加线；亮/暗色与切主题 | `colorToHex()` 在 1×1 canvas `getImageData` 后丢弃 alpha，将 `--text-weak` 退化为 100% 纯白/纯黑，坐标轴与中性叠加线失去弱化层次且无文字底框；`studies_overrides: {}` 未绑定 Volume 涨跌柱色且切主题不调 `applyStudiesOverrides` | 读源码 | Minor | `colorToHex` 与 `--bg-base` 预混后再输出 hex；补充 `studies_overrides` 及切主题同步 |
| `apps/terminal/src/config/privy.ts:15-66`、`hooks/wallet/use-email-wallet-export.ts:49`、`tradebox/privy-fiat-funding-host.tsx:27-71` + `@privy-io/react-auth` `dist/esm/{FiatOnrampScreen,EmbeddedWalletKeyExportScreen,privy-context}.mjs` | Privy 登录、银行卡买币、导出私钥 iframe；暗色及动态切主题 | ① Privy `FiatOnrampScreen` 硬编码 `loadStripeOnramp(key, { theme: "stripe" })`，暗色弹窗嵌出亮白 Stripe 结账卡片且切主题不跟随；② `EmbeddedWalletKeyExportScreen` 仅挂载时读一次 CSS 变量（`[]`），切主题后导出 iframe 停留在旧主题；③ Privy 次级底色偏蓝 `#1A2230`、交互态泄露紫蓝 `#8B86FF`/`#5B4FFF`，暗色弹窗无 1px 描边 | 读源码 | Major | 覆写 Privy 次级背景/紫蓝交互色与暗色描边；向 Privy 上游反馈或补丁修复 Stripe `theme` 与导出 iframe 主题同步 |
| `apps/terminal/src/components/ui/sonner.tsx:37-90`、`sonner.css:1-117` | Sonner 通知焦点环与关闭悬停态；暗色主题 | Sonner 注入样式对 `:focus-visible` 写死黑色阴影 `rgba(0,0,0,0.2/0.4)`，在暗色 `#0F1A1F` 上不可见；未覆写 `--normal-bg-hover`/`--normal-border-hover` 回退库灰 | 读源码 | Minor | 在 `sonner.css` 中以 `--stroke-focus` 覆写焦点环并令牌化悬停色 |
| `apps/terminal/src/components/trade/mobile/mobile-positions-tab.tsx:169`、`vaults/vault-detail-view.tsx:218-223`、`referrals/referral-rewards-card.tsx:99-111`、`referred-traders.tsx:148-156`、`packages/ui/src/globals.css:447-451`、`styles.css:861-864`、35 文件 66 处原生 `title=` | 原生滚动条、`<progress>`、`<summary>`、自动填充、`::selection`、`title` 气泡；亮/暗色与跨 OS 主题 | ① `mobile-positions-tab.tsx:169` 残留无效类名 `scrollbar-none` 暴露原生条；② 全仓零处 `:-webkit-autofill` 覆写；③ `vault-detail-view.tsx:218` 原生 `<progress>` 未去原生外观；④ `referral-rewards-card.tsx:100` 缺 `[&::-webkit-details-marker]:hidden`（Safari 双箭头）；⑤ 66 处原生 `title=` 仅随 OS 主题，在亮色 OS+暗色应用下弹亮白系统气泡且与 Base UI `Tooltip` 混用；⑥ `::selection` 10% 透明度在深色 PNL 卡不可见；⑦ 原生滚动条暗色 60% 白偏突兀且缺 WebKit 伪元素 | 读源码 | Minor | 改 `scrollbar-none` 为 `[scrollbar-width:none] [&::-webkit-scrollbar]:hidden` 并扩大契约扫描；补 `:-webkit-autofill`；替换 `<progress>` 与关键 `title=`；补 `[&::-webkit-details-marker]:hidden` |
| `apps/terminal/src/lib/bootstrap-error-page.ts:11-16`、`public/404.html:1-20`、`routes/__root.tsx:156-176`、`public/manifest.json:45-46`、`config/security-headers.ts:143-158` | 启动致命错误页、静态 404、SSR 首帧、亮色 PWA 冷启 | `bootstrap-error-page.ts` 与 `404.html` 硬编码暗色 `#0F1A1F` 忽略亮色偏好（且按钮沿用旧信号青、无 `:focus-visible`）；`__root.tsx` 无内联首帧背景 `<style>` 致 OS 与站点主题相反时存在外部 CSS 到达前的短暂闪屏；严格 CSP 下旧缓存壳哈希失配会同时拦截主题与错误守卫脚本；`manifest.json` 单值导致亮色 PWA 冷启暗→亮跳变 | 读源码 | Minor | 错误页读取 `html.light`/`prefers-color-scheme` 切换双色板并补焦点环；`__root.tsx` 内联首帧关键背景样式 |
| `apps/terminal/src/components/trade/tradebox/deposit/funding-address-card.tsx:120-127`、`lib/trade/position-pnl-share.ts:168-358`、`vaults/vault-performance-chart.tsx:305`、`bridge/shared-ui.tsx:42` | 存款 QR、PNL 导出、Vault 图表、LI.FI 归属；暗/亮色 | 存款 QR 暗色下 `margin: 1` 加 `rounded-16` 削掉四角白边静区；PNL 卡 QR 静区 ~1.3px 过窄且导出缺圆角与 RTL；Vault 图网格线缺 `vectorEffect="non-scaling-stroke"` 被拉粗至 ~2.1px；`PoweredByLiFi` 双重透明对比度仅 2.5–2.7:1 | 读源码 | Minor | 存款 QR 改用独立 `bg-white p-3` 静区框；补 `non-scaling-stroke` 并去除二次 `opacity-70` |
| `apps/terminal/src/config/security-headers.ts:79,84`（Privy 内嵌 Cloudflare Turnstile） | 登录风控验证 iframe | **未能判断**：由 Privy 远端按需加载，静态源码不可观测其 `theme` 参数 | 推断，未验证 | — | 真实触发风控时在暗/亮色及切主题下实测 |

- **D 类候选统计**：候选清单总数 **51 项**｜`有问题` **32 项**｜`没问题` **18 项**（TradingView 工具栏/弹窗/菜单底色与描边主规则、iframe 加载防白屏遮罩、根文档 `color-scheme`、滑块/搜索框/Textarea/相机视频、全仓零原生 `<select>`/`<dialog>`/`type="date"`、关联设备 QR 与进度环、Portfolio/FundingHistory SVG 图表、品牌 Logo/Motion/StatusGlyph、折叠箭头 SVG、静态品牌 SVG、React ErrorBoundary/NotFoundPage、`<meta name="theme-color">`、SW 导航缓存）｜`未能判断` **1 项**（Turnstile）。

---

### E 类：触摸目标、窄屏（320/375/390px）与矮屏（<600px 横屏 / 软键盘）

| 位置（文件:行） | 状态与视口 | 现象 | 依据类型 | 严重度 | 建议 |
| --- | --- | --- | --- | --- | --- |
| `packages/ui/src/globals.css:462-468`、`apps/terminal/src/styles.css:866-870`、`packages/ui/src/search-input.tsx:55-61,170`、`vaults/vaults-list.tsx:168-182`、`leaderboard/leaderboard-view.tsx:108-118`、`funding-comparison/funding-comparison-view.tsx:106-125`、`components/ui/command.tsx:72` | 触屏 / iOS Safari；`320`/`375`/`390px` | `@media (pointer: coarse)` 与 `@supports (-webkit-touch-callout: none)` 16px 防缩放规则写在 **`@layer base`**，被 Tailwind v4 **`@layer utilities`**（`text-xs`/`text-sm`）彻底覆盖！Chrome `pointer: coarse` 实测 `Vaults` 搜索框计算字号仅 **`12px`**（高 `16px`），`Leaderboard`/`FundingComparison`/`CommandInput` 为 `14px`，iOS Safari 聚焦触发缩放（L6b-02 仅记 3 个搜索框，此处揭示 `@layer base` 失效的系统性根因） | 读源码 + 浏览器实测（Chrome、`320×568` `hasTouch: true` `pointer: coarse`） | Major | 将 `max(1em, 16px)` 移出 `@layer base`（或改到 `@layer utilities` 并统一给基础输入原语提供移动端 16px） |
| `apps/terminal/src/components/trade/positions/position-pnl-share-modal.tsx:188-192`、`components/ui/command.tsx:42,72`、`positions/position-tpsl-modal.tsx:1375,1435`、`components/mobile-agent-qr-scanner.tsx:186` | 横屏矮视口（`568×320`、`667×375`）与软键盘 | `PositionPnlShareModal` 强制 `!overflow-visible`，Chrome 实测 `568×320` 下 `Save image` 与 `Close` 按钮 **`bottom: 322 > 320` 被视口裁切且无法滚动**；`CommandDialog` `overflow-hidden` 内 `CommandList` 固定 `h-[22.5rem]`（360px）截断；`PositionTpSlModal` 并列两个 `overflow-y-auto` 容器压扁主内容；扫码器 `aspect-square` 在 `667×375` 撑至 `667px` 高把操作钮挤出首屏 | 读源码 + 浏览器实测（Chrome、`568×320`、脚本点击） | Major | PNL 弹窗移除 `!overflow-visible` 改外层可滚；`CommandList` 改为 `max-h-[min(22.5rem,calc(100dvh-7rem))]`；TP/SL 合并单一滚动区；扫码框加 `max-h-[50dvh]` |
| `apps/terminal/src/components/trade/mobile/mobile-header.tsx:41-44`、`mobile-header-view.tsx:8,11,15`、`header/header-icon-button-view.tsx:22`、`leaderboard/leaderboard-view.tsx:482-525`、`funding-comparison/funding-comparison-view.tsx:456-496`、`packages/ui/src/pagination.tsx:34,68-70`、`mobile/mobile-position-card.tsx:372-467`、`mobile-position-actions.tsx:16-34` | 相邻按钮伪元素热区**直接重叠或净距 <=2px**；`320`/`375`/`390px` | `MobileHeader` Settings 叠了 `size-11` 与 `before:-inset-2`（实际 60×60px），`320px`（`gap-1` 4px）下覆盖左侧 Language 按钮 **4px**；`Leaderboard`/`FundingComparison` 分页两枚 `ButtonIcon size="sm"`（各扩 8px）放入 `gap-1.5`（6px）**热区重叠 10px**；`Pagination` 桌面模式 `gap-2` 下相邻页码重叠 8px；`MobileHeader` 菜单钮距 Logo、`Leaderboard`/`Funding` 排序钮距 Select 净距仅 **2px**；`320px` 两行持仓卡短 PnL 下市场钮与分享钮热区重叠 9.5px | 读源码 | Major | `size-11` 按钮清除 `before:inset-0`；`ButtonIcon size="sm"` 容器间距至少 `gap-4`（16px）或缩小外扩量 |
| `apps/terminal/src/components/trade/mobile/mobile-nav-drawer.tsx:44-49,183-190,297-315` | 手机导航抽屉；`<=1000px` | 12 个导航项 `py-2.5` = **40px < 44px**（已知待修，垂直 `gap-0`）；**新发现**：抽屉 Logo 仅 **24px**、底部关键 CTA `Deposit` 用 `Button size="sm"` 仅 **28px < 44px** | 读源码 | Major | 导航链接与抽屉 `Deposit` 升至 `min-h-11`（44px），Logo 加 `touch-target` |
| `apps/terminal/src/components/trade/tradebox/{side-toggle,trade-option-checkboxes-view,trade-form-twap,trade-form-tif,tp-sl-section}.tsx`、`mobile/{mobile-trade-header-view,mobile-trade-available-view,mobile-trade-price-field,mobile-trade-size-view,mobile-trade-cta-frame-view}.tsx` | 手机下单主流程全部高频控件；`320`/`375`/`390px` | `Buy/Sell` 主动关闭伪元素（`h-[31px] after:content-none`，0px 间距）；订单类型/保证金/杠杆 `35px`；可用余额 `24px`；`Mid`/币种切换 `32px`；`Reduce Only`/`TP/SL` 复选框改小至 `28px`；TWAP 3 复选框缩至 **`24×24px` + `gap-0`**；TIF `32px`；主下单 CTA 按钮 **`38px`**（受限态 `36px`） | 读源码 | Major | 恢复复选框 `after:size-11`、主下单 CTA 升至 `min-h-11`（44px）、Buy/Sell 增加高度与间隙 |
| `packages/ui/src/{button,select,dropdown,tabs,segmented-controls,text-input,number-input,textarea,combobox,autocomplete}.tsx`、`apps/terminal/src/components/ui/number-input.tsx:276-323` 及下游资金/设置/Dashboard 弹窗与页面（`transfer-modal`、`send-modal`、`spot-swap-modal`、`global-settings-modal`、`max-slippage-modal`、`deposit-modal`、`earn-action-modal`、`referral-action-modal`、`staking-action-modal`、`vault-action-modal`、`portfolio-page`、`portfolio-overview`、`staking-view`、`vaults-list`、`vault-detail-view`、`referral-dashboard`、`referral-code-card`、`leaderboard-view`、`funding-comparison-view`、`trade-history-page`、`funding-history-page`、`historical-orders-page`、`funds-action-recovery-host`、`sonner` `[data-close-button]` 等） | 全站资金弹窗与 Dashboard 移动端按钮/下拉/`Max`；`320`/`375`/`390`/`568×320` | 系统性低于 44px：Chrome 实测 `Transfer` 主钮 `28px` / `Available` `10px`、`Send` 主钮 `28px` / Select `30px` / `Available` `10px`、`Leverage` Cancel/Confirm `40px`；源码核实 `GlobalSettings` 全部操作钮 `24px`、`Mainnet/Testnet` `20px`、`SpotSwap` 翻转钮 `32px`/主钮 `28px`、`Portfolio`/`Referrals`/`Vaults`/`Staking` 资金主钮均 `28–30px`、`Select` 选项 `32–36px`、`Staking` `Delegate`/`Undelegate` 仅 `24px` 且 `gap-1`(4px)、独立历史页按钮 `24px`/卡片 `AssetBadge` `16px`、Sonner 标准关闭钮 `20×20px` | 读源码 + 浏览器实测（Chrome、`320×568`/`568×320`、脚本读取） | Major | 参照 `API Wallet`（`--api-wallet-mobile-control-height: 3rem`）与 `Earn`（`max-[1000px]:min-h-11`），移动端统一保证主操作/下拉/`Max`/关闭钮 `>=44px` 命中区 |
| `apps/terminal/src/components/trade/mobile/{mobile-book-chrome-view,mobile-positions-tabs-view,offline-banner,mobile-terminal-frame-view}.tsx`、`orderbook/{orderbook-grouping-trigger-view,trade-row}.tsx`、`chart/{token-selector-content,funding-history-panel}.tsx`、`components/spot-market-social-links.tsx`、`dashboard/dashboard-frame-view.tsx:41` | 手机盘口工具栏、选币排序、一级账户页签、安全区、矮横屏 | 紧凑盘口视图切换钮 `24×24px`（`gap-1` 4px）与精度触发器 `28×24px` 无扩热区；一级 8 账户页签 `h-[40px] overflow-y-hidden` 裁掉 `after:h-11` 至 `40px`；选币排序表头 `16px` 高、`0px` 间距；社交图标 `36×44px` + `gap-0`；Dashboard 全部页面缺 `--sal`/`--sar`/`sab` 安全区留白；`568×320` 横屏下 Header+BottomNav+MarketBar 占 ~176px 仅余 74–144px 工作区 | 读源码 | Minor | 紧凑盘口与选币排序补 `::after` 44px 热区；一级账户页签增高至 `h-11`；Dashboard 框体接入安全区变量 |

- **E 类候选统计**：候选清单总数 **156 项**｜`有问题` **118 项**（其中 2 项属既定契约例外：`E054` 盘口行高、`E079` TWAP 二级行高；另有 2 项 `E072`/`E081` 的 `h-9` 行高受 `account-tab-subrow-contract` 锁定，其余 114 项为非例外问题）｜`没问题` **38 项**（`Checkbox`/`Toggle`/`ModalPopup` 关闭钮、`MobileHeader` Logo/语言/用户菜单、`MobileBottomNav`、下单滑杆、TP/SL 快捷百分比、滑点触发钮、`MobileAccountView` 资金钮、持仓卡片底部操作钮、改单弹窗、Deposit/Withdraw 壳与输入、逐仓保证金/反手/全平弹窗、API Wallet 手机全套、Earn 手机操作钮、移动 `Pagination` 等）｜`未能判断` **0 项**。

---

## 3. 第二部分：常规 UI/UX 审查（覆盖全部 8 大维度）

### Critical

1. **【维度 2：首次使用】手机端现货市场处于 `default`（manual）/ `dexAbstraction` 账户模式时，交易页零入口且零提示陷入死胡同**
   - **位置**：`apps/terminal/src/components/trade/mobile/mobile-trade-header-view.tsx:46-69`、`tradebox/margin-mode-modal.tsx:224,237-283`、`mobile/mobile-trade-view.tsx:920,1428-1435`、`mobile/mobile-account-view.tsx:241,263`
   - **现象**：手机交易页无独立 `Account type` 入口，只能从保证金按钮 `Cross` 的抽屉第二标签进入；但在现货市场 `!isLeveraged` 隐藏 `Cross` 与 `20x`，交易页彻底无切换入口。同时下单表单静默禁用、`MobileBalancesTab` 留白、`MobileAccountView` 把 `Withdraw`/`Perps-Spot` 禁用原因藏在触屏不可悬停的 `<Tooltip>` 里（需手动经导航抽屉去 `/portfolio` 才能切换）。
   - **对用户的影响**：手机现货用户遇到不支持账户模式时既看不到原因，也找不到修复入口。
   - **依据类型**：读源码
   - **建议**：在手机下单区/账户页针对已确认的不支持账户模式提供可见 `Account type` 入口与内联说明，勿把手机禁用原因放进 `<Tooltip>`。

2. **【维度 5：可访问性】亮色主题禁用态交易 CTA 与危险确认按钮对比度仅 1.48:1–1.59:1；暗色提款禁用态反呈高亮拟可用**
   - **位置**：`apps/terminal/src/styles.css:226,386,412-417,669`、`lib/ui/trading-cta.ts:16,23,28`、`tradebox/deposit/withdraw-form.tsx:327`
   - **现象**：按 WCAG 2.1 计算，亮色 `--trading-panel-on-disabled: #ffffff` 叠在 `#b9dccb`（1.48:1）、`#c6cfd9`（1.58:1）、`#efc3bf`（1.59:1）上几乎不可辨认；`withdraw-form.tsx:327` 暗色禁用态使用 `--market-close-stroke-control`（60% 白 `#ffffff99`）配黑字 `#08090d`，外观与可用主按钮（`#edeef2`）几乎一致；`--api-wallet-disabled` 与 `--color-fg-inverse-disabled` 仅 1.24:1–1.43:1，违背 `.claude/rules/design-tokens.md:52`。
   - **对用户的影响**：亮色交易者无法读出 `Enter size`/`Insufficient balance` 等主按钮状态；暗色提现用户误以为禁用按钮可点击。
   - **依据类型**：读源码（WCAG 2.1 相对亮度计算）
   - **建议**：亮色禁用文字改用深色弱前景（`>=3:1` / `>=4.5:1`）；暗色 `withdraw-form.tsx:327` 改用明确的暗色禁用填充与弱前景令牌。

3. **【维度 6：国际化】阿拉伯语（RTL）+ `fr-FR` 空格千分位格式（`"1 234,56"`）下绝大多数数字未隔离导致数值倒序（`10 000` 显示为 `000 10`）**
   - **位置**：`apps/terminal/src/config/i18n.ts:43`、`lib/format.ts:614-632`、`orderbook/orderbook-row.tsx:125-136`、`orderbook/trade-row.tsx:61-64`、`positions/balances-tab.tsx:192-206`、`positions/orders-tab.tsx:1588-1652`、`deposit/withdraw-form.tsx:251-310`
   - **现象**：`fr-FR` 使用普通空格 U+0020 作千分位，`createRightToLeftNumberFormatters` 只调 `markSignedNumber`（LRM `\u200E`），**未调用同文件已实现的 `isolateSpacedNumber`（`\u2066...\u2069`）**，全仓仅 4 处手工调了 `isolateNumber`。Unicode BiDi 规范下普通空格打断 RTL 数字串导致分组顺序颠倒。
   - **对用户的影响**：阿拉伯语用户选择 `"1 234,56"` 数字格式后，盘口、成交、委托、余额与提现限额数字顺序错乱，可能导致严重下单金额误判。
   - **依据类型**：读源码
   - **建议**：在 `createRightToLeftNumberFormatters` 的所有数字格式化器上统一组合 `isolateSpacedNumber(markSignedNumber(...))`。

### Major

4. **【维度 1：交易主流程】反手确认弹窗空翻多（`Buy / Long`）按钮硬编码红色**
   - **位置**：`apps/terminal/src/components/trade/positions/position-reverse-confirmation-modal.tsx:125-135`
   - **现象**：`targetDirection === "long"` 时文案显示 `Buy / Long`，但按钮硬编码 `intent="error"` 与 `!bg-market-close-danger`。
   - **对用户的影响**：违背全站绿买/红卖直觉，快速反手时易产生方向误判。
   - **依据类型**：读源码
   - **建议**：按 `targetDirection` 切换绿/红方向色，或统一采用中性确认色。

5. **【维度 1：交易主流程】桌面 `OrderSummary`/`ScaleOrderSummary` 硬编码 `$`；手机 6 类订单摘要缺失 `Fees` 行（违反双端对齐契约）**
   - **位置**：`apps/terminal/src/components/trade/tradebox/order-summary.tsx:63,69,81`、`scale-order-summary.tsx:89,101`、`mobile/mobile-trade-view.tsx:1210-1249`（对照 `docs/order-entry-surface-parity.md:29`）
   - **现象**：桌面端无视 `quoteToken` 直接 `formatUSD(...)` 输出 `$`；手机端常规/条件订单摘要完全省略 `Fees` 行。
   - **对用户的影响**：桌面非 USD 市场显示错误货币符号；手机下单前看不到费率。
   - **依据类型**：读源码
   - **建议**：桌面端对齐手机端按 `quoteToken`/`priceUnitLabel` 格式化；手机端补齐 `Fees` 行。

6. **【维度 1：交易主流程】4 个仓位弹窗后台提交期间点击其他仓位静默无响应；市场搜索相关性被收藏/成交量覆盖且与 `Cmd+K` 不一致；手机交易主界面缺 `Swap`**
   - **位置**：`apps/terminal/src/stores/use-position-dialog-store.ts:109-136`、`chart/use-token-selector.ts:293-334`、`components/command-menu.tsx:31`、`mobile/mobile-trade-view.tsx`
   - **现象**：① `Limit Close`/`Reverse`/`TP/SL`/`Isolated Margin` 后台 `submitted: true` 期间其他仓位按钮未禁用也无忙碌 toast，点击静默忽略（另 `openLimitClose` 漏身份校验）；② 市场搜索结果被 `volume` 排序+收藏置顶覆盖（收藏 `ETHFI` 搜 `"ETH"` 回车切错市场），非 All scope 搜不到无切换提示，`Cmd+K` 漏 `perpConciseAnnotations` 搜不到 `"Gold"`/`"Nvidia"`；③ 手机交易/余额页无 `Swap` 入口。
   - **对用户的影响**：多仓位操作疑似卡死；键盘快搜切错市场；手机端无法就地兑换现货或 HIP-3 保证金。
   - **依据类型**：读源码
   - **建议**：后台提交期禁用同类钮或弹忙碌提示；搜索词非空时按相关性排序并补全市场搜索出口、统一 `Cmd+K` 索引；手机补 `Swap` 入口。

7. **【维度 2：首次使用】邮箱静默建钱包 0–20s 内引导点 `Deposit` 被门禁静默吞掉；邮箱用户仍见 `"Confirm in wallet"`；`EarnPage` 未连接无引导且漏条款门禁；`PortfolioPage` 误禁 Agent-only 稳定币闪兑并忽略 `isResolving`**
   - **位置**：`apps/terminal/src/domain/trade/deposit-availability.ts:51-61`、`components/global-modals.tsx:134-136`、`components/legal-acceptance-modal.tsx:84,150,257,276`、`lib/trade/use-button-content.ts:44`、`staking/staking-action-modal.tsx:240,340`、`earn/earn-page.tsx:86`、`portfolio/portfolio-page.tsx:79-99,157,216-234`
   - **现象**：① 静默建钱包期 `Deposit` 启用并引导点击，但 `legalGate.state === "checking"` 吞掉弹窗无反馈；② 法律条款/桌面授权/质押弹窗对纯邮箱嵌入式钱包仍提示去外部钱包确认；③ `/earn` 未连接/不支持模式全钮禁用零提示，且 `<GlobalModals />` 漏 `enableLegalGate`；④ `PortfolioPage` 误禁 Agent-only 的 L1 `Swap Stablecoins` 并给失实原因，未接入 `isResolving` 致刷新闪现断连报错，且同钮叠挂 `<Tooltip>` 与原生 `title=`。
   - **对用户的影响**：新用户按引导点 `Deposit` 无反应、被误导寻找不存在的钱包插件、刷新闪错、Agent-only 手机用户无法换稳定币。
   - **依据类型**：读源码
   - **建议**：联动 `deposit-availability` 与 `LegalAwareGlobalModals`；区分嵌入式邮箱签名文案；`/earn` 补 `enableLegalGate` 与未连接引导；`PortfolioPage` 接入 `isResolving`、放开 Agent-only `Swap Stablecoins` 并去重 `title=`。

8. **【维度 3：反馈与出错】Referrals `unconfirmed` 未知警告 3 秒消失（违反常驻契约）；TP/SL 替换中断（仓位失去止损）仅闪 3 秒；`OrderToast` 无法用颜色区分 `partial`/`unconfirmed`/`canceled` 与 `pending`**
   - **位置**：`apps/terminal/src/components/referrals/referral-action-modal.tsx:74,86-93`、`trade/order-notification-host.tsx:18-22`、`positions/position-tpsl-modal.tsx:1321-1327`、`tradebox/order-toast.tsx:134,148-151`
   - **现象**：`OrderNotificationHost` 对 `pending`/`confirming`/`success` 以外一律走 3 秒 `TOAST_DEFAULT_DURATION_MS`，直接违反 `docs/confirmation-surfaces.md:75` 对未知结果常驻警告的要求；旧 TP/SL 已撤但新单被拒的裸仓状态仅闪 3 秒；`partial`/`unconfirmed` 与 `pending` 共用灰字与中性边框。
   - **对用户的影响**：用户未读完防重提或止损丢失警告通知即消失，易重复签名或遗漏裸仓风险。
   - **依据类型**：读源码
   - **建议**：`unconfirmed` 与 TP/SL 替换中断改用 `duration: Infinity`+显式关闭钮；为 `partial`/`unconfirmed` 赋予警告色语义。

9. **【维度 4：一致性】`VaultActionModal` 未知态反转主次按钮（`Close` 实心主钮、`Verify again` 次钮）；跨端平仓配色完全相反、手机未统一抽屉、同弹窗提示圆角混用**
   - **位置**：`apps/terminal/src/components/vaults/vault-action-modal.tsx:202-209`（对照 `staking-action-modal.tsx:346-355`、`api-wallet-action-modal.tsx:478-497`）、`positions/positions-tab.tsx:270` vs `mobile/mobile-position-card.tsx:568-602`、`components/spot-swap-modal.tsx:561-609`、`positions/position-isolated-margin-modal.tsx:519,565`、`positions/position-tpsl-modal.tsx:1636,1647`
   - **现象**：Vault 未知态将 `Close` 放主按钮位，与 Staking/API Wallet 相反；桌面平仓/反手/全平全绿而手机全红；同弹窗内 `rounded-16`/`rounded-8`/`rounded-xs` 混用；手机端 6 个弹窗仍渲染居中 `<Modal>`；桌面支持多选批量撤单而手机无；`Account mode` vs `Account type` 术语分裂。
   - **对用户的影响**：Vault 未知态易诱导用户未核验即误关闭；跨设备操作习惯冲突。
   - **依据类型**：读源码
   - **建议**：对齐 `VaultActionModal` 主按钮为 `Verify again`；统一跨端平仓语义色、手机抽屉形态与弹窗圆角。

10. **【维度 5：可访问性】键盘不可达禁用说明/不可聚焦 Tooltip、非 Positions 页签粘性表头遮挡焦点环、11 处移除 2px 焦点环、`<Alert>` 滥用 `role="alert"`、WebKit 表格语义破坏、纯颜色传达买卖/强平预警、多处对比度 <4.5:1**
    - **位置**：`positions/positions-panel.tsx:364-380` & `tradebox/account-panel.tsx:204-219`（Deposit 缺 `focusableWhenDisabled` 且 `positions-panel.tsx:373` 违背 Label in Name）、`positions/{history-tab,orders-history-tab,funding-tab}.tsx`（粘性表头缺 `scroll-mt`/焦点揭示/`scrollableRegionLabel`）、`mobile/mobile-filter-chip.ts:2` & `positions/orders-tab.tsx:1146,1161` & `mobile/mobile-bottom-nav-view.tsx:50-68`（去焦点环 + `aria-label` 掩盖角标计数）、`trade/market-overview.tsx:102-120` & `tradebox/trade-form-tif.tsx:26`（Tooltip 绑不可聚焦 `<span>`）、`packages/ui/src/alert.tsx:185`（静态信息强制 `role="alert"`）、`positions/orders-tab.tsx:1209` & `twap-tab.tsx:101`（`table` 改 `block`/`grid` 破坏 VoiceOver 表格角色）、`orderbook/trade-row.tsx:58` & `mobile/mobile-position-card.tsx:481-490`（纯红绿传达买卖与临近强平）、`components/global-modals.tsx:363-376`（懒加载遮罩无焦点陷阱/Esc）、`hooks/ui/use-press-and-hold.ts:169-182`（长按无单击替代）、`components/command-menu.tsx:124`（4.12:1）/`position-pnl-share-modal.tsx`（4.34–4.40:1）/`favorites-strip-view.tsx:59,76`（~3.5:1）。
    - **对用户的影响**：键盘、读屏、语音控制、运动障碍与色觉障碍用户在核心交易及账户表中受阻。
    - **依据类型**：读源码 + 对比度实算
    - **建议**：补齐 `focusableWhenDisabled`、`scroll-mt`/焦点揭示、2px 焦点环、Tooltip 改 `<button>`、静态 `<Alert>` 去除 `role="alert"`、grid 表格补 ARIA 表格角色、强平预警加图标、调深未达标文字色。

11. **【维度 6：国际化】RTL 物理方向未镜像（`MobileNavDrawer` 左侧滑出、按钮组圆角反转、输入框 `right-*`/内边距反转、方向箭头缺 `rtl:rotate-180`）与硬编码英文/代码拼接**
    - **位置**：`mobile/mobile-nav-drawer.tsx:165,177`（`side="left"` + `pl-[env(safe-area-inset-left)]`）、`packages/ui/src/button-groups.tsx:24-25,32`、`packages/ui/src/button.tsx:140-154`、`components/ui/number-input.tsx:262,280,293`、`deposit/withdraw-form.tsx:178,194,292-315`（`pr-3` + 硬编码 `` `$${...}` ``）、`positions/position-close-sizing-controls.tsx:140-161`、`orderbook/trades-panel.tsx:60`、`staking/staking-view.tsx:794`、`packages/ui/src/{breadcrumbs,progress-indicator,pagination,alert,alert-global,tag}.tsx`、`trade/layout/main-workspace.tsx:137`、`positions/orders-tab.tsx:1167,1528`
    - **对用户的影响**：阿拉伯语下点右上汉堡钮却从最左侧滑出抽屉、按钮组圆角错位、后缀压字；非英语界面出现英文读屏标签与俄/阿语复数语法错误。
    - **依据类型**：读源码
    - **建议**：`MobileNavDrawer` 按 `dir === "rtl"` 切 `side="right"` 及逻辑安全区；物理方向类名统一换逻辑属性；方向箭头补 `rtl:rotate-180`；消除 `@sairn/ui` 不可覆写英文与代码拼接。

12. **【维度 7：响应式断点】跨越 `1000px ↔ 1001px` 重挂载整棵交易树与 `AdaptiveModal` 子树，丢失进行中改单、TP/SL 单位草稿、盘口分组与筛选并重建 TradingView iframe**
    - **位置**：`apps/terminal/src/components/trade/trade-terminal-page.tsx:94-98`、`tradebox/trade-form-tp-sl.tsx:102-107`、`packages/ui/src/modal.tsx:11,230-296`、`packages/ui/src/alert-global.tsx:58-60`
    - **现象**：跨 `1000px ↔ 1001px` 切换 `<MobileTerminal />` 与 `<DesktopTerminalSurface />`（`AdaptiveModal` 换根组件且内置默认断点 `768px` 与契约 `1000px` 错位），清空未提交改单草稿、打开的本地确认/设置弹窗、TP/SL 单位、盘口分组与表格筛选并销毁重建图表 iframe；`alert-global`/`footer-bar-view`/`command-menu` 残留 `sm:`/`md:` 在 `768–1000px` 产生断点缝隙。（跨 `1420px ↔ 1421px` 保持相同面板 `key`，状态完整保留。）
    - **对用户的影响**：平板横竖屏切换或桌面分屏拖动跨 1000px 时中断正在进行的改单/确认操作。
    - **依据类型**：读源码
    - **建议**：将改单草稿、TP/SL 单位、盘口分组与筛选提升至共享 store；将确认/交易设置弹窗托管至 `GlobalModals`；统一 `packages/ui` 断点。

13. **【维度 8：动效与性能观感】3 个核心弹窗退出瞬间闪灭无过渡；13 处 `transition-all` 拖影焦点环；`ApiWalletActionModal` 违约覆写弹窗缩放过渡**
    - **位置**：`apps/terminal/src/components/trade/components/wallet-modal.tsx:38-45`（`key={open ? "open" : "closed"}` 及 3 处条件卸载）、`components/global-modals.tsx:137-149,290,363-376`、`components/trading-onboarding-gate.tsx:159`、`positions/position-row.tsx:215,408,437` 等 13 处 `transition-all`、`api-wallet/api-wallet-action-modal.tsx:389`
    - **现象**：`WalletModal`/`LegalAcceptanceModal`/`EstablishConnectionModal` 进入 200ms、退出直接卸载闪灭；`GlobalModalLoadingFallback` 遮罩闪断后二次淡入；13 处 `transition-all` 给 `outline` 施加 120ms 动画；`ApiWalletActionModal` 覆写 `data-starting-style:scale-100 data-ending-style:scale-100` 违背 `style-ui-guide.md:57`。
    - **对用户的影响**：开关闪烁割裂，键盘 Tab 焦点环迟滞拖影。
    - **依据类型**：读源码
    - **建议**：保持弹窗挂载并配合 `useLingeringValue` 播完退出动画；13 处 `transition-all` 改为精确属性列表；移除 `ApiWalletActionModal` 的 `scale-100` 覆写。

### Minor

14. **【维度 1/2/3】交易/首用/反馈细节**：桌面 TWAP 现货仍标 `Buy / Long`（`twap-tab.tsx:176`）；手机 `approvalError` 永不自动清除（`mobile-trade-view.tsx:742-746`）；未连接态 `MobileAccountView` 展示全套 `$0.00` 无连接引导（`mobile-account-view.tsx:182-215`）；目录初始化 0–30s `UserMenu` 全禁用无说明、`global-settings-modal.tsx:241-254` `Export email wallet` 禁用无说明；常驻 `Forwarding deposit` 通知无关闭钮且未知存款图标 `?`/`!` 不统一（`cctp-deposit-tracking-notifier.tsx:189,204,230`、`embedded-deposit-auto-bridge.tsx:573-580`）；`StakingActionModal:162,277-287` 暴露 `SDK method`/`Identity epoch` 等开发字段；跳过确认时报错仍称 `"before it was confirmed"`（`use-order-confirmation.ts:48,94`）；两处滑点弹窗（`GlobalSettings` vs `MaxSlippage`）确认与报错不一致。**依据类型**：读源码。**建议**：逐项对齐桌面/手机生命周期与面向终端用户的可执行错误文案。
15. **【维度 4/5/6/8】一致性、语义与动效小问题**：Dashboard 存在 3 套分页（`Leaderboard`/`FundingComparison` 手写且缺标签）、4 种周期写法（`24h`/`24H`/`All-time`/`All Time`）、混用 `--`/`—`/`$0.00`/`N/A`；`HistoricalOrdersPage` 方向无红绿着色；`packages/ui/src/button.tsx:43-109` 悬停/按压缺 `not-data-disabled:` 且中性/错误实心钮用 `hover:opacity-90`（偏离 `style-ui-guide.md:103-104`）；8 个数据表 52 处 `<th>` 缺 `scope="col"`、`orders-tab.tsx:1749` 撤单按钮 `aria-label` 不含市场名、`pagination.tsx:163` 缺 `type="button"`；`packages/ui/src/globals.css` 及 15 处旋转图标/缩放按压与 `use-press-and-hold.ts` 缺 `prefers-reduced-motion`；`en/messages.po:9585` 有 1 条空 `msgstr`；`portfolio-page.tsx:275-279,326-328` `min-h-64` 骨架放进 `h-24 overflow-hidden` 被裁切；`time-ticker.tsx:22-33` 秒级倒计时常驻 60fps `requestAnimationFrame`。**依据类型**：读源码。**建议**：统一 Dashboard 分页/占位符组件、补 `scope="col"` 与 `motion-reduce`、`TimeTicker` 改为按秒对齐定时器。

### Nit

16. **【维度 8：动效与性能观感】`UserMenu` 复制成功图标进入有缩放淡入、复原时硬切**
    - **位置**：`apps/terminal/src/components/trade/header/user-menu.tsx:238`
    - **现象**：`<CheckIcon>` 带 `animate-in zoom-in-50 fade-in-0`，重置回 `<CopyIcon>` 时无对应退出过渡。
    - **对用户的影响**：轻微视觉细节不对称。
    - **依据类型**：读源码
    - **建议**：补齐成对过渡或移除入场缩放。

---

## 4. 对契约的异议

以下行为虽由当前项目契约明确要求，但经核查确实造成了显著可用性或无障碍问题，建议评审调整契约：

1. **高危交易结果 3 秒自动消失且无通知历史，关闭按钮仅要求 `>=24px`（[trading-notifications.md](trading-notifications.md) 第 5、99、172 行）**：成功通知停留 5 秒，而更需细读的 `failed`（拒单原因）、`partial`（批量平仓明细、TP/SL 生效条件警告）与 `unconfirmed` 仅 **3 秒消失** 且无历史记录；关闭钮实测 `32×24px` 偏小。建议 `unconfirmed`/高危 `partial` 改为常驻+`44×44px` 热区关闭钮，`failed` ≥8 秒或提供通知历史。
2. **邮箱静默建钱包 0–20 秒内页面呈现为未连接态（[mobile-data-presentation.md](mobile-data-presentation.md) 第 88、92 行）**：Header 已展示已登录邮箱，正文与下单按钮却在最长 20 秒内声称 `"Connect Wallet"` / `"Connect your wallet"`，自相矛盾且叠加 `Deposit` 点击被吞缺陷。建议增加克制的准备中过渡态。
3. **`isResolving` 10 秒超时与 30 秒目录恢复窗口不对齐（[trading-onboarding.md](trading-onboarding.md) 第 389–396 行）**：弱网 10s–30s 期间 Header 显示 `"Connecting..."` 而正文已翻回 `"Connect Wallet"`。建议统一超时边界或提供“恢复超时请重试”状态。
4. **已确认的 `default`（manual）账户模式下强制手机 `MobileBalancesTab` 留白并静默禁用下单（[mobile-data-presentation.md](mobile-data-presentation.md) 第 118 行）**：需要用户手动切换账户模式并非瞬态加载失败，按被动数据静音处理会把手机现货用户锁在死胡同。建议将其从静音规则豁免。
5. **桌面/紧凑订单簿深度条在 RTL 下强制左对齐（[orderbook-layout.md](orderbook-layout.md) 第 21 行）**：阿拉伯语下价格列在右侧，深度柱仍固定从 `left: 0` 向右伸展，与价格视觉锚点分离。建议评估 RTL 改为 `insetInlineStart: 0`。
6. **桌面账户表格全部隐藏滚动条且 Positions 粘性操作列无边缘提示（[.claude/rules/style-ui-guide.md](../.claude/rules/style-ui-guide.md) 第 27、35 行）**：`1001–1280px` 下普通鼠标用户缺乏右侧可滚动列的可发现线索。建议恢复粘性列内联起点微妙阴影/分割线。
7. **`.claude/rules/style-ui-guide.md:89` 将 `LazyDialogLoadingFallback` 与 `GlobalModalLoadingFallback` 归为“不含弹窗 chrome”与现状相悖**：两者实际分别渲染了完整 `<AdaptiveModal>` 与全屏 `bg-scrim`，导致二次淡入与遮罩闪断。建议收口为单壳宿主模式。
8. **手机端顶部回执允许覆盖 Header（[trading-notifications.md](trading-notifications.md) 第 128 行）**：多行批量回执或常驻通知会同时盖住导航入口、离线/地区横幅与市场栏，建议限制默认折叠高度并给足关闭热区。

---

## 5. 未验证清单

### 5.1 浏览器视口 × 主题 × 语言覆盖矩阵

| 视口 | 暗色 `en` | 暗色 `zh` | 暗色 `ar` | 亮色 `en` | 亮色 `zh` | 亮色 `ar` | 备注（实测夹具范围） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 桌面 `1440px` | 已测 | 已测 | 已测 | 已测 | 已测 | 未测 | 含 `orderbook`、`portfolio-overview`、`mobile-trade-all-orders`、`desktop-grid-layout`、`notifications`、`locale-dialogs` |
| 桌面 `1100px` | 已测 | 已测 | 已测 | 已测 | 已测 | 未测 | 含 `portfolio-overview`（全 14 语暗色）、`notifications`、`locale-dialogs`（亮色 `zh`） |
| 桌面 `1001px` | 已测 | 已测 | 未测 | 未测 | 未测 | 未测 | 仅测暗色 `en`（`notifications`、`locale-dialogs`、`mobile-trade-all-orders`）与部分加语测试 |
| 手机 `390px` | 已测 | 已测 | 已测 | 已测 | 未测 | 已测 | 含 `notifications`、`portfolio-overview`、`locale-dialogs`（亮色 `ar`） |
| 手机 `375px` | 已测 | 已测 | 已测 | 已测 | 未测 | 未测 | 含 `notifications`、`mobile-trade-all-orders`、`locale-dialogs`（亮色 `en`） |
| 手机 `320px` | 已测 | 已测 | 已测 | 已测 | 已测 | 未测 | 含 `notifications`、`portfolio-overview`、`mobile-trade-all-orders`、`vaults-list`（`pointer:coarse`）、`locale-dialogs`（含暗色 `ru`/`ar`、亮色 `zh`） |
| 矮横屏 `<600px`（`667×375`/`568×320`） | 已测 | 未测 | 未测 | 已测 | 未测 | 未测 | 仅测 `en` 暗/亮色下的 `notifications` 双栈/抽屉与 `locale-dialogs`（PNL 分享/Transfer/Send/Leverage/MarginMode） |

### 5.2 未覆盖页面、状态、环境与建议作者自查项

1. **本机环境与测试辅助差异**：
   - 本机 `apps/terminal/node_modules/sonner/dist/index.mjs` 停留在 11 月 13 日（未应用 12 月 4 日 `patches/sonner@2.0.7.patch` 的 `hotkeyFocus` 等补丁），导致 `notifications.pw.ts` 4/32 失败；依赖同步后需重跑 `pnpm --dir apps/terminal test:browser:notifications`。
   - `apps/terminal/tests/browser/trade-panel-layout.pw.ts:229` 稳定失败，系测试辅助 `wheelOver` 取未裁切子容器中心坐标落出滚动父容器外。
   - `apps/terminal/.output/` 构建于 11 月 13 日（陈旧），本次未用作依据。
2. **未在真实浏览器打开的页面与状态**：完整路由的 `Earn`、`Staking`、`Referrals`、`Leaderboard`、`Funding Comparison`、`API Wallet`、`Vault Detail`、3 个独立历史页、`Docs`/`Support`/`Legal`、`/mobile-agent-sync`；所有已登录/签名/下单/真实资金状态；**实时 TradingView iframe 亮/暗色弹窗、开关、菜单、控制栏与滚动条**；**真实 Privy 登录、导出私钥 iframe 切主题、Stripe Onramp 暗色实测与 Turnstile 风控**；`account-tables.pw.ts` 与 `locale-dialogs.pw.ts` 完整 14 语全套未全跑。
3. **未覆盖浏览器与物理输入**：WebKit/Safari（iOS Safari 真实软键盘遮挡、`16px` 聚焦缩放、`<summary>` 双箭头、VoiceOver 表格语义）、Firefox（TradingView `--themed-color-scroll-bg` 滑块隐形）；真机物理手指触摸、双指缩放、抽屉拖拽回弹与滑杆拖拽；实时拖动窗口跨过 `1000px ↔ 1001px` 的状态保留。
4. **A/C 类未逐行复核的少量文件**：A-099 ~ A-102（`api-wallet` 主页、`referrals` 3 子表、3 独立历史路由、静态落地页）与 C-087 ~ C-089、C-110、C-125（`lib/bridge/format.ts`、3 条 `.po` 译文字长与 5 个未打开 `@sairn/ui` 底层原语）。

---

## 6. 测试缺口

| 缺陷类别 / 代表发现 | 现有本该拦住它的测试 | 为什么没拦住 | 最小可自动化断言建议 |
| --- | --- | --- | --- |
| `react-grid-layout` 未分层 CSS 覆盖 `@layer components`（红底占位、暗黑手柄） | `apps/terminal/tests/browser/desktop-grid-layout.pw.ts` | 只测面板 `boundingBox()` 对齐，未断言占位块与手柄计算样式 | 拖拽中读 `.react-grid-placeholder` 的 `backgroundColor` 断言 `!== "rgb(255, 0, 0)"`；暗色下断言 `.react-resizable-handle::after` 边框色非 `rgba(0, 0, 0, 0.4)` |
| TradingView 亮/暗色 1:1–1.7:1 对比度故障（开关、指标提示、激活项、Firefox 滚动条、亮色 `--tv-muted-fg`） | `apps/terminal/src/lib/tests/tradingview-theme-accent-contract.test.ts`、`chart-theme-colors.test.ts` | 孤立比对单变量字面值，**本身还锁死了 `muted: "#000933"` 与 `item-active-text` 反色**，未验前景/背景对比度 | Vitest 解析两份 CSS 后计算配对 WCAG 对比度：`item-active-text` vs 合成 `item-active-bg` `>=4.5:1`，`indicators-hint-background` vs `#fff` `>=4.5:1`，亮色 `container-fill-primary-neutral` vs `#fff` `>=1.5:1`，`scroll-bg` vs `dialog-background` `>=1.5:1` |
| 亮色禁用态交易 CTA 1.48:1–1.59:1 & 暗色提款禁用拟可用 | `apps/terminal/src/lib/tests/trading-panel-theme-contract.test.ts`、`tests/brand-cross-app.test.mjs` | 只验 `--signal` 4.5:1 或字面存在性，未测全部按钮态令牌对比度 | 新增 Vitest 令牌对比度测试，解析 `styles.css` 亮/暗块并断言所有 `*-on-*` 与 `*-fill`/`*-disabled*` 满足阈值（常规 `>=4.5:1`，禁用文案 `>=3:1`） |
| 阿拉伯语 + `fr-FR` 空格千分位数字倒序（`10 000` -> `000 10`） | `apps/terminal/src/lib/tests/number-format-direction.test.tsx:16` | 第 16 行写死 `getResolvedFormatLocale: () => "en-US"`，只孤立测了 `isolateNumber` | 增加 `ar` + `fr-FR` 参数化用例，断言 `formatNumber(10000)`、`formatUSD(10000)`、`formatPrice(95000)` 均以 `\u2066` 开头、`\u2069` 结尾 |
| 手机底栈压盖底部抽屉、双栈在 `MobileNavDrawer` 互撞、居中 `<Modal>` 不避让顶栈、桌面通知重叠 `FooterBar` 8px | `apps/terminal/tests/browser/notifications.pw.ts` | 只测了顶栈与 `drawer-popup`/`MobileNavDrawer` 关闭钮，未测底栈与抽屉共存、手机居中 `<Modal>`、`568×320` 双栈与桌面底栏重叠 | 补 3 条断言：抽屉+底栈下抽屉底栏 `elementFromPoint` 不命中 `[data-sonner-toast]`；`568×320` 双栈+`MobileNavDrawer` `topToast.bottom <= botToast.top`；桌面 `toast.bottom <= footerBar.top` |
| `PortfolioPerformanceChart` 非 Portal `z-1100` 穿透页头/弹窗 | `apps/terminal/tests/browser/portfolio-overview.pw.ts` | 只测下拉文本完整，未触发图表键盘提示并检查层叠上下文与失焦清理 | 聚焦图表按 `ArrowRight`，断言 `[data-tooltip]` 存在隔离祖先或 `zIndex < 40`，且 `blur()` 后卸载 |
| 手机可用余额硬裁高位数字；PNL 卡 320px 俄语按钮截断与 568×320 越界；长数据表格溢出 | `mobile-trade-all-orders.pw.ts`、`locale-dialogs.pw.ts:15`、`account-tables.pw.ts` | 夹具数值短；`locale-dialogs.pw.ts` 只测 `1440`/`390` 未测 `320` 和 `568×320`；`account-tables.pw.ts` 未覆盖 `Balances`/`TWAP`/`Transfers`/独立历史页 | 新增极端协议数值夹具（`0.00000123`、`123,456,789.12 USDT0`、`flx:SMALL2000-USD`），断言所有金额/价格节点 `scrollWidth <= clientWidth`；`locale-dialogs.pw.ts` 增加 `320×568` 与 `568×320` 按钮可见与不截断断言 |
| `@layer base` 16px 防缩放失效 & Dashboard 搜索框 12–14px | `apps/terminal/src/lib/tests/mobile-input-zoom-contract.test.ts` | 静态白名单只扫 14 个文件，未测真实浏览器 `pointer: coarse` 下计算 `fontSize` | 移动端 Playwright 套件增加通用断言：全部可见 `input:not([type="range"]), textarea` 的 `parseFloat(getComputedStyle(el).fontSize) >= 16` |
| `mobile-positions-tab.tsx:169` 残留 `scrollbar-none` & `LazyDialogLoadingFallback` 双壳重建 | `hidden-horizontal-scrollbar-contract.test.ts`、`loading-placeholder-contract.test.ts` | 仅硬编码扫描少数文件（3 个滚动容器 / 仅 `DepositModalHost`），新增文件绕过 | 改为全仓遍历 `apps/terminal/src/components/**/*.tsx`：全仓禁 `scrollbar-none`；全仓禁 `*LoadingFallback` 内渲染 `<AdaptiveModal`/`<Modal`/`<Drawer` |
| Referrals `unconfirmed` 3 秒自动消失 | `apps/terminal/src/lib/tests/referral-action-modal.test.tsx:300-310` | 只测 store 写入条目，未挂载 `OrderNotificationHost` 校验 toast `duration` | 在 `order-notification-host` 单测新增 `status: "unconfirmed"` 用例断言 `duration === Infinity` |
| 手机端相邻伪元素热区重叠与 `<44px` 控件 | `mobile-trade-all-orders.pw.ts`、`top-nav-connected.pw.ts` | 仅抽查局部按钮可见盒，未合并 `::before`/`::after` 做两两热区相交检查 | 计算可见交互控件含伪元素后的有效热区矩形，断言高频操作 `width >= 44 && height >= 44` 且任意两相邻控件有效热区交集面积为 `0` |
| 临时元素导致 CTA 按钮跳位 | `apps/terminal/tests/browser/mobile-orderbook-cls.pw.ts` | CLS 测试仅覆盖紧凑盘口，未覆盖下单表单/离线横幅/弹窗内联报错 | 记录主提交/登录钮 `rect.top`，触发校验错/行情穿越/异步通知后断言 `Math.abs(afterTop - beforeTop) <= 1` |
| 桌面 `trade-panel-layout.pw.ts:229` 滚轮辅助缺陷 | `apps/terminal/tests/browser/trade-panel-layout.pw.ts:165-170,229` | `wheelOver` 取被裁切子节点未裁切中心点导致滚轮落出面板外 | `wheelOver` 改为取目标元素与其最近滚动祖先交集矩形的中心点 |
