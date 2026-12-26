<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-25-mobile-position-card-compact",
  "date": "2026-12-25",
  "title": "手机持仓卡片改为紧凑两行，账户卡片去掉外框",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "运营方看过对比图后同意：手机持仓卡片去掉可见的列标题，每列固定两行，390px 下从 72–75px 降到 56px；展开内容把三个价格放在一行，从 328px 降到 245px；所有手机账户卡片去掉外框，整张卡用一个浅底；分享按钮的命中区不再盖住展开箭头。",
  "thread": null,
  "baseCommit": "837f73837",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-card.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-account-card.ts" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-disclosure-header.tsx" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" },
    { "path": "docs/mobile-positions-one-row-spec.md" },
    { "path": "docs/layout-integrity.md" },
    { "path": ".claude/rules/style-ui-guide.md" }
  ],
  "supersedes": []
}
-->
# 手机持仓卡片改为紧凑两行，账户卡片去掉外框

## 背景与范围

运营方 2026-12-25 要求 review 持仓卡片的背景色、布局与高度，看过现状与建议的对比图后回复「可以 请执行吧」。范围是手机交易页账户区的八种卡片，以及资产组合页内嵌的同一组卡片；桌面表格、资产组合页的 Transfers 卡片不在内。

## 结论与依据

- 高度主要花在每张卡重复的列标题和换行的回报率上。标题改为 `sr-only`，每列固定两行，三列保留（运营方 2026-12-04 的选择）。放不下时仍整段换行，不截断。
- 单位用 `<br>` 换到下一行而不是块级元素：数量在一个从左到右的隔离段里，块级单位在阿拉伯文下会贴左，`<br>` 让两行都随外层对齐。
- 分享按钮命中区：改前在 375、390、430px 宽盖住箭头 16px 里的 7px（逐像素 `elementFromPoint`，六张卡里五张）。改为 `after:-end-2`，仍是 44×44px，向金额一侧伸展。没有选择加大右侧内边距，因为会占掉窄屏的内容宽度。
- 卡片底色用现有的 `bg-fill-weak`，与筛选 chip 相同，没有新增颜色。原来的 `#f7f9fb` 与白色页面对比 1.06，新底色 1.08；深色主题下底色不变。
- Terminate 按钮上一次改动用的 `bg-error-soft` 叠在新卡片底上时，浅色红字只有 4.47:1，改为 `bg-surface`。
- `rounded-[14px]` 收进一个常量，`design-token-ratchet` 的基线从 198 降到 191。

## 验证与限制

- 浏览器测试（macOS Chrome，Playwright，夹具数据）：`account-tables` 27 条、`position-close-all` 85 条、`mobile-history-cards` 7 条、`portfolio-overview` 4 条通过。后两套跑在最后一次改动之前，那次改动只在 `account-tables.pw.ts` 里加了等待。
- `account-tables` 第一次运行失败 1 条：资产组合页 390px 的葡、法、土语报告命中区碰到箭头。逐帧读数显示静止时两者正好相接（都是 329px），箭头 200ms 旋转途中外框每侧最多宽 3.3px，箭头本身不接收点击。测试改为等箭头停下再量，断言未放宽，重跑通过。
- 终端单测全量：14906 条通过、8 条失败、2 条跳过，另有 `chart-library-loader-handshake.test.ts` 整个文件无法加载。7 条失败与该文件的原因是本工作树没有安装私有图表库；另 1 条 `status-motion-surface-contract` 在与两套浏览器测试并行时超过 5 秒时限，单独重跑 17 条全部通过。类型检查的 113 处错误都在图表相关文件。
- 看过的画面：交易页夹具 390px 深浅色英文、390px 阿拉伯文、375px 俄文、320px 与 595px 英文，以及 390px 下 Orders、TWAP 当前列表、Trade History、Order History。资产组合页、Funding Payments 与两种 TWAP 历史看了 390px 浅色与深色英文、浅色阿拉伯文。市场名、DEX 标签与方向放不下两行时卡片为 72px：俄文 375px 与资产组合页英文 390px 的 SMALL2000。
- 触摸点按（Playwright 协议，资产组合页 390px 上述三种组合）：在第 1、2、6 张卡的箭头靠分享一侧边缘内 1px 点按都展开卡片、没有打开弹窗；点分享图标打开分享弹窗。
- PR 的首次 CI（Linux，提交 `bfc54d6c7`）失败 1 条：340px 阈值处 SMALL2000 卡片在 14 种语言里都折成两行，macOS 上通过。macOS 实测该卡一行可用 242px，三列最小宽度合计 240.6px，只剩 1.4px；原因是单位从 `text-3xs` 改成了 `text-2xs`（60.5px，比数量本身还宽）。单位恢复为 `text-3xs` 后余量 4.3px；浏览器测试未改，单测里随上次改动写成 `text-2xs` 的断言恢复为 `main` 的 `text-3xs`。Linux 上的宽度没有直接测量，以修复后的 CI 结果为准。
- 没有看过：真机、WebKit、Firefox、真实账户页面。

## 后续与替代关系

- 局部替代 `2026-12-05-mobile-positions-one-row.md` 的列标题、行距、分享命中区与展开内容排法，以及 `2026-12-25-mobile-account-borderless-controls.md` 中卡片保留外框和 Terminate 底色的结论。
