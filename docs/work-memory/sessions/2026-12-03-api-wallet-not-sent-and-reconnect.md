<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-api-wallet-not-sent-and-reconnect",
  "date": "2026-12-03",
  "title": "API 钱包未发送误报、同账户重连清空与对账离线暂停",
  "kind": "task",
  "status": "verified",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "2026-12-03 深度审计 N-02、N-03 与 G3-05。批准钩子记录请求是否已交给传输层：未交出的失败回到确认页并显示原因，交出后的一律对账。同一钱包重连解析期间保持身份，E2 只保留未保存的成功授权。预检与对账直接读 extraAgents，随租约中止并限 10 秒。限制：E2 下已发出的批准连同密钥被清；解析中的页面列表仍属 F5d。",
  "thread": null,
  "baseCommit": "a063a5cdac031eb7e80973516aa85f8990a4d3ed",
  "commits": [],
  "sources": [
    { "path": "docs/api-wallet-redesign-notes.md" },
    { "path": "docs/mobile-data-presentation.md" },
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" },
    { "path": "docs/wallet-session-reconnect-practice.md" },
    { "path": "apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts" },
    { "path": "apps/terminal/src/components/api-wallet/api-wallet-approval-errors.ts" },
    { "path": "apps/terminal/src/components/api-wallet/api-wallet-session.ts" },
    { "path": "apps/terminal/src/components/api-wallet/api-wallet-action-modal.tsx" },
    { "path": "apps/terminal/src/hooks/wallet/explicit-approval-delivery.ts" },
    { "path": "apps/terminal/src/hooks/wallet/use-explicit-agent-approval.ts" },
    { "path": "apps/terminal/src/lib/tests/use-api-wallet-controller-outcomes.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/api-wallet-session.test.ts" },
    { "path": "apps/terminal/src/lib/tests/use-explicit-agent-approval.test.tsx" }
  ],
  "supersedes": []
}
-->
# API 钱包未发送误报、同账户重连清空与对账离线暂停

## 背景与范围

同步记录。运营方要求修复 2026-12-03 深度审计报告中的 N-02、N-03，以及同一文件内的 G3-05，不得顺手处理其他审查项。工作树基于 `a063a5cd`，分支 `fix/api-wallet-errors-and-reconnect`。当前会话没有取得可核对的任务标识。改动只涉及 `/api-wallet` 页的授权与删除弹窗（桌面与手机）、它的控制器，以及该页使用的显式 Agent 批准钩子。

- **N-02**：控制器原来只认三个确定性错误名：`ApiRequestError`、`ValidationError` 和 `ExchangeActionDeadlineError`。其他失败一律先标记签名完成，再读 8 次 `extraAgents`，最后报「可能已成功」的未知结果。这些失败包括：法务拒绝或无法核实（未接受条款、受限、超时、429、离线）；签名人恢复不一致（可能被 SDK 包在 `AbstractWalletError.cause` 里）；会话在签名期间变化。`ValidationError` 和期限错误则报「Hyperliquid rejected the request」。
- **N-03**：同一钱包短暂重连时，会话进入解析中，地址暂时为空，身份键随之变化。结果是租约被中止，尚未保存的一次性密钥和进行中的授权被清掉。
- **G3-05**：预检与对账调用的是被动列表查询的 `refetch`。该查询的 `networkMode` 为 `online`，离线时会无限期暂停，动作就停在对账中。

## 结论与依据

**送达记录决定是否可能已发送。** 批准请求只能经 `useExplicitAgentApproval` 为它构建的传输层到达 Hyperliquid。

- 钩子为每次调用记下是否已经要求传输层发送（`delivery.requested`，在 `execute` 调用 `baseTransport.request` 前置位）。失败时把 `not-sent` 或 `maybe-sent` 记在错误对象上（`explicit-approval-delivery.ts`，WeakMap，`maybe-sent` 不降级）。
- 依据：在传输层被要求发送之前抛出的错误，无论是什么，都证明没有发出；在那之后抛出的错误，无论文本怎么写，都可能已经执行。
- 这一层同时覆盖审计点名的错误，以及钩子自己抛出的 `LocalizedActionError`（签名期间会话或钱包变化、租约拒绝提交、另一项批准进行中）。所以没有逐个扩充名单。

**分类顺序**（`classifyApiWalletApprovalFailure`）：

1. `ApiRequestError`（交易所自己的回答）保留 `apiError`。
2. 记录为 `maybe-sent` 的一律对账，即使错误文本像钱包拒签。SDK `@nktkas/hyperliquid@0.33.3` 会把非 JSON 响应正文写进 `HttpRequestError.message`，`isWalletRejectionError` 又按文本匹配（Codex P1-1）。
3. 名单内的未发送错误：地区拒绝 `TradingRegionBlockedError`；按名称识别的 `LegalActionNotAllowedError`、`ValidationError`、`WalletAccountMismatchError`；以及 `isExchangeRequestStoppedBeforeSending` 接受的一切。查找只沿 `AbstractWalletError.cause` 向下，最多 6 层。
4. 钱包拒签保持 `rejected`。
5. 记录为 `not-sent` 的其他错误按未发送处理。
6. 没有记录、也不在名单内的，照旧对账。

