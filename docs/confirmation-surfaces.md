# 确认面契约：展示的数量必须约束执行的数量

状态：已采用，2026-09-20 建立。范围：终端里让用户确认一笔会移动资金或改变仓位的动作的弹窗与面板。本文是该契约的归属文档；[ADR 0017](adr/0017-market-close-confirmed-size-ceiling.md) 记录它在市价平仓上的首次落实与取舍。

**目前只有市价平仓完整满足本契约。** 其余确认面的核对状态见「尚未核对或已知例外」，不要因为它们出现在本文里就当作已经满足。

2026-09-21 后续更新：通知已改用[全局操作通知规范](trading-notifications.md)。下文保留当日分批实施的描述；其中独立 OrderToast、持仓短 Sonner、TP/SL 未知提示会自动消失等阶段行为，已由文末「全局通知实施补充」取代。通知迁移不把其他确认面提升为完整满足展示 → 承诺契约。

2026-10-10 邮箱存款调整：依据 [ADR 0040](adr/0040-automatic-email-wallet-deposits.md)，邮箱主网与测试网充值表单只展示自动转入说明、地址、费用和 Done，没有第二次 Deposit 确认。页面级自动宿主独立负责发起和恢复，关闭该说明表单不取消它；下述「关闭资金弹窗失效排队请求」仍适用于由弹窗发起的手动资金请求。外部钱包的手动存款规则不变。

## 为什么需要它

项目一直有「执行不得信任展示值」的规则（`agent.md`：Financial action execution must recheck current identity, market, legal status and required snapshot availability, not merely trust displayed component values）。它的对偶规则此前没有写下来：**执行可以用更新的数据重算，但不能超出用户点击时看到的承诺。**

缺了这一条，市价平仓出现过这样的窗口（2026-09-20 在 dev `5ea5d625` 上用测试复现）：确认弹窗展示 `2.5`，用户点击后、提交流程等待锁和仓位快照期间，实时仓位增长到 `2.6`；提交流程按「Max × 最新仓位」重算，所有既有守卫通过，发出 `2.6` 的 reduce-only 市价单。50% 意图同理（展示 `1.25`，发出 `1.3`）。reduce-only 保证不会反向开仓，但「看到 2.5、平掉 2.6」不是用户确认的内容。

## 不变量

1. **确认控件的就绪态名称是静态动词。** 「Market Close」「Confirm」「Buy / Long」这类名称不插入运行时的数量、价格或计数。未就绪（`Enable`）、执行进度和成功反馈不在此列；未就绪时点击：传了 `requireReadyConfirmation` 的弹窗（市价、限价、全部平仓，反手，Earn）只授权、不执行；其余弹窗（下单确认、Swap、TP/SL、逐仓保证金、杠杆、保证金模式）先授权、再执行动作，但授权完成时离点击已超过 15 秒就不再执行，由用户带着当前数值重新确认（[ADR 0053](adr/0053-exchange-action-start-deadline.md) 决策 9）；[移动端数据展示规范](mobile-data-presentation.md)允许明确的用户动作显示进度。
2. **承诺量有唯一的权威来源，且与提交同源。** 弹窗里展示承诺量的位置（输入框、摘要行、无障碍描述）可以不止一处，但必须出自同一次渲染的同一个值，提交时传下去的也是这个值。
3. **执行若用更新的数据重算，必须以点击时展示的值为界，越界失败关闭。** 界的方向由动作语义决定，不能照搬：平仓数量是「执行量 ≤ 展示量」；兑换的最低到账量、改单的价格方向需要各自定义。没有越界只说明没有超出用户授权的数量，不等于结果对用户更有利——少平仓会留下更多敞口。
4. **确认对象与开窗时不同要明示。** 什么算「不同」由各确认面定义（市价平仓：当前有效、同方向仓位的数量不等于开窗快照）。随行情逐笔变化的价格不属于此类，不能每次刷新都触发提示。提示只在可见、可编辑的确认阶段出现，不参与「能否提交」的判断。
5. **每个确认面应当有一条跨「展示 → 承诺」边界的测试。** 弹窗组件、提交流程和会话 store 用真实实现，数据在网络与 SDK 边缘给定；读取屏幕上的承诺量 `D`，点击，再断言发出的量满足第 3 条的关系，拒绝路径零下单、放行路径恰好一次。展示用的外壳（对话框容器、输入框、滑杆、按钮）可以用透传属性的替身，但替身不得参与数量的计算或传递，执行守卫必须真实执行。只测 UI 或只测提交流程都不能发现这类缺陷。
6. **订单类确认面点击即关闭，状态只走通知。** 自 2026-09-21 起（产品负责人：「不应该显示状态，应该和其他按钮一样，订单状态放在右下角的通知里」），市价平仓、全部平仓、限价平仓、反手与下单确认的确认控件不显示「校验中 / 提交中 / 确认中」，弹窗正文也不展示提交错误或对账提示。点击确认后弹窗立即关闭，提交在后台执行，被锁、待对账、部分成功、成功与失败各发一条右下角通知。三点必须同时成立：同一次点击内用同步 ref 防止重复触发；承载提交钩子的组件保持挂载到提交结束，因为执行守卫读取它的实时数据，卸载会冻结快照或直接失败关闭，甚至把已经成交的结果报告成失败；会话存在期间入口不能再次打开，否则新的会话会替换掉正在后台提交的实例。弹窗一旦不再是模态的，用户就能在提交期间切换页签、切换移动端底部导航或跨过桌面与移动的断点，所以会话的所有者不能放在页签面板里：全部平仓、反手与限价平仓的会话存放在 `stores/use-position-dialog-store.ts`，由 `PositionDialogHost` 承载，经 `GlobalModals` 挂在页面层；市价平仓的会话留在全局弹窗 store，提交则由同样挂在页面层、legal gate 之外的 `PositionMarketCloseSubmitHost` 执行，弹窗与持仓页的直提入口只调用 `submitPositionMarketClose()`，各分支切换只丢弃未提交（`idle`）的会话（2026-09-23，见 ADR 0014 后续）；每次打开分配新的会话 ID，结束时只结束自己的那个会话。普通下单的提交器常驻在下单面板里，状态由右下角的订单队列（`OrderToast`）给出；持仓类动作走 sonner 通知，两者位置相同。第 1 条里「执行进度不在此列」的豁免不再适用于这五个确认面。

   2026-12-03 补充（深度体检 N-01）：移动端的下单表单 `MobileTradeView` 在切到 Markets 或 Account 底部页签时保持挂载，只是不可见。此前它把页签可见性 `active` 写进执行守卫读取的存活标志，已确认的订单在等执行路径上的法律复核、请求调度器或会话锁时，用户切走页签，`useExchange` 调度回调里的第二次守卫就把它拦下：普通单的守卫报 `inactive`，再被映射成 `market-context-mismatch`；TWAP 的守卫把「未激活」与「资产不符」写在同一个分支里，直接报 `market-context-mismatch`。两者的通知都是「订单的市场与提交的资产不符」。现在该标志只表示「承载提交的表单仍然挂载」，页签可见性不再参与：渲染时为真，卸载（离开页面、换市场使 `key` 变化）时由 `useLayoutEffect` 的清理在卸载的那次提交里同步置假，不等被动 effect（桌面 `trade-panel.tsx` 仍用被动 effect 清理，本次未改）。隐藏期间表单照常渲染并刷新守卫读取的快照，可用额、价格与仓位的新鲜度检查不变。会话或账户变化不靠这个标志：`useOrderSubmit` 在进入 `handleSubmit` 时核对草稿令牌，已经排队的请求由 `useExchange` 的请求代次、会话租约与签名前的身份检查拦截。`inactive` 的反馈码改为独立的 `order-form-closed`（「The order was not sent because the order form closed first. Review the order and submit it again.」），不再映射为 `market-context-mismatch`；TWAP 守卫对未挂载的表单同样先报 `inactive`。回归 `mobile-terminal-order-tab-switch.test.tsx` 渲染真实的 `MobileTerminal`、`MobileBottomNav`、`MobileTradeLayout`、`MobileTradeView`、`useOrderSubmit`、订单跟踪与 `useExchange`，让执行路径上的 `legalCheck` 挂起，点击底部导航后放行：普通单与 TWAP 各恰好发出一次；切签后可用额降到不足时零请求（`order-conditions-changed`）；换市场或终端卸载时零请求，反馈码为 `order-form-closed`；另有一条用同一次提交里的 layout effect 调用表单注册的守卫，确认卸载的那次提交内它已经报 `inactive`。它开着「跳过确认」直接提交，页签状态、路由市场名、行情与账户数据 hook、Web Locks 与 SDK 客户端是替身，所以不证明真实路由导航、确认弹窗、签名，也不证明真实订阅在隐藏期间继续送达数据。跨 1000px 断点时移动与桌面表单互相卸载的情形（KB-77）不在这次修复内：那时表单确实卸载，订单仍失败关闭，只是通知改为上面这句准确的说明。

   2026-12-03 位置修订：手机新建的订单回执在页头下方，桌面仍在右下角。当前入口与计时规则见[全局操作通知规范](trading-notifications.md)。

   2026-12-05 位置修订：手机顶部回执改为从页头顶边开始、盖在页头上，页面不再为它让位（取代上一条的「页头下方」）。当前位置与代价见[全局操作通知规范](trading-notifications.md)。

   同日第二批把同一做法扩展到其余会提交交易动作的弹层与按钮，判断标准只有一条：**确认控件的名称不随提交进度变化，状态不写在按钮上，也不写在弹层正文里**。
   - 止盈止损与逐仓保证金：会话同样进入 `use-position-dialog-store`（`tpSl`、`isolatedMargin`），由 `PositionDialogHost` 承载；点击 `Confirm` / `Add Margin` 等静态动词后弹层立即隐藏，被锁、待对账、失败与成功各发一条通知，结束后才释放会话。待对账时为该资产写入的占位（reservation）不变，所以重新打开后再次提交仍会被「另一笔订单仍在确认」拦住；弹层内原先常驻的「关闭后重新打开」提示随之删除。两个弹层用 `useLingeringValue` 多挂载 250 ms 以播放退出动画，关闭中的实例按已取消处理（`canSubmit` 含 `open`）。
   - 撤单：`CancelAllOrdersModal` 不再接收 `isSubmitting` 与 `errorMessage`，点击 `Cancel All` 先关闭再校验与提交；工具栏的 `Cancel all` / `Cancel selected` 与行内 `Cancel` 都是静态文案，提交期间只是禁用。撤单的每一条反馈（提交前被拦、响应未确认、失败）在写入列表上方提示行的同时发一条通知，交易所确认成功时发 `Order cancellation confirmed.`；通知与提示行使用同一个会话守卫，账户切换后迟到的结果两边都不显示。响应丢失之后的最终结论仍由页面级的 `OrderReconciliation` 给出。
   - 改单：移动端改单弹层在点击后隐藏（`open={modifyPhase === "idle"}`），桌面行内编辑器在点击后收起；按钮不再显示 `Modifying...`、`Waiting for confirmation...` 或转圈。失败时清空编辑会话，错误进入提示行与通知，不再把弹层或编辑器重新弹出来。
   - TWAP 终止：按钮文案固定为 `Terminate`，结果本来就由页面级的 `TwapReconciliation` 通知。
   - 现货兑换：点击 `Swap` 后弹层隐藏，组件保持挂载到提交结束再关闭全局弹层（`close("swap")` 只关闭自己这一类，不会误关后来打开的其他弹层；2026-11-22 起只在提交时的那一次开窗仍是当前开窗时才关闭，见 `getGlobalModalOpening`）。提交在途时以同一模式再次打开 Swap，新开窗保持隐藏，组件与执行守卫不变，等这次提交结束后才以清空的表单显示；以另一模式再次打开（普通兑换与稳定币兑换互换）时，store 的新 `mode` 立即传给仍挂载的隐藏组件，目标币种、市场与预期订单随之重算，还在等资产锁的旧兑换可能被执行守卫以 `quote-changed` 或 `swap-data-unavailable` 拦下，与 `fc4377e6` 相同（收窄后第二轮 Codex 审查第 3 条，没有测试覆盖）。2026-11-23 起点击时记下实时会话令牌（`useLiveSessionToken`，键含网络、`clientKey`、会话模式与钱包地址；解析中没有令牌，点击不提交），执行守卫在资产锁拿到之后、请求开始之前只在这个令牌仍是当前令牌时放行：钱包重连回到同一账户时，还在等资产锁的旧兑换以 `ExchangeRequestInvalidatedError` 拦下，提示「钱包或网络已变化」（`identity-changed`），不调用交易所请求，任务记为失败（`spot-swap-modal.test.tsx`「with the real order coordination waiting for its asset lock」，真实 `useTrackedOrder` 与桩 Web Locks，计数的是桩 `useExchange` 的发送函数）。成功、被锁、待对账与失败各发一条通知，弹层内的成功卡片与错误块删除。
   - 账户模式：点击 `Confirm` 即关闭，成功通知仍由调用方发出，失败改为通知。提交期间不再锁住弹层的关闭：账户模式需要主钱包签名，外部钱包的签名窗口可能停留很久，重新打开的弹层必须能关掉；重复提交由 `isUpdating` 禁用与同步 ref 拦截。
   - 杠杆与保证金模式：点击 `Confirm` 即关闭，按钮不再转圈，也不再变成 `Updated to {n}x` 后延时自动关闭；成功通知 `Leverage updated to {n}x` / `Switched to Cross margin` 或 `Switched to Isolated margin`（两者同时变化时合成一条，如 `Switched to Isolated margin at {n}x`，2026-09-29 起写明实际切换到的模式），失败通知沿用交易所或守卫给出的原因。通知里的杠杆**不是弹层自己记住的数**：`applyMarginAndLeverage()` 现在返回实际生效的杠杆（按当前上限取整、夹紧之后的值），没有发生变化或会话已经切换时返回 `null`，此时不发通知。回归 `slider-effective-leverage-regression` 的 A1 用「上限从 20 收紧到 10」复现过弹层想报 15x、实际提交 10x 的情形。两个弹层在请求期间同样不再锁住关闭，弹层级的 `updateError` 属性与错误块删除。账户或网络在请求期间切换时不发通知（弹层外壳用 ref 记住发起时的会话标识）。
   - 桌面与移动下单按钮：提交订单期间不再显示转圈，名称保持 `Place … Order` / 方向标签，只是禁用（订单状态由订单队列的通知给出：桌面在右下角，手机自 2026-12-03 起在页头下方，2026-12-05 起改为盖在页头上）；`Enable Trading` 的签名阶段仍显示进度，它是钱包握手，不是订单状态。桌面自 2026-09-21 起如此；移动端此前在提交与签名两个阶段都显示旋转图标，2026-10-01 起与桌面一致：提交时按钮上没有任何指示，签名阶段显示 `ButtonLoading`，由 `tests/mobile-trade-size-validation-a11y.test.tsx` 渲染真实的 `MobileTradeView` 核对两种状态。2026-10-01 起握手按钮（启用交易、重置交易连接、重新连接钱包、切换网络、安装应用、扫码与导入手机授权）的进度改用品牌按钮加载 `ButtonLoading`（16 px、跟随按钮文字色），取代旋转图标（[ADR 0029](adr/0029-brand-status-motion.md)）。它只允许用于钱包握手与这类已点击的非交易按钮，确认控件和资金按钮仍不显示提交状态；`status-motion-surface-contract.test.ts` 列出仍保留旋转图标的位置与理由。

   资金类（划转、发送、充值、提现）按钮保持 `Transfer`、`Send`、`Deposit`、`Withdraw` 的名称，不再变成 `Transferring...`、`Sending...`、`Processing...`，也不再转圈；同日稍后按 [资金类弹层的结果反馈](funds-dialog-outcome-plan.md) 把结果改为通知、请求结束后关闭弹层。它们**没有**改成点击即关闭，这是有意的，也与官方终端一致：划转与发送的弹层承载着提交身份（关闭即让排队中的请求失效）、提交前后的余额与地区复核，以及按稳定代码存储、可随语言切换重译的守卫错误，失败后用户在原地修改重试而不必重新输入目的地址；充值与提现是多步流程，状态页与恢复入口保存着链上操作的恢复信息，换成会自动消失的通知会丢掉恢复路径。要改它们需要单独的设计。

   `action-progress-label-contract.test.ts` 扫描 `components/trade` 下所有以省略号结尾的文案并逐个登记原因（被动加载、钱包握手、状态页）；交易或资金控件重新出现进度文案会让它失败。
