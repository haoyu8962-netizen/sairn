<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-positions-review-fixes",
  "date": "2026-12-03",
  "title": "修复持仓组件审查成立的发现：两轮修复，每轮之后各做一次对抗复核",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "order-entry", "i18n-runtime"],
  "summary": "审查记录里成立的 45 条发现分两轮修完。第一轮按文件归属分 4 组并行修复，合并后的 6 视角对抗复核又确认 21 条问题（多数是第一轮自己引入或没修全的）；第二轮修掉这 21 条，每组经独立复审，合并后的 4 视角复核只剩一处措辞被收紧。全量单元测试、类型检查与三套浏览器测试的结果和版本见正文。D1 按我选的方案做成吸附的 Actions 列，等运营方确认；两条复核意见相反的发现和若干后续留给运营方。分支没有推送。",
  "thread": null,
  "baseCommit": "1345ca036",
  "commits": [
    "fe8474113",
    "90d4187bd",
    "26045246c",
    "2e9f4e66e",
    "72e8dea44",
    "fd67545f5",
    "5dd1edf29",
    "5aef1de29",
    "d50b9d3e5",
    "a971c6c0f",
    "5b95cddc7",
    "7ef5e9dda",
    "736bd148c",
    "bb0e58337",
    "4d92ced5b",
    "14b5294b3",
    "ac558fb6a",
    "6b0868b26",
    "953dc3e76",
    "6650ed6d2",
    "cf5145be4",
    "ea9dd5aa2"
  ],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-03-account-tables-scrollbar-and-positions-review.md" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/mobile-data-presentation.md" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/i18n-presentation.md" },
    { "path": "docs/number-format-setting.md" },
    { "path": "docs/hip3-deployer-disclaimer.md" },
    { "path": "docs/adr/0014-market-close-submit-and-dismiss.md" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "apps/terminal/src/lib/trade/collateral-amount.ts" },
    { "path": "apps/terminal/src/lib/trade/position-market-name.ts" },
    { "path": "apps/terminal/src/stores/use-position-dialog-store.ts" },
    { "path": "apps/terminal/src/stores/use-global-modal-store.ts" },
    { "path": "apps/terminal/src/components/trade/components/global-modals.tsx" },
    { "path": "apps/terminal/src/components/ui/scroll-area.tsx" },
    { "path": "apps/terminal/src/components/trade/positions/position-table-styles.ts" },
    { "path": "apps/terminal/src/components/trade/mobile/use-mobile-account-view-identity.ts" },
    { "path": "apps/terminal/src/lib/tests/position-action-label-in-name-catalogs.test.ts" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" }
  ],
  "supersedes": []
}
-->
# 修复持仓组件审查成立的发现：两轮修复，每轮之后各做一次对抗复核

## 背景与范围

同步记录，2026-12-03，Claude Code 会话，在 T3 Code 中运行；任务标识未取得，所以 `thread: null`。它接在[审查记录](2026-12-03-account-tables-scrollbar-and-positions-review.md)之后：那份记录列出持仓组件（桌面表格与手机卡片）成立的 45 条发现，运营方随后说「请你执行修复任务」。本记录覆盖 `1345ca036` 之后、分支 `claude/account-tables-no-scrollbar` 上的全部提交。

开工时我向运营方说明了下面几项取舍，并照此执行。运营方没有另行表态，所以它们仍可以被推翻：

- **D1**：桌面 Actions 列吸附在行尾（`sticky end-0`）。审查记录里列了四个方案，这是我选的。
- **S5**：两个平仓对话框照旧显示过期的标记价，不改。`position-limit-close-modal.test.tsx`（64efb1e96）断言了这个行为。
- **D2**：保留「会话存在时忽略第二次打开」，只给被忽略的 Market Close 点击加一条提示。
- **M7**：只删手机端没用到的市场筛选代码，两端筛选项仍然不同。
- **R1-8**：只修「把过期或出错的快照当作当前值显示」；确认按钮禁用而不写原因（2a3b98795）不动。
- `agent.md` 的开发服务器示例端口改成 3005（`90d4187bd`），因为 Privy 只放行这个本地来源。

会话用的模型：两轮修复和第一次复核期间主模型是 Opus 5.5；第二轮修复进行中运营方把主模型换成 Fable 5.2，此后启动的复核子代理按 `CLAUDE.md` 的规则指定 Opus。

## 结论与依据

### 做法

