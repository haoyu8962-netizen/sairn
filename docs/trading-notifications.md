# 全局操作通知规范

状态：2026-09-21 已实施，尚未发布；本次验证结果与限制由[交付任务记录](work-memory/sessions/2026-09-21-global-sonner-notifications.md)保存。本文是当前 Reference，取代[交易反馈审查](trading-feedback-review.md)中双宿主、平仓无即时反馈等旧实现描述；旧审查和官方观察保留为历史证据。决策与备选方案见 [ADR 0019](adr/0019-global-trading-notifications.md)。

2026-09-22 时长调整：按用户要求，未确认、部分成交、失败和取消结果改为前台显示 3 秒后自动隐藏；正在提交/确认中的进度继续常驻。范围与验证见[三秒结果通知任务](work-memory/sessions/2026-09-22-notification-result-timeout.md)。

2026-09-22 生命周期修复：对[残留通知审查](work-memory/sessions/2026-09-22-stale-submitting-notification-review.md)发现的重复展示与旧 pending 常驻，增加可取消发布、展示实例失效订阅和迟到节点清理；关闭提示与结果同批到达时也分别管理新旧展示。实现与实际验证范围见[修复任务](work-memory/sessions/2026-09-22-notification-lifecycle-fix.md)，尚未发布。

## 目标与非目标

用户发起的操作要有连续、准确、属于当前账户的反馈。一次请求从等待到最终结果使用同一任务，离开交易页不丢失已记录的反馈。未知不能显示为失败，接受不能显示为完整成交，成交不能自动推导为仓位归零。

通知只负责呈现。它不是交易所的执行队列、自动重试器或完整交易历史，也不替代订单列表、成交历史、资金账本和恢复面板。原有签名、数量上限、资产锁、资金守卫、持久化事实和对账保持各自职责。

## 唯一宿主与入口矩阵

[AppToaster](../apps/terminal/src/components/app-toaster.tsx) 在应用运行时浮层中稳定挂载，组合一个 [Toaster](../apps/terminal/src/components/ui/sonner.tsx)、订单通知 gate、`CctpDepositTrackingNotifier`、`PrivyFiatFundingHostGate`（只渲染已经由充值弹层加载好的银行卡购买宿主，自己不发起加载）与 `FundsActionRecoveryHost`。gate 只在当前 owner/env 存在未隐藏任务时按需加载 [OrderNotificationHost](../apps/terminal/src/components/trade/order-notification-host.tsx)。首次加载期间队列保留最新结果，宿主加载并发布通知后才开始成功展示计时。它不依赖交易页、选定市场就绪或桌面/移动交易布局。订单宿主及两个资金桥向同一个 Sonner 容器写内容，不各建固定定位容器。

| 入口 | 当前反馈 | 对账、刷新与保留边界 |
| --- | --- | --- |
| 普通市价、限价、触发单、Scale | `useOrderSubmit` 建立带 owner/env 的任务；校验后的提交、待确认、部分、失败及最终结果原位更新 | `useTrackedOrder` 关联 queueId、cloid 与 pending 记录；后台 WS/REST 更新同项。刷新可从仍保存的 pending order 恢复 |
| TWAP 创建 | 同一任务呈现提交、待确认、未确认及已核实结果；后台历史分别显示等待触发、已完成、已终止或已停止，不一律称运行中 | `useTrackedTwapOrder` / `TwapReconciliation` 从保存的 intent 恢复。这里报告创建请求的确认，不是每笔分片的持续执行进度或完整 TWAP 历史 |
| 单仓市价、全部平仓 | 点击后即创建 pending；弹窗立即退场。全部平仓一张任务卡包含可滚动的逐市场结果 | 新 pending 记录保存批次与子项 metadata；同步回包和后台对账关联同一任务。只有原提交路径取得完整成交和新仓位快照证据，才能称全部仓位已平 |
| 限价平仓、反手 | 同一带身份任务承接 pending、blocked、confirming、partial 与最终结果 | 跟踪器关联 pending order；挂单已接受和完整成交分别显示，不把限价委托当成已经平仓 |
| 持仓 TP/SL | 点击即 pending；更新、部分失败、未知及守卫拒绝更新同项 | 实际补单关联 pending order；取消后补单失败等工作流结果不能仅凭订单创建成功推导整段操作成功。资产占位保持；持久恢复依赖已有订单记录，不承诺重放完整工作流 |
| 逐仓保证金 | 点击即 pending；确认、明确失败或不确定结果更新同项 | 普通保证金请求的反馈仅内存保存，没有新增刷新恢复或后台确认来源；未知需按现有指引核对 |
| 撤单、改单、TWAP 终止 | claim 时创建同 ID 任务；提交、等待新快照、未知、明确失败和最终确认原位更新 | `pending-trading-action` 仍是真值；全局对账用新鲜订单/TWAP 快照确认。离开列表不丢结局；该 action store 未持久化，不承诺刷新恢复这些操作 |
| 现货兑换 | 点击即建立 scoped 任务，关联实际 spot 订单；部分成交与未知显示 3 秒 | 使用普通 pending order 恢复。表单卸载不阻止原任务接收结果；不把请求成功当作全部兑换成交 |
| 账户模式、杠杆、保证金模式 | 点击即 pending；语义成功/失败更新原任务，成功使用实际应用值 | 仅内存反馈；没有新增持久化动作或对账。无变化/已失效的操作沿用原执行约定，不生成虚假成功 |
| 推荐码录入、创建与奖励领取 | 同 ID pending、成功、未知或失败；成功保留既有较长时长 | 仅内存反馈；未知继续提示先刷新推荐数据再签名，不自动重试 |
| 划转、发送、提现、充值弹窗 | 沿用标准 Sonner 结果通知；资金弹窗保持打开到请求结束，外部钱包保留 `Confirm in wallet`；划转、发送、提现结果不明为常驻警告 | 保留尝试对象身份、草稿与资金守卫；未统一改成 OrderQueue。广播前失败的充值可回到表单；提现没有新增本地持久待处理列表 |
| CCTP 充值转发 | 标准 Sonner 同 ID loading → 转发已提交 / 明确失败；带区块浏览器链接 | ID 含 env、owner、source hash；从已有 CCTP 跟踪记录恢复。弹窗打开时让位给原转发页；转发提交不等于 HyperCore 已到账。外部钱包充值在弹窗里以「状态未知」结束且跟踪记录已保存时，弹窗的提示用同一键的 ID 交接给页面通知器，之后的结果原位替换它，不再并存；重开弹窗时它被隐藏并视为已关闭；例外见 [CCTP 充值](cctp-deposits.md)（2026-12-01） |
| 银行卡购买 USDC（Privy 入金，默认关闭，[ADR 0034](adr/0034-privy-card-funding.md)） | Sonner custom 卡片（`PrivyFiatFundingNoticeCard`）：服务商确认为成功但不声称到账；主网的已提交与状态未知带未知状态符号并常驻；确定没成交、购买窗口无法加载、会话已不能付给发起时的钱包（单独一条「钱包会话已变化」）为错误；SDK 报告已有流程为警告并提示刷新页面；购买入口的占用在 `fund` 结束或 Privy 的窗口关闭时释放；用户退出静默；测试网沙盒的结果只说明没有扣款、不会到账，不常驻 | 与订单通知同一套生命周期：结果按尝试保存发起时的 owner/网络、结果和钱包类型，记在 `use-privy-fiat-funding-store` 里，由 `PrivyFiatFundingHost` 展示，宿主重新挂载后仍在；自动关闭的通知只在排在最前时计时，计时中每次发布给 Sonner 的时长不变，所以 Sonner 因悬停或页面隐藏记下的剩余时间不会被切语言时的重新发布缩短；每次展示是带不可逆失效状态的展示实例，内容在渲染时核对展示实例、当前 owner 与网络并原位翻译，不符时不呈现、结束自己的展示实例并关闭自己的 Sonner ID（覆盖先撤下、后插入；Sonner 随后报告的移除不会被当成用户关闭）；别的身份为当前时结束展示，回到该身份用新实例再显示，迟到结果记在原 owner 名下；宿主卸载时结束全部展示。购买窗口无法加载的提示由发起一侧发布，同样在内容层核对身份，但不恢复。只在内存里：刷新后不恢复，也没有服务商之后退款或拒付的监听。真实 Sonner 的时序测试见 `privy-fiat-funding-host.test.tsx`、`privy-fiat-funding-host-gate.test.tsx` |
| 邮箱钱包自动充值 | 原控制器与标准 Sonner 进度/结局，稳定 ID 包含 env/owner | 原自动充值重试、恢复及路由守卫不变；并未迁入 OrderQueue |
| 金库、质押恢复 | `FundsActionRecoveryHost` 的待核验/损坏记录提醒使用 Sonner custom；`Review` 仍打开专用核验面板 | 资金 marker、账本/新状态核验、锁与两步清理确认保留；切身份只撤显示，不清 marker。合法 marker 按当前身份筛选；无法归属的损坏存储用通用锁定提醒，不猜 owner。提醒不能用普通关闭代替核验 |
| 金库、质押执行；API 钱包 | 保留核验步骤及原结果通知；API 钱包保留一次性密钥展示/保存面板 | 不将私钥、签名核验或需要用户决策的恢复步骤改成短 toast |
| 复制、CSV/图片导出、语言/设置、钱包连接等 | 保留标准 Sonner 短提示，共用位置与堆叠；提交前未建立任务的局部校验也可用短提示 | 不进入订单状态机。这些工具提示不是可回放的账户任务，不能将本次迁移理解为所有历史 toast 都有 owner/env |

