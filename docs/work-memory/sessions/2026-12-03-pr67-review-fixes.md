<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-pr67-review-fixes",
  "date": "2026-12-03",
  "title": "PR #67 评审修复：顶部回执通知带、手机启用交易与资金回执",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "order-entry", "account-funding", "wallet-onboarding"],
  "summary": "按运营方两项决定修复 PR #67：手机页头下方为顶部回执预留通知带、恢复真实点击；手机 Enable Trading 只在首次授权查询时惰性；Sonner 补丁修复两组并存时展开锁死、点击获焦暂停与前排高度；资金回执在会话解析中保留；Codex 只读复审 4 项发现中 3 项已修；第二轮对抗复审后修正 Sonner 交互位置、触摸点按等待点击与仪表盘滚动锚定；第三轮复审后按状态分别记录 Sonner 展开与按下的位置，滚动锚定断点包含 1000px；第四轮复审后点击等待期间的新按压接着保持通道、不再移动内容；第五轮只读复核通知带，状态机没有发现，补了一例清理用例；运营方 2026-12-03 验收并批准手机运行时基线，合入 origin/main b0bee6123 后开启配对的总包体超出预算 626 字节，未推送，待运营方决定；手机运行时体积基线提高 1,895 字节，待运营方审核。G22 草稿丢失与 G21、G23 未修。",
  "thread": null,
  "baseCommit": "604a2f39c",
  "commits": ["b1585b5e5", "d469a79e4"],
  "sources": [
    {"path": "docs/trading-notifications.md"},
    {"path": "docs/adr/0019-global-trading-notifications.md"},
    {"path": "docs/mobile-data-presentation.md"},
    {"path": "docs/trading-onboarding.md"},
    {"path": "patches/sonner@2.0.7.patch"},
    {"path": "docs/terminal-performance-baseline.md"},
    {"path": "docs/work-memory/sessions/2026-12-03-mobile-notification-read-time.md"},
    {"path": "docs/work-memory/sessions/2026-12-03-mobile-trade-page-loading.md"}
  ],
  "supersedes": []
}
-->
# PR #67 评审修复：顶部回执通知带、手机启用交易与资金回执

## 背景与范围

PR #67 包含提交 A `e52f12298`（手机成交回执位置与通知可读时间）和提交 B `604a2f39c`（手机交易页加载状态），基线 `119d6d792`。对抗评审给出 G01–G51 条发现，原文保存在本机会话的临时目录，未入库。运营方随后下达修复任务，本记录是该任务的同步记录。没有可核对的任务 ID，`thread` 为 null。

- 工作树：独立工作树，分支 `claude/pr67-review-fixes`，从 PR 头 `604a2f39c` 开始，不合入 `origin/main`（开始时为 `a063a5cda`）。未推送，未更新 PR。
- 运营方决定 1：顶部回执不得在默认位置盖住页头下方的可交互区或夹具控件，测试不得用 `.press("Enter")` 代替真实点击；`notifications.pw.ts` 恢复 `.click()`，`position-close-all.pw.ts` 与 `notifications.pw.ts` 要求用真实点击全部通过（实际结果见「验证与限制」）。
- 运营方决定 2：按 `docs/trading-onboarding.md` 原契约，授权标志只看初次加载，后台复查不收回 Enable Trading，查询失败时保留与桌面一致的可点击恢复入口，同步更正 `docs/mobile-data-presentation.md`。
- 必修：阻塞 1–5；G19、G22、G06、G07、G10、G12、G26；核查 G09、G11、G21、G23 的范围；文档 G20、G30、G29；测试 G35、G05、G44、G36、G37、G45、G46、G49；以及几处代码规范问题。

## 结论与依据

### 阻塞 1、2：顶部回执遮挡与 CI 失败（决定 1）

两次 CI 失败（run 47008834628、47022011235，各 9 项失败）的原因是：手机顶部回执固定在页头下方，盖住了页头下的控件。修法是把遮挡改成让位：

- 顶部栈在 Sonner 的 `<section>` 里始终按文档流排布（`sonner.css` 的 `:has(> li)`），`observeNotificationLane`（`components/ui/observe-notification-lane.ts`）测量它的高度并写入 `--top-notification-lane`。
- 手机交易框架和仪表盘框架在页头区域下方放一个同高的占位 `NotificationLaneView`，回执出现时把工作区往下推，不再盖住内容。
- 指针按下期间通知带不改变高度：按下到点击之间内容不移动。鼠标松开或按压取消后在下一个任务应用；触摸与触控笔松开后等它的点击到达再应用（点按的点击是 pointerup 之后的单独任务），没有点击时最多等 600 ms；等待期间开始的下一次按压结束等待并接着保持通道，标记期间按在顶部栈范围内的按压算从栈上开始；同一指针再次按下或同类指针开始新的主按压时，之前没收到松开的按压被清除，并重算标记；窗口失焦时清除按下状态。
- 仪表盘框架（`DashboardFrameView` 画布）在 `max-width: 1000px`（含 1000px，与 `useIsMobile` 一致）关闭滚动锚定（`overflow-anchor: none`），否则 Chromium 会把按文档滚动的页面往下滚同样距离，抵消让位。交易页的页面容器在基线上已经关闭。关闭的是整个画布的滚动锚定，视口上方其它内容变高时也不再补偿。
- 手机顶部偏移改为页头底部（`MOBILE_ORDER_TOP_OFFSET`），去掉了 A 的横屏 clamp（G12）。桌面在切换断点后的顶部回执落在 TopNav 下方（`DESKTOP_ORDER_TOP_OFFSET = calc(5.5rem + 12px)`，G10）。
- 代价写在 `docs/trading-notifications.md`：回执出现和消失时工作区会上下移动一次。没有选择的方案：
  - 只调整夹具位置：运营方不接受。
  - 把回执移到别处：会重新遮挡行情栏或持仓。