7. **改动确认控件内容的重设计按行为变更处理。** 视觉或文案调整如果改变了确认控件展示什么、承诺什么，需要写明设计说明或 ADR，并同步第 5 条的测试。纯字体、间距、颜色调整不需要。

## 市价平仓的落实

| 不变量 | 实现 | 回归 |
| --- | --- | --- |
| 1 | 确认按钮文案为静态 `Market Close`；数量通过 `aria-describedby` 指向的 sr-only 描述提供给辅助技术，不进入按钮名称，也不使用 assertive 播报。滑杆手势期间的提交锁用 ref 实现：`handleSubmit()` 里拦截，同一个 ref 作为 `isActivationLocked` 交给 `TradingActionButton`，连未就绪时的 `Enable` 分支一并拦住；手势锁本身不改变按钮的 `disabled` 与样式（数量为零、仓位不可读时仍照常禁用）。全站六个带滑杆的交易面做法一致，见下文「滑杆手势期间不把提交按钮置灰」（`components/trade/positions/position-market-close-modal.tsx`） | `trading-action-button-label-contract.test.ts`、`position-market-close-modal.test.tsx`、`position-market-close-display-commit.test.tsx`（手势期间的点击不关闭弹窗、不发平仓请求）、`trading-action-button.test.tsx`（真实按钮在锁定时既不启用交易也不执行动作） |
| 2 | `Close size` 输入框、sr-only 描述与 `handleSubmit()` 传出的 `confirmedCloseSize` 都来自同一次渲染的 `sizing.normalizedSize` | `position-market-close-modal.test.tsx`（实时仓位移动后，三种意图下传出的值等于输入框所示） |
| 3 | `submitPositionMarketClose()` 的必填参数 `confirmedCloseSize: string \| null`，由 `beginPositionMarketCloseAttempt()` 连同 `openedPresentation` 与数量意图冻结在 `PositionMarketCloseAttempt` 上：确认会话必须是正数，直提会话（不出弹窗）必须是 `null`，`dismissed` 会话不是合法入口；`execute(attempt)` 在 `try` 内、取锁与任何请求之前校验，失败走统一的通知与会话释放。用最新仓位重算后若大于上限，以 `close-size-exceeds-confirmed` 失败关闭；小于等于放行。固定数量意图在仓位不足时仍按原规则拒绝，不自动缩量 | `position-market-close-submit.test.tsx`、`position-market-close-display-commit.test.tsx` |
| 4 | `hasPositionMarketCloseSizeChanged`（`domain/trade/position-market-close.ts`）用开窗快照与当前仓位纯推导，无 effect、无历史状态；数量回到开窗值时提示消失。只在 `presentation === "confirmation"`、`phase === "idle"`、未开始关闭且仓位状态正常时渲染 `<output aria-live="polite">` | `position-market-close.test.ts`、`position-market-close-modal.test.tsx` |
| 5 | `position-market-close-display-commit.test.tsx`：真实弹窗 + 真实页面级提交宿主（`PositionMarketCloseSubmitHost`）+ 真实会话 store，保留两次真实执行守卫；用「点击后暂停仓位请求 → 推进实时仓位与 REST 仓位 → 放行」复现时序。`@sairn/ui` 外壳、`NumberInput`、滑杆、`TradingActionButton` 与 `@/lib/hyperliquid` 的数据 hook 是替身，因此它不证明按钮的交易就绪流程、真实输入事件、关闭动画或辅助技术的实际播报 | 同左 |
| 6 | 提交所有权：`PositionMarketCloseSubmitHost` 是 `usePositionMarketCloseSubmit()` 的唯一调用者，在 legal、HIP-3、交易引导、页签与断点变化中保持挂载，执行守卫始终读实时数据；宿主由 `PositionMarketCloseSubmitHostGate` 按意图加载（指针、按下或焦点到达持仓面板，或市价平仓会话打开时；不在挂载或空闲时加载，因此不计入启动重量）；门控卸载时等待中的尝试失败关闭，不会被其他页面的宿主接手；宿主注册前直提回退为确认弹窗；确认点击在同步阶段封存一次提交尝试（关闭弹窗、建立唯一的待处理通知、会话离开 `idle`，冻结数量意图、显示上限与「不再提示」），再等待宿主最多 5 秒，超时按同一条通知报告失败并释放会话；同一会话的重复调用复用这次尝试，宿主按尝试对象记录执行中的提交（封存时的 `idle` 检查是首要屏障：封存后弹窗按钮即禁用，第二次调用也开不出新尝试；复用尝试与按对象记录是纵深防御，正常路径里与首要屏障不可区分）；宿主卸载时丢弃自己仍在执行的会话（失败关闭）以及对账中的会话（对账由根级 `OrderReconciliation` 继续跟踪），离开页面后不会占住全局弹窗槽位（`components/trade/components/position-market-close-submit-host.tsx`、`lib/trade/position-market-close-submitter.ts`） | `position-market-close-submit-host.test.tsx`（持仓页卸载后直提照常完成、校验中仓位缩小或请求前仓位反向时不发单、宿主卸载时释放对账中的会话、只丢空闲会话、宿主卸载失败关闭、StrictMode 不误丢、宿主注册前的确认在宿主就绪后只执行一次、超时仍无宿主时释放会话、等待中的尝试在页面离开时失败关闭）、`position-market-close-submit-host-gate.test.tsx`（挂载不加载、会话或意图才加载、卸载时废弃等待中的尝试）、`position-market-close-submit-lifecycle.test.tsx`（真实的市价平仓弹窗组件、`TradingActionButton`、`useTradingGuard`、提交入口、宿主与会话 store；`@sairn/ui` 外壳、数量输入、滑杆、数据 hook 与签名状态 hook 是替身，断点重挂载由按 `presentation` 取 key 的 `AdaptiveModal` 替身加模拟的 `useIsMobile` 实现，不证明真实 Modal/Drawer 切换。覆盖：宿主加载前确认即封存且数量不可再改；封存后重挂载的确认按钮禁用、点击不再产生尝试，宿主卸载后不发单；同一会话的重复调用复用同一尝试，宿主卸载后仍不发单；无宿主超时后同一条通知变为失败、子项为 rejected、会话释放）、`global-modals-market-close-legal.test.tsx`（真实 `GlobalModals` 与真实宿主下，校验中或请求中 legal 状态变为 `checking`/`error` 后订单仍只发一次、平仓中守卫不提前释放，空闲确认仍被 legal 审核关闭）、`global-modals-hip3-disclaimer.test.tsx`（legal 各状态下宿主是同一实例）、`position-market-close-action.test.tsx`（无宿主时回退确认弹窗） |

