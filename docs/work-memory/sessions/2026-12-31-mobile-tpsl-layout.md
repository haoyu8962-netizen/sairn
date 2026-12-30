<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-31-mobile-tpsl-layout",
  "date": "2026-12-31",
  "title": "手机「管理 TP/SL」弹窗与同类弹窗、表单的布局修复",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "运营方在 iPhone 上看到管理 TP/SL 弹窗的两个勾选框挤在一起。量得两个 inline-flex 标签排到同一行且间距为 0，表单在 320×568 只剩 251px 可滚动高度，弹窗外层多出 176px 空滚动。修成两栏选项、统一边线、唯一滚动区（Issue #146，提交 26309762e）。随后对手机其他弹窗与表单做同类排查并逐条复核（Issue #147）：条款弹窗横屏盖住第二个必选勾选框、订单确认藏行、提款地址被切断、320px 六位数价格被切断等，全部只改手机布局。新增 mobile-form-layout 浏览器套件并补四个既有套件；新断言在修复前的源码上失败。读数只有 macOS Chromium 手机模拟与脚本点击，没有真机、Safari 或 Android。没有推送、开 PR 或发布。",
  "thread": null,
  "baseCommit": "9fa3f5d33",
  "commits": ["26309762e", "26fbc88ed", "a8868f050"],
  "sources": [
    { "path": "apps/terminal/src/components/trade/positions/position-tpsl-modal.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/order-confirmation-modal.tsx" },
    { "path": "apps/terminal/src/components/trade/components/legal-acceptance-modal.tsx" },
    { "path": "apps/terminal/src/styles.css" },
    { "path": "apps/terminal/tests/browser/mobile-form-layout.pw.ts" },
    { "path": "docs/layout-integrity.md" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/146" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/147" }
  ],
  "supersedes": []
}
-->
# 手机「管理 TP/SL」弹窗与同类弹窗、表单的布局修复（2026-12-31）

## 背景与范围

运营方附 iPhone 截图报告：手机的 TP/SL 设置窗口里，填写框和勾选框都有布局缺陷；要求核实、建 Issue、修复、由另一个模型对抗审查，并一并检查手机的其他同类问题。截图含真实仓位，没有上传到 Issue。

工作树 `.claude/worktrees/mobile-tpsl-layout`，分支 `fix/mobile-tpsl-layout`，基线 `origin/main` `9fa3f5d33`。只改手机布局；下单、校验、签名、确认与资金逻辑不在范围内。

## 结论与依据

- **勾选框挤在一起是真问题。** 共享 `Checkbox` 的标签是 `inline-flex`，两个标签放在只有纵向间距的容器里，两段文字加起来不超过一行就排到同一行，横向间距为 0（393px 中文、英文、俄文，375px 日文，390px 阿拉伯文）。改成两栏网格，勾选后在表单里的位置不变。
- **表单几乎无法滚动。** 仓位摘要固定在滚动区外，320×568 只剩 251px，844×390 只剩 73px。摘要并入唯一的滚动区。
- **弹窗外层多出 176px 空滚动。** 滚动容器没有定位，滑杆里视觉隐藏的绝对定位标签以整个弹窗为参照。滚动容器加 `relative` 后消失。
- **同类排查。** 四组并行排查（资金弹窗、下单表单、持仓弹窗、勾选框），每组另由一个检查者用自己的脚本重新量。32 条里 29 条确认，2 条驳回，1 条是已登记的待决定事项。确认的 29 条中，现货兑换弹窗的 3 条只有桌面能打开，数量框与 Scale 起止价 1 条留给运营方决定，其余 25 条已修。清单与读数在 Issue #147 和 `docs/layout-integrity.md`「手机弹窗表单」。

## 做法与取舍

- 新增一个只画不占位的工具类 `scroll-end-line`，用 `background-attachment: local` 在滚动区下边缘画线，滚到底时被盖住。没有用固定边框（会占高度、滚到底仍在）或监听滚动的脚本（多一份状态）。旧 iOS 不支持 `local` 时不显示线，其他不受影响。
- 订单确认的行列表改为占用弹窗里剩下的高度，不再是视口的 46%。
- 决定按钮能否点到的规则写成手机默认、`min-[1001px]:` 恢复。Tailwind 把 `max-[1000px]:` 编译成「小于 1000px」，弹窗在恰好 1000px 时仍是手机抽屉；第一版用了 `max-[1000px]:min-h-0`，在 1000×420 下列表把确认按钮顶出屏幕，自查时量到并改正，另加了用例。
- 价格输入保住数字、标签让位：输入最小宽度 60px。没有用 72px，因为西、葡语的标签会因此总是显示省略号。
- 没有改手机普通订单摘要的标签截断、下单数量框与 Scale 起止价：都等运营方决定。

## 验证与限制

环境：macOS，本机 Chrome（Playwright 手机模拟、脚本点击与滚动），夹具数据。以下都是提交前工作树的结果。

| 检查 | 结果 |
| --- | --- |
| 浏览器 `mobile-form-layout` | 29 通过 |
| 浏览器 `account-actions` | 111 通过 |
| 浏览器 `mobile-trade-all-orders`（含 `order-entry-stability` 100 条、`desktop-order-entry-layout` 17 条） | 205 通过 |
| 浏览器 `position-close-all` | 85 通过 |
| 浏览器 `connection-dialog-shift`，只跑名称含 `legal` 的用例 | 102 通过；其余用例没有跑 |
| 浏览器 `locale-dialogs`（含 `forced-order-review`） | 24 通过 |
| 浏览器 `account-tables`、`account-control-stability` | 27、50 通过 |
| 终端全量 Vitest | 首次 15110 通过、2 失败、1 跳过；两条失败是写死旧类名的断言（持仓卡片操作行的 `flex-wrap`、TP/SL 标题的 `pb-0`），按原意更新后这两个文件 14 条通过 |
| 类型检查、改动文件的 biome、`scripts/ci-workflows.test.mjs`（53 条） | 通过 |

