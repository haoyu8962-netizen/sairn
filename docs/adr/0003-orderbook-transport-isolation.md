# ADR 0003: Isolate public order-book grouping at the transport boundary

- Status: Accepted; retrospective record of the implemented decision
- Recorded and checked against repository code: 2026-09-12
- Implementation history: `98a23d08` (`fix(terminal): resolve audited terminal regressions`)
- Amended 2026-12-27: every displayed book reads the incremental `l2` feed and the route warm-up is retired (last section, in Chinese). Where the text above it says that full books use public full depth, or that a route warms a book, that section replaces it.

The recording date is not the original decision date. The alternatives below
explain the current tradeoffs; they do not reconstruct an earlier meeting.

## Context and constraints

Public `l2Book` requests contain grouping parameters, but their book frames do
not carry that grouping identity. The pinned SDK's `l2Book` callback filters by
coin; a new listener on a reused physical connection can therefore accept a
different grouping for the same coin. A subscription key or generation counter
identifies a consumer, not the origin of the frame delivered to it.

Incorrect data must be excluded before entering the shared store, cache, price
selection or animation baseline. Simultaneously, grouping switches and multiple
consumers must not create unbounded WebSocket connections. The protocol, SDK
0.33.3 and upstream-limit evidence checked on 2026-09-09 is retained in
[terminal review remediation](../terminal-review-remediation.md).

## Decision

Route public `l2Book` subscriptions through one bounded transport pool. Each
physical stream has an immutable identity:

```text
network + nSigFigs + mantissa + fast
```

Normalize absent grouping values to `null` and `fast` to a boolean. Coin is
intentionally outside this transport key: different coins with the same grouping
share a transport and retain SDK coin filtering. Consumers with the same request
continue to share the SDK subscription. Different grouping, network or fast/full
identities never share a physical stream.

| Pool rule | Purpose / cost |
| --- | --- |
| At most 4 transports across both networks | Bounds page-local connection use; a fifth active identity must wait or retry. |
| Retain an idle transport for 60 seconds | Allows A → B → A reuse; temporarily retains otherwise unused sockets. |
| Reclaim only idle entries | A new identity cannot evict another active consumer. |
| At most 24 new connection attempts per rolling 60 seconds | Leaves room for other application connections; measured with `performance.now()` so wall-clock changes do not reset the budget. |
| Disable SDK auto-reconnect and resubscribe for pooled transports | Failed streams close and application retries reacquire through the same budget. |

Lease release is idempotent. Subscription failure or failed unsubscribe disposes
the failed transport, suppresses later frames and lets SDK failure notifications
reach affected consumers. Ordinary cancellation releases its own lease without
discarding a healthy shared stream. Pending confirmation, active cancellation,
idle cleanup and repeated error callbacks must follow the same ownership rules.
Capacity or rate-limit failure remains an unavailable subscription until recovery;
another grouping's snapshot cannot serve as current data.

### Warm-up and freshest-frame replay (2026-09-14)

The first order-book frame used to arrive 240–370 ms after the terminal grid
on a healthy network: the panel's subscription was the pool's first lease, so
it paid for a new socket handshake and a subscribe round trip after mounting
(task record checkpoint 26). Two additions remove that wait without changing
stream identity:

- The trade entry routes warm the full-book stream for the market the URL
  names from `beforeLoad`, through the same `SubscriptionClient` and pool,
  with a no-op listener that ends after 15 seconds or when a later navigation
  warms another market. Perp, builder-perp and `@index` spot names are API
  coins; a spot pair name waits for the catalog and keeps the old timing.
- The pool remembers the freshest frame per physical transport and payload
  with its monotonic receipt time, and replays it once to a subscriber that
  joins an already confirmed subscription without having received a live
  frame, provided the frame is at most 5 seconds old. The memory is dropped
  when the payload's last lease releases or the transport closes.

The replay is the current state of a live stream on the same transport
(network + grouping + fast) for the same payload, never another grouping's or
network's snapshot; consumers see the same status transitions as before and
only skip the wait for the next server push. Two rules keep that true (added
after the 2026-09-14 adversarial review, task record checkpoint 28):

- The SDK dispatches every `l2Book` frame on a socket to every `l2Book`
  listener and filters by coin only in its method wrapper, so the pool checks
  the frame's coin before it counts as a payload's live frame or overwrites its
  remembered snapshot. Otherwise another coin sharing the grouping transport
  would poison the memory and suppress the replay.
