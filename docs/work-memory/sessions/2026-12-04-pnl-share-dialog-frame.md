<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-04-pnl-share-dialog-frame",
  "date": "2026-12-04",
  "title": "去掉盈亏分享弹窗外的细框，并检查分享卡的其它缺陷",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity"],
  "summary": "运营方在本地开发服务器上选中盈亏分享弹窗问是什么组件并要求检查，随后要求修掉卡片和按钮外面那圈细框，并检查是否还有其它缺陷。细框是 ModalPopup 的 1px 边框：这个弹窗把背景、圆角、阴影都覆盖成透明，唯独没去掉边框。已加 !border-0，并在 modal-surface-contract 里把它登记为唯一的无边框弹窗。检查中另发现导出图片和桌面预览会用省略号截断较长的价格；运营方随后说「修掉截断」，已改为按实测宽度排版，放不下的价格仍会截断。之后运营方要求用 Codex 对抗审查这两个提交（7.5/10），成立的发现已修。",
  "thread": null,
  "baseCommit": "0a235de8b",
  "commits": ["97ffb5075", "b7bf08d7d"],
  "sources": [
    { "path": "apps/terminal/src/components/trade/positions/position-pnl-share-modal.tsx" },
    { "path": "apps/terminal/src/lib/trade/position-pnl-share.ts" },
    { "path": "apps/terminal/src/lib/tests/modal-surface-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/position-pnl-share.test.ts" },
    { "path": "apps/terminal/tests/browser/locale-dialogs.pw.ts" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "docs/adr/0030-pnl-share-card-brand-rendering.md" }
  ],
  "supersedes": []
}
-->
# 去掉盈亏分享弹窗外的细框，并检查分享卡的其它缺陷

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。2026-12-04，运营方在 `http://localhost:3005` 上选中盈亏分享弹窗里包住卡片和按钮的容器，问「这个是什么组件 请你检查下」；我报告了外面那圈细框之后，运营方说「修掉这圈边框，另外检查 是否还有其他的缺陷」。

范围：`PositionPnlShareModal` 的弹窗边框；对分享卡的预览与导出做一次检查。检查发现的价格截断在运营方说「修掉截断」之后也改了（见下）。

## 结论与依据

- **细框的来源**：`@sairn/ui` 的 `ModalPopup` 默认带 `border border-stroke-weak`（2026-09-19 的 `cf19909d2` 加上的）。分享弹窗用 `!rounded-none !bg-transparent !shadow-none` 把弹窗变成透明的定位容器，没有去掉边框，于是圆角卡片和按钮外面多出一圈直角细框。运营方选中的容器宽 358px、弹窗宽 360px，差的就是左右各 1px。
- **改动**：弹窗的类名加 `!border-0`。`modal-surface-contract` 原来禁止任何组件写 `!border-0`；现在新增 `BORDERLESS_POPUP_EXCEPTIONS`，只登记这一个文件，并要求它的 `!border-0` 恰好出现一次、且与透明背景写在同一串类名里。`.claude/rules/style-ui-guide.md` 的 Dialog chrome 一条同步写明这是第二个例外及其理由。把这个弹窗登记为例外是我选的做法，运营方只说了修掉边框。
- **检查发现的（第一条提交 `97ffb5075` 时都没有改）**：
  - 导出图片里开仓价和标记价各限宽 102px（`drawPriceField`），超出就用省略号截断。用页面字体实测文字宽度：`0.00001234 USDC` 111.4px、`104,523.5 USDT0` 106.3px 都会被截断；`104,523.5 USDC` 99.7px 刚好放得下。实际渲染了一张含这两个值的导出图，显示为 `104,523.5 US…` 与 `0.00001234 U…`。
  - 桌面预览里两个价格与二维码共用一行（内宽 308px，二维码 44px，间距 24px），两个价格合计只有 212px；两个 `0.00001234 USDC` 这样的值合计约 223px，按样式会被省略号截断。这一条是按类名算的，没有在桌面宽度下渲染确认。
  - 导出图片与预览不完全一致（DEX 在预览里是描边标签，在图片里是 `· xyz` 文字；测试网标签的位置不同）。[ADR 0030](../../adr/0030-pnl-share-card-brand-rendering.md) 已把预览与导出的一致性、RTL 和溢出列为后续。

- **价格截断的修复（运营方：「修掉截断」）**：
  - 导出图片：新增 `layoutPositionPnlSharePrices`。先按各自的字体量出两个价格字段的宽度（标签与数值取较宽者），一行可用宽度是 26 到 282 之间去掉 16px 间距，共 240px。两者合计不超过 240px 时都不截断，标记价仍从原来的 144px 开始，放不下才往右挪或往左挪；合计超过时，每个字段拿到的宽度不小于「自身宽度与 120px 中较小的那个」，比 120px 窄的字段不截断，另一个字段拿剩下的宽度并用省略号（例如 40 与 300 分到 40 与 200）。标记价永远止于 282px，离二维码 8px。
  - 桌面预览：价格行的间距从 24px 改为 16px，两个价格可用的宽度从 212px 变为 232px。手机预览没有改。
  - 仍会截断的情况：两个价格合计超过一行，这时可能只有一个字段被截断。例如两个 `0.000012345 USDT0` 这样的值（各约 126px），导出图片与桌面预览都会截断。

## 验证与限制