1. **阶段 0，共用 helper（`fe8474113`）**：`getCollateralSymbol(coin, market)` 在 HIP-3 市场或报价币未知时返回 `null`，不再回退成 USDC；`formatCollateralAmount` 对 `null` 只写数字。四个组都依赖它，所以先单独提交。
2. **第一轮修复**：45 条按文件归属分成 4 组，各自在独立工作树里做。每组先出方案，再由另一个子代理对抗式批评，然后才实现；每条行为修复都先写一个在旧代码上失败的测试。4 个分支用合并提交并入，冲突在 `positions-tab.tsx`、`mobile-positions-tab.tsx`、`mobile-position-card.tsx` 和 `locale-dialogs.pw.ts`。
3. **合并后统一处理译文（`5aef1de29`）**：14 个新 msgid 在 13 种语言里补齐（182 条）；桌面行按钮的可访问名称加上语境 `Position row action`，这样每种语言可以分别命名桌面与手机的按钮；新增 `position-action-label-in-name-catalogs.test.ts`，在 14 个目录里检查可见文字包含在名称里。
4. **第一次对抗复核**：6 个视角（会话与身份、金额与抵押品、桌面表格、手机展示、译文与文档、合并接缝与测试质量）只读审查 `1345ca036..a971c6c0f`。每条发现交给两路独立核查，一路复现，一路对照意图与范围。结果 23 条：21 条两路都确认，2 条两路意见相反。
5. **第二轮修复**：21 条分 4 组，每组「实现（先写失败测试）→ 独立只读复审 → 按复审补修」。4 个分支合并时只有 `docs/i18n-presentation.md` 一处冲突，两边的句子都保留。
6. **第二次对抗复核**：4 个视角（桌面表格、手机展示、守卫与身份、合并接缝与译文文档）只读审查 `a971c6c0f..ea9dd5aa2`，每条发现同样交给两路独立核查。3 个视角没有报出问题，接缝视角报了 2 条措辞问题，处理见下文「第二次复核」。
7. **推送前的 Codex 只读审查**（[手册](../../agent-handbook.md) §7）：写这一版记录时还没有运行，结果补在下文「Codex 只读审查」。

### 第一轮修了什么

| 组（提交） | 审查发现 | 做法摘要 |
| --- | --- | --- |
| 会话与身份（`2e9f4e66e`） | R2-1、R1-1、R1-2、R2-2、R2-3、D2、D3、R1-3、D8 | 持仓对话框会话绑定页面与身份：离开页面时结束未确认的会话；账户或网络确实变了才结束未确认的 Close All、Limit Close、Reverse、Market Close，钱包会话解析期间什么都不结束。后台进行中的 Market Close 不再占全局弹窗槽（`use-global-modal-store` 里单独的 `positionMarketClose`）。被忽略的第二次 Market Close 点击给一条提示。Reverse 确认框对照实时仓位，目标变了就禁用确认。 |
| 对话框与金额（`72e8dea44`） | S1、R1-4、R1-8、R1-7、R1-12、R2-10、R1-5（分享卡）；R2-11 的阿拉伯语复数 | Market Close、Limit Close、TP/SL、逐仓保证金对话框按抵押品写金额与价格样式；快照不是当前值时显示占位；分享卡价格与行内同样的位数；对话框用 `getPositionMarketName` 写 HIP-3 市场名；目标杠杆提示改成一条可翻译的句子。 |
| 桌面表格（`fd67545f5`） | D1、D4、R1-11、D5、R1-9、D6、D7、R1-6、R2-7、D9、D10、R2-8、R1-13、R1-5、S4 | Actions 列吸附；市场单元格成为行表头，行按钮名称带市场名；平仓进行中的按钮用 `aria-disabled` 保住焦点；RTL 下各列与表头对齐；被吸顶表头或吸附列盖住的焦点控件会滚出来；表头帮助文字、杠杆进入可访问描述；滚动视口溢出时是名为 Positions 的 region；缺市场元数据时不再按猜的小数位取整。 |
| 手机卡片（`5dd1edf29`） | S2、M1、M2、M3、M4、M5、M6、M7、R1-10、R2-9、S4、R1-5、R1-9 | 订单未就绪时不再显示「没有 TP/SL」；出错或过期时不再标忙；筛选按账户保存，切页签不丢；Trade 页不再显示 Go to Trade；空列表保留筛选行；全部控件有按压反馈，三个平仓按钮有 44px 点击区；禁用的 Share、Reverse 给出原因。 |