批量撤单逐项读回包（2026-10-31，P2 B13，对照官方 `_5` 的逐项计数）：`statuses` 全为 `success` 时照旧等新快照确认后报「已取消」；`success` 与 `{ error }` 混合时 SDK 抛 `ApiRequestError`，`getPartialOpenOrderCancel` 从它的 `response` 逐项解析，通知立即为 `partial`（`countMode: canceled`，计数行 `已取消 n/总数 · 请核对委托`，附各项交易所原文），挂起锁经 `narrowOrderCancellation` 只保留已撤成功的订单直到快照确认，并把计数与各项原文存进这个挂起动作（`partialResult`），失败的订单立即释放、桌面选择里只去掉已撤成功的。之后的通知都从动作里的事实生成，不看屏幕上还剩什么通知：快照确认时，通知若还在就保持（或恢复为）`partial`，用户已关闭或已自动消失的不重开，也绝不改写成「已取消」；确认超时转为未确认，计数与原文保留；超时后新快照确认了已撤订单，再恢复为 `partial`。全部失败、顶层 `err`、单项错误覆盖整批以及状态数与提交数对不上的错误回包，仍按原来的失败处理（释放全部订单，`failed`）。官方另把超过 100 个的撤单分批发送、全为非触发单时加 `f: true`，本终端未做。

结果不明的撤单（2026-11-12，审查记录 P2-9；同日第二轮审查修订）：「不在委托列表」不区分被取消与已成交，所以只有交易所逐单明确回 `"success"` 的撤单（整批 `statuses` 全为 `"success"`，或部分受理里回 `"success"` 的那几单；认不出的形状一律不算；挂起动作带 `accepted`，由 `markOrderCancellationAccepted` 写入）才在新快照里消失即报「已取消」。回包认不出（仍为 `awaiting`、不带 `accepted`）或请求结果不明（`markOrderCancellationUnconfirmed`）的撤单，订单消失后先经 info `orderStatus` 按 oid 各查一次（权重每单 2，每个动作最多查 10 单，查询期间不重复发起，失败不重试）。查询返回时读本页最近一次收到的有效 `openOrders` 快照（订阅为 `active` 且未过期时才记下，带所属的 owner 与网络；快照之后失效或断开时这份记录不会清空，也不带新鲜度判断），只有它属于同一 owner 与网络、且订单在其中又出现了，才不下结论，按原流程继续等待；动作已经结束（被释放或重置）时迟到的结果什么也不做。否则逐单分为已取消（`isCanceledOrderStatus`）、已成交（`filled`）、未知（查询失败、`unknownOid`、`open`、`triggered` 等）和未查询（超出 10 单上限）四类，只有每一单都确定时才下结论：