- The remembered frame keeps its wall-clock and monotonic receipt times and
  hands both to the consumer through `markFrameReceivedAt`; `useSub` stamps
  `lastMessageAt` with the wall-clock time and the staleness watchdog with both,
  instead of the delivery time. A replayed frame is therefore exactly as fresh
  as it would have been for a subscriber that had been listening all along, and
  never extends a staleness deadline. (Until 2026-09-28 only the wall-clock time
  travelled; [ADR 0022](0022-subscription-staleness-monotonic-clock.md) added
  the monotonic time so a clock set back between receipt and replay cannot
  re-grant freshness.)
- The store keeps those receipt times through the subscription confirmation
  (added after the 2026-09-15 review, task record checkpoint 29): a resolving
  `subscribe` arms the watchdog with the runtime's last receipt instead of the
  present, and `setSubscriptionData` reads the watchdog's verdict after marking
  the receipt, so a warmed stream whose last frame is already old is stale from
  its first commit instead of gaining up to five seconds.

## Alternatives and tradeoffs

| Alternative | Benefit | Reason not selected |
| --- | --- | --- |
| Shared socket with UI keys or generation counters | Lowest socket count; simple component lifecycle | Cannot establish frame origin when grouping is absent from the event. |
| Wait for unsubscribe ACK, delay or discard an initial frame | Reduces obvious overlap with little infrastructure | No established protocol guarantee makes ACK or elapsed time a drained-frame boundary; a later wrong-group frame can still pass. |
| Infer grouping from price divisibility | Avoids additional connections | Valid prices can overlap across groups; data values cannot prove subscription identity. |
| New socket per consumer or every switch | Strong stream isolation | Loses sharing and can exhaust connection/rate limits during ordinary use. |
| Keep SDK automatic reconnection for isolated streams | Less application recovery logic | Reconnection attempts would bypass the pool's new-connection budget. |

## Consequences and boundaries

Isolation adds sockets and may delay recovery when the bounded pool is saturated.
The budget is local to this module/page instance; it does not coordinate other
tabs, browsers or clients sharing an IP and cannot guarantee upstream capacity.
The application relies on the pinned SDK's cancellation, close and failure
notifications, which must be revalidated during upgrades.

Only public `l2Book` takes this route. Account/other subscriptions and the compact
twenty-level incremental `l2` feed keep their existing transport and lifecycle.
The confusingly named `useL2BookSubscription` hook implements that incremental
`l2` path; its per-coin gate is not the public pool. Compact books retain the
feature-gated incremental primary and public fast fallback; full books use public
full depth. See [feed selection](../../apps/terminal/src/hooks/trade/use-orderbook-feed.ts).

Transport isolation does not replace downstream freshness, market/grouping/feed
identity, complete-snapshot or interaction checks. Prices and sizes stay decimal
strings, cached/unavailable rows stay non-interactive, and initial or recovered
snapshots establish a quiet animation baseline. Geometry and feedback remain in
[order-book layout](../orderbook-layout.md) and
[new-level animation](../orderbook-new-level-animation.md).

The downstream snapshot cache therefore keys on `network + coin + grouping +
actual feed source`, so a cached fast frame can never serve an incremental or
full-depth view. Its expiry compares a `performance.now()` receipt time against
a ten-second budget over at most twelve keys: the user's wall clock is never
compared with exchange timestamps, and a live frame at or newer than the cached
one supersedes it. Because the pinned SDK's `l2Book` callback filters only by
coin, same-coin fast and full frames must also be matched against the requested
feed source before they reach subscription state — a grouping-correct transport
does not make an unrequested depth mode current data.

## Evidence and verification limits

- [Pool implementation](../../packages/hl-react/src/subscriptions/l2-book-transport-pool.ts)
  defines the identity, budgets and lease lifecycle;
  [client routing](../../packages/hl-react/src/clients.ts) applies it only to
  `l2Book` and disables pooled automatic reconnection.
- [Pool regression tests](../../apps/terminal/src/lib/tests/l2-book-transport-pool.test.ts)
  exercise real SDK `l2Book` listeners with controlled transports: simultaneous
  groupings, A → B → A, shared coins, network/fast/mantissa separation, pending
  cancellation, failures, repeated callbacks, idle reclamation and budgets.
- [Mobile subscription tests](../../apps/terminal/src/lib/tests/mobile-orderbook-subscription.test.tsx)
  and [mode tests](../../apps/terminal/src/lib/tests/mobile-orderbook-mode.test.tsx)
  cover downstream grouping/cache behavior. The separate
  [incremental subscription tests](../../apps/terminal/src/lib/tests/use-l2-book-subscription.test.tsx)
  protect its first-snapshot timeout and disconnect gate, and the gate's
  five-second wait, which setting the system clock back cannot stretch
  ([ADR 0022](0022-subscription-staleness-monotonic-clock.md)).