- `notifications.pw.ts` 中被改成 `.press("Enter")` 的地方全部恢复为 `.click()`，并新增了通知带几何、两组并存的触摸路径和鼠标点击获焦后恢复计时的用例。`position-close-all.fixture.tsx` 只在 `<main>` 顶部加了一条粘性的 `NotificationLaneView`，没有页头区域，所以那里的顶部回执从视口顶端开始、把夹具控件往下推；页头之下的偏移和通知带几何只由 `notifications.pw.ts`（夹具渲染真实的页头区域观察与 `DashboardFrameView`）覆盖。两套夹具都没有靠移开控件来规避遮挡。

### 阻塞 3：两组通知并存时展开状态锁死

Sonner 补丁分别记下最后一次展开通知（悬停或 Alt+T）的位置（`expandedStackRef`）和最后一次按下的位置（`pressedStackRef`）；某个位置的栈卸载时（它再也收不到 mouseleave 或 pointerup），只复位记在它名下的 `expanded` 或 `interacting`，关闭某组最后一条通知后另一组恢复计时并按时关闭。关闭的是另一个位置时不复位，正被悬停或按住的栈继续暂停。演变：第一版对任何栈卸载都复位；第二轮复审 sonner-1 之后改为记一个位置（`interactionStackRef`）同时管两项状态；第三轮复审发现两项状态可能分属两个位置，改为分别记录。

同一补丁里还有两处修改：

- G06：只有键盘焦点（`:focus-visible`）才暂停计时，点击带来的焦点不暂停。
- G07：前排通知退场的 200 ms 内，`--front-toast-height` 取下一张仍存在的卡片的高度，不再塌成 0。

`pnpm-lock.yaml` 只有补丁哈希变化（3 行）。

### 阻塞 4：资金回执与钱包重连

`account-outcome-toast.tsx` 用 `useFundsSessionHold` 判断会话是否处于解析中，解析期间不退役、不关闭资金回执。账户比较两侧都转成小写（G05）。确认换了账户之后，回执整条退役并调用 `toast.dismiss`。CCTP 充值进度不经过这条路径。

### 阻塞 5：手机 Enable Trading（决定 2）

- 删除提交 B 在 hl-react 中新增的 `isAgentApprovalRequired` / `isBuilderFeeApprovalRequired`。`use-agent-status.ts` 和 `use-trading-status.ts` 恢复为基线内容。
- 手机按钮改用与桌面相同的公式：`isApprovalLoading = isSignerReady ? requiresBuilderFee && isBuilderFeeLoading : isSignerLoading`。这里的 loading 只在首次查询时为真。后台复查、离线暂停或查询失败时，按钮仍是可点击的 Enable Trading，点击后由授权流程重新读取权威状态。
- Agent-only 会话在任何阶段都显示需到桌面授权的原因（G19）。
- 三份文档改为同一条规则：`trading-onboarding.md`、`mobile-data-presentation.md`、`order-entry-surface-parity.md`。

### 其他条目

- G26：手机委托与 TWAP 计数共用 `isAwaitingSnapshot`。流在重新订阅时两个计数都转圈，即使仍保留着已过期的旧快照。
- G09：带市场字段的手机回执（含 TP/SL 与逐仓保证金）在展示开始时选定顶部位置。G36：位置一旦选定，跨断点后保持不变。
- G14：紧凑成交量使用 Lingui 占位符 `{summary} <0>{filledSize}</0>`，14 个目录新增一条，译文可以调整语序。
- G13：删除组件注释，理由移到 `docs/trading-notifications.md`；`funds-recovery-history-match.tsx` 改用 `interface Props`。`mobile-trade-view.tsx` 的嵌套三元拆为 `getHeaderLeverage` 和 `getApprovalButtonText`。
- G20、G30：更新了 `docs/trading-notifications.md`、ADR 0019、`docs/confirmation-surfaces.md` 和 `docs/order-entry-surface-parity.md`，`CHANGELOG.md` 的条目按相邻格式重写。
  - ADR 0019 记录了决策 1、4、8 被局部替代。
  - 对 AGENTS.md「instead of creating independent positioned stacks」的解读：顶部栈与底部栈是同一个 `AppToaster` 内的两个位置，不是另建的浮层，所以按这一解读不冲突。运营方 2026-12-03 确认接受这一解读，AGENTS.md 不改。
- G22，未修代码（运营方 2026-12-03 决定本次不修，保持现状与文档登记，留待后续单开 PR）：
  - 钱包会话解析中，`useAssetLeverage` 的交易身份变为 `disconnected`，手机设置抽屉因此重挂载，草稿丢失。这在改动前就存在。
  - 修复需要在解析期间保持交易身份，或另设草稿身份。交易身份同时用于执行守卫，属于护栏改动。
  - `docs/mobile-data-presentation.md` 已撤回「重连期间保留编辑」的说法，并在「钱包会话解析中」表里登记了这一行，注明它与 AGENTS.md 要求的保留草稿不一致。
- G11：通知带把内容推下去，不依赖页面是否滚动。浏览器用例覆盖了带高和推移。
- G21、G23 是改动前就有的问题，本次未改，见「后续与替代关系」。

### 体积预算：手机运行时增量重定基线（运营方 2026-12-03 批准）

固定身份的配对构建（`main` `119d6d792`、PR 头 `604a2f39c` 与本工作树，各在关闭与开启配对时构建）显示，修复后只有手机运行时增量超出容差。最终代码（第四轮复审修复之后重新构建）对旧基线为关闭配对 +10,920（超 920）、开启 +10,924（超 924）；第二轮之后的一次构建为 +10,787 与 +10,788；PR 头本身为 +9,924 与 +9,928。相对 `main` 的增长 +1,895（开启 +1,887），约一半来自 PR 头自己的提交：资金块重新分组 +342、手机顶部栈样式 +456、`use-held-while-resolving` +437，toaster 脚本 −308，其它 −28，合计 +899；评审修复 +996：通知带观察器与 Sonner 补丁使 toaster 脚本 +769、样式 +41，资金回执的会话保持 +340（其中 179 从 `use-held-while-resolving` 移入），其它 +25。逐块数据见 `docs/terminal-performance-baseline.md` 的「PR #67 review fixes mobile-runtime re-baseline (2026-12-03)」。