另外：S3 由阶段 0 修掉；R2-5、R2-6 和其余阿拉伯语复数在译文提交里处理（`26045246c`、`5aef1de29`）；S5 按决定不改。审查记录「测量时顺带发现」的四条里，阿拉伯语 Reverse 按钮过窄随 44px 点击区一并解决，其余三条（320px 筛选芯片截断、1100px 页签条藏起 Order History、键盘翻页带动整页）没有处理。

### 第一次复核确认的 21 条，以及第二轮的处理

| 编号 | 问题 | 处理（提交） |
| --- | --- | --- |
| sessions-1 | AGENTS.md 与 `confirmation-surfaces.md` 写「离开页面后已确认的请求在后台完成」，实际 Close All、Reverse、Market Close 在还没发到交易所时会失败关闭 | 只改文档，逐个对话框写明实际行为；Limit Close、TP/SL、逐仓保证金离开页面后仍会继续执行，标为已知缺口而不是要保持的行为（`5b95cddc7`、`736bd148c`） |
| sessions-2 | 「钱包会话解析中」表格写 Close All 已确认的提交照常完成，实际会失败关闭 | 改表格措辞（`bb0e58337`） |
| sessions-3 | 钱包会话解析期间，Market Close 确认框播报「This position is no longer open.」 | 解析期间按加载中处理：不出文字、控件禁用；滑块草稿的身份在解析期间保持，同一账户回来后草稿还在（`bb0e58337`） |
| sessions-4 | 后台有 Market Close 时，切到未接受声明的 HIP-3 市场不弹声明 | 只有确认框可见时才以仓位的币种为声明对象，其余阶段看当前选中的市场；执行守卫没动（`bb0e58337`） |
| money-1 | 缺元数据时手机卡片价格保留 6 位小数，桌面 8 位 | 手机改用和桌面相同的回退（`6b0868b26`） |
| money-2 | TP/SL 对话框的预估盈亏与 Risk/Reward 仍按猜的美元写 | `TpSlSection` 新增可选的 `pnlCollateralSymbol`，对话框传入与未实现盈亏同一个抵押品；下单表单不传，行为不变（`4d92ced5b`） |
| money-3、money-4 | 资金费页签的金额、逐仓保证金与 TP/SL 对话框的金额和价格在 RTL 下没有方向隔离 | 调用处加 `<bdi dir="ltr">`，并登记进 `rtl-financial-ui-contract`（`4d92ced5b`） |
| desktop-1 | 行数变化而视口尺寸不变时，Positions region 的角色与 Tab 停靠点不更新 | 有 `scrollableRegionLabel` 的包装把内容放进 Base UI 的 `ScrollArea.Content`，由它观察内容尺寸（`14b5294b3`、`ac558fb6a`） |
| desktop-2 | 表格视口获得键盘焦点时看不到焦点环，被外壳裁掉 | 焦点环改由一个 `aria-hidden` 的兄弟元素画在面板内侧、吸顶表头与吸附列之上（`14b5294b3`） |
| desktop-3 | 第一轮的 D6 修法让过宽的 PnL 在 LTR 下向右溢出 | PnL 容器改回整宽 `justify-end`，RTL 用 `rtl:justify-start`（`14b5294b3`） |
| desktop-4 | 滚动边距正好等于表头高度和 Actions 列宽，焦点轮廓有 4px 仍被盖住 | 边距加上轮廓外扩的 4px：37px 与 236px，契约测试从源码推导这两个数（`14b5294b3`） |
| seams-1 | 桌面行按钮名称不含 HIP-3 部署方，两个部署方的同名仓位名称相同 | 行内名称改用 `getPositionRowMarketName`，写法与手机卡片一致（`BTC`、`CXMT (xyz)`）；分享卡仍用交易对名（`14b5294b3`、`ac558fb6a`） |
| mobile-1 | 钱包短暂重连时手机筛选被重置 | 新 hook `useMobileAccountViewIdentity` 在解析期间保持身份；另一账户、另一网络或真正断开仍然重置（`6b0868b26`、`953dc3e76`） |
| mobile-2 | 列表在各分支之间切换时，打开着的分享卡被卸载重挂 | 给分享弹窗固定的 `key`（`6b0868b26`） |
| mobile-3 | 确认为空的账户，禁用的 Close all 读出「等待市场加载」 | 仓位快照就绪且为空时给通用原因（`6b0868b26`） |
| i18n-1、i18n-2、i18n-3 | 中文手机 TP/SL 按钮、法西阿三语市场按钮、俄语保证金按钮的名称不含可见文字 | 只改 msgstr；目录测试补上这三类配对（`7ef5e9dda`） |
| i18n-4 | 中文 Reverse 流程里「反手」与「反向」混用 | 流程内统一为「反手」，「反向仓位」只保留「方向相反的仓位」这个意思（`7ef5e9dda`） |
| seams-2 | label-in-name 目录测试没覆盖手机 TP/SL、市场按钮、保证金按钮 | 补上这些配对（`7ef5e9dda`） |