| 逐单结果 | 通知 |
| --- | --- |
| 全部已取消 | `success`「已取消」（部分受理的照旧为 `partial`） |
| 全部已成交 | `failed`「委托在取消前已成交，请核对持仓」 |
| 已取消与已成交混合，没有未知与未查询 | `partial`，计数为已取消数/总数，文案同上 |
| 有任何未知或未查询，且其中有 `open` 或 `triggered` | `unconfirmed`「未能确认取消。重试前请检查当前委托」（沿用 15 秒超时的文案，不声称订单已消失） |
| 有任何未知或未查询，其余情况 | `unconfirmed`「该委托已不在当前委托中。重试前请核对成交记录」 |

挂在同一订单上的改单只在撤单确认为已取消时才被告知「修改后的委托已被取消」，其余情况按原逻辑报「修改后的委托已不在当前委托中」。官方终端在结果不明时不报「已取消」、只单独识别 `Order was already canceled or filled`，本终端多做一次查询以给出确定结果。TWAP 终止同理：SDK 0.33.3 只识别三种错误形状、不验证成功形状，所以 `useTwapCancel` 保留回包，只有 `{ status: "ok", response: { type: "twapCancel", data: { status: "success" } } }`（`isConfirmedTwapCancelResponse`）才写 `accepted`（`markTwapCancellationAccepted`），其余回包与结果不明的请求一样标为未确认。被受理的终止在 TWAP 离开活动列表时报「已终止」；其余的先释放资产预留，再按 `userTwapHistory` 里同一 `twapId` 的终态判断：`terminated` 报「已终止」，`finished` 报 `failed`「TWAP 在终止前已完成」，`stopped`、`error` 为中性的 `unconfirmed`「TWAP 已不在运行中。重试前请查看 TWAP 历史」。历史推送晚于活动列表是正常时序：还没有终态时每秒重读一次，最多等 `TRADING_ACTION_CONFIRMATION_TIMEOUT_MS`（15 秒），之后才给中性结论。只采用同一 owner（历史推送里的 `user`）与网络的历史；等待任务归当前挂载的 `TwapReconciliation` 实例所有并记下它的 owner 与网络，宿主卸载或身份切换时定时器与去重状态一并清掉，回到同一身份的宿主实例从自己收到的历史重新开始，不会被旧实例拦住，也不会把旧网络的操作按新网络的历史下结论。等待结束仍是中性结论、而任务本来就是未确认时，只更新文案、不带 `status`，用户已经关掉的未确认通知不会被重新弹出；得到 `finished` 或 `terminated` 时照常显示新结论。订单撤单的中性结论，以及「结果不明、订单或 TWAP 仍在活动列表里」的释放分支同样处理（`settleUnconfirmedTradingActionFeedback`；部分受理的计数与拒绝原文随文案一起保留），任务当时不是未确认（例如确认中）时照常显示为未确认。未确认的改单在新快照显示订单未变时的释放也同样处理：任务已是未确认时只更新文案，用户已关掉的通知不重新弹出；「修改后的委托已不在当前委托中」带来新事实，照常重新显示。已知边界：TWAP 结果不明的终止在等历史时，宿主切走身份（或卸载），挂起动作留在本页内存里，回到同一身份的交易页时重新开始等待，刷新页面后挂起动作随内存一起消失、只留下当时的未确认通知。

## 任务身份、生命周期与恢复

[queue store](../apps/terminal/src/stores/use-order-queue-store.ts) 保存稳定任务 ID、必填 `owner` / `env`、状态以及可选展示 metadata。owner 规范化为小写，宿主只显示当前 owner/env；自定义内容在渲染时再次核对身份。A 的迟到回包可以完成 A 的记录（提交回包与内存里的撤单、改单动作；有 Web Locks 时，本页放锁后才返回的轮询回包不写入，由重新持锁的页面结算），但不能给 B 显示通知；切回 A 时仍可显示尚未关闭的 A 任务。后台普通订单/TWAP 不再因 queue 是否可见而另发无身份 Sonner 通知。