- 处理：手机运行时基线按两种配对状态中较大的增量提高 +1,895，到 116,127，容差不变；最终代码的两种配对状态构建都以 0 退出，用新基线复查也不超；关闭配对保留 `main` 的 975 字节余量，开启为 971（`main` 963）。增长来自本 PR 评审中的行为（提交 A、B 的顶部栈、资金块重组与加载状态，以及运营方决定 1 与阻塞 4 要求的修复），按 `docs/terminal-performance-baseline.md` 的重定规则记录为有意重定；是否接受由运营方审核，不接受时需要从这些块中削减约 920 字节。
- 未重定、但余量变小：开启配对时总量只剩 448 字节（`main` 4,487），低于 `docs/agent-handbook.md` 发布预检要求的 1,000 字节，带这项改动发布前需要先重定总量或削减；桌面运行时增量关闭配对时剩 365 字节（`main` 1,318），高于预检对其它预算要求的 200 字节，但不到 1 kB，按手册需要再用 CI 式元数据量一次。

### Codex 只读复审（2026-12-03，`gpt-6.2-sol`，强度 low）

全部本地改动完成后，按 `docs/agent-handbook.md` 第 7 节对未提交的改动跑了一轮只读复审，共 4 项发现，逐项核对后处理如下。

1. major，成立。指针按住期间新回执到达时，通知带不变高，但顶部栈仍会盖在按住的控件上，松开可能落在回执上，点击丢失。修法：通知带等待期间，Toaster 的 `<section>` 标记 `data-notification-lane-pending`，手机顶部栈在这期间不接收指针，按压照常落到原控件，松开后通知带更新并撤销标记。按压从栈内开始时不标记。新增 `notification-lane.test.ts` 两例，以及 Chromium 用例：鼠标先在页头下方按住，此时到达的长回执盖住按压点，松开后点击仍落在原控件上。
2. major，成立。资金回执如果在切换账户的解析期间才第一次挂载，`useFundsSessionHold` 没有见过原地址，钱包已经报告另一个已连接地址时仍会保留显示。修法：回执另外用自己的发起账户核对钱包报告的已连接地址，不一致时不显示并整条撤下。
3. minor，成立，属于 G06 同类问题。Sonner 的 `<ol>` 带 `tabIndex=-1`，点按列表留白会让列表获得焦点并暂停计时。
   - 第一版让列表 `onFocus` 同样只认 `:focus-visible`。Chromium 用例证明这不成立：热键处理函数里脚本调用的 `focus()` 不匹配 `:focus-visible`，Alt+T 因此也不再暂停计时。
   - 最终修法：补丁在热键处理函数调用 `listRef.current.focus()` 的前后置一个 `hotkeyFocusRef` 标志，列表 `onFocus` 只在焦点落在列表本身且标志为真时暂停该位置。卡片自身的 `onFocus` 仍按 `:focus-visible` 判断（G06）。
   - 单测不再模拟 `:focus-visible`：热键用例走真实的 Alt+T，另加一例「脚本或点按让列表获焦不算阅读」。
   - 新增两个 Chromium 用例：Alt+T 期间短回执不关闭，Esc 并移开焦点后按时关闭；鼠标点按列表留白让列表获焦，指针离开后按时关闭。
   - `pnpm patch-commit` 两次都改动了锁文件里与本任务无关的依赖解析（约 118 行），两次都按手册还原锁文件，只替换补丁哈希。
4. minor，部分成立。手机顶部栈有意不折叠：每条卡片按文档流完整显示，`opacity: 1` 的覆盖正是为此而设。所以「折叠时后方内容不透出」那句的适用范围在文档里补清楚了。后排卡片的关闭按钮在焦点进入通知区之前是 `tabIndex=-1`，但 Tab 会先到达卡片本身（`tabIndex=0`），焦点一进入通知区，所有卡片的控件都可以用 Tab 到达。代码未改，记为后续可选项。

### 第二轮对抗复审（2026-12-03，工作流）

Codex 复审修完后，用工作流对未提交改动又跑了一轮对抗复审：先由发现代理提出问题，再由独立代理逐条尝试反驳。成立的修复如下，被反驳的不改。

- sonner-1，成立：第一版栈卸载复位不看是哪一组，关闭一组会让另一组正在按住或悬停的卡片开始计时，与 ADR 0019 的「两个位置可同时暂停」矛盾。修法见上文「阻塞 3」，新增单测「keeps a press on the remaining stack paused」「keeps the hovered remaining stack expanded」。
- sonner-2，被反驳（列表已有焦点时按 Alt+T 不触发 focus 事件，按当时文档属于「点按获得的焦点」）。代码仍收紧了：热键处理函数发现列表已有焦点时直接标记该位置为阅读，因为按下 Alt+T 本身就是阅读的来源；新增单测「treats the hotkey as reading when its list already has focus」，文档同步。
- sonner-3，成立：文档说 Alt+T「只聚焦后渲染的那个，上游行为」，Esc 可以在 Tab 离开后收起，两句都与补丁不符。补丁只给排在第一的列表挂 `listRef`（默认的底部位置有通知时就是它），Esc 只在焦点仍在通知区内时收起。`docs/trading-notifications.md` 已按代码改写。
- lane-1 与 docs-tests-06，成立：触摸点按的点击在 pointerup 之后作为单独任务到达，通知带在下一个任务就更新，点击可能落到被推开后的位置或回执上。修法：触摸与触控笔松开后等点击（文档捕获阶段监听），最多 600 ms；按压取消和鼠标照旧在下一个任务更新。新增 `notification-lane.test.ts` 两例，以及触摸 Chromium 用例（CDP 注入 touchStart，按住期间回执到达并盖住按压点，touchEnd 后点击仍落在原控件上）。修复前该浏览器用例失败（点击落在 `DIV` 上）。
- lane-2，成立：仪表盘页面按文档滚动，Chromium 的滚动锚定会抵消通知带的让位，已滚到页头下方的控件仍被盖住。修法见上文，新增 Chromium 用例「pushes scrolled page content below a new receipt instead of covering it」；修复前失败（控件仍在 y=65，回执底边 379）。
- lane-3，被反驳，未改代码：等待标记期间整个顶部栈不接收指针，是本任务为落实运营方决定 1 选择的做法，不是运营方指定的设计。反驳代理认为 Chromium 和 WebKit 在另一指针按住期间不会把第二指的点按识别为单击，但这一点没有在浏览器或真机上验证（第三轮复审指出原记录把它写成了结论），已作为限制写进 `docs/trading-notifications.md` 与本记录「未验证范围」。
- docs-tests-01（与 sonner-3 同一处）、docs-tests-02（本记录「背景与范围」里的真实点击通过结论没有对应的命令与结果）、docs-tests-03（「阻塞 1、2」把 close-all 夹具说成有真实页头区域），均成立，已改。
- docs-tests-04、docs-tests-05，被反驳：加载记录的 `verified` 有命令、结果与版本，局部失效按 README 追加范围；手机授权按钮测试的模拟正好是组件读取的字段，钩子契约另由 `use-agent-status-cache.test.tsx` 对真实 QueryClient 验证。