两路意见相反、没有安排修的 2 条：

- **money-5**：HIP-3 抵押品未知时，逐仓保证金对话框的金额输入框没有单位，但仍可提交。一路认为该禁用，另一路认为没有规则要求、且金额与当前保证金同单位，不算误导。
- **desktop-5**：桌面行表头的可访问文本是市场按钮的动作名「Switch to … market, long position」。一路认为读屏逐格播报时冗长，另一路认为名称里已含市场与方向，R1-11 的要求已满足。

### 第二轮里独立复审拦下的问题

- **空的当前委托页签被挤偏（阻断）**：`14b5294b3` 把 `ScrollArea.Content` 套在全部 10 个账户页签上，它的 `min-width: fit-content` 让 Open Orders 的空状态按 1280px 居中，1001px 宽时文字被裁掉。`ac558fb6a` 改成只有带 `scrollableRegionLabel` 的包装（目前只有持仓页）才用 Content，并在浏览器测试里加了空委托页签的检查（`?orders=none`，1440、1100、1001px，en 与 ar）。
- **未上架的 HIP-3 市场名称**：`getPositionMarketName` 给出 `CXMT (xyz)`，而行内市场标签显示 `xyz:CXMT`，名称不含可见文字。`ac558fb6a` 新增 `getPositionRowMarketName`，按标签显示的写法命名。
- **解析期间新挂载的手机视图**：切页或切账户页签会挂载新实例，它自己还没有保持住的身份，筛选显示成 All。`953dc3e76` 让子组件直接用父组件传下来的状态。
- **文档把已知缺口写成了契约**：`736bd148c` 改写 AGENTS.md 的那一句，并给出 CHANGELOG 两处原地改写的文字。
- **CHANGELOG 不为没发布过的回归写条目**：money-1、mobile-3、desktop-3 的问题只在这个分支上存在过，`main` 上没有，所以 CHANGELOG 只描述相对 `main` 的最终状态。
- 对话框与金额组的复审没有发现问题。

### 第二次复核

范围是 `a971c6c0f..ea9dd5aa2`（目录之外 51 个文件），子代理按 `CLAUDE.md` 的规则指定 `model: opus`。每个视角可以在草稿目录里写临时测试来复现；报出的发现交给两路独立核查，一路复现，一路对照意图与范围。下面「核对过的内容」是各视角自己的报告，我没有逐项重做。

- **桌面（desktop2）**：没有报出问题。报告核对过：`ScrollArea.Content` 只在传了 `scrollableRegionLabel` 时渲染，应用包装里只有持仓页传它，其余九个页签的子节点仍直接放在视口里；焦点环（`z-4`）高于各页签的吸顶元素（最高 `z-3`），在它之上的只有当前委托的行内编辑器（`z-10`）；37px 与 236px 等于表头 33 + 4 与 Actions 列 232 + 4；`getPositionRowMarketName` 与手机卡片写法一致；没有测试还在期待旧的 `BTC-USDC` 行内名称。
- **手机（mobile2）**：没有报出问题。报告沿这些序列走过身份保持：A → B、A → 解析中 → A、A → 解析中 → B、解析中看到另一个钱包账户、定下的断开、解析时钟到期、同一地址换网络、Agent-only、Portfolio 与 Trade 两种挂载。没有找到 A 的筛选或展开状态落到另一个账户列表上的路径。它还核对了分享弹窗的 `key`、Close all 原因的先后和两端一致的价格回退。
- **守卫与身份（gates2）**：没有报出问题。报告核对过：`submitPositionMarketClose` 在同一个点击处理里先 `dismiss` 再 `updatePhase("validating")`，所以不存在「确认面可见而阶段不是 `idle`」的渲染；直接平仓仍要 `hasAcceptedHip3`，执行前 `assertLivePositionReady` 再查一次；保持住的 `clientKey` 只进滑杆的交互身份，提交路径比较的是实时 `clientKey`；`TpSlSection` 不传 `pnlCollateralSymbol` 时输出与以前相同。
- **合并接缝与文档（seams2）**：2 条，都是措辞。
  - **seams2-1**：AGENTS.md 的 Confirmation surface contract 写「nothing ends during wallet-session resolution」。一路确认（nit），一路驳回（上一句已经说了请求自己的身份核对会让它失败）。我对照了代码：`use-position-close-all-submit.ts` 的 `assertSessionIdentity` 与执行守卫、`use-position-market-close-submit.ts` 的 `assertExecutionContext` 都拿实时 `clientKey` 与会话的 owner 比较，而解析期间 `clientKey` 是 `disconnected`，所以已确认、还没发出的 Close All 与 Market Close 在解析期间失败关闭，`docs/mobile-data-presentation.md` 的表格也是这样写的。原句说的是宿主不结束会话，没有错，但可能被读成「解析期间已确认的请求照常进行」。我把 AGENTS.md 这一句和 `docs/confirmation-surfaces.md` 对应的一句改成两层都写明，与本记录在同一个提交里。
  - **seams2-2**：CHANGELOG 把相对 `main` 没有变化的行为写在 Fixed 里。两路都驳回：这一句替换的是第一轮写下的错误说法（「请求仍在后台完成」），句中的 still 标明了没变的部分。没有改。

