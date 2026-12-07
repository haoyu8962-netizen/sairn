<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-account-tables-scrollbar-and-positions-review",
  "date": "2026-12-03",
  "title": "桌面账户表去掉滚动条，并审查桌面与手机两端的持仓组件",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "order-entry", "i18n-runtime"],
  "summary": "运营方要求去掉账户表滚动条：共用 ScrollArea 只保留 Base UI 视口（7045f46e9），视口仍可双向滚动、键盘可达、表头仍吸顶。同时审查持仓组件两端：首轮 3 路审查加两轮新视角，每条发现由两路独立核查（分歧时第三路复现）；45 条成立、3 条被推翻。最重要的一条是去掉滚动条之后，1710px 以下的视口里行内平仓按钮与 Close All 全在面板右侧以外，且没有任何提示，需要运营方决定。第二轮仍有新发现，搜索没有穷尽。",
  "thread": null,
  "baseCommit": "a063a5cda",
  "commits": ["7045f46e9"],
  "sources": [
    { "path": "apps/terminal/src/components/ui/scroll-area.tsx" },
    { "path": "apps/terminal/src/lib/tests/scroll-area.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/positions-table-visual-contract.test.ts" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "apps/terminal/src/components/trade/positions/position-table-styles.ts" },
    { "path": "apps/terminal/src/components/trade/positions/positions-tab.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-card.tsx" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" }
  ],
  "supersedes": []
}
-->
# 桌面账户表去掉滚动条，并审查桌面与手机两端的持仓组件

## 背景与范围

同步记录，2026-12-03，Claude Code 会话，在 T3 Code 中运行；任务标识未取得，所以 `thread: null`。运营方在预览里选中持仓表的纵向滚动条，原话：「移除滚动条，我觉得2026年12月了 用户教育的很好了 不需要滚动条来提示，另外请你审查这个持仓组件是否有缺陷，双端都需要审查」。

同一会话前段还处理过两件事，与本记录的改动无关，只记下要点。一是同步 `main`（基线 `a063a5cda`，本地与远端一致）。二是开发服务器先开在了 3000：那是照着 `agent.md` 的示例命令，结果 Privy 拒绝这个来源，登录报「Something went wrong」。无头 Chromium 读到的证据是：钱包 iframe 返回 `net::ERR_BLOCKED_BY_RESPONSE`，`frame-ancestors` 只列了 `http://localhost:3005` 一个本地来源，`analytics_events` 返回 403。换到 3005 后这三项都正常。[Agent 工作手册](../../agent-handbook.md) 第 5 节本来就写明本地钱包登录要用 3005。

## 结论与依据

### 去掉滚动条（7045f46e9）

- 桌面账户面板的 11 个页签都用 `components/ui/scroll-area.tsx`，这个包装也只有它们在用。改动删掉了包装里的两条 `ScrollBar` 和 `Corner`，只保留 Base UI 的 Root 与 Viewport。
- Base UI 1.3.0 的视口本身是 `overflow: scroll`，原生滚动条由它注入的 `scrollbar-width:none` 与 `::-webkit-scrollbar{display:none}` 隐藏。内容溢出时视口的 `tabIndex` 是 0，判断依据只看视口自己的尺寸，与滚动条元素无关。所以滚轮、触控板、触摸和方向键照样能滚。
- 这推翻了 2026-08-04 `45e63aac1`（fix(terminal): expand compact positions panel）为持仓页恢复纵向滚动条的决定。`positions-table-visual-contract` 原本要求「不隐藏滚动条」，已改成要求持仓页使用这个共用的无滚动条包装。
- `scroll-area.test.tsx` 改为渲染内容双向溢出的包装，断言不出现滚动条、滑块和角块，视口仍双向可滚并隐藏原生滚动条，溢出时进入 Tab 序列、不溢出时离开。原来的滑块对比度用例随滑块一起删除。
- 规则写进 `.claude/rules/style-ui-guide.md`「Account table scrolling」，用户可见的变化写进 `CHANGELOG.md`。

### 持仓组件审查

做法：