### 第三轮对抗复审（2026-12-03，工作流）

第二轮修完后，又用工作流对未提交改动跑了一轮对抗复审：分 Sonner 补丁、通知带、滚动锚定、文档与测试几个方向提出问题，再由独立代理逐条反驳。处理如下。

- Sonner 两项状态共用一个位置，成立：一组被按住、另一组被悬停或用热键展开时，关闭其中一组会复位记在另一组名下的状态，或者该复位的没有复位。修法见上文「阻塞 3」，新增 5 例单测：悬停一组后在另一组按下、再关闭悬停的那组（展开随之复位）、热键展开另一组后关闭按下的位置、热键所在位置关闭后另一组恢复、悬停的位置关闭时另一组的按压继续暂停、按下的位置关闭时被悬停的另一组保持展开。
- 通知带 F1（major），成立：松开后没有点击（拖动滑块、长按、点按禁用按钮）时，等待标记最多保留 600 ms，这期间用户点按可见回执上的 Dismiss，按压穿过回执落到下方控件，点击也落在那里。当时的修法：没有其它按住的指针时，任何按下先结束上一次点击等待、让通道补上，再记录这次按压。第四轮复审指出这让内容在新按压一开始就移动，已改掉，见下文「第四轮」。Chromium 用例写过又删掉：CDP 注入的触摸在按住 900 ms 后松开仍会产生点击，复现不了「松开后没有点击」，只有单元测试覆盖。另一根手指仍按住时的同类情形（复审建议按坐标判断按压是否落在栈上）没有处理，记为限制。
- 通知带 F2，成立：栈内按压在松开后要等下一次按压才清除，期间另一处按住的指针得不到等待标记的保护。修法：仍有其它指针按住时，松开的栈内按压立即清除并重算标记；下一次按下开始时清除已松开的栈内按压。新增单测「forgets a released press on the stack when the next press starts elsewhere」「protects a held press again when a press on the stack ends」。
- 通知带 F3，成立，加固：松开事件没有到达文档时，按压一直留在记录里，通道冻结。修法：同一指针再次按下，或同类指针开始新的主按压时，清除之前没收到松开的按压，连同它在栈内的记录。新增单测「drops a pointer whose release never arrived…」，以及之后补的「stops protecting a lost press on the stack once a new primary touch replaces it」（该例在只清 `pressed`、不清栈内记录的代码上失败，补一行后通过）。
- 通知带 F4，成立，改动前已存在，未改：Sonner 把新通知插在列表最前，手机顶部栈按文档流排列，从回执上开始的按压期间到达新回执，被按住的卡片会下移，触摸点击落到新卡片上。已写进 `docs/trading-notifications.md` 的限制。
- 滚动锚定 F1，成立：`max-[1000px]:` 在 Tailwind v4 编译为 `width < 1000px`，恰好 1000px 宽时通知带存在而滚动锚定未关闭。修法：改用 `[@media(max-width:1000px)]:`，滚动用例改为在 390×844 与 1000×900 各跑一次。
- 滚动锚定 F2（nit），成立：关闭的是整个画布的滚动锚定，不只影响通知带。按与交易页相同的取舍接受，文档写明。
- 图表 iframe，成立：通知带只听顶层文档的指针事件，在 TradingView 图表 iframe 里的按压看不到，按进 iframe 时窗口失焦还会让正在保持的通道立即更新。未改代码，`docs/trading-notifications.md`、ADR 0019 与 `CHANGELOG.md` 写明图表内的按压不在保持范围内。
- 热键复位缺测试，成立：补了「resumes the other stack after the hotkey's stack closes」。
- 通知带位置只由夹具覆盖，成立：夹具照搬页头区域与通道的结构，不能证明真实页头这样接线。新增渲染用例：`dashboard-chrome.test.tsx` 断言手机 `DashboardHeader` 的粘性容器里页头区域之后紧跟通道、桌面没有通道；`mobile-terminal-disclosure-state.test.tsx` 断言交易框架里页头区域之后是通道、再之后是 `<main>`。
- 记录里 lane-3 的结论没有验证，成立：已改写，见上文。
- 记录说顶部栈始终按文档流排布不准确，被反驳，未改。

### 第四轮对抗复审（2026-12-03，工作流，只读）

第三轮修完、全量 Vitest 通过之后，又用工作流做了一轮只读复审：通知带、Sonner 补丁、滚动锚定与位置用例、文档四个方向各一个复审代理，每条发现再交一个独立代理反驳（共 10 个代理）。滚动锚定与位置用例方向没有发现；文档方向的第三条（本记录对旧计时器断言的描述）超出每个方向核对两条的上限，没有核对，相关用例随后已重写。