- Sonner 的展示实例与逻辑任务 ID 分离。隐藏后重新显示使用新展示身份；退出动画及延迟关闭回调必须核对原展示身份，不能删除切回账户后重新展示的任务。
- Host 对 Sonner 的发布使用可取消 microtask，Effect 重放时被清理的 setup 不创建通知。展示实例拥有不可逆的 active 状态；内容用 `useSyncExternalStore` 订阅失效，并用 queue 单项订阅读取当前结果。失效、已隐藏、身份不符或任务消失时立即不呈现内容，同时关闭自己的 Sonner ID，覆盖库先关闭、后插入的异步竞态，并清理外层占位。
- 自定义按钮、Sonner 关闭与自动计时共用展示身份及任务引用守卫。获准关闭时先同步结束当前展示实例，再软隐藏/移除任务；若结果在同一 React 批次到达，会创建新展示，不复用仍在退出的 ID。关闭未获准的旧回调不能先调用无条件 `toast.dismiss`。
- `pending` / `confirming` / `unconfirmed` 的关闭是**软隐藏**：保留任务，不解除锁、不删除 pending 记录、不取消请求，也不重发。状态推进时同项重新显示；仅同步未变化的阶段不能把已关闭提示反复打开。
- `partial`、`failed`、`canceled` 可手动移除可见任务，也会在前台显示 3 秒后自动移除。`unconfirmed` 的自动关闭沿用软隐藏，避免未变化的对账反复弹出提示。交易事实仍在各自业务存储里；后续有已核实的新事实时，对账可以恢复同一逻辑任务通知。这里没有通知收件箱或「重新打开全部已关闭通知」入口。
- 带状态的更新清除旧 error、outcome、计数、message 与仓位归零标记，再写入新结局；纯 metadata 更新不改变状态或软隐藏。成功不能残留旧的超时错误。
- 状态先后（2026-12-01，C 路审计 C-03）：订单对账从 `orderUpdates` 与 info `orderStatus` 两路收到的状态都带交易所的 `statusTimestamp`，`resolve` 把状态与时间一起写进该子单的持久记录。协议终态（`open`、`triggered` 以外的状态）不会再被任何来源改回 `open` 或 `triggered`，包括没有时间戳的旧记录；两边都有时间戳时较早的回报被忽略，同一毫秒按历史订单的阶段排序（`shouldReplaceHistoricalOrder`），认不出阶段的状态按到达顺序。同一状态的回报如果带来更晚的时间戳，只把该子单的时间戳推进（并持久化），这样之后到达的更早的不同状态仍会被忽略。这样一条迟到的 REST 旧回报不会把已成交的子单退回未成交，批次在其余子单成交后照常结清（`pending-order-store.test.ts`、`order-reconciliation.test.tsx` 的 `close-all-reconciliation-ignores-late-older-rest-state`）。
- 跨标签页（2026-11-12，审查记录 P2-11；同日第二轮审查修订）：pending order/TWAP 记录存在 localStorage，经 `storage` 事件同步到同源的其他标签页。同一时刻只有一个标签页对账一条记录，由以记录 ID 命名的 Web Lock（`sairn-pending-order-owner-v1:<id>`、`sairn-pending-twap-owner-v1:<id>`，`exclusive`）决定：发起的标签页在 `add` 时请求它；没有持锁的标签页把记录放进 `activeSubmissionIds`（对账跳过，不建镜像通知、不轮询、不按 `orderUpdates` 解析）。只有能服务这条记录的标签页才排队等锁：`OrderReconciliation` / `TwapReconciliation` 挂载时经 `serve` 报出当前的 owner 与网络，与记录一致才排队；等到锁时再核对一次记录还在存储里、身份仍然一致，否则立即放锁、不再排队；已持锁的标签页身份变得不符时放锁并把记录挡回去，让同账户的等待者接手，但这条记录还在本标签页发送中（提交钩子的 `markActive`）时不让出。每个在 `await` 之后写入共享记录的步骤先用 `owns(id)` 确认这条记录仍归本页对账（记录还在本页的 store 里，且没有因放锁而被挡回），不再归属就什么也不写：订单轮询的 `orderStatus` 回包在 `resolve` 之前检查；TWAP 协调（`coordinateTwapReconciliation`）在发起时已 `markActive`，按「发送中不让出」的规则锁一直由本页持有，所以不另加检查；撤单与 TWAP 终止的挂起动作只在本页内存里，不跨标签页共享，由它们自己的动作身份核对把关；提交钩子（`use-tracked-order`、`use-tracked-twap-order`）回包后的写入发生在发送中，锁同样不会让出。本页把锁交给别的标签页之后，那条记录被接管页结算并删除时（本页经 `storage` 事件看到它从挡住的记录中消失，`takeRemovedElsewhere`），本页为它建的仍是 `pending` / `confirming` / `unconfirmed` 的通知直接撤掉：结论由接管页给出，本页没看到结果，不画成成功或失败，也不另建一条中性通知；本页自己结算或删除的记录不受影响。本页放锁把记录挡回时（断开、换账户或网络），如果这条记录来自本页的市价平仓（`origin.sessionId` 与本页当前会话一致），本页同时释放该会话（`releasePositionMarketCloseSession`），不再挡住本页的全局弹窗；通知保持「确认中」，不下结论；仍在发送中的记录不释放，别的标签页的记录与之后新开的会话不受影响。记录被接管页标成未确认（记录还在，多了 `unconfirmedAt`）时，本页那条仍是 `pending` / `confirming` 的通知改为未确认：这是状态推进，与本页自己超时一样，用户关掉过的也会重新显示一次，之后未变化的同步不再弹出；已经显示结果的通知不改。TWAP 同样处理。自己发起的记录如果在锁授予之前本页已切换身份、且已不在发送中，授予时立即放锁并挡回，让同账户的标签页接手。浏览器在标签页关闭或崩溃时释放它的锁；接管的标签页解除阻塞后，会用已缓存的 `orderUpdates` 重新核对（已超时的记录不再轮询，只靠这一步拿到之前收到的成交）。锁请求本身失败时，本标签页照旧对账；没有 Web Locks 时保持原行为（每个标签页都对账；这时另一个标签页先结算并删除记录，本页的市价平仓会话与「确认中」通知没有人收尾，是原有行为）。已知边界：没有任何能服务这条记录的标签页在线时（全部断开、换了账户或网络），记录不建通知、也不按超时转为未确认（发起页自己的市价平仓会话已在放锁时释放，不随记录一起等待），最多保留 24 小时（`ORDER_RECONCILIATION_MAX_AGE_MS`、`TWAP_RECONCILIATION_MAX_AGE_MS`）：期间只有同账户同网络、打开着本应用任一页面的标签页会对账并给出结论（对账宿主挂在应用根部，不限于交易页）；超过 24 小时仍未恢复的记录会被任何打开着本应用的标签页（不论账户）在启动或新增记录时清理，之后不再有通知（`lib/trade/pending-submission-tab-ownership.ts`，`pending-submission-tab-ownership.test.ts`）。
- 可见任务列表仅在内存中。刷新只恢复仍存在且校验通过的 pending order/TWAP；不会重放已经完成、没有 pending 事实的通知。恢复 ID 使用原 queueId，否则使用 `reconcile-<submission id>`。
- pending order 的 `feedback` 是**可选展示 metadata**，不是真值。HTTP 已知的子项结果会随之保存；字段缺失或 schema 无效时忽略 metadata，保留合法的 pending 跟踪事实。旧记录只显示通用 Order、现有状态和可证明的计数/编号，不编造市场、方向、价格、请求量或成交量。
- 任务存语义消息或稳定反馈代码，由订阅 Lingui 的内容组件翻译；切语言不创建新任务或重发请求。错误按 [ADR 0024](adr/0024-translate-action-errors-at-render.md) 保存语义：已知的交易所拒绝文案翻译并保留交易所给出的数值，未知的逐字展示、不截断；我们自己的、SDK、网络与钱包错误不原样展示，按稳定代码或本地化描述符翻译，识别不了时显示通用或调用方兜底文案。标准 Sonner 短提示不等于全量可重译任务；CCTP 对仍显示的终态另有原位重译逻辑。邮箱自动充值的控制器回到 idle 后，残留短终态通知不会因语言切换再次重译；本次没有把这些短提示改成持久语义任务。

## 结果语义与批次明细