The deterministic harness proves the application isolation rules, not an
upstream ACK guarantee or sustained network reliability. Earlier browser and
test results remain dated in [review remediation](../terminal-review-remediation.md);
that record explicitly separates short browser observation from the opt-in
WebSocket soak test. This retrospective review does not claim a fresh production
connection, long-duration run or renewed verification of external SDK documents.

## 补记（2026-11-12）：心跳判活与连接上限

- 回到前台或网络恢复时，连接池对静默未达阈值、已打开的连接经 SDK 传输的 `socket` 发一次心跳（还在握手的连接不探测，交给连接超时与静默阈值；隐藏、离线、移除或新探测会取消旧探测）（`probeLiveness`，与共享连接的监视器同一实现），2.5 秒内没有 `{"channel":"pong"}` 就关闭，使用者经连接池重新订阅。原因是手机挂起期间积压的 `l2Book` 帧会在恢复时先到、刷新计时，让死连接看起来新鲜。为此 `BookTransport` 多了一个可选的 `socket` 字段（含 `readyState`）；没有它的传输（测试替身）按原规则只看订单簿帧。隔离键、连接预算和同一身份共享不变，探测不新建连接。原先「仍在收帧的连接不替换」的契约被「及时应答心跳的连接保留」取代：业务帧不能阻止探测超时，持续收订单簿帧、但 2.5 秒内没有 `pong` 的连接也会被关闭。详见 [ADR 0050 补记一](0050-websocket-recovery-on-resume.md)。
- Hyperliquid 官方文档的上限：每个 IP 最多 10 条 WebSocket 连接、每分钟最多新建 30 条。本终端每个标签页最多 5 条（共享连接 1 条加本连接池 `MAX_CONNECTIONS` 4 条），两个标签页就到上限；本连接池的预算是每 60 秒 24 条（`MAX_NEW_CONNECTIONS`），只约束订单簿连接：共享连接的 `socket.reconnect()` 与 SDK 自己的重连循环不走这个预算，所以这里不保证单个标签页每分钟新建的连接不超过服务器的 30 条，多个标签页合起来更可能超过。手机布局不再在进入交易路由时预热全深度连接（`lib/trade/orderbook-boot.ts`），少占一条。服务器拒绝时关闭原因以 `Cannot open more than` 开头，官方终端据此提示关闭其他标签页；本终端尚不识别，是否加提示待运营方决定（新增一类被动数据提示要先更新 `docs/mobile-data-presentation.md`）。

## 补记（2026-11-13）：增量 `l2` 降级后的回切

紧凑订单簿的增量 `l2` 失败（订阅失败、首快照 5 秒超时、帧错误）后改用公共五档 `l2Book + fast`，但不再在本次会话里固定降级：同一 `网络 + 币种 + 分组` 身份在等待期后重新尝试主源，等待期从 60 秒起，每次失败翻倍，上限 10 分钟。尝试期间公共五档继续供数，主源送达首个完整、当前的快照才切换，切换走「实际源身份变化」的现有路径（缓存键含源，脉冲基线与数量比较状态随之重置）。切换后主源要连续稳定供数满 10 分钟的观察期（`L2_RECOVERY_OBSERVATION_MS`），这个身份的失败记录才删除、等待期复位为 60 秒；观察期内再次失败算作上一次尝试的延续，失败次数加一、下一次等待继续翻倍，所以「连得上、出了首个快照、几秒后又失败」的主源最终每 10 分钟才尝试一次，不会每分钟来回切换。等待期与观察期都只在页面可见、在线、订单簿显示时计时（观察期还要求主源快照当前、未过期），中断时保留剩余时间；尝试中途转入隐藏或离线则放弃本次尝试、不计失败，回来后立即再试。尝试只在共享连接上重新订阅 `l2`，不新建连接；公共五档的连接仍由连接池按原预算租用与回收。实现见 `use-orderbook-feed.ts`，假时钟测试见 `orderbook-feed-l2-retry.test.tsx`。

实现边界（2026-11-19 补）：「订单簿显示」由 `MobileBookView` 以 `shown` 单独传给 `useOrderbookFeed`，与十秒订阅保温的 `enabled` 分开；保温只保留已在供数的订阅，不推进等待期、观察期，也不发起尝试。尝试被放弃时若还排在同币种分组门闩后面（最长 5 秒），由 store 在该 `l2` 键最后一个消费者离开时中止信号，`useL2BookSubscription` 拿到门闩后先检查信号，已中止就归还门闩、不调用 transport；已在等待交易所确认的订阅仍按 store 原有路径在确认后退订。只有增量 `l2` 键带这个信号，其他订阅的 SDK 调用不变。验证见 `orderbook-feed-probe-cancellation.test.tsx` 与 `use-l2-book-subscription.test.tsx`（假时钟、transport 替身）。