- 新按压移动内容（major），成立：第三轮的 F1 修法在点击等待期间的下一次按下时立即补上通道，而这次按压已经命中了原控件，内容在按住期间下移，点按的点击可能落到移过来的别的控件上，与「按下到点击之间内容不移动」矛盾；原单测断言的正是这个移动。修法：等待期间开始的按压只结束等待（清计时器、清点击等待、清已松开的栈内按压），由它接着保持通道，直到它自己的松开与点击之后才更新。为了不重新引出 F1，等待标记期间按在顶部栈范围内（按 `clientX`/`clientY` 与栈的矩形比较）的按压算从栈上开始，标记随即撤下，点按的点击落到回执上；这次按压的 pointerdown 与 pointerup 仍发给了下方控件，写进文档。只在标记期间按坐标判断：顶部栈可接收指针时，按在栈的矩形里却没命中栈的按压不算。
- 清除旧按压后不重算标记（minor），成立：仍有其它指针按住时，清除丢失松开的栈内按压后没有重算等待标记，顶部栈在下一次尺寸变化前仍接收指针；第三轮把 LN6 判为等价变异的理由因此不成立。修法：每次按下都在最后重算标记。用例改为先变高再替换，替换后立即断言标记。
- 本记录对第三轮第一条新增 Sonner 用例的描述与用例不符（nit，两个代理分别提出），成立，已改。
- 体积预算归因（minor），成立：当时的 +1,811 中约一半来自 PR 头（顶部栈样式、资金块重新分组、`use-held-while-resolving`），不全是评审修复；预算脚本注释、性能基线文档与本记录已按 PR 头与修复分开写。
- 第三轮新增的 5 例 Sonner 用例里有两例在单一位置的旧补丁上也通过，被反驳：它们是防止其它错误写法的回归用例（MO4、MO5 各被其中一例拦住），不是为旧补丁写的失败用例。

### 第五轮复核（2026-12-03，工作流，只读，范围只有通知带）

第四轮的修复改了按下时的处理，这段代码此前没有被独立看过，所以在浏览器套件跑完之后又做了一轮只读复核：两个复核代理（状态机逐序列推演；文档、代码注释与本记录的说法是否和代码、测试一致），每条发现交一个独立代理反驳，共 3 个代理。

- 状态机方向：按鼠标、触摸点按、长按、等待期间的第二次点按（在栈上与不在栈上）、丢失松开、两指各种松开顺序、触控笔、取消、失焦、顶部栈被移除再加入、按住时变矮、带计时器清理、触摸按住时的鼠标主按压共 13 组序列推演，没有找到能用具体事件序列复现的问题。
- 说法与测试方向：文档与注释里关于通知带的每句行为描述都与代码一致，记录里的变异清单与断言对得上，LQ6 的等价判断成立。发现 1 条（low），反驳代理确认成立：清理用例拦不住「清理后观察器仍连接」和「清理后按下监听仍挂着」两种写法，标题却写着停止观察。代码本身没有问题，缺的是测试。修法：新增一例，在点按的点击等待期间清理，然后依次触发点击、按下、松开、取消、窗口失焦、替换顶部栈，并让计时器走完，每一步之后都断言通道变量和等待标记没有被写回。

## 验证与限制

以下结果均在提交前的工作区上取得，基线 `604a2f39c` 加本记录描述的改动；提交后未在新提交上重跑。

### 先红后绿与变异核对

做法：每组先跑一个必然失败的变异，确认流程有效，然后逐项改源码，跑对应测试，再恢复源码。除特别注明外，所有变异都被测试拦住。

- Sonner 补丁（改的是 `node_modules` 中的补丁产物）：
  - 单元测试：
    - M0 间距：1 项失败。
    - M1 去掉栈卸载复位：3 项失败。
    - M2 只复位 `expanded`：1 项失败。
    - M3 点击焦点也暂停：1 项失败。
    - M4 前排高度取下标 0：1 项失败。
    - M5 列表获焦不暂停：1 项失败。
    - M6 忽略键盘焦点：2 项失败。
  - 浏览器：M1 与 M3 各有 1 项 Chromium 用例失败。
- 通知带与页头观察器：
  - L0–L5（基线、不保持、同步释放、失焦不复位、清理后保留、不观察尺寸）全部拦住。
  - H1、H2 拦住。
  - H3（页头而非页头区域）起初存活，补强用例后拦住。
- 资金回执：O0–O5（基线、忽略保持、忽略网络、`clientKey` 大小写、owner 大小写、不锁存退役）全部拦住。
- 阻塞 5：
  - 基线变异：拦住。
  - AS 组（复查中、错误、费用非空闲、Agent 暂停、Agent 错误）全部拦住。其中 Agent 错误起初存活，补了「首次 Agent 查询失败后结束加载」用例后拦住。
  - MV 组（去掉 loading、去掉 blocked、G19 原因、签名器公式、费用公式）全部拦住。
- G26：旧 TWAP 条件与首份快照条件，两项拦住。
- G09、G35、G36：
  - `atTop` 不固定、无市场字段：拦住。
  - `budgetKey` 只含 `outcome`、去掉子项、去掉状态：拦住。
- G45、G46、G49：MM3、MM4、MM18、MM20、MM9、AL1、AL9 全部拦住。
- G14：改回字符串拼接后拦住。
- Codex 复审之后的修复：
  - 回执忽略钱包报告的另一个地址（C2）、地址比较区分大小写：两项拦住。
  - Sonner 列表获焦（最终的热键标志版本）：
    - 单元测试：M7（任何列表获焦都暂停）、M5（列表获焦从不暂停）、M8（热键从不置标志）各有用例失败，全部拦住。
    - 浏览器：M7 使列表留白点按用例失败，M8 使 Alt+T 用例失败，全部拦住。
  - 通知带等待标记，LP0–LP5（基线、从不标记、忽略栈内按压、更新后不撤标记、不记住已应用高度、清理后保留标记）：全部拦住。
  - 浏览器：去掉 `data-notification-lane-pending` 的 CSS 规则（LB1）后，按住期间回执到达的 Chromium 用例失败；恢复后通过。
  - M1（去掉栈卸载复位）在触摸用例补上 `setPointerCapture` 桩之后重跑，仍有 3 项失败。