- **修复前会失败。** 把源码改动反向应用后运行新用例：TP/SL 14 条、持仓卡片与平仓 14 条、逐仓保证金 1 条、下单区 4 条、订单确认 2 条、提款地址 1 条、条款横屏都失败；随后还原源码并核对校验和。订单确认的矮窗口用例是后加的，没有做这项证明；它针对的是第一版修复自己的缺陷，不是基线的缺陷。
- **过程中的失误。** 改写条款横屏用例时，误删了 `connection-dialog-shift.e2e.ts` 后面约 300 行原有用例，类型检查报未使用的常量后发现，已从提交里还原，差异只剩新增部分。
- **提交前看真实渲染。** 手机：TP/SL（中文 393px 浅色、阿拉伯文 320px 深色）、持仓卡片与市价平仓（俄、阿 320px）、订单确认（中文 375×667、英文 320px）、提款（英文 320px）。这一步发现阿拉伯文手机 TP/SL 里触发价靠右、数量与限价靠左，修成都靠右并在 `mobile-form-layout` 里加了同侧检查；这处改动之后重跑了 `mobile-form-layout` 全套（29 条）、相关单测（194 条）、类型检查和 biome；表里其他套件是改动前的结果。桌面：14 种弹窗状态在 1440×900 与 1001×700 与基线逐像素对比，除 TP/SL 圆角 88 个像素（外层空滚动消失）外相同。
- **第一轮对抗审查（GPT‑6.3，轻度，只读，`26fbc88ed`）：7/10，要求修改。** 三条意见都成立：
  - 数量滑杆拖到 0 时，校验提示出现，430×932 上滑杆上移 20px。用同一探针在基线上量是 0：基线的弹窗顶满高度上限，我的改动把它变矮后才会随提示长高，所以这是本次引入的。改为手势期间冻结表单的全部校验提示，校验与提交限制照常；同一探针量了市价平仓、限价平仓和五种下单类型，三个手机尺寸下都没有位移。
  - 恰好 1000px 宽时 TP/SL 的触发价输入框高 30px、两栏不对齐。`max-[1001px]:` 正好是 `min-[1001px]:` 的补集，TP/SL 及四个相关弹窗、手机输入框字号改用它。
  - `docs/layout-integrity.md` 说新断言在基线上都失败，与本记录不符，已写明例外。
  - 新用例在 `26fbc88ed` 的源码上失败（英文几何一条、滑杆三条），修改后 `mobile-form-layout` 32 条通过，终端全量 Vitest 15113 条通过、1 条跳过、0 失败；桌面 1440×900（英文浅色）13 种弹窗状态与基线逐像素相同，1001×700（阿拉伯文深色）只有已知的 TP/SL 圆角差异。修改后重跑的浏览器套件：`mobile-trade-all-orders` 205、`account-actions` 111、`position-close-all` 85、`locale-dialogs` 24、`connection-dialog-shift` 名称含 `legal` 的 102，全部通过；`account-tables` 与 `account-control-stability` 没有重跑。
- **第二轮对抗审查（GPT‑6.3，轻度，只读，`a8868f050`）：8.5/10，要求修改。** 确认了滑杆、取消、关闭重开、盈亏金额模式与 999、1000、1001px 三个宽度；只有一条意见，成立：外部钱包提款的只读地址在桌面也被换成了普通文本，不能再用 Tab 聚焦和全选复制，超出了「只改手机」的范围。之前的桌面对比只看外观，没有查键盘，所以漏掉了。改为只有手机布局用可换行文本，桌面恢复基线的只读输入框；新增的桌面用例（浏览器一条、单测一条）在 `a8868f050` 的源码上失败，修改后通过。桌面提款弹窗在 1440×900（英文浅色、阿拉伯文深色）与 1001×700（俄文浅色、英文深色）静止和全选两种状态都与基线逐像素相同（一次性脚本）。修改后终端全量 Vitest 15115 条通过、1 条跳过、0 失败，`account-actions` 112 条通过；其他浏览器套件没有重跑。
- **没有验证。** 真机 iPhone 与 Android、Safari、Firefox、输入法弹出时的布局。`scroll-end-line` 在 WebKit 里没有看过。`docs/layout-integrity.md`「手机弹窗表单」列出了没有自动测试的位置。

## 后续与替代关系

- 等运营方决定：手机普通订单摘要的标签截断；下单数量框与 Scale 起止价在 320px 的截断（与 C-R11 同一取舍）。
- 可以另开任务：现货兑换弹窗的方向箭头与间距、桌面杠杆弹窗两个按钮不等宽、阿拉伯文桌面 TP/SL 的数字对齐不一致。都只影响桌面。
- 其余文件的 `max-[1000px]:` 在窗口恰好 1000px 宽时不生效，可以另开任务整体替换；常见手机横竖屏都不是这个宽度。
- 没有取代已有记录。`docs/order-entry-surface-parity.md` 的 TP/SL 40% / 60% 比例不变。