- 首轮 3 路只读审查，分别看共用的数据与金额计算、桌面表格、手机卡片。
- 每条发现交给两路独立核查：一路追代码并尽量复现，另一路查有没有文档、ADR、测试或记录说明这是有意为之。两路意见分歧时，第三路用复现裁决。半数以上不推翻才算成立。
- 另有一路在真实 Chromium 里打开账户表夹具测量，用的是工作树代码，也就是已去掉滚动条的版本。
- 之后加两轮新视角：状态切换与竞态、从持仓打开的对话框、无障碍与多语言。每轮的新发现按同样方式核查。第二轮仍有 10 条成立，循环在两轮上限处停下，没有穷尽。

被推翻的 3 条：

- **M8**：两端的盈亏与强平价颜色类名不同，但在两个主题下解析到同一个十六进制值。
- **D11**：担心去掉滚动条会破坏吸顶表头或键盘滚动。浏览器实测表头仍吸顶，没有任何滚动条元素，方向键可以滚动。
- **R2-4**：俄语手机卡片的 Reverse 译成了「展开」的动词。核查认为这是同一个动词的另一个义项，算不上错。

下面列出成立的 45 条，括号里是核查后的严重度。「复现」表示核查方跑过脚本或测试，输出显示了该行为。

**与本次改动直接相关**

- **D1（重要，浏览器实测）**：持仓表最小宽 1380px，Actions 列放在最后、不吸附。
  - 1440 下面板宽 1165px，所有行的 Limit / Market / Reverse 和表头的 Close All Positions 都在可见区之外。1100 下藏了 599px。
  - 按默认网格算，视口宽到约 1710px 时整表才能完全看到；1420 及以下的 md 宽度里，Actions 列一个像素都看不到。
  - 页面上没有渐隐、阴影或遮罩之类的提示。去掉滚动条之前，横向滚动条是唯一的提示。
  - 键盘 Tab 到按钮时，视口会把它滚进可见区。
  - 注入的 Shift + 滚轮在无头 Chrome（macOS）上没有横向滚动，横向滚轮可以。不过 macOS 会在系统层把实体鼠标的 Shift + 滚轮转成横向滚动，这一点没有用实体输入验证。
- **R1-13（次要，早于本次改动）**：表格滚动视口获得焦点时是无名的 `role=presentation`，焦点环与读屏的表现都没有实测。

**数值、单位与数据状态**

- **S1（次要，复现）**：Market Close / Limit Close 对话框的预估盈亏一律用 `formatUSD`，进场价和标记价也带 `$`。HIP-3 仓位因此和行内、Close All 的抵押品单位对不上。
- **R1-4（重要／次要，复现）**：逐仓保证金对话框的 HIP-3 当前保证金、强平价和输入框单位都写死为 USDC / `$`，实际转移的是该 DEX 自己的抵押品。
- **S3（次要，复现）**：市场或报价币还没加载时，`getMarketCollateralSymbol` 回退到 USDC。资金费那个 helper 在同样情况下返回 null，两者不一致。2026-10-30 的记录只论证了下架的情况。
- **S4（次要，复现）**：行和卡片在缺少 `szDecimals` 时回退为 4，低价资产的价格会被截成两位小数，当作真实值显示。
- **S5（次要，部分有意）**：两个平仓对话框不看 `markPriceStatus`，过期的标记价照样显示。`position-limit-close-modal.test.tsx:345-352`（64efb1e96）明确断言过期时仍显示标记价。
- **S2（次要，复现）**：手机卡片在 `openOrders` 未就绪、过期或失败时，显示成「没有 TP/SL」。桌面有 `isTpSlReady` 门控。这违反 `docs/mobile-data-presentation.md`。
- **M1（次要，复现）**：手机持仓订阅出错时，仍标记 `aria-busy=true`，页签一直在转。桌面在出错时不标忙。
- **R1-5（重要／次要，复现）**：阿拉伯语界面配 fr-FR 数字格式时，两端未做方向隔离的无符号数值里，数字分组顺序会颠倒。
- **R1-7（次要，复现）**：PnL 分享卡按 6 − szDecimals 位补零，和行内的 5 位有效数字不一致。
- **R1-8（部分）**：逐仓保证金和 TP/SL 对话框把过期或出错的快照当作当前值显示。确认按钮禁用而不写原因，是 2a3b98795 有意为之。