- 第二轮复审之后的修复：
  - Sonner 交互位置（改补丁产物，`sonner-reading-time.test.tsx` 共 19 例）：MS0（基线，去掉热键）1 项失败；MS1（任一栈关闭都复位）2 项；MS2（从不复位）3 项；MS3（按下不记位置）1 项；MS4（悬停不记位置）1 项；MS5（已聚焦列表不标记）1 项。MS6（复位后不清空记录的位置）存活，判为等价变异：复位后 `expanded` 与 `interacting` 已是 false，悬停、按下和热键在再次展开前都会重写记录，残留的位置再次关闭时只把已为 false 的状态设为 false。
  - 通知带等待点击（`notification-lane.test.ts` 共 7 例）：LT0（基线）到 LT7（点按不等待、忽略点击、`apply` 不看等待、点按忘记栈内按压、取消也等待、不清理已松开的栈内按压、未挂点击监听）全部拦住。
  - 浏览器：点按不等待（LT1）时触摸 Chromium 用例重复 3 次中 2 次失败（点击落在 `DIV`）；修复前同一用例失败。滚动锚定用例在修复前失败，即去掉 `overflow-anchor` 的状态。
- 第三轮复审之后的修复（均在最终代码上跑）：
  - Sonner 两项状态分别记录（改补丁产物，`sonner-reading-time.test.tsx` 共 24 例）：MO0 去掉卸载复位 6 项失败；MO1 按下记成展开的位置 3 项；MO2 热键记成按下的位置 2 项；MO3 悬停记成按下的位置 3 项；MO4 展开的位置关闭也复位按下 1 项；MO5 按下的位置关闭也收起展开 1 项；MO6 两项都看展开的位置 2 项。全部拦住，产物按 md5 核对已还原。
  - 通知带（`notification-lane.test.ts` 共 12 例）：LN0 基线（不记住已应用高度）、LN1 按下时不清除旧按压、LN2 按下不结束点击等待、LN3 只清同一指针、LN4 任何类型的主按压都清、LN5 结束等待时不取消旧计时器、LN7 仍有按住时松开不重算、LN8 仍有按住时松开不清栈内记录、LN9 清除旧按压时不清栈内记录，全部拦住。LN6（有其它指针按住时也先补上通道）存活，判为等价变异：此时没有点击等待和计时器，栈内记录是按住指针的子集，标记只在栈的尺寸或子节点变化时影响命中，而这些变化都会重算。LN9 对应的那一行是在 LN6 分析中发现并补上的：之前在有其它指针按住时，被替换的旧栈内按压留在记录里，会压住等待标记。第四轮复审指出 LN6 的等价判断不成立（清除栈内按压后标记也会变），代码随之改为每次按下都重算标记，见下一条。
  - 通知带位置的渲染用例：PL1 交易框架去掉通道、PL2 通道放到页头区域之前、PL3 仪表盘页头去掉通道、PL4 仪表盘页头容器不粘性、PL5 通道移出粘性容器，全部拦住。
  - 浏览器：滚动锚定改回 `max-[1000px]:` 时，1000px 用例失败、390px 用例通过；恢复后两例通过。
- 第四轮复审之后的修复（`notification-lane.test.ts` 共 13 例，在最终代码上跑）：LQ0 基线；LQ1 按下时立即补上通道（即第三轮的写法）3 项失败；LQ2 标记期间不按坐标判断 1 项；LQ3 任何时候都按坐标判断 2 项；LQ4 按下后不重算标记 2 项；LQ5 结束等待时不取消旧计时器 1 项；LQ7 按下时不清已松开的栈内按压 1 项；LQ8 清除旧按压时不清栈内记录 1 项；LQ9 不清除旧按压 2 项；LQ10 只比较横坐标 1 项；LQ11 先重算标记再判断是否按在栈上 1 项（补了「顶部栈可接收指针时按在矩形里却没命中栈不算」的断言后拦住）。LQ6（按下时不清点击等待标志）存活，判为等价变异：该标志在这次按压松开时被重新赋值，之前只在没有按住的指针时才被读取，失焦复位也会清掉它。
- 第五轮复核之后新增的清理用例（`notification-lane.test.ts` 共 14 例，在最终代码上跑）：清理函数的 10 行各去掉一行。单独跑新增用例时，LC1 不断开子节点观察器、LC3 不取消计时器、LC4 不摘按下监听、LC5 不摘松开监听、LC6 不摘取消监听、LC7 不摘点击监听、LC8 不摘失焦监听、LC10 不清通道变量都失败；LC2 不断开尺寸观察器、LC9 不撤等待标记由原有的清理用例单独拦住。LC1 与 LC4 在新增之前存活（复核代理在工作树外的副本上跑过）。新增用例的第一版把计时器检查放在替换顶部栈之后，LC3 当时只靠计时器漏到别的用例里才被发现，调整顺序后由它自己拦住。源文件按 md5 核对已还原。

### 检查命令

以下在最终代码上运行，Node 24.15.0（构建用 22.15.0）、pnpm 10.21.0。

