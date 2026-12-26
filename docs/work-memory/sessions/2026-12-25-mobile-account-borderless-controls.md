<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-25-mobile-account-borderless-controls",
  "date": "2026-12-25",
  "title": "手机账户区按钮去掉描边",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "运营方认为手机账户区线条太多：筛选按钮、Close all、TWAP 的 Terminate 与余额页按钮不再画描边，只有卡片和分隔线是线。筛选按钮改为浅底，Close all 改为与 Orders 的 Cancel all 相同的危险色文字。尺寸、命中区域与行为不变，并新增契约测试防止描边回来。",
  "thread": null,
  "baseCommit": "5d5ca840c",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/mobile/mobile-filter-chip.ts" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-actions.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-sort.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-twap-tab.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-balances-tab.tsx" },
    { "path": "apps/terminal/src/lib/tests/account-tab-subrow-contract.test.ts" },
    { "path": "docs/mobile-positions-one-row-spec.md" },
    { "path": ".claude/rules/style-ui-guide.md" }
  ],
  "supersedes": []
}
-->
# 手机账户区按钮去掉描边

## 背景与范围

运营方 2026-12-25 在手机布局的 Positions 工具栏上指出「不要描边吧 因为很多线条看着不舒服」，随后补充 Orders 与 Trade History 的工具栏也一样，并要求检查整体样式。范围是手机交易页账户区的按钮；卡片外框、行分隔线、桌面布局不在本次范围内。

## 结论与依据

- 盘点结果：卡片内操作（Limit Close、Market Close、Reverse、Modify、Cancel）、Cancel all、Expand all / Collapse all 原来就没有边框。画框的只有共享筛选 chip、Close all、TWAP 的 Terminate、余额页的 Transfer 与空余额按钮。因此规则定为「按钮不画框，只有卡片和分隔线是线」。
- 筛选 chip 改为 `bg-fill-weak` 底，指针悬停、按下、菜单打开时为 `bg-fill-press` 加深色字；排序入口在非默认排序时用同一外观。没有改成纯文字，因为浅底仍能看出是可点的筛选入口，也保持文字与上方页签文字对齐。
- 保留 1px 透明边框：尺寸不变，键盘焦点仍画 `border-market-close-focus`，强制颜色模式下仍有边缘。
- Close all 改为无底无框的危险色文字，与 Orders 的 Cancel all 同一形式；与展开/收起按钮的 12px 间距不变。这替代了 `docs/mobile-positions-one-row-spec.md` §3.3 原来的描边要求，规格内已加修订说明。
- 手机订单簿头部的两个下拉使用同一个 chip 类，所以一起变为浅底。
- `account-tab-subrow-contract.test.ts` 新增一条：读取所列文件里每个按钮的首个类名串，出现可见的静止边框即失败。它看不到通过变量或 `cn()` 后续参数加入的类。

## 验证与限制

- 终端单测全量：14905 条通过、7 条失败、2 条跳过。失败的 7 条都在图表相关文件（`build-meta`、`chart-build-assets`、`chart-library-loader-handshake*`），原因是本工作树没有安装私有图表库；typecheck 的错误同样只出现在图表相关文件，改动的文件没有错误。
- 一次并行运行中 `mobile-agent-sync-modal` 有 34 条失败，单独运行与随后的全量运行都通过，判断为负载下的偶发失败，没有查明根因。
- 浏览器套件（macOS Chrome，协议输入）：`account-tables` 27、`mobile-history-cards` 7、`position-close-all` 85、`mobile-orderbook-cls` 与 `orderbook-layout` 46，全部通过。
- 变异：给 Close all 或 Terminate 加回描边，新契约测试各失败 1 条。
- 一次性脚本在夹具上读取计算样式：390px 英文深浅两色，320px 阿拉伯文、俄文、越南文。静止、悬停、打开时边框透明，只有键盘焦点画边框；chip 高 27px，Close all 与展开按钮相距 12px，页面没有横向溢出。
- 没有验证：余额页 Transfer 与空余额按钮的实际画面（夹具里余额页是空的，只检查了类名）、真机、WebKit 与 Firefox、连接钱包的真实页面。

## 后续与替代关系

- 局部替代 `2026-12-05-mobile-positions-one-row.md` 中 Close all 描边与排序选中边框的决定，以及 `2026-09-18-mobile-toolbar-chip-unification.md` 中 chip 的边框与底色；其余结论仍有效。
