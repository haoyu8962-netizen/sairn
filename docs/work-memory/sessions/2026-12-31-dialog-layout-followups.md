<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-31-dialog-layout-followups",
  "date": "2026-12-31",
  "title": "弹窗与手机下单表单的余下布局缺陷",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "接 Issue #146、#147，把当时留下的桌面小问题和等决定的手机截断一并修完（Issue #148）。复核时多发现一处影响操作的缺陷：桌面限价平仓打开后焦点在空价格框，按下任何控件都会先冒出「请输入限价」并把弹窗上移 29.8px，第一次点 × 关不掉，滑杆也跳走；改为指针松开后再提示。TP/SL、市价平仓、限价平仓在拖动数量滑杆时保持原有提示，松手再更新。手机下单区在 320px 起 14 种语言的标签完整、六位数价格与数量完整。没有真机、Safari 或 Firefox 读数。与上一批同在一个 PR 合入 main，没有发布。",
  "thread": null,
  "baseCommit": "e30ac514b",
  "commits": ["4e02e7a9b", "56755f985", "7ffac4b65", "3cde13362", "9a4415761"],
  "sources": [
    { "path": "apps/terminal/src/lib/ui/trading-input.ts" },
    { "path": "apps/terminal/src/hooks/ui/use-after-press.ts" },
    { "path": "apps/terminal/src/lib/tests/use-after-press.test.tsx" },
    { "path": "apps/terminal/src/components/trade/positions/position-limit-close-modal.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-trade-summary-view.tsx" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.pw.ts" },
    { "path": "apps/terminal/tests/browser/mobile-form-layout.pw.ts" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/slider-interactions.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/148" }
  ],
  "supersedes": []
}
-->
# 弹窗与手机下单表单的余下布局缺陷（2026-12-31）

## 背景与范围

`2026-12-31-mobile-tpsl-layout.md` 留下三类后续：等运营方决定的手机截断（普通订单摘要标签、数量框、Scale 起止价），以及只影响桌面的几处原有问题。运营方随后要求「继续剩下的问题」，这里把它们全部处理。

工作树 `.claude/worktrees/mobile-tpsl-layout`，分支 `fix/dialog-layout-followups`，叠在 `fix/mobile-tpsl-layout` 的 `e30ac514b` 上。下单、校验、签名与资金逻辑不在范围内；校验提示只改出现的时机，不改内容、`aria-invalid` 与确认按钮的可用条件。

## 结论与依据

- **原先列出的问题逐条重量，都是真的。** 数字在 Issue #148 和 `docs/layout-integrity.md`「弹窗与下单表单的余下缺陷」。
- **多发现一处影响操作的缺陷。** 用脚本在各桌面弹窗里「按下别的控件」并逐帧读位置，只有限价平仓会动：打开后焦点自动在空价格框，按下时失焦提示立刻出现，居中的弹窗上移 29.8px，松手时指针已不在 × 上，所以第一次点关不掉；按下滑杆时滑杆自己也从 738.5 跳到 708.8。
- **小仓位的平仓滑杆同样会被推走。** 仓位少于 100 个最小单位时，低百分比舍入成 0，拖动途中出现「below market precision」。
- **阿拉伯文的摘要数值贴着标签。** `ms-auto` 写在 `dir="ltr"` 的元素上，解析成左外边距。桌面全部订单类型与手机分批、TWAP 共用这个组件。
- **不是缺陷的一处。** 截图里阿拉伯文滑杆的刻度点偏右半个点。原因是夹具没有套 `BaseUiDirectionProvider`，滑杆按从左到右画；应用里有这个组件，两者方向一致。没有改。

## 做法与取舍

- **手机字段：数字先占位，标签让位。** 输入从 60px 起算，标签在词间折行，最多让到它最长的一个词；Mid 与单位按钮的 44px 点击区伸进框的右内边距。没有缩小字号（iOS 输入框低于 16px 会自动放大页面），没有缩短译文（会丢信息，且要改 14 份目录），也没有把标签移到框外（手机表单会变高约一行）。
- **摘要：标签折行，数值放不下就换到下一行靠行尾。** 数值有 14ch 的最小宽度，所以金额从五位变到六位时行数不变，下单按钮不跳。金额到 1,000,000 以上仍可能多一行，没有再加宽，否则常见金额也会提前换行。
- **失焦提示等指针松开。** 新增一个小 hook `useAfterPress`：指针按下期间的回调延到松开之后，没有按下时立即执行，所以键盘离开价格框仍然马上提示。没有取消自动聚焦（键盘用户依赖它），也没有给提示预留空位（常态会多一行空白，见 style-ui-guide「State changes inside an open dialog」）。
- **手势期间保持提示。** 三个弹窗各用一个局部状态记下按下时的提示，松手清除。上一批只在手机抽屉保持，是为了不顺带改桌面；这次桌面的 18px 位移也在范围内，所以两端一致。仓位状态提示（已平仓、已变化、数据等待）不保持。

## 验证与限制

环境：macOS，夹具数据，Playwright 注入的指针与键盘。浏览器套件用 Playwright 自带的 Chromium（`CI=1`）：本机 Chrome 会顺带启动 Google 更新程序，占住输出管道，让 Playwright 收尾时卡住不退出。以下是提交前工作树的结果。

| 检查 | 结果 |
| --- | --- |
| 终端全量 Vitest | 15121 通过、1 跳过 |
| 浏览器 `mobile-form-layout`、`mobile-trade-all-orders`、`locale-dialogs` | 36、208、24 通过 |
| 浏览器 `position-close-all`、`account-actions` | 85、112 通过 |
| 浏览器 `order-type-locales`、`trade-cta-real-panel`、滑杆套件 | 5、5、22 通过 |
| 类型检查、改动文件的 biome、`pnpm memory:check`、`git diff --check` | 通过 |

- **修复前会失败。** 把 `components` 与 `lib/ui` 的源码换回 `e30ac514b` 后运行新用例：浏览器 9 条（五种订单的标签与六位数；TP/SL 滑杆 1440×1200；桌面限价平仓；桌面 TP/SL 滚动与对齐；杠杆与兑换按钮）和单测 5 条都失败，随后还原到提交。「下单按钮在订单价值多一位数字时不动」在旧源码上也通过：旧版标签截断、只有一行，这条用来防止折行带来跳动。
- **桌面没有顺带变化。** 用一次性脚本把两版源码逐像素对比 62 种状态：八种订单类型在 1440（英、阿）、1100（英）、1001（俄），以及限价平仓、市价平仓、TP/SL、杠杆、保证金模式、兑换、发送、划转弹窗在 1440×900、1440×1200、1001×700。有差别的只有杠杆的两个按钮、兑换弹窗、阿拉伯文 TP/SL 的限价输入框、阿拉伯文订单摘要的数值；1001×700 的 TP/SL 有 103 个像素、色差不超过 12 的出入（外层滚动消失）。其余出入不超过 55 个像素，同一份源码拍两次也会出现。
- **看过的成图。** 手机分批与市价：英、葡、俄、阿、法，320 与 390px，浅色与深色；桌面兑换、杠杆、TP/SL：英与阿，浅色。
- **第一轮对抗审查（GPT‑6.3，轻度，只读，`56755f985`）：8.5/10，要求修改。** 独立跑了四个单测文件（223 条）和两组定向浏览器用例（7、6 条），都通过。两条意见都在 `useAfterPress`，都成立：
  - 按下后切换窗口、收不到松开事件时，「按下」状态一直留着，之后用键盘离开空价格框也不提示。改为窗口失焦、页面隐藏、或指针移动时已没有按键，都算松开，与 `TradeSlider` 的收尾一致。
  - 第二根手指松开会提前触发提示，而第一根还按着滑杆。用浏览器的触摸协议注入复现：桌面限价平仓的滑杆在手势中上移 29.8px；改为分别记录每个指针，同一探针读数为 0（一次性脚本）。
  - 新增 `use-after-press.test.tsx` 10 条，其中 6 条在 `56755f985` 的 hook 上失败。
  - 修改后重跑：终端全量 Vitest 15131 通过、1 跳过；`mobile-form-layout` 36、`position-close-all` 85 通过；类型检查与 biome 通过。其他浏览器套件没有重跑，这次只改了这个 hook，只有限价平仓使用它。
- **第二轮对抗审查（GPT‑6.3，轻度，只读，`7ffac4b65`）：8.8/10，要求修改。** 确认第一轮两条已修好；一条新意见，成立：把价格框里选中的文字拖出去时，浏览器只发 `pointercancel`，不发 `mouseup`，而 hook 把同一次按下记成了指针和鼠标两份，后一份一直留着，之后键盘离开空价格框不提示。
  - 改为真实鼠标只按指针记一份，单独的鼠标事件只在触摸点按之后才记。新增 2 条单测和 1 条浏览器用例（真实文字拖动），都在 `7ffac4b65` 的 hook 上失败。
  - 因为同一机制连续两轮被找出漏洞，另用一次性脚本在真实的限价平仓弹窗里跑了 20 种输入序列（左、右、中键，Ctrl 与 Shift 点按，双击，左右键交叠三种，窗口外松手，拖文字，拖滑杆，触摸点按、滑杆、滚动、长按、双指、取消，触控笔，以及什么都不做），每种之后用键盘离开空价格框都在 150ms 内提示；旧 hook 只有拖文字一种漏掉。都是 Chromium 协议注入，不是真人操作。
  - 修改后重跑：终端全量 Vitest 15133 通过、1 跳过；`mobile-form-layout` 37、`position-close-all` 85 通过；类型检查与 biome 通过。其他浏览器套件没有重跑。
- **第三轮对抗审查（GPT‑6.3，轻度，只读，`3cde13362`）：9.5/10，ACCEPT。** 没有新意见。独立跑了 `use-after-press`（12）、`position-limit-close-modal`（36）和 `mobile-form-layout` 的 4 条桌面用例，都通过；没有重跑全量单测、手机多语言矩阵、其他浏览器套件和 20 种输入序列。
- **合入 `main` 前的重跑（`23d5e2f38`，已含 `main` 的 `5107a6252`）。** 运营方要求推送、开 PR，并在 CI 通过后合并。
  - `scripts/check.sh` 通过；终端全量 Vitest 15156 通过、1 跳过。
  - 浏览器：`mobile-form-layout` 37、`mobile-trade-all-orders` 208、`position-close-all` 85、`account-actions` 112、`locale-dialogs` 24、`order-type-locales` 5、`trade-cta-real-panel` 5、`market-selector-layout` 74、`connection-dialog-shift` 238，全部通过。
  - 随后 `main` 又合入市场图标（`39a22d1c7`），没有冲突；更新后的结果以 PR 上的 CI 为准。
- **合并前复核（三个只读检查者，各由另一个检查者反驳；只读代码，没有运行测试）。** 生产代码没有发现缺陷。确认的都是文字写宽了，已改：`AGENTS.md` 与 `docs/layout-integrity.md` 把逐仓保证金写成 14 种语言（实际只在英文、393px 比较圆角）；`CHANGELOG.md` 没有写明提款地址只限外部钱包、长币名的数量在 320px 仍要滚动。
- **PR #151 第一轮 CI（`ddd48f620`）有两项失败，都是真的。**
  - `Terminal browser regressions (2/4)`：`mobile-trade-all-orders.pw.ts` 的五条「六位数完整」用例在 Linux 失败。Linux 的 Chromium 把 16px 的数字按整像素画，每个 10px（macOS 9.6px），六位数需要 60px；320px 宽时附带 TP/SL 的价格框只有 57.8px，葡语（分批单另有俄语）的数量框只有 59.5px。本机读数因此漏掉了它。
  - 改源码：下单列在 12.4375rem 及以下时，框的左右内边距从 8px 收到 6px；手机 TP/SL 的价格列加 4.5rem 下限，40% / 60% 的比例不变。
  - 改测试：数字一律按整像素计宽，macOS 与 Linux 得到同样的结论。新测试在旧源码上于 macOS 也失败 5 条，位置与 CI 一致（分批单的俄语除外）；改后五条都通过。macOS 上按 Linux 的数字宽度算，320px 的余量是 TP/SL 价格框 2.0px、葡语数量框 2.4px。看过葡、英、阿、俄四种语言在 320px 的限价（带 TP/SL）与分批单截图（浅色）。
  - `Build terminal (pairing true)`：客户端总体积比基线多 11,761 字节，超过允许的 10,000；同一作业在 PR #150 上读到 9,396，额度本来就快用完。运营方 2026-12-31 批准按实测增量把总量基线调高 2,774（3,830,876 → 3,833,650），没有另外多留。成对构建读数与去向见 `docs/terminal-performance-baseline.md`。
  - 合入 `main` `464f48420`（PR #150）后重跑：`scripts/check.sh` 通过。宽度修复之后、合入之前重跑：`mobile-trade-all-orders` 208、`order-type-locales` 5、相关 7 个单测文件 102 条通过。
- **没有验证。** 真机 iPhone 与 Android、Safari、Firefox、输入法弹出时的布局，以及真人拖动滑杆。

## 后续与替代关系

- `2026-12-31-mobile-tpsl-layout.md`「后续」里的手机截断与桌面各项由本记录处理完；其中 `max-[1000px]:` 在恰好 1000px 宽时不生效一条仍然有效，没有改。
- 客户端总体积在三个开关全开时只剩 871 字节，低于发布预检要求的 1,000；下次发布前要单独请运营方决定。
- `docs/order-entry-surface-parity.md` 的 C-R11 已修复；A-R5、A-R6 仍待决定。