复现时序的注意事项：只让 REST 仓位变大、实时仓位保持不变，会被 SDK 边界既有的 `assertLivePositionMatches`（`|当前仓位| ≥ 平仓量`）拦下，这样的用例在没有上限时也会通过，不能证明上限有效。必须让实时仓位在规划之前追上。

预估盈亏不含手续费，弹窗在按钮下方的说明区注明（`Estimated PnL excludes fees`，仅在展示预估盈亏时）。移动端摘要是一行四项，2026-09-20 实测在 335px 与 320px 内容宽度下，把该说明并入盈亏标签会让 en、hi、fr 截断，因此标签不变。

## 尚未核对或已知例外

| 确认面 | 状态 |
| --- | --- |
| 全部平仓 `position-close-all-modal.tsx` | 2026-09-21 起确认按钮为静态 `Close All Positions`，点击即关闭，宿主保持到提交结束，结果只走通知。双端共享全账户快照，确认面列出目标市场、方向、数量，并说明包含筛选隐藏的仓位；按抵押币分别汇总。`position-close-all.pw.ts` 用真实 store、宿主、控制器与提交器核对展示数量等于发单数量，覆盖多 DEX、异步预检中的数量增减/反向/仓位删除、身份/网络变化与过期，以及跨页签卸载和 1000/1001px 断点仍只提交一次；替换的是钱包就绪与网络边缘，不证明真实签名或成交。对象变化目前仍在提交守卫失败关闭，尚未像市价平仓那样在可见确认阶段提示第 4 条，因此不宣称完整满足本契约。范围与取舍见[实施说明](mobile-close-all-plan.md) |
| 限价平仓 `position-limit-close-modal.tsx` | 2026-09-21 起满足第 1、6 条：按钮固定为 `Place Limit Close`，点击即关闭，结果走通知。2026-09-27 起会话结束后弹窗保留 250 ms 播放退出动画，关闭中确认按钮禁用、处理函数提前返回（`position-limit-close-modal.test.tsx`）。展示 → 承诺的核对未做 |
| HIP-3 免责声明（四个平仓流程的前置步骤） | 2026-09-25 起，市价平仓、限价平仓、反手与全部平仓的目标含未接受的 builder 永续时，先显示可取消的部署者免责声明，接受后才显示确认面。限价平仓、反手与全部平仓的提交钩子随确认面一起挂载；市价平仓的提交宿主照旧由页面层的 `PositionMarketCloseSubmitHostGate` 承载，不受免责声明影响。全部平仓在接受时按当时账户重新生成快照，30 秒有效期从接受时重新起算；`position-close-all.pw.ts` 用真实弹窗与提交路径核对刷新后展示的数量等于发出的订单数量。免责声明本身不是确认面，不改变任何上限或守卫。归属见 [HIP-3 部署者免责声明](hip3-deployer-disclaimer.md) |
| 反手、下单确认 | 2026-09-21 起满足第 1、6 条：反手按钮固定为方向动词，不再变成 `Reversing...`；下单确认先关闭弹窗再发单，按钮不再变成 `Submitting...`。展示 → 承诺的核对未做；下单确认的 `useOrderConfirmation` 同时快照输入与草稿并在确认时复核，属于另一种满足第 3 条的做法。2026-09-21 起下单确认的正文对齐官方终端的字段：操作、数量、价格、预估强平价格（现货无强平行），操作与数量按方向着色；市场、滑点、杠杆、订单价值、保证金、费用不再重复（仍在下单面板的摘要里）。会改变提交内容的参数只在适用时出现：类型（高级订单，以及非 GTC 的限价单）、触发价、Scale 与 TWAP 参数、止盈止损、只减仓。桌面弹层与移动抽屉共用 `buildOrderConfirmationRows`，`order-confirmation-rows.test.ts` 钉住。底部只有一个动作按钮（永续 `Buy / Long`、`Sell / Short`，现货 `Buy`、`Sell`），没有取消按钮：右上角的关闭按钮在桌面与移动抽屉上都常驻，是明确的退出控件（`order-confirmation-modal.test.tsx` 钉住两者）；行距放宽为 `gap-3.5`。2026-12-03 起反手在可见确认阶段满足第 4 条（仓位已平、方向、数量或保证金模式变化时提示并禁用确认），见「持仓弹窗会话的生命周期补充」 |
| TP/SL、逐仓保证金、现货兑换 | 2026-09-21 第二批起满足第 1、6 条：按钮为静态动词（逐仓保证金经由已登记的 `submitLabel`），点击即关闭，结果走通知。展示 → 承诺的核对未做。2026-12-01 起现货兑换的保护价在报价阶段就按 tick 向用户一侧取整（买入向下、卖出向上），深度模拟、最大扣款与签名载荷用同一个价格，签名前的执行守卫再核对买单 `p × s`（卖单 `s`）不超过报价的最大扣款和当前余额（`spot-swap-signed-slippage-bound.test.ts`）；这是执行上界，不是展示值的核对。取舍：取消成功但补单失败这类不确定结果原先常驻在弹层里，现在只有一条会自动消失的通知；资产占位仍然拦住重复提交，但解释不再常驻。2026-10-13 起区分两种补单失败：交易所、执行守卫或请求调度器（入队后超过 15 秒未签名，ADR 0053，2026-11-12）明确拒绝新单（撤单已完成）是已知结果，报失败、附交易所原文并说明旧 TP/SL 已撤销、新 TP/SL 未下达，不写资产占位；只有结果不明（网络歧义、部分响应）才报未确认并占位。2026-09-27 起 TP/SL 正文在仓位价值超过按当前杠杆选出的 `maxMarketOrderNtls` 分档上限时显示一条大额滑点提示：它只是正文内容，不进入确认按钮名称、`canSubmit`、守卫或提交负载，有无提示时发出的订单相同（`position-tpsl-modal.test.tsx` 钉住）；它不是第 4 条的「对象变化」提示。归属见 [TP/SL 大额滑点提示](position-tpsl-slippage-warning.md) |
| 充值弹层第一屏的银行卡购买入口 `tradebox/deposit/deposit-method-chooser.tsx`、`hooks/trade/use-privy-fiat-funding-offer.ts` | 2026-10-02 起（默认关闭，ADR 0034）。与「转入 USDC」并列为两个独立入口，对齐官方终端的存款弹窗。它不是确认面，也不提交我们自己的资金请求：点击后先关闭充值弹层，再由页面级 `PrivyFiatFundingHost`（由充值弹层所在的块加载，`PrivyFiatFundingHostGate` 挂载）打开 Privy 的购买窗口，购买的确认与金额都在服务商界面里。因此它不受资金弹层「保持打开到请求结束」的约束（那条约束针对弹层自己提交的请求），与「打开 Privy 前先关闭应用抽屉」一致。入口名称静态（`Buy USDC with a card`），结果只走通知：`confirmed` 为成功但不声称到账；`submitted` 显示「已提交」（服务商仍在处理）；可能已扣款的拒绝、以及 Privy 以未识别的形状结束时显示「状态未知」；后两种在主网都用未知状态符号并常驻；只有确定没成交的拒绝显示为失败，购买窗口无法加载时显示固定的「无法打开」，会话已不能付给发起时的钱包时不打开 Privy 并显示「钱包会话已变化」，退出静默，入口的占用在 `fund` 结束或 Privy 的窗口关闭时释放，测试网沙盒的结果只说明没有扣款、不会到账，任何情况都不显示原始错误；通知归属于发起时的 owner 与网络：内容在渲染时核对身份，别的身份为当前时不呈现并撤下、回到该身份再显示，切语言原位重译（`privy-fiat-funding-host.test.tsx`、`privy-fiat-funding-host-gate.test.tsx`、`use-privy-fiat-funding-offer.test.tsx`、`deposit-modal-withdrawal-routing-guard.test.tsx` 的选择页用例） |
| 撤单、改单、TWAP 终止、账户模式 | 2026-09-21 第二批起满足第 6 条，见上文。它们使用普通 `button` / `Button`，**不在**标签契约测试的发现范围内，由各自的渲染测试钉住（`cancel-all-orders-modal`、`desktop-orders-cancel-all`、`mobile-orders-card`、`mobile-order-modification`、`desktop-twap-tab`、`account-mode-modal`） |
| 保证金模式、杠杆 `tradebox/margin-mode-modal.tsx`、`tradebox/leverage-modal.tsx` | 2026-09-21 第二批起满足第 1、6 条，见上文；杠杆弹层在标签契约里登记为静态。2026-09-27 起多档市场的杠杆编辑器（桌面杠杆弹层与移动杠杆抽屉）在输入框下方多一行只读的 `Max position size`，读的是编辑器本次渲染显示的同一个杠杆值（拖动中为预览值）；它不是提交上限（`updateLeverage` 不带仓位数量，第 3 条的界不适用），不参与 `Confirm` 的禁用、手势锁与通知，归属见[杠杆仓位上限](leverage-position-limit.md) |
| 发送、划转、充值、提现 | 2026-09-21 起按钮名称静态（外部钱包等待签名时显示钱包握手提示 `Confirm in wallet`）；**有意不**点击即关闭，而是保持打开到请求结束、随后关闭、结果走通知，与官方终端一致；充值在广播前失败时留在表单内重试。CCTP 充值的转发进度由页面级的 `CctpDepositTrackingNotifier` 用一条可原位更新的通知呈现。2026-09-29 起划转与发送的传输结果不明也与提现一样是常驻警告，发送同时清掉草稿。做法、与官方的对照和偏差见 [资金类弹层的结果反馈](funds-dialog-outcome-plan.md)。2026-11-22 起有一个不报结果的情形：请求在发出前被拦下（弹窗自己的发送前检查抛出的错误，或 `isExchangeRequestNotSentError` 识别的「没有发出」类错误：调度器在请求开始前作废、`useExchange` 调用时拿不到注册租约、邮箱主钱包签名器在交给传输之前发现 owner 已不是当前的、开始时限到期），而点击之后实时会话令牌（键同样含账户模式）已变时，发送、划转不提示、不关窗、草稿保留；含账户模式的提交身份或提交序号已变时，这次提交已不是当前提交，本来就不报告结果、不关窗。发送、划转的「自己的发送前检查」2026-11-23 起指 `executionGuard` 与 `preExecutionGuard` 里抛出的任何错误（弹窗把它们记进一个 `WeakSet` 再抛出），不再只认 `FundsActionFeedbackCause`：发送最后一次收款地址复核在模式变化之后报激活费变化、受限或不可用（`PreTransferCheckExecutionError`），或划转的地区、模式检查抛出未分类的错误，同样安静；没有变化时这些照旧提示并关窗；提现在调用交易所请求之后，遇到 `isExchangeRequestNotSentError` 识别的错误（作废，或 2026-11-23 起也包括开始时限到期的 `ExchangeActionDeadlineError`）且实时会话令牌已不是这次尝试记下的那一个，或在 SDK 调用之前停下（`isExchangeRequestStoppedBeforeSending`，2026-11-23 起按名识别，直接抛出或作为一层 `AbstractWalletError` 的 `cause`：调度器作废 `ExchangeRequestInvalidatedError`、开始时限到期 `ExchangeActionDeadlineError`、跨标签页资金锁不可用或没有按时拿到 `FundsActionLockUnavailableError` / `FundsActionLockTimeoutError`、执行前守卫超时 `AgentRegistrationPreExecutionGuardTimeoutError`、锁内法律复核拒绝或无法核实 `LegalActionNotAllowedError`，以及应用守卫的 `FundsActionFeedbackCause`）而这次尝试已不是当前尝试（预检尝试或上下文标识已变，例如等待期间路由刷新）时同理：不提示、不关窗、草稿保留；这次尝试仍是当前尝试时，这些错误照旧提示并关窗，成功、结果不明（`HttpRequestError`、`ExchangeResponseUnverifiedError`）与交易所拒绝照常报告。不在这份名单里、同样在 SDK 调用之前抛出的错误（`WalletAccountMismatchError`、`MissingWalletError`，以及带 `PRE_EXECUTION_GUARD_*` 消息的普通错误）在尝试已过期时仍会提示并关窗，记为后续；按实时会话令牌判断的那一支仍只认 `isExchangeRequestNotSentError`。回归：`deposit-modal-withdrawal-routing-guard.test.tsx`「a withdrawal the real exchange path stops before sending」，两条路由各用真实 `useExchange` 跑锁内法律复核拒绝与资金锁超时，路由在等待期间刷新时零签名、零请求、零提示、不关窗、金额保留，不刷新时提示一次并关窗。提现、发送与划转的结果属于当前提交（发送、划转按 `isCurrentSubmission`）或当前结果所有者（提现在调用交易所请求时把这次尝试记为 `withdrawalOutcomeOwnerRef`，路由或页签刷新不清掉它）时照常通知并关窗：请求在途时同一账户又打开了一次同类窗，旧结果回来后同样关闭这次新开窗，新开窗里输入的内容随之丢失（提现关窗时调用 `resetDeposit`）。发送、划转与以 `open("withdraw")` 再开的提现与 `fc4377e6` 相同；以 `open("deposit")` 再开（切到存款页签）时，`fc4377e6` 的上下文标识含页签，旧提现既不通知也不关窗，本分支改为通知并关窗。提现在途时存款不会启动（`handleDepositSubmit` 在 `isWithdrawPending` 时直接返回，`deposit-modal-withdrawal-routing-guard.test.tsx`「does not start a deposit in a dialog opened again while a withdrawal is pending」），所以旧提现结果关窗时不会清掉一笔新开始的存款。同一次开窗内的路由刷新照常通知并关窗。2026-11-23 曾改为只在发出时的那一次开窗里关窗（比较 store 的开窗标识），同日由运营方决定撤回：同类窗再开时表单不换实例，旧结果不关窗就会让新开窗带着上一笔的金额、目的地址或方向，忙碌解除后可以再提交一次（收窄后第二轮 Codex 审查第 1 条）。回归：`funds-dialogs-session-resolving.test.tsx`「%s notifies the old result and closes the dialog, also when it was opened again」（发送、划转的成功，各分再开与不再开）与「rendered outside the global dialogs still closes after its result while another global dialog opened」（余额表里本地渲染的弹窗，请求在途时打开命令菜单），`deposit-modal-withdrawal-routing-guard.test.tsx`「reports a $outcome withdrawal of the previous opening and closes the dialog opened again on $reopen」（两条路由，再开存款窗时的成功与结果不明、再开提款窗时的成功）。提现尝试已过期（路由或页签刷新）后，用户在钱包里拒签或签名阶段的其他钱包错误不在「发出前停下」的名单里，会提示并关窗，与 `fc4377e6` 的不提示不同，记为后续。提现的结果只在发出它的 `DepositModalHost` 仍挂载时才通知：法律门沿用期间同一账户再 `open("deposit")` 或 `open("withdraw")` 时，新开窗被挡下、旧宿主卸载，结果所有者随之清掉，这次提现的结果不再通知（已知缺口，见[移动端数据展示规范](mobile-data-presentation.md)「资金弹窗的挂载」一行，修法是独立的在途结果宿主，记为后续）。发送的重试草稿按网络与 owner（`${env}:${clientKey}`，地址小写）分别保存（`use-send-draft-store.ts`，2026-11-23），一个账户的迟到结果只保存或清除自己的草稿，不替换、不清除另一账户的草稿；草稿不持久化，页面重新加载即清空。会话保留期内（`useFundsSessionHold`：只在解析中，且没有观察到另一个已连接的地址，2026-11-23 收窄）这三个弹窗的提交身份与上下文标识沿用中断之前的值；这些身份都含账户模式（收窄后与 `fc4377e6` 相同），请求发出之后账户模式变化时结果不通知、不关窗，是既有行为，记为后续，它们自己的执行守卫比较的是沿用的身份，不读实时会话；实时性来自 hl-react：保留期内 `clientKey` 为 `disconnected`，`session-provider.tsx` 作废旧身份的请求世代，调度器开始请求时把它作废（[移动端数据展示规范](mobile-data-presentation.md)「钱包会话解析中」）。发送、划转的守卫自己读到新账户模式而报 `account-mode-changed` 时，安静还是提示并关窗取决于缓存更新与拒绝谁先到，两种结果都是没有发出，没有测试覆盖这个顺序；安静判断里原先另有一条提交身份与序号的比较，2026-11-23 收窄时去掉：身份或序号已变时 `isCurrentSubmission` 本来就不报告、不关窗。接受的代价：模式或会话变化期间真实的地区、余额或收款地址拦截，要到用户重新提交时才看到。这些只是结果的归属与展示。签名与发送边界的会话检查由 [ADR 0058](adr/0058-signer-session-guard.md) 负责（2026-11-23 经 PR #18 合入 `main`，2026-11-30 随 p43 发布；2026-12-03 更正此前「尚未合入」的写法）：已经交给 SDK 的外部钱包请求在签名前要求会话世代仍是当前世代，签名后只在换了身份或生命周期结束时丢弃；手动存款的每个钱包请求经同一层受保护的 provider，交给 Privy 智能钱包之后的内部窗口是运营方记为已知限制的例外（见 ADR 0058 与[移动端数据展示规范](mobile-data-presentation.md)「资金弹窗的请求」一行）。发送与划转的展示 → 承诺核对 2026-12-01 补上：`funds-dialog-display-submit.test.tsx` 渲染真实弹窗、经真实 `useExchange` 提交，把 SDK 序列化后的 `action` 与弹窗当时显示的金额、资产、收款地址和方向逐项比较（发送覆盖独立现货与永续、统一账户和组合保证金，划转覆盖两个方向；数字格式以 `,` 作小数点），点击 Max 后来源余额下降时零签名、零发送；没有发现不一致。充值的展示 → 承诺核对仍未做。提现的 CCTP 转发手续费是第 3 条**有意的例外**（2026-09-29 产品负责人决定）：点击时重新读取手续费，提交与成功通知都用这个最新值，不与表单显示的值比较，SDK 签名边界也不再读取。理由：它是 `CoreDepositWallet` 里由 owner 按目标链配置的费用（2026-09-29 在 HyperEVM 区块 47189162 读到的到 Arbitrum 为 0.2 USDC），不随行情浮动；签名的 `sendToEvmWithData` 不带手续费字段，HyperCore 发起提现后，由 HyperEVM 上的 `coreReceiveWithData` 执行时才计算费用，前端比较约束不了实际扣费。点击时仍会停下、留在表单内的两种情况：读不到手续费，或按最新手续费金额低于最低值。接受的风险：点击读取之后（等待资金锁、钱包签名期间）不再核对手续费，这期间 owner 上调手续费时成功通知的到账金额偏高，上调到不低于提款额时 HyperEVM 上的执行会回滚；最低额是手续费的 2 倍，手续费需在这段时间内至少翻倍才会回滚。原先签名前的重读能拦住等锁期间的变化，拦不住钱包签名期间的变化。一次性激活费仍在点击时与签名边界两处要求与审阅值相等；金额与目的地址取自点击那一次渲染。回归：`deposit-modal-withdrawal-routing-guard.test.tsx`；归属见[提现](withdrawals.md#cctp-route) |
| 推荐码与领取奖励 `referrals/referral-action-modal.tsx` | 2026-09-21 起点击 `Confirm` / `Claim all` 即关闭，结果走通知；状态未确认（`ReferralActionStatusUnknownError` 或请求结果不明）为常驻警告，并提示「再次提交签名请求前先刷新推荐数据」。提交钩子在推荐看板里，弹层关闭后仍然存活；看板的 `actionBusy` 在请求期间禁用入口 |
| 金库充值 / 提现 `vaults/vault-action-modal.tsx`、质押 `staking/staking-action-modal.tsx` | 2026-09-21 起：请求期间弹层保持打开并显示进度面板（等待签名、已提交、对账），按钮区为空，质押原先的占位按钮 `Operation in progress` 已删除。对账得出结论后由页面层上报：核验成功 → 通知（金库带最终金额、佣金、平仓成本与交易哈希；质押带浏览器链接）并关闭；签名被拒或请求被拒 → 错误通知并回到复核步骤，可原地重试。**结果未知保留在弹层内**：它是资金动作标记的核验入口（`Verify again`），页面级的 `FundsActionRecoveryHost` 也会把用户带回这个弹层，改成通知会和恢复流程打架。控制器的状态机与它的测试没有改动，转换发生在 `vaults-page.tsx` 与 `staking-view.tsx` |
| Earn 存入 / 取出 / 借入 / 偿还 `earn/earn-action-modal.tsx` | 2026-09-27 起按资金类弹层处理：按钮名为静态动词，请求期间保持打开且不可关闭，结束后关闭、结果走通知，传输结果不明为常驻警告。满足第 3 条：存入与借入发送展示的精确数量，发送前用刷新后的储备池与仓位重算 Max，超过展示值或最新值即失败关闭；取出与偿还点 Max 那一刻可全额时发送 `null`，展示的对象是“执行时的全部存款 / 全部借款（含已产生的利息）”，资金锁内的复核与 SDK 边界都校验本金 `basis` 一致且仍可全额。这是本契约的一个记录在案的例外：交易所请求里没有本金条件，锁内复核之后的签名与传输期间若这个仓位被别处改变（同一账户的其他客户端、Agent/API 钱包、清算），执行量会超过展示时的数值（取出多出的回到自己的现货，偿还多扣的现货用于新增借款）；理由与边界见 ADR 0021 D2（2026-09-27 修订）；SDK 边界的同步守卫再按最新订阅与缓存数据封顶，并要求核验不超过 20 秒。`earn-action-modal.test.tsx` 渲染真实弹窗组件与提交函数（按钮与 `useExchange` 为替身），核对展示的 Max 等于发送量。第 4 条：弹窗打开后仓位变化时在摘要下方提示，只在弹窗打开且可编辑时显示，不阻止提交。资金锁、法律校验与会话锁的顺序由 `use-exchange-funds-action-lock.test.tsx` 用真实 `useExchange` 验证。归属见 [Earn](earn.md)、[ADR 0021](adr/0021-earn-borrow-lend-page.md) |
| API 钱包授权 / 撤销 `api-wallet/api-wallet-action-modal.tsx` | **有意保留分阶段弹层**：授权成功后要在弹层里展示、下载并确认保存一次性私钥，结果未知时要显式丢弃本地密钥，这些都不能变成会消失的通知。2026-09-21 只改了按钮：确认按钮在预检期间保持 `Sign and authorize` / `Confirm removal`（原先按钮内容会换成「正在核对最新数据…」加转圈，现在是按钮上方的一行状态），进行中不再有 `Processing…` 占位按钮 |
| LiFi 跨链桥 `tradebox/bridge/*` | 未改。功能开关 `VITE_LIFI_BRIDGE_CREATE_ENABLED` 默认关闭；执行页是一个多笔交易、由当前页面驱动的执行跟踪器（可恢复），不是确认按钮上的进度 |

