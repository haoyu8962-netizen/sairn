<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-20-p47-orderbook-webkit",
  "date": "2026-12-20",
  "title": "p47 手机订单簿数字变形排查",
  "kind": "task",
  "status": "recorded",
  "topics": ["orderbook"],
  "summary": "生产样式的横向缩放在 WebKit 26.4 最小样例中出现负值，影响价格、数量及共用规则的中间价。已改为长度直接相除并增加 WebKit 回归，未做真机验收。",
  "thread": null,
  "baseCommit": "aa7c44c9a2b55308497d0b983e3c02f731af7595",
  "commits": ["733b63ae497e2640bf1d6f5ea21dba89b23d62ad"],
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

## 后续修复与本地验证

运营方随后要求修复、Gemini 评审达成共识再推送，另批准开 PR、CI 通过且无未解决意见后手动合并和生产部署。本节代替上文的未修复状态，尚不代表发布。

在 aa7c44c9a 上将缩放改为 CSS 长度直接相除，限制在 0 到 1。旧内核仅缩小字号，过窄可能低于 9px。保持交易数据、点击和布局逻辑不变。新增 WebKit 样例直接加载 Vite 处理的终端 CSS，阻断页面网络，检查价格、数量和中间价。旧样式在 139px 下的两列比例均为 -15.58001，中间价为 -1.417301。修复后 Vite 单独压缩样式的探针在 WebKit 和 Chromium 均得到 139px、138px 为 1，48px 为 0.791082，恢复到 139px 后为 1。

- 本地 Vitest orderbook 430 项通过。Playwright 的 orderbook-layout、mobile-orderbook-cls 与 orderbook-scale 合计 47 项通过。未做 iPhone 真机验收。
- 初版独立 CI 步骤违反分片检查，改为并入原分片，scripts/ci-workflows.test.mjs 34 项通过。浏览器测试目录不在 Biome 默认范围，测试文件通过标准输入格式化。
- memory:test 12 项通过。memory:check 在本次基线上仍因历史记录引用已删除的 apps/website/scripts/content-rules/protocol-use.mjs 报 ENOENT。

Gemini 评审同意核心修复，指出 WebKit 测试中站点根路径触发第三方样式契约，明确该项改正并验证通过后同意推送。测试改用相对路径，增加零宽和字号检查。修正后 third-party-css-layer-contract.test.ts 8 项和 orderbook-scale.pw.ts 1 项均通过。产品样式未再改动。