| 可用证据 | 允许显示 | 不能推导 |
| --- | --- | --- |
| 订单接受/挂单成功 | Accepted / Placed 等对应结果 | 已成交、已平仓 |
| HTTP 回包包含实际成交量且等于请求量 | 子项 Fully filled；`countMode: filled` 可计入「完全成交」数量 | 仓位一定归零、关联委托一定已撤销 |
| HTTP 实际成交量小于请求量 | Partially filled，保留实际量 | 将后续只有 filled 状态的推送补成请求全量 |
| Scale 全部 GTC 子项已接受，部分立即成交、其余挂单 | 提交成功；成交摘要仍显示已证明的进度和均价 | 整批已完全成交，或把正常挂单进度当作提交异常 |
| 有匹配 cloid 的单主单 `Ioc` / `FrontendMarket` 部分成交证据，后续普通 `canceled`（包括已绑定同批 TP/SL 的普通取消） | 保留部分成交；未成交余量和随父单取消的已绑定附属委托不追加整单取消错误 | 无证据或无附属绑定时忽略取消，或隐藏 `marginCanceled`、拒绝和未知等异常 |
| 带 TP/SL 的市价或限价单，已核实执行摘要为部分成交 | 在部分成交摘要下追加一句中性规则：附带 TP/SL 只在订单完全成交，或剩余部分因保证金不足被取消时才会下达，并提示检查持仓的 TP/SL | 只写「完全成交后才下达」而漏掉保证金不足的例外，声称 TP/SL 已生效、已取消或已按成交量缩小，或对未携带 TP/SL、完全成交、失败的结果显示该句 |
| WS / REST 只有 `filled`，缺少完整数量证据 | 顶层 Filled；子项 `filled-unverified`，显示 Filled (quantity unverified) | 子项 Fully filled 或虚构完全成交计数 |
| 拒绝、取消、未知混合 | 逐项区分 rejected / canceled / unknown；汇总 partial 或对应结局 | 顶层 `ok` 代表整批成功，或未知等于拒单 |
| `normalTpsl` 批次的父项（首项）为 `error`，附属项为 `waitingForFill` / `waitingForTrigger`（2026-11-19） | 不按回包计数，转入既有确认中，按 `cloid` 查询，两分钟内查不到转为结果待确认；查到父项 `rejected`、附属项 `open` 时为部分受理并带批次拒绝说明 | 「部分受理 2/3」：等待标记不证明附属单已受理，官方文档没有说明父项报错时附属项如何回填；也不直接判整批拒绝 |
| 完整成交加原提交路径取得的新账户仓位快照确认 | All positions closed | 后台 orderStatus 单独提供同样结论 |

`acceptedCount` 是兼容既有提交器的字段名，渲染必须按 `countMode` 分辨「已接受」与「完全成交」。全部平仓使用 filled 模式；后台无法证明成交量时不输出虚构的 X/Y 完全成交计数。后台对账不设置 `positionsClosed: true`。通知不承诺清理 TP/SL，不扩大确认范围，也不对整批自动重发。部分成交的 TP/SL 提示依据 [官方 TP/SL 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/take-profit-and-stop-loss-orders-tp-sl)：父单完全成交，或部分成交后因保证金不足被取消，附带 TP/SL 才会下达；其余部分成交后取消会连同附带 TP/SL 一并取消。通知只陈述这条规则，不推断某一笔的附属单状态（保证金不足的分支在提交时无法区分），因此不写「已取消」，也不写成「只有完全成交才下达」这种省掉例外的绝对说法（2026-09-23 [对抗审查](work-memory/sessions/2026-09-23-claude-eight-commit-adversarial-review.md) F3 更正了最初的文案，修复见[任务记录](work-memory/sessions/2026-09-23-market-close-attempt-sealing-fix.md)）。2026-09-23 核对官方终端英文文案，官方部分成交通知只有 `Partially Filled`，没有这句规则；这是本终端在官方文档基础上补充的说明，沿用部分成交的 3 秒时长。

Scale 的成功只代表全部子项已受理，与 `execution.completeness` 的即时成交进度独立；拒绝、取消、未知子项仍按原异常/核对路径处理，`confirmationMode: filled` 不放宽。普通单笔 IOC 有效 HTTP 回包后会结束 pending 跟踪；取消与已知部分成交并存的规则适用于仍需对账或恢复的记录。只有摘要生成时根据实际 `tif: Ioc` 或 `FrontendMarket`、真实回包量价与 oid、提交 cloid 绑定的 `partialIoc` 证据可以识别余量取消；正常 TP/SL 分组会同时保存已校验的附属 cloid，后续必须先以 cloid 匹配主单的普通 `canceled`，同一可信部分成交批次中的已绑定附属普通 `canceled` 才按正常附属取消处理。`marginCanceled`、拒绝、未知、无附属绑定和缺失/损坏证据仍保持保守错误提示，不凭 `orderType: market` 猜测。

## 展示、时长与可访问性

所有浮动反馈共用 Sonner 的一个堆叠，沿用库默认 `visibleToasts = 3`，标准提示和 custom 任务共同占用这个数量。折叠时后方内容不透出；批次市场明细限制高度、允许滚动。堆叠不是一张独立可滚动的全部操作历史表。

| 内容 | 时长与关闭 |
| --- | --- |
| OrderQueue 成功 | 默认 5 秒，**只有成为 Sonner 最前台通知时才启用有限计时**；未到前台时为 Infinity，不按后台完成时间提前移除。业务可指定 `successDurationMs`，推荐动作沿用 10 秒 |
| OrderQueue 未确认、部分成交、失败、取消 | 默认 3 秒，同样只在 Sonner 最前台启用有限计时；自动关闭与手动关闭使用相同软隐藏/移除规则，不影响后台对账或业务锁 |
| OrderQueue 提交中、确认中 | Infinity；手动关闭遵循上述软隐藏规则，不影响业务锁 |
| 普通标准通知 | 默认 3 秒；保留各调用方既有覆盖值，不能把所有资金提示统一描述为 10 秒 |
| 提现/充值等已有资金结局 | 相关调用方显式配置的 10 秒保持；状态未知/已广播失败等原有常驻策略保持，划转与发送的状态未知自 2026-09-29 起同样常驻 |
| CCTP | forwarding 和明确失败常驻；转发已提交 10 秒；切账户/环境撤掉原身份的展示 |
| 资金恢复提醒 | 常驻且不允许划走关闭；通过 Review 与既有核验/清理路径处理 |