**会话、身份与竞态**

- **R2-1（重要／次要，复现）**：持仓对话框会话存在模块级 store 里，换路由不会结束。用后退离开时开着的对话框，回到交易页或组合页会自己重新出现，期间还会吞掉新的打开请求。
- **R1-1（次要，复现）**：Close All 会话在身份不符时只被遮蔽、不被结束。账户 A→B→A，或钱包会话短暂断开后，确认框会不经点击自己重开。
- **R1-2（次要，复现）**：Market Close / Limit Close 对话框不核对身份。换账户或网络后，会悄悄改显示另一账户的同币种持仓，确认按钮仍可点，点下去必然失败。
- **R2-2（次要，复现）**：TP/SL 提交进行中换了账户或钱包，对话框会自己重开，正在提交的表单被卸载。
- **R2-3（次要，复现）**：Reverse 确认框打开期间不再核对目标。换账户，或仓位被平、改大小、翻向之后，仍显示旧目标，确认按钮可点。
- **D2（次要，部分有意）**：「会话存在时忽略第二次打开」是 AGENTS.md 与 `docs/confirmation-surfaces.md` 定下的约定。缺陷在于表格对另一行的点击毫无反馈：关闭确认时，点了 BTC 再点 ETH，ETH 静默无效。
- **D3（次要，复现）**：「平仓中」状态只按 `assetId` 判断，没有绑定 owner 和网络。
- **R1-3（次要，复现）**：后台进行中的 Market Close 占着全局弹窗槽，Deposit、设置、Swap、Send、Cmd+K 都静默无效，结果未定时最长约 2 分钟。
- **D8（细节）**：分享卡在 A→B→A 之后会带着旧数据重开。

**无障碍与焦点**

- **D4、R1-11（次要）**：桌面行操作的可访问名称不含市场名，市场单元格也不是行表头。
- **D5（部分）、R1-9（次要，复现）**：确认 Market Close 后，该行按钮同一刻原生禁用，对话框归还焦点时找不到目标，焦点丢失。
- **D7（次要，复现，早于本次改动）**：33px 的吸顶表头可以盖住获得焦点的行按钮。
- **R1-6（次要）**：杠杆只出现在市场按钮的可见副标题里，被它的 `aria-label` 覆盖掉，读屏读不到。
- **R2-7（次要）**：桌面表头里 Mark Price、Liquidation Price、Funding 的定义只放在 tooltip 里，读屏读不到；这些按钮本身是无作用的焦点停留点。
- **R2-9（细节）**：手机 TP/SL 按钮的名称不区分新增和编辑，描述读出来是占位的横线。
- **R1-10（部分／细节）**：手机卡片的 Share、Reverse 禁用时没有给原因。

**多语言与从右到左**

- **D6（次要，浏览器实测）**：阿拉伯语下，盈亏与操作单元格靠在左边，表头靠在右边，相差约 70px。
- **R2-5（次要）**：中文、俄文的行操作按钮可见文字与可访问名称不一致；中文「反手」和「反向仓位」在两端用反了。
- **R2-6（次要）**：印地语目录在持仓相关字符串里留着英文 Margin、Long/Short、Limit/Market。
- **M4（次要）**：手机卡片的「(ROE %)」是写死的字面量。
- **D9、D10、R2-10、R2-11（细节）**：TP、SL 是英文字面量；市场筛选标签和逐仓保证金目标杠杆提示都用字符串拼接，冒号写在代码里；阿拉伯语的 Close All 数量只有 one / other 两种复数形式。

**手机交互与一致性**

- **M5（次要）**：卡片上的大多数控件没有按压反馈，不符合样式指南的 Touch feedback 一节。
- **M2（次要）**：方向与保证金筛选在切换账户页签时被重置，Trade 和 Markets 两个底栏页签各有一份。
- **M3（次要）**：Trade 页的「Go to Trade」按钮点了没有反应。
- **M6（细节）**：只有确认为空时筛选行才消失，内容会上跳 36px。
- **M7（细节）**：两端筛选项不同是有意的；手机端留着无用的市场筛选代码和未用的 props。
- **R2-8（细节）**：桌面 PnL 显示模式离开页签就重置。
- **R1-12（细节）**：对话框里的 HIP-3 仓位显示原始 coin 名，没有用展示名。