规则由主会话拟定（此前没有任何文档规定降级持续多久），经一轮对抗审查后加上观察期。真实连接下切换时不出现空簿或闪烁是读代码的结论，没有在浏览器或真机上验证。

## 补记（2026-12-27）：所有订单簿都读增量 `l2`，普通 `l2Book` 不再用于显示

### 问题

普通 `l2Book`（20 档快照）在主网的推送间隔变长了。2026-12-27 用脚本直连主网实测：间隔中位数 18.05 秒、最长 18.35 秒，而它的过期阈值是 15 秒（2026-10-24 实测还是约 5.3 秒，见 `docs/website-rebuild-plan.md`）。桌面订单簿、手机全深度订单簿和现货兑换都读这条流，结果是：画面十几秒不动，过期后变空白并重新订阅，周而复始。测试网同日约 5.4 秒一帧，所以测试网看不出问题。

| 流（主网，2026-12-27） | 间隔中位数 | 每侧档数 |
| --- | --- | --- |
| `l2Book` | 18.05 秒 | 20 |
| `l2Book` 加 `fast: true` | 0.53 秒 | 5 |
| `l2` | 0.53 秒，簿不变时不推送 | 20 |

同一个页面、同一时间的对照（临时页面挂真实 `OrderbookPanel` 直连主网，45 秒，BTC）：改前画面变 4 次、间隔中位数 12.9 秒、出现一次整本空白；改后变 84 次、间隔中位数 0.55 秒、最长 0.75 秒、没有空白。

### 决定

1. **显示的订单簿只有一个来源。** 桌面、手机紧凑与手机全深度都用 `useOrderbookFeed`：主源是增量 `l2`（20 档），失败时用公共五档 `l2Book + fast`，回切规则不变（2026-11-13 补记）。来源身份只剩 `l2` 与 `l2Book-fast`。官方文档在订单簿示例里用的就是 `l2`，官方终端也只用它。
2. **构建开关 `VITE_COMPACT_ORDERBOOK_L2_ENABLED` 现在管所有订单簿**（名字保留，避免改动发布配置）。设为 `false` 时每个订单簿都只有五档，仅作紧急回退。
3. **安静的市场用心跳证明。** `l2` 只在簿变化时推送，安静不等于断线。收到一帧后 1.5 秒没有新帧，就在共享连接上发一次心跳：应答说明这条连接上更早的帧都已到达，若簿没变，就把同一份快照再交付一次，年龄从这次交付算起（与其他解码后的帧一样）；3.5 秒内没有应答则按下一条处理。两个时限要分开看：3 秒仍是 `l2` 的新鲜度阈值，心跳迟迟没有应答时，store 的定时检查可以先把簿变成占位；5 秒（两段之和）是静默多久后重连或改用备用流。页面隐藏或离线时不探测，回到前台立即探测一次；store 的前台恢复跳过 `l2` 键，由这次心跳独自负责，不再为安静的簿重新订阅。隐藏超过 3 秒后回来，簿仍按过期处理，应答到达前（一次往返）显示占位，这是「恢复规则不改变什么算新鲜」的要求。应答到达后要等更早的压缩帧解完才交付；其间页面隐藏、离线、断线或发出新的心跳，这次应答作废，不能把已标为过期的簿重新变成当前；离线前已收到、离线后才解完的增量同样只更新簿的内容，不重新交付。
4. **没有应答分两种。** 这段时间连接上什么都没收到，说明整条连接已死，重连共享连接，重连后仍有 5 秒首快照期限；连接还在送其他帧、只是没有应答，则改用备用流。
5. **快照已经包含的增量不再应用。** 官方文档规定增量里的 `r` 是「上一份簿」里的序号，但没有说明首帧与快照的重叠。实测 215 次订阅里有 20 次（9.3%）首帧增量与快照同时刻，内容全部已在快照中，其中 10 次带删除序号；它的「上一份簿」是快照之前的那份，对着快照再删一次会删错档。用同一时刻的 fast 五档核对，旧规则 1029 次里错 16 次，并有 14 次序号越界（越界会触发回退，用户看到 60 秒的五档簿）；新规则 0 次。做法：当前簿仍是原始快照时，时间不晚于快照的增量跳过；之后的乱序仍按 `non_monotonic_time` 失败关闭。
6. **快照之前的增量忽略，不算失败。** 退订得到确认之后，上一个分组的残余增量仍可能送达；重复订阅时也会先到一帧增量再到快照。实测约 1,400 次订阅里这类帧的时间全部等于随后快照的时间，没有更新的。快照一直不来由 5 秒首快照期限报告。错误码 `missing_snapshot` 随之删除。同一次评审发现另一条残留路径：连接还在握手时发出的订阅会留在 SDK 队列里（默认 10 秒），5 秒期限放弃后仍会在连接打开时发给交易所，成为没有人关闭的旧分组，它的帧和新分组无法区分。所以 `l2` 订阅先等共享连接打开再发，等待计入同一个 5 秒期限；握手失败不重置期限，期限内重连成功则继续使用 `l2`。
7. **同一币种同时只有一个视图能持有 `l2`。** 每币种闸门一次只允许一个分组。手机紧凑簿与全深度簿可以选不同分组，所以手机订单簿离开屏幕后保留 10 秒订阅的做法取消，离开即释放；桌面切到成交标签时仍保留自己的那一条订阅；十秒快照缓存仍用于切回时的过渡显示，缓存时间按帧（或心跳应答）的接收时间计。
8. **现货兑换改为 REST 轮询。** 兑换需要全精度的簿，不能与显示的簿抢 `l2` 的分组。`use-swap-orderbook.ts` 每 3 秒取一次 REST `l2Book`，只认弹窗打开后新收到的响应（查询缓存里沿用的簿只有系统时钟时间，证明不了年龄；权重 2，打开时约每分钟 40），15 秒年龄上限不变，按系统时钟与单调时钟中较大的年龄计算（[ADR 0022](0022-subscription-staleness-monotonic-clock.md)）；查询只记系统时钟的到达时刻，单调时刻在随后的渲染里取，所以把到达到渲染之间的延迟扣回去，剩下的偏差只在系统时钟恰好于这段延迟内回拨时出现，且不超过这段延迟；它与市价滑点估算共用同一个查询，两处用同一组轮询参数（`lib/trade/orderbook-poll.ts`，4 秒超时）；点击时冻结用户看到的那份簿（`docs/confirmation-surfaces.md`）。
9. **路由预热取消。** 预热的是普通 `l2Book`，已没有使用者；`l2` 走已打开的共享连接，不需要新握手。`lib/trade/orderbook-boot.ts` 与 `warmL2BookSubscription` 删除。连接池与帧重放保留，服务 fast 备用流。