「只在最前台启用有限计时」是把同一个 Sonner 通知的时长在有限值与 Infinity 之间切换来实现的（订单通知与银行卡购买的通知都这样做）。Sonner 2.0.7 在这种切换下的暂停记账有缺陷：通知在堆叠被悬停展开或页面隐藏期间回到最前时，会把它排在后面的时间从新的时长里扣掉，鼠标一离开就消失。`patches/sonner@2.0.7.patch` 在时长变化时对齐计时基准（2026-10-02，[ADR 0034](adr/0034-privy-card-funding.md) 决策 8；同一个补丁文件里还有恢复手机划动关闭的 `onPointerCancel`）。`toaster-config.test.tsx` 用真实 Sonner 钉住这个时序，`privy-fiat-funding.test.ts` 钉住补丁仍在安装的两个构建里。升级 Sonner 时先在不带这段补丁的新版本上跑这个用例，通过了才去掉补丁。

状态图标（2026-10-01，[ADR 0029](adr/0029-brand-status-motion.md)）：订单通知按状态显示品牌状态符号——提交中 `submitting`（中性色）、确认中 `pending`、未确认 `unknown`、`partial` 状态中只有已核实的部分成交（交易所回包的 `execution.completeness: partial`，或 `countMode: filled` 且没有错误）用半实心的 `partial`，只是部分受理、或带拒绝、撤销、未知子项的批次用 `warning`；成功与已受理 `success`（受理与成交靠文案区分）、取消 `cancelled`、失败 `error`；标准通知的 success、info、warning、error、loading 分别是 `success`、`info`、`warning`、`error`、`pending`。资金、Earn 的「状态未知」通知和待核验的资金操作提醒由调用方传 `unknown` 图标，未知结果从不显示成失败。符号用 `--text-*` 语义令牌着色，标准通知里与该类型的文字同色；进行中的循环从不用成功色。符号是装饰性的、不单独播报；状态切换时符号重新挂载，一次性动画只在状态变化时播放，切换语言不重播；系统开启减少动态效果时直接显示终态。

悬停、页面后台及退出动画由 Sonner 生命周期处理。Toaster 使用 `bg-overlay`、共享 `z-toast` 与主题色；项目移动断点是 `<=1000px`，两个 offset 分支均保留 56px 底部导航、安全区和 12px 间隙；桌面用安全区内右下角。没有另加高于所有弹层的硬编码层级。任务有可访问名称、状态/错误播报与关闭按钮。

真实部分成交沿用三秒是用户明确选择；不因附带 `execution` 单独延长。通知不是成交证据的唯一入口，成交历史及订单列表仍承担持续核对。正常受理的 Scale 成交进度使用成功状态和成功时长。

## 精简文案与实际成交摘要

2026-09-22 已实现，尚未发布；验证范围见[精简通知实施记录](work-memory/sessions/2026-09-22-compact-notification-implementation.md)。普通下单显示一条结果短句，实际成交时补一行均价，删除重复的订单类型、方向、Size、请求价格与 TP/SL 价格。非普通操作保留动作及市场上下文；主单成功但附属单失败仍保留错误与接受计数。

| 证据/阶段 | 中文示例（合成数值） |
| --- | --- |
| 本地准备、签名或发送 | `HYPE · 正在提交…` |
| 明确受理挂单或触发单 | `HYPE 委托已提交` |
| 有真实成交量与均价 | `已买入 1 HYPE`，下一行 `均价 $100`；卖出同理 |
| 只有 filled 状态 | `HYPE 委托已成交`；省略未知量价 |
| 真实成交量小于提交量 | `部分成交 0.4 / 1 HYPE`；已取得均价时另行显示 |
| 后台核对中 | `HYPE · 确认中，请勿重复提交` |
| 仍无法确认 | `HYPE · 结果待确认，重试前请先核对`；下方已有具体核对说明时摘要只写 `结果待确认` |
| 明确失败 | `HYPE 下单失败`，另行保留准确原因；只重复「失败」的泛化原因（如 `Order failed`、`Failed to close position`）不再单独成行 |
| TWAP 创建受理 | `TWAP · HYPE · 已创建`；不声称每个分片运行或成交 |

2026-09-29 补充（未发布）：中文按界面控件用词，订单结果与当前委托列表一致用「委托」，撤单用「取消」，TWAP 用「终止」。单一目标的市价平仓、反手与兑换部分成交时摘要写 `部分成交`，计数行只写 `请核对持仓`；多市场一键全平仍显示 `全部成交 x/y · 请核对持仓`。非普通操作成交写 `已成交`，修改/取消/逐仓保证金/止盈止损成功只写结果（`已修改`、`已取消`、`已更新`），保证金模式与账户类型成功写明实际切换到的值。审查与验证见[通知文案审查记录](work-memory/sessions/2026-09-29-notification-copy-review.md)。

[呈现 helper](../apps/terminal/src/lib/trade/order-notification-copy.ts) 显式接收响应 locale 的翻译依赖。状态更新仍是同一任务与展示生命周期，不延迟真实结果来强制播放「已提交」。结构化重复确认说明可合并；原始错误不猜测、不截断。批次继续保留所有逐市场结果及可滚动明细，完全成交计数与接受计数分别表述。

queue 与 pending feedback 的可选 `execution` 保存 `filledSize`、实际主单提交量 `requestedSize`、`averagePrice`、订单 ID、`exchange-response` 证据和 full/partial。domain helper 使用实际提交（含生成 cloid）的订单列表及回包对应位置校验；普通单仅取主单，Scale 只合并同资产同方向，TP/SL 不混入主单。加权运算用 Big.js。请求 `size` / `price` 的原义不变，成交卡不再把它们当成交证据。

`quoteToken` 随原始市场保存；USDC/USDT/USD 通过共享 `formatPrice` 显示美元符号，其他报价币通过 `formatToken` 明确显示币种，缺少报价单位时省略均价。均价先用 Big.js 限为最多 8 位有效数字，再交给共享格式化器显示完整数值（不启用 K/M 压缩），遵循用户的数字分隔符设置并订阅其热更新；数字预设与界面语言独立。均价是加权结果，可能不在委托价格 tick 上，因此不套 `szDecimals` 截断。数量保留真实十进制字符串；动态量价使用双向文本隔离，摘要保留未按展示有效位数缩减的十进制结果（加权除法沿用 Big.js 的小数精度）。损坏 execution 字段独立忽略；其中损坏的可选 `partialIoc` 也独立忽略，不破坏其余成交摘要、合法 pending 记录、其他 metadata 或业务锁。WS/REST 只有状态时不填补缺失量价，也不把已知部分成交升级成全量；后来挂单的完整成交均价仍需单独的逐单成交归集设计，近期成交列表不能替代完整证据。

