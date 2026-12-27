<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-28-mobile-selector-chip-borderless",
  "date": "2026-12-28",
  "title": "手机选币抽屉的子分类选中态去掉描边",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "运营方在真机截图上指出手机行情选择器的子分类选中项（Stocks）仍有描边。2026-12-25 的手机去描边改动只覆盖账户区与订单簿头部，漏了这里。选中项改为无描边的 bg-fill-press 底，尺寸与命中区不变；桌面弹层不改。",
  "thread": null,
  "baseCommit": "4d3abb508",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/chart/token-selector-content.tsx" },
    { "path": "apps/terminal/src/lib/tests/token-selector-fixes.test.tsx" },
    { "path": "apps/terminal/tests/browser/market-selector-layout.e2e.ts" },
    { "path": ".claude/rules/style-ui-guide.md" }
  ],
  "supersedes": []
}
-->
# 手机选币抽屉的子分类选中态去掉描边

## 背景与范围

运营方 2026-12-28 给出手机行情选择器的截图，问子分类标签的选中状态是不是还有描边，要求对照项目规范、查近期类似改动、做必要的修复，并用 GPT-6.3 对抗审查。范围只到手机选币抽屉的子分类行；桌面弹层、上方的下划线分类标签和列表行不在内。

## 结论与依据

- 描边确实存在：选中项的类是 `border-trading-panel-stroke-input bg-trading-panel-hover`，来自 2026-08-15 的 `4b67ba6e99`，手机与桌面共用。
- 规范：`.claude/rules/style-ui-guide.md`（Account tab second row）记录了运营方 2026-12-25 的决定，手机账户控件不画描边，选中外观是 `bg-fill-press` 加深色字。规则原文只写了账户区与订单簿头部，选币抽屉没有被列入，也没有测试覆盖，所以漏掉。把规则延伸到这里是依据本次运营方的指出，规范已补一条。
- 近期同类改动：[2026-12-25 手机账户区按钮去掉描边](2026-12-25-mobile-account-borderless-controls.md)、[2026-12-25 手机持仓卡片](2026-12-25-mobile-position-card-compact.md)、[2026-12-26 仪表盘去掉嵌套边框](2026-12-26-deslop-dashboard-ui.md)。
- 底色没有沿用原来的 `bg-trading-panel-hover`：浅色下它与白色抽屉的对比只有 1.10，去掉描边后选中项会很弱；`bg-fill-press` 是 1.24，选中文字 12.8:1。深色下两个令牌是同一个值（1.43，文字 12.4:1）。以上按令牌值计算，不是像素读数。
- 保留 1px 透明边框，所以选中前后尺寸不变，强制颜色模式下仍有边缘。
- 按源码查找 `aria-pressed`、`aria-current`、`data-active` 的用法，手机交易页没有别的筛选标签用描边表示选中。账户类型、保证金模式弹窗的单选卡片用描边，属于弹窗里带控件的卡片，另有规则，没有改。

## 验证与限制

- 新增单测（手机无描边、桌面保持原样）与浏览器用例（390px，深浅色 × 英文、阿拉伯文，读计算后的边框、底色、外框与每个标签的位置）；把组件换回旧代码时，单测失败 1 条、浏览器用例 4 条全部失败。
- `market-selector-layout` 浏览器套件 72 条全部通过（macOS Chrome）。选币相关单测、全部 `*contract` 测试与 `design-token-ratchet`：1615 条通过、4 条失败、1 条跳过；失败的 4 条都在 `chart-library-loader-handshake-contract`，原因是本工作树没有安装私有图表库。类型检查的错误同样只在图表相关文件。没有跑终端单测全量。
- 截图对比过 390px 浅色与深色英文的改动前后：标签位置与大小不变，只少了描边，底色在浅色下略深。另看过 320px 阿拉伯文浅色与深色的改动后画面。以上都是 `market-selector-layout` 夹具。
- 没有看过：真实应用页面（开发服务器缺 `.env.local` 时停在错误页）、桌面弹层的画面（只有类名单测）、真机、WebKit、Firefox。浏览器输入是 Playwright 协议注入。

## 对抗审查（GPT-6.3，2026-12-28）

- 结论：通过，9/10，没有阻断性问题。审查方自己重算了对比度，并用夹具比较了新旧类名的尺寸、焦点、悬停与按下，结果一致。
- 已改（都在测试里）：底色断言由前缀匹配改为完整颜色（原写法放过 0.19 的透明度）；标签按英文、阿拉伯文各自的可访问名称定位，不再按序号；只等标签自身的动画；移回一处错位的注释。
- 没有改，都是此前就有、换回旧类名同样出现的问题：强制颜色模式下看不出哪个标签被选中；子分类标签没有独立的按下反馈，与 Touch feedback 一节不一致。

## 后续与替代关系

- 上面两条此前就有的问题待运营方决定是否另做。

- 桌面选币弹层的选中项仍有描边，要不要一起去掉由运营方决定。