### Codex 只读审查

写这一版记录时还没有运行。手册 §7 要求每个代码 PR 在推送前做一轮；结果、逐条核对和修复会补在这里。

## 验证与限制

命令都在分支 `claude/account-tables-no-scrollbar` 的工作树里运行。浏览器套件是 Playwright 的 Chromium，在 macOS 上，输入由脚本注入。

| 检查 | 版本 | 结果 |
| --- | --- | --- |
| `pnpm --filter @sairn/terminal test` | 第一轮合并并补完译文之后、`a971c6c0f` 之前的工作树 | 847 个文件：843 通过，3 失败，1 跳过。13,498 个用例：13,494 通过，3 失败，1 跳过。3 个失败是还在断言旧写法的测试（`desktop-position-row-semantics`、`position-market-close-entry`、`positions-table-visual-contract`）；`a971c6c0f` 改掉后这 3 个文件单独重跑，32 个用例通过 |
| `test:browser:account-tables`、`test:browser:locale-dialogs`、`playwright test --config tests/browser/position-close-all.playwright.config.ts` | `a971c6c0f` | 12 通过；2 通过；81 通过 |
| `pnpm --filter @sairn/terminal typecheck` | `6650ed6d2` | 退出码 0 |
| `pnpm --filter @sairn/terminal test` | `6650ed6d2` | 848 个文件：846 通过，1 失败，1 跳过。13,533 个用例：13,531 通过，1 失败，1 跳过（355.72 秒）。失败的是 `chart-build-assets.test.ts` 的「pins the repository TradingView source tree to its reviewed digest manifest」，5000ms 超时，当时本机负载约 89；单独重跑这个文件，17 个用例通过。这个文件不在本次改动里 |
| 同上三套浏览器测试 | `6650ed6d2` | account-tables 15 通过（比第一轮多 3 个：空的当前委托页签在 1440、1100、1001px）；locale-dialogs 2 通过；position-close-all 81 通过 |
| 读文档的契约测试、`pnpm memory:check`、`pnpm memory:test`、`git diff --check` | 本提交的工作树 | `mobile-data-presentation-contract`、`action-progress-label-contract`、`trading-action-button-label-contract` 3 个文件 179 个用例通过；`memory:check` 与 `memory:test` 通过；`git diff --check` 无输出 |

`6650ed6d2` 之后的提交（`cf5145be4`、`ea9dd5aa2` 和本记录所在的提交）只改 CHANGELOG、AGENTS.md、`docs/confirmation-surfaces.md` 和本目录下的记录，所以没有再跑全量测试，只重跑了读这些文件的契约测试。

没有做的检查和已知限制：