- 价格截断修复之后（这一段的读数）：`position-pnl-share.test.ts` 13 项通过，其中 3 条是新加的排版用例。后台标签页 1440×900 下调用 `renderPositionPnlSharePng` 渲染四组数据并截图：`104,523.5 USDT0` 与 `0.00001234 USDT0`、两个 `0.0000123x USDC` 都完整显示，没有碰到二维码；两个 `0.00001234x USDT0` 仍以省略号结尾。桌面预览没有打开真实弹窗（后台标签页没有持仓），用的是把价格行的类名原样放进 308px 宽容器的夹具：间距读数 16px、字号 13px，前两组不截断（111/111、106/106、118/118），第三组截断（126/116）。夹具不经过组件本身。

以下三条是第一个提交 `97ffb5075`（去边框）时的验证：

- `modal-surface-contract`、`position-pnl-share-modal`、`position-pnl-share`、`dialog-dismiss-control-contract`、`design-token-ratchet` 通过（数字见提交说明所在的 PR）。变异：去掉组件里的 `!border-0`，`modal-surface-contract` 失败；随后还原。
- 浏览器（内置浏览器，开发服务器 3005，约 816px 宽的手机布局，脚本读取计算样式并截图，不是真人查看）：运营方打开着的分享弹窗在热更新后 `border` 为 `0px`，卡片宽度从 358px 变为 360px，截图上细框消失。
- 导出图片是在后台标签页里直接调用 `renderPositionPnlSharePng` 渲染三组数据后截图查看的，没有点「Save image」，没有下载文件，没有走系统分享面板。
- 没有覆盖：桌面宽度下的弹窗；浅色主题；RTL；真机；Safari 与 Firefox。

- **Codex 对抗审查（运营方：「调用codex 6.2 模型来对抗review 这个修复」）**：按手册第 7 节跑了一轮只读审查（`gpt-6.2-sol`、`low`，审 `97ffb5075` 与 `b7bf08d7d`）：7.5/10，3 项 major、3 项 minor、1 项 nit。我把核对结果报给运营方，运营方回复「全部修复」。以下是对这次修复的工作区的处理与读数：
  - major「边框例外没有绑定到弹窗元素，且有旁路」：属实。我先实测了两个变异（把那串类名挪进注释并从弹窗上去掉 `!border-0`；在另一个组件里写 `border-0!`），当时的测试都通过。契约改为读取该文件唯一的 `<ModalPopup>` 标签，要求它的 `className` 里有 `!border-0`、`!bg-transparent`、`!shadow-none`，且整个文件（注释也算）只有一处重置；其它组件写 `!border-0` 或 `border-0!` 都失败，市场选择器不再被整文件跳过（它只豁免遮罩检查）。它读的是源码文本，运行时拼出来的类名或别的写法（`!border-none`、内联样式）检测不到，已写进规则文档。
  - major「240px 边界附近仍会截断放得下的价格；CHANGELOG 的说法不准」：属实。`measurePriceField` 原来把宽度向上取整，120.4 与 119.5（合计 239.9）会变成 121 与 120，被当成放不下。现在不取整。CHANGELOG 改为「放得下就完整显示，仍放不下的那个价格以省略号结尾」。
  - major「任务记录把 120px 写成无条件保证，验证没有按提交分开」：属实，已改写上面的修复说明，并标出哪几条读数属于第一个提交。审查也写明现有证据不足以认定虚报检查。
  - minor「新测试只测排版函数，不经过真实绘制和真实弹窗」：属实，我实测了两个变异（绘制处改回固定的 102px 排版；桌面间距改回 24px），当时都通过。新增三条用例通过记录 `fillText` 调用的假画布跑真实的 `renderPositionPnlSharePng`，断言两个价格的文字、起点和字体；`test:browser:locale-dialogs` 新增对真实分享弹窗的读数：四条边框宽度都是 `0px`，价格行间距在 1440px 下是 `16px`、390px 下是 `18px`，每种语言都读。价格行为此加了 `data-slot="position-share-prices"`。
  - minor「排版函数对小数、`NaN`、负数没有定义」：属实。非有限或非正的宽度按 0 处理；放得下时字段宽度取不小于自身宽度的值，小数不再因浮点误差少一点。
  - minor「提交带 `Co-Authored-By` 尾注」：没有改。这是会话的提交约定要求加的，之前的提交都带。
  - nit「排版用例放在文件名测试组里」：已单设测试组。
  - 修复之后的读数：`position-pnl-share.test.ts` 19 项、连同 `position-pnl-share-modal` 与 `modal-surface-contract` 共 40 项通过。`pnpm --dir apps/terminal run test:browser:locale-dialogs` 两条用例通过（11.0 分钟，Chromium，夹具页面里的真实组件，脚本输入）。逐个执行并还原的变异，每个都让至少一条用例失败：绘制处改回固定的 102px 排版；标记价的起点写死 144；测量时不计标签宽度（第一次执行时测试仍通过，补了「标签比价格宽」的用例后失败）；测量恢复向上取整；在持仓行组件里写 `border-0!`；在市场选择器里写 `!border-0`；把类名挪进注释；在分享弹窗文件里加第二处重置；去掉 `!bg-transparent`。桌面间距改回 24px 由浏览器套件拦住（只跑了 1440px 那条：期望 `16px`，读到 `24px`）。
  - 审查说「去边框使卡片内宽从 358px 变成 360px，布局随之变化」：这是去掉边框的结果，没有当作缺陷处理。

## 后续与替代关系

- 两个价格合计超过一行时仍会截断；要不要换行或缩小字号，等运营方看过后决定。
- 手机预览的价格行随屏幕收窄：Codex 按类名算出 320px 宽的视口约有 174px、375px 约 229px。两个 `104,523.5 USDC` 这样的价格在窄手机的预览里也可能截断。这不是本次改动引入的，没有在 320px 下渲染确认，也没有改。
- 本记录不取代任何记录。