`trading-action-button-label-contract.test.ts` 只覆盖渲染 `TradingActionButton` 的文件，名称如此，覆盖范围也如此。它用 TypeScript AST 检查该按钮子节点里的插值模板、`<Plural>`、带值的 `<Trans>` 与字符串拼接，并登记经由变量给出的名称；变量、属性、函数调用等它无法判断的表达式按源码文本登记，内容要靠人审查。发现按文件聚合：一个文件开始或停止渲染该按钮、或者登记的表达式集合变化时测试失败，借此要求对照本文审查一次；在已登记文件里再加一个只用静态动词的按钮不会触发。

## 滑杆手势期间不把提交按钮置灰（2026-09-20 产品负责人决定）

「滑杆手势期间锁定提交」是[滑杆交互契约](slider-interactions.md)与 [Runtime guardrails](runtime-guardrails.md) §10 的要求。此前六类带滑杆的交易面（七个组件入口：杠杆与保证金模式共用一种滑杆）除了拦截提交，还让提交按钮在手势期间禁用，于是每次触碰滑杆（包括只点一下轨道）主按钮都闪成禁用态。产品负责人判断这是过度设计，要求对齐官方终端；现在手势状态本身不再参与任何按钮的禁用，原有的有效性、可用性与提交中条件保持不变。