### 没有采用的做法

| 做法 | 原因 |
| --- | --- |
| 把过期阈值放宽到 20 秒以上 | 画面照样十几秒不动，用户会照着旧簿点价 |
| 桌面也用 `l2Book + fast` | 只有 5 档，桌面要 20 档 |
| 用 `bbo` 修补旧快照 | 只有最优一档是新的，其余仍旧，深度与累计会错 |
| 安静时定期重新订阅 `l2` | 每个安静市场都要反复退订重订，闸门与分组切换的竞态变多，而单条订阅被服务器悄悄丢掉的情况没有观察到过 |
| 安静时用 REST 核对 | 每个安静市场持续占用 REST 权重，与下单检查共用同一份 IP 限额 |

### 已知边界

- 心跳证明的是连接，不是「服务器仍保留这一条订阅」。若服务器只丢了这一条订阅而连接正常，簿会停在旧值并继续显示为当前。官方终端与本终端的 `bbo` 有同样的边界；要补上时，做法是静默约 30 秒后重新订阅，等新快照到了再关旧的。
- 官方终端对第 5 条的重叠帧照样应用、对越界序号静默忽略，所以偶尔可能与本终端差一档；以同一时刻的 fast 五档为准，本终端的结果是对的。
- 桌面订单簿面板按市场重新挂载，切走再切回同一市场时，它的回退与退避记录清空，主源会立刻再试一次，与第一次打开一个新市场相同；`l2` 仍不可用时最多多等 5 秒才显示五档。没有把记录移到面板之外：没去过的市场本来就要试一次，移出去也省不掉这段等待。
- `l2` 与账户数据同在共享连接上，这条连接重连时订单簿也一起重来。

### 验证

单测：`l2-codec`、`use-l2-book-subscription`、`orderbook-feed-l2-retry`、`orderbook-feed-probe-cancellation`、`mobile-orderbook-subscription`、`trades-panel`、`use-swap-orderbook`、`spot-swap-modal`、`spot-swap-execution-guard`；逐条撤掉第 3 至 8 条中的关键判断，对应用例会失败。实测脚本、读数与没有验证的部分见[任务记录](../work-memory/sessions/2026-12-27-orderbook-live-l2.md)。