- Biome：`git diff --name-only HEAD` 与未跟踪文件中的代码文件共 36 个，Biome 检查其中 30 个（其余是配置忽略的浏览器用例与夹具），无问题；两处格式问题按 Biome 修正后复查通过。`git diff --check` 通过。
- `pnpm typecheck`：hl-react、ui 与终端全部通过（退出码 0，第五轮新增用例之后重跑）。授权图表库已从主检出的已安装副本复制到本工作树（Git 忽略，不入库）；早先记录的 113 个缺少图表库类型的错误随之消失。
- 终端全量 Vitest（`pnpm --filter @sairn/terminal test --maxWorkers=4`）：840 个文件中 839 个通过、1 个跳过；13,456 项中 13,455 项通过、1 项跳过（`websocket-soak.test.ts`，需显式开启）；没有未捕获错误。这是第五轮新增清理用例之后的运行；新增之前的最终代码上是 13,454 项通过、1 项跳过。新增用例之后启动的第一次全量运行与变异核对的时间重叠，中途停掉，没有采用。更早，与生产构建并行跑的一次全量运行有 1 项失败：`root-route-transition.test.tsx` 的「moves between trading and a legal page on browser back and forward with one runtime」报 `useHyperliquid must be used within a HyperliquidProvider`，与 `2026-10-12-automatic-unified-account.md` 记下的负载下偶发相同；该文件单独运行 3 次均为 30/30 通过，随后不并行其它任务的全量运行通过。第三轮修复之后、第四轮修复之前的代码上也跑过一次全量，13,453 项通过、1 项跳过。
- 预算脚本测试（`node --test scripts/check-client-bundle-budget.test.mjs`）：19 项通过。
- 生产构建（固定身份，关闭与开启配对各一次）：均以 0 退出，读数见上文「体积预算」；用新基线 116,127 对开启配对的产物复跑预算检查，没有超出。
- 浏览器套件（最终代码，`CI=1`、Chromium，先清空各夹具的 Vite 缓存，按 CI 的 8 个步骤顺序运行，不分片；另加 `account-tables`，因为它的工作流在 `apps/terminal/src/**` 和 `.po` 变更时触发）：
  - 滑块性能 22 项、共用配置的 6 个文件 108 项、`mobile-trade-all-orders` 82 项、`account-actions` 36 项、`position-close-all` 81 项（0 失败）、`brand-surfaces` 2 项、`top-nav-connected` 21 项，全部通过。
  - `notifications`：这次顺序运行 28 项通过、1 项失败。失败的是冷缓存下的第一个用例「updates one card in place across repeated lazy host mounts under StrictMode」，15 秒内没有等到 `[data-order-feedback]`。当时本机 load average 在 40 以上（其它会话在并行跑浏览器套件）。清缓存后单独重复这个用例 3 次，1 次失败、2 次通过（负载仍高）。负载降到约 14 之后，清缓存各跑两次，本工作树和 PR 头 `604a2f39c`（临时工作树）都通过；再清缓存跑 `notifications` 全套，29 项全部通过。据此判断是高负载下的冷启动超时，没有改用例，也没有放宽超时；CI 上是否复现要看提交后的运行。
  - `account-tables`：顺序运行里 1440px 用例失败一次（持仓面板停在加载中，等不到 `SMALL2000`），随后整次运行被后台任务的 30 分钟上限终止（退出码 143），留下一个夹具服务占用端口 4192。停掉这个服务后，1440px 用例单独通过，全套 6 项重跑全部通过。
- `pnpm install --frozen-lockfile --prefer-offline`：通过（Already up to date）；`git diff --stat pnpm-lock.yaml` 为 3 行增、3 行减，只有 Sonner 补丁哈希。已安装的 `sonner/dist/index.mjs` 与变异前记下的校验和一致，没有残留的变异。
- 工作记录：`pnpm memory:index` 更新本地索引，`pnpm memory:check` 通过，`pnpm memory:test` 12 项通过。

### 未验证范围

- 浏览器事件来自 Playwright 注入，不能代表 iPhone 真机的系统事件顺序。真实钱包、真实交易和真机均未验收。
- 「触摸松开后没有点击」只有单元测试：CDP 注入的触摸在长按后松开仍产生点击，第三轮 F1 的浏览器用例写过又删掉。
- 多指情形没有在浏览器或真机上验证（lane-3）：一根手指按住、另一根手指按在回执上时，顶部栈恢复接收指针，若回执正好盖住前一根手指，它的松开也会落到回执上。
- 等待标记期间按在回执上的按压，pointerdown 与 pointerup 仍发给下方控件，按下时就响应的控件（如滑块）会收到它们；只有点击落到回执上。这一路径只有单元测试（前提是一次没有点击的松开，CDP 复现不了）。
- TradingView 图表 iframe 里的按压不在通知带的保持范围内，按进 iframe 引起的窗口失焦会让通道立即更新。
- 从回执上开始的按压期间到达新回执，被按住的卡片下移（第三轮 F4，改动前已存在）。
- 仪表盘画布在手机宽度整体关闭滚动锚定，视口上方其它内容变高时也不再补偿，与交易页相同。

## 运营方验收与合入 main（2026-12-03）

以下在提交 `b1585b5e5` 之后发生，输入是运营方在会话里的指示。

### 运营方决定

- 手机运行时基线上调到 116,127：批准。
- G22：本次不修，保持现状与文档登记，留待后续单开 PR。
- AGENTS.md「independent positioned stacks」的解读：确认接受，不改 AGENTS.md。
- 不再开新一轮对抗复审，不重跑全部 9 套浏览器测试。
- 合入最新 `origin/main` 并解决冲突，合并后的两态生产构建都通过预算才可以推送到 PR #67 的源分支；任何预算超线则先不推送，报读数。

### 合并

- `git fetch origin main` 得到 `b0bee6123`，比提交前核对的 `c91d5d43f` 又多 9 个提交（PR #68、#70、#72），合计领先本分支基线 27 个提交。`git merge --no-ff origin/main`，合并提交 `d469a79e4`。`pnpm-lock.yaml` 没有因合并变化，`pnpm install --frozen-lockfile --prefer-offline` 仍是 Already up to date。
- 冲突有 4 处，比提交前试合的 2 处多 2 处，多出的两处来自 PR #70（订单通知文字区域拦住滚轮，`fae413641`）。全部按保留两边处理，没有改其它代码：
  - `CHANGELOG.md`：两边的条目都保留，本分支的在前。
  - `trade-header.tsx`：导入行取并集（`FALLBACK_VALUE_PLACEHOLDER` 与 `getCompactOrderTypeMessage`）。
  - `notifications.pw.ts`：两边都在文件末尾加了用例，本分支的在前，`main` 的「wheel scrolling over a card」两例在后。
  - `docs/trading-notifications.md`：`main` 在同一段里加了一句滚轮规则，本分支重写过这一段；把这一句插回原来的位置（「批次市场明细限制高度、允许滚动。」之后）。核对过 `main` 对该行的改动只有这一句。
- 两边都改过、由 Git 自动合并的文件：`mobile-trade-header-view.tsx`、`order-toast.tsx`、`mobile-trade-all-orders` 的夹具与用例、14 个翻译目录，以及 `confirmation-surfaces.md`、`mobile-data-presentation.md`、`order-entry-surface-parity.md`、`trading-onboarding.md`。

### 合并后的检查（版本 `d469a79e4`）