| 交易面 | 锁的位置 | 改动前的可见禁用 |
| --- | --- | --- |
| 桌面下单 `tradebox/trade-panel.tsx` | `handleCtaClick()`（包住按钮的全部动作：连接、启用交易、充值、提交）与 `canExecuteOrder()` 里的 `sizeInteractionRef` | `disabled={… \|\| isSizeInteracting}`，覆盖按钮的全部动作 |
| 移动下单 `mobile/mobile-trade-view.tsx` | 同上 | `canSubmit: … && !isSizeInteracting`，只覆盖提交；启用交易等分支此前不受锁，现在与桌面一致 |
| 市价平仓 `positions/position-market-close-modal.tsx` | `handleSubmit()` 里的 ref + `isActivationLocked` | `isSizingInteractionActive` 进入 `canSubmit` |
| 限价平仓 `positions/position-limit-close-modal.tsx` | 同上 | 同上 |
| TP/SL `positions/position-tpsl-modal.tsx` | `handleSubmit()` 里的 `amountInteractionSnapshotRef` + `isActivationLocked` | `isAmountInteracting` 进入 `canSubmit` |
| 杠杆 `tradebox/leverage-modal.tsx`、保证金模式 `tradebox/margin-mode-modal.tsx` | `handleConfirm()` 里专用的手势 ref（外加原有的拖动草稿判断）+ `isActivationLocked` | 拖动草稿进入 `disabled`；锁读的是渲染闭包里的 state，手势开始后要等一次渲染才生效 |

保证金模式弹窗里，拖动草稿同时被用作「已提交的杠杆」标记；它的 `disabled` 改用 `submittedLeverage !== null`，所以提交期间的外观不变，只有手势不再置灰。

依据：

- **官方做法**（2026-09-20 对 `app.hyperliquid.xyz` 前端包的静态阅读，未经账户实测）：主下单按钮的禁用条件是 `b===0 || at || nt===0 || Number(f)===0 || …`——滑杆百分比为零、超量或余额不足、数量为零、缺价格，以及各订单类型自身的有效性；平仓按钮是数量为零或超量；杠杆确认是杠杆为零。三处都没有拖动或手势项，按钮组件里也没有任何 drag 相关代码。
- **来历**：可见禁用与 ref 守卫都出自同一次提交 `178661c3`（2026-09-10，滑杆交互重构，提交信息无正文）。仓库里对它的书面理由只有滑杆交互契约里的一句话；没有任务记录或 ADR 记载它对应过某次真实事故。
- **它防的是什么**：拖动期间表单里的数量是预览值——滑块位置按帧绘制，数量按至多每 15 ms 一次的节奏发布预览，松手才提交；Esc、失焦、`pointercancel`、窗口失焦、resize 都会回滚到起始值。锁的含义是「不提交一个可能被回滚、也可能落后于滑块位置的预览值」。杠杆弹窗同理：拖动中显示的是草稿杠杆，确认应用的却是已提交的那个值。
- **真实用户能否触发**：同一指针不能（指针被滑杆捕获到松手）；键盘不能（拖动时焦点在滑杆的原生 range 输入上，Tab 移走焦点会先取消手势并恢复起始值）；第二根手指通常也不能（浏览器只为单指点按序列合成 `click`，未在真机上验证）。剩下的是程序化点击、辅助技术和混合输入这类边缘路径。
- **两层保护的成本不同**：ref 在指针按下的同一刻生效，没有界面代价；可见禁用要等一次渲染才生效，不增加任何保护，却让整个表单在每次触碰滑杆时多渲染两次。杠杆与保证金模式此前连提交路径里的判断也读的是 state，本次改为同步的 ref，锁比改动前更早生效。

手势锁属于输入协调，不是可用性：资金、行情、签名、地区等可用性仍然必须用显式布尔值禁用按钮（[移动端数据展示规范](mobile-data-presentation.md)），不能改成这种静默的 ref。锁随手势结束而解除；焦点离开滑杆会取消手势并恢复起始值，此后的确认针对的是当时屏幕上已恢复的值。

回归：`order-submission-wiring.test.ts`（两个下单表单的锁在提交路径里、`disabled` 与 `canSubmit` 不含手势项）、`tests/mobile-trade-size-validation-a11y.test.tsx`（真实移动下单表单 + 真实滑杆指针事件）、`position-market-close-modal.test.tsx`、`position-market-close-display-commit.test.tsx`、`position-limit-close-modal.test.tsx`、`position-tpsl-modal.test.tsx`、`leverage-modal.test.tsx`、`margin-mode-modal.test.tsx`、`trading-action-button.test.tsx`。桌面下单表单没有渲染级的单元测试（仓库里只有源码契约与浏览器夹具覆盖它），它与移动端共用同一段 `canExecuteOrder()` 结构。

## AI 草稿的强制确认（2026-12-17，默认不启用）

Sairn for Agents 阶段 1 的 AI 草稿要经过下单确认框的强制模式；这是下单确认上**有意的例外**，普通确认框不变。现在还没有调用方传入它：`trade-panel.tsx` 与 `mobile-trade-view.tsx` 的 `handleSubmit(forced?)` 只在收到 `ForcedOrderSubmit` 时启用，草稿上下文由后续任务接入，功能开关关闭时不会出现。

- **入口。** `useOrderConfirmation().requestSubmit(input, draft, { forcedReview, onSettled })`，`ForcedOrderReview = { network, accountAddress, source: "ai-draft" }`（`domain/trade/forced-order-review.ts`）。给了它就一定弹框：不读「不再显示」，不显示那个复选框，确认时也不写这个偏好。
- **误触锁。** 弹出后 `FORCED_REVIEW_ACTIVATION_DELAY_MS`（1000 ms）内按确认没有反应：钩子的 `confirm()` 与按钮的 `isActivationLocked` 都检查。按钮名称不变，没有倒计时文案。它只防连点误触，不是安全控制。
- **只认「可以下单」状态下的一次确认。** 强制确认给 `TradingActionButton` 传 `requireReadyConfirmation`：交易签名或 builder fee 还没就绪时按钮显示 Enable，点它只做授权，授权结束后弹框仍在，要再点一次确认才提交（普通确认框不传它，仍是点一次授权后接着提交）。按钮从未就绪变为就绪时调用 `onTradingReady`，即 `restartActivationLock()`，误触锁重新计 1 秒，所以按 Enable 时多出的连点不会落到换上来的买入或卖出按钮上。`confirm()` 还要求 `pendingRef.current === pending`：已关闭或已被新确认替换的那次确认，即使它的回调晚到也不提交。授权期间价格变差、账户或网络改变时，再次确认按下面各条失败关闭。
- **多出的行。** 依次为市场（写明现货或永续）、操作、数量、订单金额、价格、最差成交价（市价单）、账户（地址前 6 后 4 位加网络），然后是原有的类型、止盈止损、只减仓行，再加杠杆与保证金模式（永续）、预估手续费（美元）、预估强平价和来源「AI 草稿」（`buildForcedOrderConfirmationRows`）。
- **账户与网络。** 打开时和确认时都把 `forcedReview` 与 `useOrderSubmit().getSessionIdentity()`（实际用来提交的 `clientKey` 与 `env`）比较，不一致就按「订单条件在确认前发生变化」失败关闭，什么都不发送。
- **杠杆与保证金模式（永续）。** 订单本身不带杠杆，交易所按账户在这个资产上的当前设置成交，所以强制确认显示的是交易所的实时设置，而不是表单里还没应用的杠杆草稿：`useAssetLeverage` 把 `activeAssetData` 订阅里的原值（`onChainLeverageSettings`，不含本地草稿、刚提交未回读的值和默认值）交给 `useOrderEntryData().liveMarginSettings`，附上订阅状态、接收时间和永续可用量的 20 秒时限。原值由 `readExactMarginSettings` 严格读取：模式必须正好是 `cross` 或 `isolated`，杠杆必须是正整数，否则两项都按未知处理，不会推断成全仓。打开时冻结成 `reviewedMarginSettings`（`getReviewedMarginSettings`；订阅不是 `success` 时两项都是未知，行里显示占位符），作为约束传进提交路径。`useOrderSubmit` 在确认后先比较一次，再作为这一笔请求自己的执行守卫交给 `useTrackedOrder`，在入队时和排队后签名前的 SDK 边界各比较一次（`isReviewedMarginSettingsCurrent`）：快照不是 `success`、超过时限、属于别的账户或市场、值缺失，或杠杆、模式与显示的不同，都不发送，报 `order-conditions-changed`，表单保留。TWAP 走同样的两次比较（`useTrackedTwapOrder` 的单笔执行守卫）。现货与普通确认不带这个约束，也不发下面的查询。
- **点确认后再问一次交易所。** 订阅快照可能落后：本页或另一标签页刚改过杠杆，旧快照或迟到的中间快照仍显示 `success` 且没有过期。所以 `handleSubmit` 在本地比较通过之后、提交之前，向交易所发一次 `activeAssetData` 查询（最多等 5 秒，用点击时开始的 15 秒签名时限），答复必须属于同一账户和市场，杠杆与模式严格读取后与显示的相同（`matchesReviewedMarginSettings`），否则报 `order-conditions-changed`；查询失败报 `live-trading-data-unavailable`，都不发送。答复回来后再做一次本地比较，并确认会话没有换。
- **本页的修改还没有结果时。** 查询只说明此刻的设置，说明不了一笔还在路上的修改。`lib/trade/leverage-change-tracker.ts` 在 React 之外按「网络 + 账户 + 市场」记录本页发出的修改，桌面与手机布局切换重新挂载也不会丢：修改在途时，以及已发出却没有明确答复后的 15 秒内（签名动作的有效期，ADR 0045；用单调时钟计，不受系统时间调整影响），设置一律按未知处理，确认框显示占位符，确认也不发送。交易所明确拒绝、或请求在发出前就被拦下时不用等。修改在等待查询答复或排队期间开始并且已经成功时，它不再是未决，但旧答复和旧快照都不能作数：点确认时记下本页发出过的修改次数（`getLeverageChangeCount`），答复回来后和签名前次数变了就不发送。
- **仍然存在的空隙。** 交易所没有「杠杆必须等于某值才成交」的下单条件，所以另一标签页、另一台设备在查询答复之后、订单到达之前改杠杆，本页只能靠订阅更新拦截，拦不住就会按新设置成交。关闭「交易延迟保护」后动作不带有效期，没有答复的修改理论上可能 15 秒之后才生效；那时只有查询和订阅能发现它。
- **最差成交价（第 3 条的界）。** 显示值是打开时用当时的参考价和冻结的滑点算出的 FrontendMarket 价格（`getForcedReviewWorstPrice`，即 `getFrontendMarketOrderPrice` 的协议取整结果），同一个字符串作为 `worstPriceLimit` 传进提交路径。确认时按实时参考价和冻结的滑点重算协议价格，比显示值更差（买单更高、卖单更低）就不发送（`isWorseThanWorstPriceLimit`），报 `order-conditions-changed`，表单保留；不更差就照常发送重算出的价格，不会被改写成显示值。参考价不变时，显示值、提交约束和交易所收到的价格是同一个字符串。
- **这个价格约束保证什么。** 它是交易所收到的 FrontendMarket 限价，也就是每单位成交价的界，不是成交金额的界，两个方向含义不同：
  - **买入**：每单位成交价不高于最差成交价，数量固定，所以「数量 × 最差成交价」是这笔买单的支出上限（不含手续费）。
  - **卖出**：每单位成交价不低于最差成交价，这是成交价的下限；「数量 × 最差成交价」是全部成交时到手金额的下限，成交金额本身没有上限（成交价更好时收到更多）。
  - **部分成交**：FrontendMarket 是立即成交、剩余撤销的单，可能只成交一部分。约束对已成交的部分逐单位成立；买入的实际支出、卖出的实际到手都按实际成交数量计，可能小于上面的上限或下限。
  - **预计金额与实际金额**：确认框里的「订单金额」是打开时用参考价估算的值，不是约束；实际成交金额以交易所的成交回报为准，买入不超过数量 × 最差成交价，卖出在全部成交时不低于它。