**测量时顺带发现**：这几条只有一路测量，没有经过两路核查。

- 320px 下手机筛选芯片在西语、俄语里被截断，没有提示。
- 1100px 下桌面账户页签条把 Order History 藏起来，没有提示。
- 阿拉伯语手机卡片的 Reverse 按钮只有 27px 宽。
- 用键盘翻页翻过表尾后，会带着整个页面一起滚动。

## 验证与限制

去掉滚动条的改动，在工作树 `claude/account-tables-no-scrollbar`（基于 `a063a5cda`）上做了以下检查：

- `pnpm exec biome check` 检查改动的三个文件，通过。
- `pnpm --filter @sairn/terminal typecheck` 通过。新工作树要先用 `node scripts/fetch-chart-library.mjs --from <主检出>/apps/terminal/public/charting_library` 装上图表库，否则缺 `@/types/charting_library`。
- Vitest 跑了账户面板相关的 18 个文件，全部通过。其中 17 个文件 259 个用例是一次跑完的，`positions-panel-preload` 另外单独跑过。
- 变异检查：把旧包装放回去，「不出现滚动条」的用例失败，换回新包装后通过。
- `test:browser:account-tables` 第一次跑 5 过 1 失败：1440 那条是整套里的第一个用例，冷启动时 5 秒内没等到 `SMALL2000`，失败快照里数据其实已经渲染出来。单独重跑 1440 那条，通过。
- 提交时 lefthook 的 Biome、Lingui extract、commitlint 都通过，Lingui extract 没有产生目录变化。

审查的限制：

- 核查与测量的输入全部由 Playwright 注入，只在 macOS 的无头 Chrome 158 上跑过，没有用实体鼠标或触控板，也没有测 WebKit、Firefox。
- D7 和 D11 是用注入的 CSS 把面板压到 260px 后测的，夹具本身的高度不会纵向溢出。
- 没有用真实读屏软件，没有在真机上测，没有在浏览器里渲染任何从持仓打开的对话框（夹具里 Market Close 的打开是空操作）。
- 夹具固定走正常路径：标记价成功、订单就绪、无地区限制、没有进行中的平仓。
- 只在 en 和 ar 下测了桌面表格；hi、id、ja、ko、pt、tr、vi、zh、zh-TW 两端都没有测量。
- 第二轮新视角仍有发现，搜索没有穷尽。完整性评审列出的空白包括：组合页里的持仓面板、市场目录失败时的行为、TP/SL 的 ambiguous / incompatible 标记在行内被忽略、分享图片在 iOS 上的保存路径、恢复与重连时的焦点、Mainnet / Testnet 同地址切换、浅色主题与强制配色。

## 后续与替代关系

- **待运营方决定（D1）**：保持现状；或者让 Actions 列吸附在行尾（`sticky end-0`，要在 `positions-table-visual-contract` 里登记）；或者只恢复横向滚动条；或者给右侧溢出加渐隐提示。决定之前，1710px 以下的视口里，平仓入口只能靠横向滚动或 Tab 键找到。
- 上面成立的发现都还没有修。建议先处理数值与身份两类：S1、R1-4、S2、R1-2、R2-1、R1-1、R2-3。
- `agent.md` 的命令示例 `pnpm dev --port 3000` 会让钱包登录失败，可以改成 3005，或者注明登录只能用 3005。
- 本记录取代 2026-08-04 `45e63aac1` 为持仓页恢复纵向滚动条的那部分决定，不取代整条记录。
- **2026-12-03 补充（只是指路，上面的原文保留）**：这三项的后续见[修复记录](2026-12-03-positions-review-fixes.md)。D1 按「Actions 列吸附在行尾」实现，运营方还没有确认，仍可改选；成立的发现分两轮修复，每轮之后各做一次对抗复核；`agent.md` 的端口示例已改成 3005（`90d4187bd`）。