- Biome：两边都改过的 3 个代码文件，无问题。
- `pnpm typecheck`：hl-react、ui、终端全部通过。
- 单测：下单页头与订单回执相关用例，加上 `src/lib/tests` 下全部契约与棘轮用例（合并容易撞到按数量登记的断言），共 85 个文件、1,935 项通过。终端全量 Vitest 没有在合并结果上重跑。
- `pnpm memory:index`、`pnpm memory:check` 通过，`pnpm memory:test` 12 项通过。
- 浏览器：只跑了 `notifications`（它的用例文件是手工解决冲突的），冷缓存，31 项通过，其中 29 项是本分支的，2 项是 `main` 新增的滚轮用例。其余套件没有在合并结果上跑；`mobile-trade-all-orders` 的夹具和用例两边都改过，由 CI 的浏览器回归覆盖；`main` 新增的本地套件 `test:browser:order-type-locales` 读手机下单页头，本分支改过这一处的保证金与杠杆占位，没有跑。
- 两态生产构建（Node 22.15.0，环境变量照 PR 的构建作业：`SAIRN_BUILD_SHA` 为合并提交、`SAIRN_RELEASE_ID=ci-47022011235-1`、`NODE_ENV=production`、`NITRO_PRESET=node-server`）：
  - 关闭配对：以 0 退出。总量 3,737,259（余量 1,902），静态启动 1,689,703，手机运行时 125,207（余量 920），桌面运行时 212,538（余量 145）。
  - 开启配对：**预算检查失败**。总量 3,739,787，比基线 3,729,161 多 10,626，允许 10,000，超 626。其余读数不超：静态启动 1,690,592，手机运行时 125,200（余量 927），桌面运行时 212,502（余量 181），`vaults-page` 31,602（余量 131）。
  - 来源：本分支合并前开启配对的总量是 3,738,713（比 `119d6d792` 多 4,039，余量 448），合并又加了 1,074（关闭配对 1,705）。`origin/main` `b0bee6123` 没有单独构建，它的份额是这个差值。合并前的读数用的是固定身份，合并后用的是 PR 作业的身份，差值里有几个字节的身份噪声。逐项对照见 `docs/terminal-performance-baseline.md`。
- 结果：按运营方的条件没有推送，PR #67 没有更新，远端源分支仍是 `604a2f39c`。没有改任何基线。

### 合并带出的一项发现：手机顶部栈拦住滚轮

PR #70 的规则是通知的文字区域只在内容确实超出时才用 `overscroll-contain`，否则指针停在通知上时页面滚不动。本 PR 的提交 A 在 `sonner.css` 给 ≤1000px 的通知栈加了 `overflow-y: auto; overscroll-behavior: contain`，不看内容是否超出，属于同一类问题，评审的 G01–G51 没有列出。

- 一次性探针（Playwright 注入的滚轮事件，CI 用的 Chromium，夹具页面加 300vh 占位，探针文件没有入库）：1000px 和 390px 宽度下，回执在顶部栈、栈没有超出，指针停在回执摘要上滚轮 300，`window.scrollY` 仍是 0，移到别处滚轮则到 300；1280px 下回执在底部栈，滚轮正常。
- 影响范围：≤1000px 宽度下用鼠标或触控板的滚轮（窄的桌面窗口、带鼠标的平板）。手机触摸没有验证：卡片上的拖动本来由 Sonner 的滑动关闭接管。
- 没有修：不在运营方这次允许的改动范围内。可选修法是栈只在内容超出时才加 `overscroll-behavior: contain`，做法同 PR #70 的 `scrollable` 量测。

## 后续与替代关系

- 本记录局部替代：
  - [手机成交回执与通知可读时间](2026-12-03-mobile-notification-read-time.md)中的手机顶部位置（改为通知带）和点击获焦暂停。
  - [手机交易页首份报价与账户快照](2026-12-03-mobile-trade-page-loading.md)中的授权按钮语义。
  - 两份记录的其余结论保留，各自已追加更正段。
- 提交 `b1585b5e5` 时待运营方决定、2026-12-03 已有结论的三项（见「运营方验收与合入 main」）：
  - G22 的草稿保留修法：本次不修，后续单开 PR。
  - 合入 `main`：2026-12-03 提交前核对，`origin/main` 为 `c91d5d43f`，领先本分支基线 18 个提交，远端 PR 分支头仍是 `604a2f39c`。用 `git merge-tree` 试合（不改工作树）：PR 头与本次最终树对 `origin/main` 都在同样两个文件冲突，`CHANGELOG.md`（一处，双方都在顶部加条目）和 `trade-header.tsx`（一处，双方都改了导入行）；任务开始时的 `main`（`a063a5cda`）上已是如此，不是本次修复引入的。本次按要求没有合入。合入之后体积预算要在合并结果上重新量：CI 检出的是合并结果，而开启配对时总量只剩 448 字节，`main` 这 18 个提交改了金库操作、下单面板页头、Portfolio 概览和翻译目录，没有量过它们占多少。
  - AGENTS.md「independent positioned stacks」的解读（见 ADR 0019 的补记）：已确认接受，AGENTS.md 不改。
- 待运营方决定：合入 `main` 之后开启配对的总包体超出预算 626 字节，重定总量基线还是削减；以及手机顶部栈拦住滚轮的问题是否在本 PR 修（均见「运营方验收与合入 main」）。
- 改动前既有、本次未改：
  - G21：手机页头显示短横线时，Margin Req. 与 Liq. Price 仍按回退的 10x 计算。
  - G23：桌面保证金弹窗有同类问题。
- 评审中未列入本次任务、也未修：G08、G15、G16、G17、G24、G25、G28、G34、G38–G43、G47、G48、G50、G51。
- Sonner 上游既有行为：用 Alt+T 聚焦列表后，不按 Esc 直接 Tab 离开，栈保持展开。
- 通知带后续可选项（未做）：
  - 等待标记期间按在回执上的按压：pointerdown 与 pointerup 仍发给下方控件，要避免只能不让顶部栈在可见时不接收指针，需要另行设计。
  - 图表 iframe：窗口失焦且焦点在 iframe 时按住处理，直到下一次顶层指针事件或超时。
  - 第三轮 F4：按压期间到达的新回执插在被按住的卡片之前。
- 下次升级 Sonner 时，按 `docs/trading-notifications.md` 重新核对补丁里的栈卸载复位、键盘焦点判断和前排高度三段。