- **按金额起草的市价单。** 数量在打开时冻结（`sizeForOrder`），确认后不会因价格变化而重算，所以发出的数量就是显示的数量；显示的订单金额只是估算，按上一条理解。
- **草稿编号。** `OrderSubmitInput.clientOrderId` 只写到开仓单上，止盈止损子单仍是随机编号；Scale 与 TWAP 忽略它。
- **结果。** `useOrderSubmit().handleSubmit` 返回 `{ handedOff }`，表示这笔是否已经交到签名并发送订单的 SDK 调用。只有确定没有走到那一步时才是 `false`：草稿已过期、计划校验失败、Scale 金额、最差成交价或杠杆与保证金模式越界、执行守卫拒绝（例如滑点设置收紧后）、签名时限已过、没有活动账户、资产锁不可用或协调失败、订单编号格式错误、被重复单检查拦下。判断不靠错误文案：`useExchange` 新增可选的 `onRequestStart`，在所有守卫通过之后、SDK 调用之前同步调用一次（监听者抛错不影响请求，不传时行为不变）；`useTrackedOrder` 把它按这一笔请求的 `orders` 数组转给提交方，`handleSubmit` 只在它被调用后把出错的提交报为 `true`。请求已经开始之后一律为 `true`，包括交易所明确拒绝（这笔已交给交易所，被拒由通知报告）、部分成交、结果不明转入对账和发出后的超时。TWAP 用同一个通知判断：协调锁被占用、已有待处理的 TWAP、状态不可用或守卫拒绝时为 `false`，SDK 调用开始之后为 `true`。通知与错误文案不变。`onSettled` 在提交结束、或打开与确认时被拦下时各调用一次；用户关闭确认框时不调用。
- **回归。** `order-confirmation-forced-review.test.tsx` 渲染真实确认框和真实 `TradingActionButton`（真实 `useTradingGuard`，只替换交易状态与授权两个边界），走真实 `useOrderConfirmation` → `useOrderSubmit` → `useTrackedOrder` → `useExchange` 路径到被替换的 SDK，核对：显示的数量与最差成交价等于发出的 `s` 与 `p`；草稿编号只在开仓单上；价格变差时零发送、变好时照常发送且不比显示值差；一秒内的点击无效；关闭按钮与 Esc 不发送；弹框期间换账户或网络失败关闭；改滑点设置或「不再显示」不影响这次确认；连点只提交一次；杠杆或模式在点确认前改变、快照缺失、过期、属于别的账户或市场、在排队等锁期间改变时都不发送，现货和普通确认不受影响；交易所的答复与显示的不同、缺模式、属于别的账户或市场、查询失败、答复超过签名时限、等待答复时会话结束或本页又发出修改，都不发送；接上真实 `useAssetLeverage` 时，修改在途、没有明确答复、修改成功但订阅还是旧值、连续两次修改后迟到的中间快照（100 毫秒和 16 秒）都不发送，模式或杠杆缺失、未知时按未知处理；TWAP 在排队等锁期间设置改变时不发送；缺 builder fee 或缺 Agent 时点 Enable 只授权，授权后要等新的 1 秒再点一次确认，授权期间关闭弹框、价格变差或换账户都不发送，过期或被替换的确认回调不提交，普通确认框授权后仍自动提交；`handedOff` 在守卫拒绝、资产锁不可用、签名时限已过、编号格式错误时为 `false`，在发出后失败和交易所明确拒绝时为 `true`。`order-submission-wiring.test.ts` 钉住两个面板的接线。浏览器读数 `tests/browser/forced-order-review.pw.ts`（`pnpm --dir apps/terminal test:browser:locale-dialogs` 的一部分，Chromium，夹具渲染真实 `OrderConfirmationModal`）：14 种语言、深色主题，在 320×568、390×844 和 1440×900 下，永续市价单的前 7 行（市场到账户）和现货限价单的前 6 行都完整处在行列表和窗口内，列表未滚动，确认按钮在窗口内。没有测浅色主题、横屏和系统字号放大。
- **没有覆盖。** 草稿上下文、提示行、自动弹出和「草稿结束前一直强制确认」由后续任务实现；本节只提供能力。

## 审查清单

审查或新增一个确认面时逐条回答：

1. 用户点击的那一刻，屏幕上承诺的是什么（数量、价格、方向、对象）？
2. 提交流程最终发出的值从哪里来？是同一个值，还是用更新的数据重算的？
3. 如果重算，点击时展示的值有没有作为界传下去？越界时是否失败关闭、走完通知与清理？
4. 从点击到发出之间有哪些等待（锁、快照、签名）？等待期间数据变化时哪条守卫会触发？有没有一条测试按真实时序构造了这个变化？
5. 弹窗打开期间确认对象变了，用户能不能看出来？
6. 这次改动如果只是「视觉对齐」，确认控件展示或承诺的内容有没有跟着变？

## 回归入口

```bash
pnpm --dir apps/terminal exec vitest run \
  src/lib/tests/position-market-close-display-commit.test.tsx \
  src/lib/tests/position-market-close-submit.test.tsx \
  src/lib/tests/position-market-close-modal.test.tsx \
  src/lib/tests/position-market-close-action.test.tsx \
  src/lib/tests/position-market-close-submit-host.test.tsx \
  src/lib/tests/position-market-close-submit-lifecycle.test.tsx \
  src/lib/tests/global-modals-market-close-legal.test.tsx \
  src/lib/tests/global-modals-hip3-disclaimer.test.tsx \
  src/lib/tests/position-market-close.test.ts \
  src/lib/tests/position-market-close-session.test.tsx \
  src/lib/tests/position-market-close-submit-host-gate.test.tsx \
  src/lib/tests/position-dialog-session-ownership.test.tsx \
  src/lib/tests/position-dialog-host-gate.test.tsx \
  src/lib/tests/position-reverse-confirmation-controller.test.tsx \
  src/lib/tests/position-reverse.test.ts \
  src/lib/tests/owner-scoped-selection.test.tsx \
  src/lib/tests/trading-action-button-label-contract.test.ts \
  src/lib/tests/order-confirmation-forced-review.test.tsx
```

## 持仓弹窗会话的生命周期补充（2026-12-03）

状态：已实施、未发布。本节补充第 6 条在离开页面、账户或网络切换与后台平仓时的行为，不改变「会话存在期间入口不能再次打开」与「承载提交钩子的组件保持挂载到提交结束」。