**未发送时的处理。** 未发送的动作回到 review（`state: current.state`）：不对账，不标记签名完成，原因经 `classifyActionErrorOr` 分类后保存，同一把本地密钥可以再签。

**文案。**

- 开始期限沿用 ADR 0053 的「Nothing was signed or sent」。
- 法务失败保留自己的文案，签名器失败显示「The wallet could not sign the request」。这两种失败都可能发生在签名之后，所以都不声称「未签名」。
- 签名期间会话变化，显示「The active wallet or network changed」。

**同账户重连。** `settleApiWalletIdentity`（`api-wallet-session.ts`）配合 `useFundsSessionHold` 与 `useHeldWhileResolving`，在解析中保持最后一次已确定的账户、签名器和会话模式。这与资金弹窗用的是同一保持，所以身份键不变，不中止租约，也不清状态。

- 预检、对账和 Verify again 都按动作自身的 `ownerAddress` 读取。
- 保持期间确认按钮禁用（动作视图的 `confirmDisabled`），与资金弹窗的「提交禁用」一致。
- 在重新渲染之前落下的点击，以及读完时仍处于保持中的预检，都只显示预检失败，不签名。
- 保持在预检读取期间开始又结束的，不拦截：身份没有变化，钩子还会再核对一次实时会话。
- 钩子在签名返回后仍核对实时会话。因此钱包在解析期间作答时请求不会发出，动作回到 review 并显示身份变化原因；解析完成后作答的，正常得到结果。
- 进度文案使用发起签名时记在动作上的 `signer`，所以邮箱钱包的批准不会因为目录重载而改显外部钱包提示（Codex P2-5）。
- 控制器的 `identityKeyRef`、`sessionHeldRef`、`activeActionRef` 改在每次提交后的 layout effect 中同步，不再在渲染期间赋值。这样，被 React 丢弃的渲染不会让在途回调失效（Codex P2-4）。

**E2 与身份切换。**

- **E2**（已登录、钱包离开目录、未观察到另一个已连接地址，网络与会话模式未变）只保留「授权成功且密钥未保存」的动作（`canKeepApiWalletActionAway`）。保留后即使勾选「已保存」也不失效（`keptUnder`），直到用户点完成或身份再次变化。
- 立即清空 `credentialRef`、`generatedAddress`、`activeAction` 并中止租约的情况：换账户或签名器、Agent-only、换网络、退出登录、观察到另一个已连接地址。

**读取不暂停。**

- 预检与对账不再经过页面查询，直接调用 `info.extraAgents(params, signal)`。这个 signal 由租约中止和 10 秒计时器（`API_WALLET_READ_TIMEOUT_MS`）共同触发；对不响应 signal 的请求，`settleBeforeAbort` 也会在中止时结束等待。
- 有效快照在取消同键在途请求后写回页面查询，做法同 `fetchFreshAccountAbstraction`。
- 读取期间页面查询如果已经收到新数据（`dataUpdateCount` 变了），就不写回，这样旧的读取不会覆盖更新的列表。
- 失败的读取不改动页面查询。被动列表查询保持 `online`。

**未采用的方案。**

- 先取消、再 `fetchQuery({ networkMode: "always", staleTime: 0 })`（第一轮实现）：不采用。原因有二：一是设备时钟回拨时，`isStaleByTime` 为假会跳过请求；二是页面观察者离开时，查询会 revert 并交回缓存数据（工作流复核 W6、W7）。
- 把所有 `LocalizedActionError` 列为未发送：不采用。改用送达记录，因为它只依据传输层是否被调用，不依赖错误类型。
- 把 E2 保留扩大到已发出的批准：不采用。运营方把 E2 限定为未保存的成功授权。

**文档同步。**

- `docs/api-wallet-redesign-notes.md` 末尾新增「Correction (2026-12-03 …)」。
- `docs/mobile-data-presentation.md` 的「钱包会话解析中」表新增 API 钱包弹窗一行。
- `CHANGELOG.md` 的 Fixed 新增三条。
- 各语言 `messages.po` 只多一行来源注释（复用已有文案 `The request could not be completed. Try again.`），没有新增 msgid。

## 验证与限制

以下结果都针对本工作树提交前的最终改动（基线 `a063a5cd`，2026-12-03）。

**本地检查**