桌面和手机共用相同短句与自然分行，普通成交为两行主体，不另建移动通知系统；长符号、翻译与错误允许增加行数。正文 `min-w-0` 和任意断词避免挤占关闭控件；正文与子项均可滚动，仅实际纵向溢出时提供有名称的键盘滚动区域。状态/错误播报与滚动焦点分开，短通知不增加正文 Tab 停靠点；尺寸或内容变化重新测量。各自高度不超过 `min(18rem,35dvh)`，也不超过视口扣除实际 Sonner 底部偏移、顶部安全区与 4rem 控件/间距后的可用高度的一半。20 层 Scale 长拒单与子项同时出现时，较矮视口也保留顶部与关闭控件。关闭目标至少 24px。保留主题 tokens、字号、单容器、底部导航安全距离及既定时长；不会通过缩小文字或省略号隐藏异常。

## 验证契约与证据边界

回归应覆盖真实 store、宿主、对账器与提交路径的组合：超时后晚到成功清错、未展示成功不提前消失、切路由/账户/网络、A 的迟到 REST、刷新恢复及损坏的可选 metadata、部分成交量不被覆盖、未知子项与完整成交计数、关闭不解锁、标准提示/任务/资金恢复同现、语言热切换。布局覆盖 390/600/601/800/1000/1001/1280px，验证底部导航、滚动和共享堆叠。

入口包括 `order-notification-copy.test.ts`、`order-execution-summary.test.ts`、`order-toast-placement.test.tsx`、`order-reconciliation.test.tsx`、`twap-reconciliation.test.tsx`、close-all / market-close 的 submit 与 modal 测试，以及撤改单、TP/SL、逐仓保证金、Swap、CCTP 和 funds recovery 各自套件。测试文件是验证入口，不表示每次更改都已经执行全部用例；本轮实际命令、失败、更正、源码版本和浏览器范围由[交付任务记录](work-memory/sessions/2026-09-21-global-sonner-notifications.md)列出。模拟网络和浏览器夹具不能证明真实资金交易、签名钱包或物理触屏时序；本次通知迁移不以新的主网下单作验收。