- **离开页面。** `PositionDialogHostGate` 真正卸载时（离开交易页或资产页、交易页的 `MarketReadyOverlays` 卸载）结束所有未确认的持仓弹窗会话，回到页面时不再无点击地重新弹出，也不再吞掉新的打开。已点击确认、请求仍在执行的会话不结束，而是标为 `detached`：宿主不再显示它，它继续占住自己的槽位，同类第二次打开照旧被忽略，直到原请求结束、调用 `endX(sessionId)` 释放。结束动作延迟一个微任务，并在同一宿主实例再次执行 effect 时取消，StrictMode 的模拟卸载因此不会误结束（`position-dialog-host-gate.test.tsx`）。`detached` 只管显示与占位，不让请求在离开页面后继续有效：承载提交钩子的组件随宿主一起卸载，执行中的请求按各弹窗自己的守卫处理（2026-12-03 按代码核对后更正；本条最初写成「由已卸载组件的闭包继续完成」，只对下面第三类成立）。请求结束时，已卸载组件的 `finally` 照旧调用 `endX(sessionId)` 释放槽位。
  - **全部平仓、反手：失败关闭。** 钩子卸载时生命周期失效，尚未交给交易所的请求在资产锁之后、REST 快照之后或 SDK 执行边界被拒，不发单，通知报告失败（全部平仓为 `Positions changed while this confirmation was open. Close and reopen it before submitting.`，反手为 `Trading data changed while this dialog was open. Close and reopen it before submitting.`）。已经交给 SDK 的订单保留交易所的实际结果；全部平仓成交后的「仓位已归零」复核也要求组件存活，卸载后结果停在「确认中」，由根级对账给出结局（`position-close-all-submit.test.tsx`「fails closed without sending when the owner unmounts during validation」「retains filled-order evidence and reconciliation when the owner unmounts before the SDK responds」；`position-reverse-submit.test.tsx`「invalidates an in-flight validation when the dialog unmounts」「keeps the actual … exchange outcome after its dialog owner unmounts」）。
  - **市价平仓：失败关闭。** 执行者是页面级 `PositionMarketCloseSubmitHost`，它同样随页面卸载：等待宿主注册的尝试与执行中的会话失败关闭，已发出的订单保留结果，对账中的会话交给根级 `OrderReconciliation`；会话不标为 `detached`，由宿主立即释放，不占槽位（ADR 0014「后续」2026-09-23、2026-09-24；`position-market-close-submit-host.test.tsx`、`position-market-close-submit-host-gate.test.tsx`）。
  - **限价平仓、TP/SL、逐仓保证金：在冻结的数据上继续。** 这三条提交路径（限价平仓的 `use-position-limit-close-submit.ts`，TP/SL 与逐仓保证金在各自弹窗组件里）没有生命周期守卫，请求继续执行，结果照旧走通知；但之后的检查读的是弹窗最后一次渲染时的实时数据（ref 不再更新，仓位快照停在卸载那一刻），再加上各自提交路径里的检查：限价平仓与 TP/SL 会再取一次 REST 快照，TP/SL 的标记价格与逐仓保证金的仓位快照有接收时间上限，超过即失败关闭。派发后卸载仍保留结果由 `position-tpsl-modal.test.tsx`「keeps placement feedback associated with its task after the dialog unmounts」与 `position-isolated-margin-modal.test.tsx`「keeps the scoped pending task and its result when the dialog controller unmounts after dispatch」覆盖；派发前卸载后继续执行只经代码核对与一次未提交的临时测试（限价平仓：卸载后仍发出订单），没有固定测试。这是未改变的已知缺口，不是要保持的行为：ADR 0014 2026-09-21 后续所说「离开交易页或投资组合页仍会卸载宿主，与决策里市价平仓的已知限制相同」只对全部平仓与反手准确，限价平仓（以及后来并入宿主的 TP/SL、逐仓保证金）不是失败关闭。
- **账户或网络切换。** 签名身份已解析（钱包会话不在解析中）且与会话的 owner 或网络不同，或钱包账户与签名账户不是同一个时，宿主结束未确认的全部平仓、反手与限价平仓会话；渲染时先把它们屏蔽，旧账户的确认面不会闪现。账户 A → B → A 后确认面不再无点击地重新出现。已确认的会话保持传给原组件，组件隐藏并保持挂载到请求结束。已确认的全部平仓、反手、TP/SL 与逐仓保证金会话（含 `detached`）不论 owner 与网络都占住自己的槽位：切到另一个账户或网络后，同类入口的打开被忽略，直到原请求结束并释放槽位；未确认的其他身份的会话照旧可以被新的打开替换（2026-12-04；此前另一个身份的打开会替换执行中的会话，承载提交钩子的组件随之卸载；`position-dialog-session-ownership.test.tsx`「ignores an open of %s while the previous identity's submitted session runs」「ignores an open of %s while the previous identity's detached session runs」）。这种会话占位期间全部平仓的入口禁用且不给原因（`position-close-all-action.test.tsx`）。TP/SL 与逐仓保证金不结束，继续显示各自已有的「交易数据已变化」状态。钱包会话解析中宿主什么都不结束也不屏蔽；全部平仓在此期间保持可见、`Close All Positions` 禁用、不加说明文字（此前会被隐藏）。已确认、还没发到交易所的全部平仓与市价平仓在解析期间由提交路径自己的身份核对失败关闭，什么都不发出（[移动端数据展示](mobile-data-presentation.md)「钱包会话解析中」）。限价平仓会话从此带打开时的 owner 与网络，提交目标取自会话而不是组件挂载时的实时 `clientKey`。市价平仓由常驻的 `PositionMarketCloseSubmitHostGate` 在身份确定变化时丢弃 `idle` 会话（确认中与直提尚未封存的都算），`validating`、`submitting`、`reconciling` 留给原尝试（`position-dialog-session-ownership.test.tsx`、`position-market-close-submit-host-gate.test.tsx`、`position-limit-close-modal.test.tsx`）。
- **TP/SL 确认后的身份或仓位变化。** 点击确认后即使账户切换或仓位归零，正文也保持同一个已隐藏的表单实例到工作流结束，不再换成新的状态弹窗、卸载正在提交的表单（`position-tpsl-modal.test.tsx`）。确认前的行为不变。
- **反手满足第 4 条。** 反手确认面打开期间按提交路径中关于确认对象本身的几项条件比较已确认的目标与实时数据（`getPositionReverseTargetStatus`）：仓位已平、方向已变、数量或保证金模式变化、市场绑定变化时，在展示值下方给出错误语气的提示（沿用限价平仓与市价平仓的同一组文案）并禁用 `Buy / Long` / `Sell / Short`；身份解析中、仓位快照加载中、失败或过期、市场加载中或读取失败时只禁用不加文字（市场目录没有「过期」这个状态）。禁用取自状态本身，不取自提示是否显示；展示的数值仍是确认时的目标，提交时仍要求完全相等。比较是实时的、不记录「期间曾变化」：实时仓位回到已确认的数量、方向与保证金模式时，提示消失、按钮恢复可用，与市价平仓的数量提示相同（`position-reverse-confirmation-controller.test.tsx`）。比较也只覆盖上面这几项：同币种的活跃 TWAP、仓位快照超过 60 秒、同市场待确认的订单或 TWAP，都只在提交时检查，届时失败关闭、什么都不发出，由通知说明原因（2026-12-04 按 Codex 只读审查更正；原文写成「同一组条件」）。尚未接受的 HIP-3 声明不属于这一类：确认面外层的 `PositionReverseDisclaimerGate` 实时读取接受状态，需要声明时显示的是声明而不是确认面，确认按钮点不到；提交路径再核对一次接受状态，只是市场信息还没加载等情况下的后备（2026-12-04 按独立复核更正，此前把它列在「只在提交时检查」里）。
- **第二次市价平仓。** 「会话存在期间忽略第二次打开」不变；被忽略的点击发一条信息通知 `Another Market Close is still in progress. Try again when it finishes.`（固定 ID，连续点击只保留一条）。签名账户无效时被拒绝的点击不发。反手、限价平仓、全部平仓、TP/SL 与逐仓保证金的同类忽略仍然静默，是已知缺口（全部平仓的入口在会话存在期间本身禁用，同样不给原因）。它在切换账户或网络后多出一种情形：上一个身份已确认的反手、TP/SL 或逐仓保证金请求仍在执行（或已 `detached`）时，新身份下同类的行与卡片按钮看起来可用、点击没有反应，直到原请求结束（2026-12-04 记录，见上面「账户或网络切换」）。
- **「平仓中」只属于发起的身份。** 行和卡片的平仓中状态（`usePendingPositionMarketCloseAssetId`）只在当前 owner 与网络等于发起会话的 owner 与网络时返回资产，另一个账户同 `assetId` 的行不再显示为平仓中（点击仍会被忽略并得到上一条通知）。
- **后台市价平仓不再占住全局弹窗。** 市价平仓会话与普通全局弹窗分开存放，只有确认弹窗可见（`presentation === "confirmation"`）时它才是当前弹窗；确认后（`dismissed`）或直提（`direct`）的会话在后台执行期间，充值、设置、Swap、发送、划转、手机同步与 Cmd+K 照常打开。直提打开不会关闭已经打开的资金弹窗，只有确认弹窗打开时才替换普通弹窗。每次开窗有自己的序号，资金弹窗「仍在关闭自己那一次开窗」的判断不会与市价平仓的开窗相等。交易引导自动打开的充值也可能在后台平仓期间出现。取代 ADR 0014「对账期间市价平仓会话仍占用全局弹窗槽位」这一后果（`position-market-close-session.test.tsx`、`global-modals-market-close-legal.test.tsx`）。

## 反手按新方向着色；提示推移确认按钮待决定（2026-12-07）

状态：已实施、未发布（分支 `fix/ui-audit-b4-position-card-reverse`，任务记录 [`2026-12-07-ui-audit-b4-position-card-reverse`](work-memory/sessions/2026-12-07-ui-audit-b4-position-card-reverse.md)）。只改展示：确认控件的名称、可用条件、提交值、上界与提交时机都不变。