- 每组实现阶段的定向测试、「先在旧代码上失败」的确认和变异检查，由各组子代理运行并报告，我没有逐条重跑；合并后的全量测试覆盖这些测试文件，但不能证明每个新测试在旧代码上确实失败。
- 两次复核与各组独立复审里「没有发现问题」的部分是子代理的结论，按它们的报告转述。
- 浏览器测量只在 macOS 的 Chromium 上做，没有测 WebKit、Firefox，没有真机、真实钱包和读屏软件。按[滑杆手势](../../slider-interactions.md)的规则，脚本注入的输入不能证明真实指针与焦点的顺序；本次没有改滑杆的手势生命周期。
- 13 种语言的新译文和改过的译文没有母语者审校；目录测试只检查可见文字是否包含在名称里。
- 没有在真实账户上验证 HIP-3 抵押品未知、钱包重连、离开页面这三类场景，依据是单元测试与夹具。
- 推送前的 Codex 只读审查在这一版记录提交时还没有运行。

## 后续与替代关系

**等运营方决定**

- **D1**：我选的是让 Actions 列吸附在行尾。审查记录里的另外三个方案（保持现状、只恢复横向滚动条、给右侧溢出加渐隐提示）仍然可选；改选的话要回退 `fd67545f5` 里吸附列的部分和它的契约登记。
- 吸附之后留下两件事（[版面完整性](../../layout-integrity.md)有读数）：资金费一栏的金额（夹具里 `+1,234.57 USDT`，约 90px）本来就超出 78px 的列宽，滚到行尾时它溢出的尾部现在被操作栏盖住（`account-tables.pw.ts` 的 `STICKY_COVERED_PENDING`，1440 与 1100px、英文与阿拉伯文都是这一处），要不要加宽这一栏；操作栏边缘没有阴影或分隔线提示后面还有列，要不要加。
- **money-5**：HIP-3 抵押品未知时，逐仓保证金对话框的金额输入没有单位但仍可提交，要不要禁用。
- **desktop-5**：桌面行表头的可访问文本是市场按钮的动作名，要不要改成只有市场名与方向。
- S5、D2、M7、R1-8 按「背景与范围」里的取舍处理，运营方没有表态，仍可推翻。

**没有处理的已知问题**

- Limit Close、TP/SL、逐仓保证金在离开页面后仍会按对话框最后显示的数据继续执行；Limit Close 在钱包会话解析期间仍可编辑。文档已把前者标为已知缺口（`docs/confirmation-surfaces.md`）。
- Reverse、Limit Close、Close All 的第二次打开被忽略时没有反馈，只有 Market Close 有提示。
- TP/SL 联动收益的单位切换仍用 `getMarketQuoteToken`。
- 完整平仓后行被卸载，键盘焦点丢失；其他账户页签有同样的「焦点控件被吸顶表头盖住」的缺口；`balances-tab`、`orders-tab` 里有同样的 RTL `justify-end` 写法。
- 阿拉伯语下，空的当前委托提示在行尾一侧离开视口（`EMPTY_ORDERS_RTL_END_PENDING`，`main` 上就有）。
- 手机保证金按钮的俄语后缀「(Изолир.)」不在可访问名称里。
- 审查记录「测量时顺带发现」里的三条：320px 筛选芯片截断、1100px 页签条藏起 Order History、键盘翻页带动整页。

**用户可见、需要知情的行为变化**

- R1-3 的修法替代了 [ADR 0014](../../adr/0014-market-close-submit-and-dismiss.md)「后果与边界」的一条：后台执行中的 Market Close 不再占用全局弹窗槽，期间可以打开充值、设置、Swap 等弹窗。ADR 里追加了 2026-12-03 的条目，原文保留。
- 手机 Trade 页的持仓卡片不再显示 Go to Trade（M3）；确认空仓位时筛选行保留（M6）。
- 桌面行内的可访问名称：三个行按钮从不带市场名（`Limit Close`）变成带市场名（`Limit Close BTC`、`Market Close CXMT (xyz)`）；市场按钮与分享按钮里的市场名从交易对名（`BTC-USDC`）改成行内标签的写法（`BTC`、`CXMT (xyz)`）。分享卡片上仍是交易对名。

**替代关系与收尾**

- 本记录不取代任何记录。它完成了[审查记录](2026-12-03-account-tables-scrollbar-and-positions-review.md)「后续」里的三项：D1 按吸附方案实现（待确认）、成立的发现已修、`agent.md` 的端口示例已改。
- 分支 `claude/account-tables-no-scrollbar` 没有推送，也没有开 PR；推送、开 PR 和合并都要运营方逐次同意。
- 8 个组分支（`claude/positions-fix-*`、`claude/positions-fix2-*`）和 4 个组工作树（`.claude/worktrees/positions-fix-{sessions,dialogs,desktop,mobile}`）还在。按手册 §4，它们的提交进入 `origin/main` 之后才清理。
