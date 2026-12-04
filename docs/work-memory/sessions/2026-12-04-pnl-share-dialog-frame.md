<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-04-pnl-share-dialog-frame",
  "date": "2026-12-04",
  "title": "去掉盈亏分享弹窗外的细框，并检查分享卡的其它缺陷",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity"],
  "summary": "运营方在本地开发服务器上选中盈亏分享弹窗问是什么组件并要求检查，随后要求修掉卡片和按钮外面那圈细框，并检查是否还有其它缺陷。细框是 ModalPopup 的 1px 边框：这个弹窗把背景、圆角、阴影都覆盖成透明，唯独没去掉边框。已加 !border-0，并在 modal-surface-contract 里把它登记为唯一的无边框弹窗。检查中另发现导出图片和桌面预览会用省略号截断较长的价格；运营方随后说「修掉截断」，已改为按实测宽度排版，两个价格合计超过一行时仍会截断。",
  "thread": null,
  "baseCommit": "0a235de8b",
  "commits": ["97ffb5075"],
  "sources": [
    { "path": "apps/terminal/src/components/trade/positions/position-pnl-share-modal.tsx" },
    { "path": "apps/terminal/src/lib/trade/position-pnl-share.ts" },
    { "path": "apps/terminal/src/lib/tests/modal-surface-contract.test.ts" },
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
  - 导出图片：新增 `layoutPositionPnlSharePrices`。先按各自的字体量出两个价格字段的宽度（标签与数值取较宽者），一行可用宽度是 26 到 282 之间去掉 16px 间距，共 240px。两者合计不超过 240px 时都不截断，标记价仍从原来的 144px 开始，放不下才往右挪或往左挪；合计超过时各自至少保留 120px，超出的部分仍用省略号。标记价永远止于 282px，离二维码 8px。
  - 桌面预览：价格行的间距从 24px 改为 16px，两个价格可用的宽度从 212px 变为 232px。手机预览没有改。
  - 仍会截断的情况：两个价格合计超过一行。例如两个 `0.000012345 USDT0` 这样的值（各约 126px），导出图片与桌面预览都会截断。

## 验证与限制

- 价格截断修复之后（这一段的读数）：`position-pnl-share.test.ts` 13 项通过，其中 3 条是新加的排版用例。后台标签页 1440×900 下调用 `renderPositionPnlSharePng` 渲染四组数据并截图：`104,523.5 USDT0` 与 `0.00001234 USDT0`、两个 `0.0000123x USDC` 都完整显示，没有碰到二维码；两个 `0.00001234x USDT0` 仍以省略号结尾。桌面预览没有打开真实弹窗（后台标签页没有持仓），用的是把价格行的类名原样放进 308px 宽容器的夹具：间距读数 16px、字号 13px，前两组不截断（111/111、106/106、118/118），第三组截断（126/116）。夹具不经过组件本身。

- `modal-surface-contract`、`position-pnl-share-modal`、`position-pnl-share`、`dialog-dismiss-control-contract`、`design-token-ratchet` 通过（数字见提交说明所在的 PR）。变异：去掉组件里的 `!border-0`，`modal-surface-contract` 失败；随后还原。
- 浏览器（内置浏览器，开发服务器 3005，约 816px 宽的手机布局，脚本读取计算样式并截图，不是真人查看）：运营方打开着的分享弹窗在热更新后 `border` 为 `0px`，卡片宽度从 358px 变为 360px，截图上细框消失。
- 导出图片是在后台标签页里直接调用 `renderPositionPnlSharePng` 渲染三组数据后截图查看的，没有点「Save image」，没有下载文件，没有走系统分享面板。
- 没有覆盖：桌面宽度下的弹窗；浅色主题；RTL；真机；Safari 与 Firefox。

## 后续与替代关系

- 两个价格合计超过一行时仍会截断；要不要换行或缩小字号，等运营方看过后决定。
- 本记录不取代任何记录。