- **反手确认按钮按新方向着色。** 与官方终端和下单确认一致：转为多（`Buy / Long`）用买入色，转为空（`Sell / Short`）用卖出色，取自下单按钮同一组变体（`getTradingCtaClass` / `getTradingCtaIntent`，`lib/ui/position-reverse-cta.ts` 选择变体）；原来固定为危险色。桌面（≥1001px）可用态按压与悬停同为 0.9 透明度（`min-[1001px]:active:not-data-disabled:!opacity-90`，只加在反手这一个按钮上），恢复基线「按压不比悬停更淡」；共享买卖 CTA（含下单确认按钮）桌面按压仍为 0.8，那是基线已有问题，不在本批修。`.claude/rules/style-ui-guide.md` 的 Button states 一般规则不允许在填充按钮上再叠加整按钮透明度类；这条按压类是有理由的局部例外：它只为保持基线「按压与悬停同为 0.9」的表现，共享买卖 CTA 仍用透明度表达悬停与按压（基线已有），等设计决定后一并改成状态色。禁用时两个方向都保持基线的中性禁用色（`bg-market-close-danger-disabled`、`text-market-close-muted`），悬停与按压不再变淡（`data-disabled:hover:!opacity-100`、`data-disabled:active:!opacity-100`），所以亮、暗两主题下静止、悬停、按压三态的对比度都不低于基线（基线禁用时按压会变淡）。名称仍是静态动词，`!transition-none` 保留。
- **提示推移确认按钮（待运营方决定）。** 居中的桌面弹层正文多出高度 h 时，确认按钮下移 h/2；手机抽屉贴底，按钮不动、标题上移。2026-12-07 实测：反手出现对象变化提示时按钮下移 38.5px，市价平仓 39.5px，限价平仓 29.75px（1440/1100/1001）；现货兑换出现部分成交提示时 Swap 按钮下移 33px（1440 与 390 都是居中弹层）。曾尝试两种稳定按钮的做法，都违反「不隐藏基线信息、常态不比基线高」的原则，已撤回、恢复基线：反手让提示占用强平价说明的位置（提示出现时说明被视觉隐藏）；现货兑换把警告叠进一个常驻槽位、一次只显示一条（同时成立的「最低金额」与「只能部分成交」、「余额不足」与「无流动性」只剩一条，常驻空槽在 390×450 把 Swap 按钮推出可视区）。要稳定按钮，只能为提示预留常驻空间或换位置，需要设计决定。
- **TP/SL 大额滑点提示**按其归属文档（[TP/SL 大额滑点提示](position-tpsl-slippage-warning.md) 第 6 节）放在滚动正文末尾，1440×900 与 390×844 下初始位于可视范围外（九点命中 0/9）；改位置要先改该文档，未改。
- **回归。** `position-reverse-cta.test.ts` 枚举两个方向的配色；`position-reverse-confirmation-modal.test.tsx` 渲染真实弹窗，断言两个方向的变体与语义 `intent`、桌面按压类、禁用态类与悬停/按压守卫、提示出现时强平价说明仍可见（说明及其子元素都没有 `hidden`、`aria-hidden`，没有 `invisible` / `hidden` / `sr-only` / `opacity-0` / `text-transparent` 类；内联样式按属性名逐条读，不得有 `visibility`、`display`、`opacity`、`color`、`-webkit-text-fill-color`、`filter`、`clip-path`，`background-color` 等其它属性不受影响）、提示不参与能否提交；`spot-swap-modal.test.tsx` 断言「最低金额 + 只能部分成交」「余额不足 + 无流动性」「地区受限 + 只能部分成交」三组都同时显示，且警告及其祖先没有内联隐藏（「祖先没有内联隐藏」这一项只在「地区受限 + 只能部分成交」这一组上跑）。浏览器（`test:browser:locale-dialogs`，Chromium，脚本改数据，协议 `hover()` / `mouse.down()`，从不点击确认）：
  - 反手在 1440、1100、1001、390 宽，en、ar、ru，经真实设置存储设定的深浅两种主题下，两个方向都读：多转空（BTC）与空转多（kPEPE）。每格先断言根类与弹窗表面色，再读按钮的实际填充色；静止、悬停、按压三态的对比度按计算出的填充与文字合成到弹窗表面，再乘上按钮与整条祖先链的透明度，并断言按钮与整条祖先链的 `filter` 都是 `none`、`mix-blend-mode` 都是 `normal`（`backdrop-filter` 不计），因为滤镜与混合模式能让按钮变淡而计算透明度仍是 1。断言：桌面可用态按压不低于悬停，亮色按压不低于基线 4.398:1；两个方向都由仓位变化触发禁用，三态都不低于基线静止值（亮 3.780:1；暗色浮点合成为 8.266:1，同一 Canvas 方法回读为 8.235:1，断言用后者；基线值在 `35cb02cbd` 的组件上量得）。三种对象变化提示（数量变化、方向变化、仓位已平）依次出现时，提示与强平价说明都过下面「提示文字可见检查」表里的文字级读取，再断言两者都在首屏九点命中 9/9；可用态的强平价说明也过同一读取。「首屏」指弹窗入场动画结束后、没有主动滚动弹窗时的位置。
  - Swap 在 1440×900、390×844、390×450，深浅两种主题，英文，三组组合下：先在任何滚动之前一次读完全部警告——`checkVisibility`（含 visibility 与 opacity）为真、盒非空、过下面「提示文字可见检查」表里的文字级读取、首屏九点命中，并记录读数时警告所在祖先链（弹窗的滚动链与文档）上没有已滚动的元素；然后逐条滚动进视野，断言九点命中 9/9。1440×900 与 390×844 另断言首屏 9/9，且文字不越出滚动容器（见表）；390×450 只断言滚动后可达，不比滚动容器，因为基线弹窗在这个高度本来就要滚动。夹具只为断言接入（盘口深度、地区受限由 URL 与窗口钩子注入），`spot-swap-modal.tsx` 与基线逐字节相同。
  - **提示文字可见检查**（`locale-dialogs.pw.ts` 的 `installTextReader`，三类文字共用同一个文字级读取）。这是样式级的保守检查，不是像素证明：它只断言下表列出的样式与几何读数，不断言文字在屏幕上的实际观感。

    | 项 | 内容 |
    | --- | --- |
    | 作用的文字 | Swap 每条应出现的警告；反手的对象变化提示（`role="alert"`）；反手的强平价说明（`role="note"`） |
    | 读取起点 | 每个文本节点自己的父元素，逐层向上。`visibility`、`filter`、`clip-path`、`mix-blend-mode` 与透明度读到根元素；行数截断、省略号与溢出几何只读到 `body` 之前，`body` 与 `html` 不查（弹窗打开时滚动锁会裁 `body`），所以 `body` 上的 `text-overflow: ellipsis` 不会被发现 |
    | 行数截断与省略号 | 从文字父元素到 `body` 之前的任一元素有 `-webkit-line-clamp` 或 `text-overflow: ellipsis` 即失败 |
    | 按轴的溢出裁切 | 横纵两轴分开判断；`hidden` / `clip` 的祖先按 padding box（去掉边框）判界，字符 Range 越出 0.5px 即失败；文字所在主体之内的元素在会裁切的轴上内容溢出也失败（判定条件是 `scrollWidth/Height > clientWidth/Height + 1`，1px 容差，与字符 Range 的 0.5px 容差分开）；`overflow-clip-margin` 不支持，只在读到的 `hidden` / `clip` 轴上出现非 `0px` 值时失败 |
    | `visibility` | 链上任一层计算值不是 `visible` 即失败 |
    | `filter` | 链上任一层不是 `none` 即失败（有意的代价：不会让文字消失的滤镜也算失败） |
    | `clip-path` | 链上任一层不是 `none` 即失败（同样的保守口径） |
    | `mix-blend-mode` | 链上任一层不是 `normal` 即失败（同样的保守口径；第五轮提交曾漏掉这一项，第六轮补回） |
    | 透明度乘积与字形填色 | 计算出的 `-webkit-text-fill-color` 的 alpha（未设置时等于 `color`）乘以从父元素起的透明度乘积，取所有文本节点中最低的一个，用未舍入的乘积比较，不低于 0.5（终端最淡的文字色 alpha 为 0.6–0.78；报错信息里的三位小数只供阅读）。这是一个门槛，不再要求满透明度：旧的外盒检查要求提示与说明的透明度乘积为 1，现在只加 `opacity: .9` 是通过的，这是有意的取舍 |
    | 首屏不越出滚动容器 | 只在 Swap 的 1440×900 与 390×844：字符 Range 不越出 `auto` / `scroll` 祖先的 padding box 0.5px 以上 |
    | 采样 | 反手：1440、1100、1001、390 宽 × en、ar、ru × 深浅两种主题，两个方向的可用态说明，加三种提示各自出现时的提示与说明。Swap：1440×900、390×844、390×450 × 英文 × 深浅两种主题 × 三组组合。只在 macOS 本机 Chromium 上跑 |
    | 不覆盖 | `mask`、`transform`、`font-size: 0`、`text-indent`、文字色与底色相同、九点命中测不到的遮挡、`overflow-clip-margin` 的非零值（只会直接失败，不按它计算边界）、其它浏览器引擎（WebKit、Firefox） |
  - 源码契约不覆盖、由浏览器断言兜底：样式表按 `[data-reverse-cta="buy"]` 覆盖可用态填充，由反手用例的「实际填充色」断言拦下。仓位卡头部与盈亏列的类现在由 `mobile-position-card-header-contract` 按完整白名单比对（`dark:[flex-wrap:nowrap]!` 这类任意属性也会被拒），契约同时用 TypeScript 语法树读源码（不用正则）：文件里唯一的 `MobileDisclosureHeader` 起始标签的全部属性里没有展开属性、`className` 正好是 `MOBILE_POSITION_HEADER_GRID_CLASS` 这个标识符（没有 `cn()` 包裹），盈亏列同样正好绑定自己的常量，两个常量的初始化值都是单个字符串字面量（不允许拼接、模板或函数调用）且各只被引用一次，`MobileDisclosureHeader` 以原名具名导入、导入路径解析到 `components/trade/mobile/mobile-disclosure-header.tsx`；读不懂的写法直接失败，同义的内联回调等其它属性改动不影响它；`account-tables` 长数据用例继续兜底。契约不读 `MobileDisclosureHeader` 自己合并进来的类，那部分只由浏览器用例看到。
  - 已知采样边界（不补测试）：桌面按压只在 1001、1100、1440 宽采样，只在其间某段宽度（例如 1020–1050px）生效的规则可以让按压回退而不被发现（复审在 1024px 读到 3.807）；≤1000px 触摸视口的按压没有设门槛（把按压改成 0.65 不会变红），第二轮复审量到那里优于基线。

## 普通入口只减仓补充（2026-09-21）

本次修复为普通入口只减仓增加 `sizeForOrder` 确认来源：显示和发送使用相同基础币字符串，百分比/单位转换不会经金额舍入反算增减承诺量。提交守卫对最新仓位重新判断，原确认数量超出最新容量时拒绝而不静默缩单，仓位增长不扩单。此补充仅声明只减仓数量链路，不将其他尚未核对确认面的状态升级为已验收。

## 全局通知实施补充（2026-09-21，取代早期反馈实现描述）

状态：已实施、未发布。第 6 条的静态确认按钮、立即退场和提交所有权继续生效；结果展示采用 [ADR 0019](adr/0019-global-trading-notifications.md) 的一个全局 Sonner 堆叠。`OrderToast` 现在只是自定义内容，不再有独立定位或计时器。交易任务在请求开始即建立 pending，后续状态更新同一带 owner/env 的任务；部分、未知、失败和取消不再按普通三秒提示消失。

以下内容取代第 6 条及例外表中对应的早期实施细节，不改变其中尚未完成的确认数量审查：

- 普通下单、市价/全部/限价平仓、反手、TP/SL、逐仓保证金与现货兑换统一进入任务反馈。全部平仓列出逐市场结果；后台仅有 filled 状态但无完整数量证据时显示「已成交，数量未核实」，不宣称完全成交或仓位归零。
- 撤单、改单、TWAP 终止使用原 pending action 的稳定 ID。来源列表和全局对账都写同一任务，离开列表不丢最终反馈；局部提示行仍有原挂载/身份守卫。迟到结果留在原账户任务，当前新账户不显示；不再因局部组件已经卸载而丢掉明确失败，也不从 pending 记录消失推定成功。
- 杠杆、保证金模式、账户模式与推荐动作使用带身份任务。成功仍以实际调用应用的值为准；该迁移没有增加持久化恢复或改变 no-op/失效请求规则。
- TP/SL、逐仓保证金不确定结果在 2026-09-21 迁移时改为常驻；2026-09-22 按用户要求，与推荐等 OrderQueue 未确认/部分/失败/取消结果统一改为前台显示三秒。此修订也取代例外表中推荐未确认常驻的时长说明。保留资产占位和原核对指引；资金/工作流没有终态证据时不能因为通知隐藏而自动变为成功。当前时长由[全局操作通知规范](trading-notifications.md)维护。
- pending/confirming 通知可软隐藏，状态推进再出现。关闭通知不取消、解锁或重发请求。成功到 Sonner 最前台才启动默认五秒计时；任务表不是执行 FIFO 或完整历史。
- 资金弹窗继续保持打开到请求结束。划转/发送失败关闭后保留既有重试草稿规则（2026-09-29 起发送结果不明时不保留草稿），充值广播前失败回到表单；金库/质押核验面、API 钱包一次性密钥面保留。资金恢复提醒与 CCTP 通知共用全局宿主，不等于它们全部使用 OrderQueue。

恢复范围、时长例外、语言重译与回归入口以[全局通知规范](trading-notifications.md)为准。实际检查见[交付任务记录](work-memory/sessions/2026-09-21-global-sonner-notifications.md)；此次补充不表示已执行真实交易、真实钱包或真机验收。