- 通过的检查：
  - `pnpm exec biome check`（12 个改动的 TS/TSX 文件）；
  - `pnpm --filter @sairn/terminal typecheck`；
  - `git diff --check`。
- 相关的 6 个测试文件共 190 个用例全部通过：
  - `use-api-wallet-controller-outcomes` 47 个；
  - `use-api-wallet-controller` 35 个；
  - `use-api-wallet-controller-query` 11 个；
  - `api-wallet-session` 30 个；
  - `api-wallet-action-modal` 18 个；
  - `use-explicit-agent-approval` 49 个。
- 最终代码的全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`：838 个文件通过、1 个跳过；13,440 个用例通过、1 个跳过；耗时 364 秒。
- 之前一轮全量运行（增量复核修复之前的代码）有 4 个文件超时失败：
  - `positions-panel-preload` 的 `beforeAll` 超过 30 秒；
  - `chart-build-assets`、`mobile-agent-sync-modal`、`mobile-history-cards` 各有一个用例超过 5 秒。
  - 当时本机负载在 38–46 之间，整轮耗时 1054 秒。这 4 个文件随后单独重跑，85 个用例全部通过，而且都不在本任务的改动范围内。
- 第一轮修复后的全量运行也全部通过：838 个文件，13,419 个用例。
- `pnpm i18n:extract`：14 个 `messages.po` 各加一行来源注释，没有新增 msgid。

**先失败的测试**

把 `use-api-wallet-controller-outcomes.test.tsx` 的 47 个用例换到旧控制器上运行。只替换控制器文件，跑完还原并用 `cmp` 核对。

- **基线控制器**：30 个失败、17 个通过。通过的 17 个分三类：
  - 12 个是 N-03 防止过度保留的用例；
  - 1 个是「只作为普通 cause 携带未发送错误时仍对账」；
  - 4 个是读取用例，旧的 `refetch` 恰好也满足。
- **第一轮修复**（即 Codex 与第一轮工作流审查的版本）：11 个失败、36 个通过。失败的用例与复核成立项一一对应：
  - 钩子自身停下（Codex P2-2）；
  - 传输层从未发送的签名器失败（W2）；
  - 传输之后像拒签的错误文本（P1-1）；
  - 解析中作答回到复核（W1）；
  - 预检期间开始重连（W3、W8）；
  - 邮箱签名文案（P2-5）；
  - 解析中 Verify again（W5）；
  - 时钟回拨（W7）；
  - 被放弃的渲染（P2-4）；
  - 增量复核的确认按钮禁用与「保留更新的列表」。
- `api-wallet-session.test.ts` 和钩子的 4 个送达用例依赖本次新增的模块，在基线上无法运行。

**变异测试**

变异测试针对最终代码运行，脚本为 `mutate4.py`：

- 范围是 6 个测试文件、190 个用例，参数 `--testTimeout=20000`。
- 每个变异单独应用，跑完就还原。全部跑完后，6 个被变异的源文件 md5 都与变异前一致。
- 结果：39 个变异中 38 个被杀死，每一个都对应行为的用例失败，没有超时。

| 变异 | 失败用例 |
| --- | --- |
| M1 删除未发送分支 | 17 |
| M2 不沿 `AbstractWalletError` 查找 | 3 |
| M3 沿任意 cause 查找 | 2 |
| M4 名单去掉 `WalletAccountMismatchError` | 6 |
| M5 名单去掉 `ValidationError` | 2 |
| M6 `ApiRequestError` 不算明确拒绝 | 6 |
| M23 已交给传输层的不优先对账 | 2 |
| M24 记录为未发送的其他错误不算未发送 | 4 |
| M25 钩子不记录已请求传输 | 1 |
| M26 钩子不记录送达状态 | 4 |
| M27 控制器不读送达记录 | 4 |
| M28 送达记录可从 maybe-sent 降级 | 1 |
| M7 解析中不保持身份 | 7 |
| M8 E2 不保留未保存密钥 | 4 |
| M9 E2 保留任意阶段 | 4 |
| M10 E2 不看已观察到的其他钱包 | 4 |
| M11 E2 不看网络 | 2 |
| M22 E2 不要求仍在登录 | 2 |
| M12 离开身份的动作不清 | 2 |
| M13 解析中确认不拦截 | 1 |
| M30 预检读完后不再检查保持 | 1 |
| M31 进度文案不用动作记录的签名方式 | 1 |
| M32 解析中 Verify again 不可用 | 1 |
| M17 身份明确切换判断失效 | 3 |
| M18 无账户时完成也刷新被动查询 | 1 |
| M20 保存后不再保留 | 3 |
| M21 回到原账户不清 `keptUnder` | 1 |
| M33 ref 改回渲染期间写入 | 1 |
| M14 读取不设 10 秒上限 | 2 |
| M15 读取不随租约中止 | 1 |
| M34 不响应 signal 的请求不被截断 | 2 |
| M16 有效快照不写回列表 | 2 |
| M35 改回经页面查询缓存读取 | 7 |
| M36 写回不核对列表在读取期间是否更新 | 1 |
| M37 写回前不取消列表在途请求 | 1 |
| M38 解析中确认按钮不禁用（控制器） | 1 |
| M39 解析中确认按钮不禁用（弹窗） | 1 |
| M19 下载时不核对密钥所属身份 | 0（存活，见后续） |

**复核**

按 `docs/agent-handbook.md` §7 跑了一轮 Codex CLI 只读复核，参数为 `codex exec -m gpt-6.2-astra -s read-only -c approval_policy='"never"' -c model_reasoning_effort='"low"'`。审查对象是第一轮修复，评分 6/10，报 P1 一项、P2 四项、P3 一项。逐项对照源码核实后全部成立，均已修复：

- **P1-1**：传输后的 HTTP 错误正文被读成钱包拒签。改为送达记录优先对账。
- **P2-2**：钩子自身的 `LocalizedActionError` 被送去对账。改由送达记录判定。
- **P2-3**：租约中止停不住底层读取，也拦不住缓存写入。改为直接读取，由租约和计时器共同中止。
- **P2-4**：被丢弃的渲染改写了 ref。改为在 layout effect 中同步，并补了一个挂起后放弃的转场用例。
- **P2-5**：邮箱签名文案会被换掉。改为在动作上记录签名方式。
- **P3-6**：「任意深度」的措辞、边界用例和任务记录链接。已按实际的 6 层限制修正。

同时跑了一轮工作流只读复核（15 个代理），审查对象同样是第一轮修复，确认 11 项：

- 已修复：W1、W2、W3、W8（未发送误报为未知）；W5（解析中 Verify again 无效）；W6、W7（TanStack 取消回退与时钟回拨跳过请求）；W9（CHANGELOG 对旧结果的描述）；W10（任务记录不存在）；W11（「密钥未显示」的断言不可能失败，改为先切换显示再断言）。
- 只改文档：W4（E2 下已发出的批准连同密钥被清）。这是运营方限定的范围，CHANGELOG 和说明文档已写明。

第一轮复核之后，又用工作流对最终改动做了一轮只读增量复核：4 个维度，每条发现由一名反驳者核实，共 9 个代理。变异脚本运行期间，审查代理读取的是 md5 核对过的源文件快照。共报 5 项，全部成立，都是 P3，均已处理：

- 说明文档写「a preflight that finishes after a hold began」不签名。实际上代码只在读完时检查保持，所以改为「读完时仍在解析中」。保持在读取期间开始又结束的情况已写明不拦截：身份不变，钩子会再核对。
- 写回可能用较旧的读取覆盖读取期间到达的列表，且 `cancelQueries` 没有用例覆盖。改为比较 `dataUpdateCount`，并补两个用例，对应变异 M36、M37。
- CHANGELOG 写「不再在时钟回拨时复用缓存」，但旧的 `refetch` 从未有这个问题，问题只出在第一轮修复的 `fetchQuery` 上。已删去这半句。
- 确认按钮在解析中仍可点击，与登记在「钱包会话解析中」表中的「不启用任何操作」不符。改为在保持期间禁用，同时保留处理函数里的拦截，用于处理重新渲染之前落下的点击。对应变异 M38、M39。
- 两处 JSDoc 与代码不符：`settleBeforeAbort` 说「after milliseconds」，分类器说「delivery decides first」。已按代码改正。

**输入路径与未验证项**

- 所有交互验证都在 jsdom 中进行：事件由脚本派发，钱包会话、Privy 和 Hyperliquid 客户端都是模拟的。没有使用真实钱包、真实网络、真实浏览器或真机。
- 以下行为未在真机上验证：重连期间的保持、离线读取 10 秒后结束、邮箱钱包签名提示。
- 以上结果不构成发布或真机验收的证据。

## 后续与替代关系

- E2 中已经发出的批准连同其密钥会被清掉；授权若已生效，用户就没有机会保存密钥。这是运营方限定的范围，工作流复核 W4 指出过，未改。
- 解析中，弹窗背后的页面列表仍显示未连接状态（F5d，见 `docs/mobile-data-presentation.md`），本任务未改。
- 被保留的一次性密钥在刷新或离开页面后丢失，与修复前相同。
- 变异 M19（下载时不核对密钥所属身份）存活。有动作存在时，没有公开入口能生成或替换密钥，这项检查目前不可达，保留作防御。
- 本记录不替代任何既有决策。`docs/api-wallet-redesign-notes.md` 中「身份变化立即清空」一条已就同账户重连作出更正，并链接到本记录。下次先查该文档末尾的 Correction、`use-api-wallet-controller-outcomes.test.tsx` 和本记录。