生命周期入口 `order-notification-lifecycle.test.tsx` 使用真实 Sonner、queue、根 StrictMode 和 Gate，覆盖冷/热挂载、关闭 RAF 早于插入 timer、真实卸载、身份切换及同批关闭/结果；必须同时验证任务与外层 Sonner DOM，不能只看队列为空。独立浏览器 suite 使用 `pnpm --dir apps/terminal exec playwright test --config tests/browser/notifications.playwright.config.ts`，覆盖原位更新、重复 Gate 挂载、软隐藏迟到结果和桌面/移动两主题堆叠，接入 CI 两分片。夹具缓存隔离规则见 [runtime guardrails §9](runtime-guardrails.md#9-development-and-browser-test-caches)。

生命周期单测在 collection 阶段转换真实宿主，不再仅放宽首条用例超时；Gate 套件用受控延迟 importer 验证加载就绪、身份变化和完整展示时间。2026-09-22 对抗审查的复核、更正与本轮实际验证见[修复记录](work-memory/sessions/2026-09-22-notification-review-remediation.md)。

## TWAP 终止排队（2026-11-13）

TWAP 终止在同一资产的锁被占用时排队等待，最多等 15 秒（与 ADR 0053 的时长相同，`TWAP_CANCEL_LOCK_WAIT_MS`），不再立即失败；排队期间按钮名字不变，重复点击不重复提交。以下情况下排队中的终止作废，不签名、不发送，结果通过通知报告：

- 等满 15 秒（含计时器被浏览器推迟、拿到锁时才发现已超时）：提示 "The checks before this request took too long. Nothing was signed or sent. Try again."。这句是 ADR 0053 的现成文案，「checks」指的其实是同一市场上的另一个操作，不够贴切。
- 拿到资产锁之后，入队 15 秒内没能调用签名器（排在别的请求后面、会话锁被占、复核或服务器时钟同步太慢，2026-11-19）：与等锁超时同一句提示，通知记为失败，可以立即再点。此前这一段不设上限，终止可能一直停在提交中；现在照官方终端「点击即发、失败提示、用户再点」的做法设上限（ADR 0053 的 2026-11-19 补记）。
- 终止所在的列表卸载（切换账户页签、窗口宽度跨过 1000px）：结果代码 `twap-cancel-not-sent`，提示 "Request not submitted"。
- 账户或网络变化：沿用原有的身份变化提示。
- 签名身份变化（2026-11-19）：点击时记下签名身份（`useExchange` 的 `captureSigningIdentity`：会话租约、owner 签名器绑定、Agent 注册 epoch、Agent 公钥与 Agent-only 激活代际，与调度器请求代际是同一组事实），执行守卫在入队前与 SDK 边界各用 `isSameExchangeSigningIdentity` 比较一次，会话变化时也立即作废排队中的终止。所以同一 owner 从钱包会话换成导入的 Agent-only 会话（ADR 0039）或反过来、同一会话里的 Agent 密钥或注册 epoch 被替换，旧点击都不会由新身份签名。提示沿用上一条的 "The trading account or network changed. Review active TWAP orders before retrying."，对同一 owner 的会话或密钥更换只是近似说法。

点击时离线，或点击时没有可用的签名身份，不登记待确认记录、不申请资产锁，只提示 "Request not submitted"，联网后也不会发出（ADR 0053 决策 6）。

两个标签页各对同一 TWAP 点一次 `Terminate`：资产锁只把两次请求串行，第二次照常签名发出，本地不做跨标签页去重。官方文档写明对已终止或已结束的 TWAP 再发 `twapCancel`，交易所返回 `{"status":"ok","response":{"type":"twapCancel","data":{"status":{"error":"TWAP was never placed, already canceled, or filled."}}}}`（[Exchange endpoint · Cancel a TWAP order](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint)），SDK 0.33.3 把它作为 `ApiRequestError` 抛出，第二个标签页按 ADR 0024 原样显示这句交易所原文、记为失败；TWAP ID 不复用，第二次请求不会影响别的订单。共享的本地终止记录要处理写入失败、另一页崩溃后的残留和对账快照迟迟不来等情况，任何一处出错都会挡住一次降风险的撤单，代价大于一次被交易所拒绝的重复请求，所以没有采用。

已知边界：执行宿主仍在页签面板里，所以切换页签会让排队中的终止作废；把它搬到页面层（像 `PositionMarketCloseSubmitHost`）是后续项。真实浏览器的 Web Locks 对中止信号的处理与跨标签页排队没有验证。

## 改单回执、TWAP 归属与持仓 TP/SL 保护腿（2026-12-01）

依据 2026-12-01 的 A 路交叉复核记录（运营方本地文档，写本节时尚未并入仓库）的 A-04 至 A-07。

- **改单回执（A-06）。** 双端改单都经 `settleModifyReceipt`（`lib/trade/modify-receipt.ts`）解析单条 `batchModify` 回包：`resting` 记下回执里的 `oid`（`receiptOid`），对账按它而不是原 OID 找订单；`filled` 当场结算：`totalSz` 等于请求数量报成功「Filled」，小于请求数量按上文「结果语义与批次明细」的部分成交结算（`status: partial`、`totalCount: 1`，`execution` 保留回执里的实际数量、均价与 OID，通知沿用既有的「Partially filled」，改单通知带标题，不渲染数量行），大于请求数量按未确认处理；`waitingForFill` / `waitingForTrigger` 照常等待快照；没有有效状态的回包按未确认处理。回包被受理时挂起动作带 `accepted`。没有受理回执的纯减量改单（请求结果不明、或回包无效），快照里只是剩余数量等于目标数量不算成功：要有 `origSz` 等于目标数量、且不等于原单 `origSz`（`originalOrigSz`）的替换证据；原单被成交到目标数量（`origSz` 仍是原值）时保持未确认，最终报「修改未确认，重试前请查看订单」。回执里的新 OID 与原 OID 一样参与改单互斥（`modificationTargetsOid`：能否再改、能否撤）；撤单结算和删除改单记录只认 `getModificationTrackedOid`（`receiptOid ?? oid`），所以回执指向新 OID 后撤原 OID 得到确认，不会清掉改单记录，也不会把仍在场的替换单报成「修改后的委托已被取消」，对账同样只因跟踪 OID 上的撤单而暂停。「已不在当前委托中」只用回执之后收到的快照下结论；带回执 OID 的改单在确认窗口内不下「已不在」或「订单已变化」的结论（回执后晚到的旧帧可能还显示原单），窗口到期后也要一张在转为未确认**之后**收到的快照，不复用到期前那一张；确认是替换单（回执 OID，或 `origSz` 为目标且不同于原单）时，剩余数量因成交小于目标也算改单成功；`filled` 回执缺少有效的 `totalSz` / `avgPx` 时按未确认处理。
- **TWAP 归属（A-05、A-07）。** `twapOrder` 没有 `cloid`，同参数的订单不能证明是本次提交。拿到 `running.twapId` 后先 `bindTwapId` 绑定到待确认记录（写入存储失败时保留在本页内存的 `boundTwapIds`），再提升资产占位；对账只按这个 ID 找结果，不再按参数匹配不在基线里的订单。没有回执 ID 的提交（请求结果不明）不认领任何候选，确认窗口到期后报未确认，资产占位按原有的未确认路径处理。同一 ID 的多条证据用 `selectTwapLifecycle` 归并：历史事件按秒级时间取最新，同一秒终态优先于运行中，同一秒互相冲突的终态视为未知、不下结论；有历史事件时不采用可能滞后的活动列表。只采用与当前账户相同 `user` 的活动列表与历史，活动列表还须是当前订阅的新鲜数据（断线后的缓存不算）。提升占位要等资产锁，另一标签页可能持有它：`coordinateTwapReconciliation` 取得锁之后、写 `active-twap:<id>` 之前，按同账户、同网络、同 ID 重读宿主最新的历史与新鲜活动列表（`reconcileTwapOrderAssetReservation` 的 `confirmActive`），等待期间到达的终态改为释放该 ID 的活动占位与待确认占位并按终态结算通知；重读不到本账户的证据时什么都不写，稍后重试。先收到终态的路径同样在锁内重读，并且在重读之前不释放任何占位：等待期间出现同秒冲突的终态（结论变为未知）时不结算，记录、待确认占位与该 ID 的活动占位都保留。证据取自当前挂载的宿主（模块级的 `mountedTwapEvidence`），所以等锁期间宿主卸载重挂后读到的是新宿主收到的数据，没有宿主挂载时读不到、不写。已绑定 ID 的 TWAP 有终态时，在同一把锁里释放该 ID 的活动占位（`active-twap:<id>`，标签页在提升后、删除记录前关闭时会留下）与待确认占位，再结算。已知边界（`[TECH_DEBT]`，2026-12-02 运营方裁定）：证据由 React effect 写入，订阅已收到、effect 尚未执行的那一帧在锁内读不到；消除它需要 `@sairn/hl-react` 提供绕过 React 的订阅读取入口。`mergeTwapHistorySources` 同一秒也让终态优先。
- **持仓 TP/SL 的市价腿（A-04）。** 已有市价腿的保护价（`limitPx`）由各终端按触发价推导、取整方式不同，不作为「是否编辑」的依据；市价腿只比较触发价、数量与执行方式。新增止盈不再连带撤掉并重挂官方终端创建的市价止损。限价腿照旧比较执行限价。

回归：`order-reconciliation.test.tsx`、`mobile-order-modification.test.tsx`、`order-submission-wiring.test.ts`（改单回执与双端接线），`twap-reconciliation.test.tsx`、`tracked-twap-hook.test.tsx`、`order-history.test.ts`（TWAP 生命周期与归属；原先依赖按参数认领的用例改为绑定回执 ID 后断言不变），`order-intent.test.ts`（市价腿）。未做：真实下单、`batchModify` 替换 OID 的服务端策略与真实回执核实；交易所对各可改单型是否会返回数量小于请求的 `filled` 回执没有运行证据，部分成交分支只按回包字段处理。
