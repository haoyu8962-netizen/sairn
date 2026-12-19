<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-20-p47-orderbook-webkit",
  "date": "2026-12-20",
  "title": "p47 手机订单簿数字变形排查",
  "kind": "task",
  "status": "recorded",
  "topics": ["orderbook"],
  "summary": "生产样式的横向缩放在 WebKit 26.4 最小样例中出现负值，影响价格、数量及共用规则的中间价。未改产品。",
  "thread": null,
  "baseCommit": "aa7c44c9a2b55308497d0b983e3c02f731af7595",
  "commits": [],
  "sources": [{"path":"apps/terminal/src/styles.css"},{"path":"apps/terminal/src/lib/ui/orderbook-layout.ts"},{"path":"docs/orderbook-layout.md"}],
  "supersedes": []
}
-->
# p47 手机订单簿数字变形排查

## 背景与范围

运营方提供 ANT-USDC 截图，部分卖盘数字和中间价仅在边缘留下反向字形。app.sairn.ai 的 index-Cc2licAq.js、trade-terminal-page-CsWt6_7r.js、styles-CZNXNkQm.css 与 p47 留存产物逐字节一致。194adcc79 引入长数值缩放，p46 首次包含，p47 沿用。46e1c5395 的 Linux 舍入修正保留了该公式。

## 结论与依据

在本地 Playwright 空白页载入 p47 CSS，使用宽 139px、字号 12px 的 orderbook-figures 两列网格。价格 153.68、数量 40.22 对应 --book-pair-em 为 6.18。可用宽度 135px 足够，预期横向比例为 1。WebKit 26.4 的 min(1,tan(atan2(var(--book-fit),9px))) 得到 -15.58001，文字从锚点反向放大后被盘口裁切。宽度改为 138px 则为 1。Chromium 两种宽度均为 1（跨引擎对照使用默认 16px 字号）。同宽 139px 改用 5.56、6.8、7.42 em，WebKit 分别为 0.608845、-0.376194、1。关闭 scale 后单元格恢复 69.5px。

## 验证与限制

复现的是计算异常，未在原设备复现整页，未核定截图客户端版本。后续应移除对该三角函数组合的依赖，回归紧凑盘、中间价、分栏及桌面长数值。未修改或发布产品。

## 后续与替代关系

仅记录排查结果，尚无修复验收。
