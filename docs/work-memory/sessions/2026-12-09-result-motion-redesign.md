<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-09-result-motion-redesign",
  "date": "2026-12-09",
  "title": "结果状态插图（10–13）解耦品牌标志并重构居中徽章几何",
  "kind": "task",
  "status": "verified",
  "topics": ["brand-identity"],
  "summary": "将动效库 10–13 结果插图（success/error/cancelled/unknown）从顶部缩小标志解耦为 1024 画布居中的纯状态徽章，消除 48 px 违反 LOGO-KIT.md 最小标志高度与 25% 安全空间规则及深色终端薄荷/成功色撞色问题，重新导出并同步终端产物与契约测试。",
  "thread": null,
  "baseCommit": "3a0c536d871ebf5e7ef764a62e0e6dad3a18e599",
  "commits": [],
  "sources": [
    { "path": "brand/tools/Sairn-Motion-Library-v1.3.html" },
    { "path": "brand/loader/sairn-motion.js" },
    { "path": "brand/loader/README.md" },
    { "path": "brand/loader/PROVENANCE.json" },
    { "path": "brand/loader-supplement/PROVENANCE.json" },
    { "path": "scripts/brand-status-motion.mjs" },
    { "path": "apps/terminal/src/lib/brand/brand-motion.gen.ts" },
    { "path": "apps/terminal/src/lib/brand/status-motion.gen.css" },
    { "path": "apps/terminal/src/lib/tests/status-motion-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/status-glyph.test.tsx" },
    { "path": "tests/brand-tools.test.mjs" },
    { "path": "docs/brand-assets.md" },
    { "path": "docs/adr/0029-brand-status-motion.md" },
    { "path": "CHANGELOG.md" }
  ],
  "supersedes": []
}
-->
# 结果状态插图（10–13）解耦品牌标志并重构居中徽章几何

## 背景与范围

- 2026-12-09（Asia/Shanghai）运营方在工作树 `x-social-avatar-background-24a392`（分支 `claude/x-social-avatar-background-24a392`，基线 `3a0c536d871ebf5e7ef764a62e0e6dad3a18e599`）审查 `Sairn-Motion-Library-v1.3.html` 的 `10–13 / 结果` 卡片，确认旧构图存在两项 `brand/LOGO-KIT.md` 规范冲突与三项视觉缺陷后，授权直接按推荐方案执行修改。本记录为同步记录；当前会话不暴露外部 thread ID，元数据保留 `thread: null`。
- 实际影响面：
  - `brand/tools/Sairn-Motion-Library-v1.3.html`（同步更新 `/lib/catalog.js`、内嵌 `ENGINE_UMD`、接入尺寸说明与 ZIP `README`）；
  - 经 `pnpm brand:export-motion` 重导的 `brand/loader/svg/{on-dark,on-light,mono}/{,static/}{success,error,cancelled,unknown}.svg`（共 24 个 SVG）、`brand/loader/sairn-motion.js`、`brand/loader/README.md`、`brand/loader/PROVENANCE.json` 与 `brand/loader-supplement/PROVENANCE.json`；
  - 经 `pnpm brand:sync` 重生成的 `apps/terminal/src/lib/brand/brand-motion.gen.ts` 与 `apps/terminal/src/lib/brand/status-motion.gen.css`；
  - 注释与测试更新：`scripts/brand-status-motion.mjs`、`apps/terminal/src/lib/tests/status-motion-contract.test.ts`、`apps/terminal/src/lib/tests/status-glyph.test.tsx`、`tests/brand-tools.test.mjs`；
  - 文档同步：`docs/brand-assets.md`、`docs/adr/0029-brand-status-motion.md`（追加 2026-12-09 补记）、`CHANGELOG.md`。
- 刻意保持 `07–09` 交易进行中插图（`wallet-awaiting`、`submitting`、`awaiting-result`，`minSize: 64 px`）的「品牌标志 + 进行中环」构图不变，与纯徽章终态形成清晰的视觉切换；不改动 `brand/tokens/sairn.tokens.json` 与其他动效/符号。

## 结论与依据

1. **旧版 `10–13` 结果插图的实测问题**
   - 在 `minSize: 48 px`（终端 API 钱包与金库弹层结果态实测使用 `size={48}`）下，旧 `smallMark` 实际高度仅 `20.7 px`，违反 `brand/LOGO-KIT.md` 完整标志 `≥ 24 px` 规则。
   - 标志顶边距仅 `15.2%`（`66.9 / 441.6`）、标志底边到徽章顶边间距仅 `10.8%`（`47.5 / 441.6`，`48 px` 下约 `2.23 px`），违反 `brand/LOGO-KIT.md` 四周 25% 标志安全空间规则，且右侧 Choice 面板斜底与圆形徽章形成不对称夹角。
   - `10 / success` 勾号几何中心偏右下（`+5, +6`），`13 / unknown` 问号视觉高度 `273`（占圆直径 70%）显著挤迫圆边。
   - 深色终端中 `--logo-signal`（`#86e5d3`）与 `--text-success`（`#77c7af`）仅隔约 3 px 产生近色相撞色。

2. **重构几何与动效契约**
   - `RESULT_BADGE` 居中于 `1024 × 1024` 画布中心 `(512, 512)`：深浅底实心圆 `r = 336`（直径 `672`，占画布 `65.6%`，四边留白 `176`），`mono` 单色环 `r = 307`、`stroke-width = 58`（外径同为 `336`）。
   - 四枚内部符号与 24 网格状态符号保持同源比例并统一光学居中：
     - `10 / success`：`M363 512 L463 612 L661 414`（`stroke-width = 78`，严格 90° 转角，几何与笔画质心横坐标均为 `512`，总长实测 `421.44` → `CHECK.len = 424`）；
     - `11 / error`：`M404 404 L620 620 M620 404 L404 620`（`stroke-width = 78`，中心 `(512, 512)`）；
     - `12 / cancelled`：`x="396" y="396" width="232" height="232" rx="46"`（中心 `(512, 512)`）；
     - `13 / unknown`：`M434 434 C434 388 470 359 514 359 C558 359 590 388 590 432 C590 470 564 488 542 504 C524 516 512 532 512 552`（`stroke-width = 70`）加圆点 `cx="512" cy="660" r="40"`（总视觉高 `376`，垂直中心 `512`，竖笔与圆点净间距 `33`）。
   - 保留既有一次性入场动效类名、时长与缓动（`srm13-pop` + `srm13-draw`/`srm13-fade`），减少动态效果时稳定停在终态（`stroke-dashoffset: 0`）。

## 验证与限制

- **验证基线与日期**：2026-12-09，工作树 `x-social-avatar-background-24a392`（基线 `3a0c536d871ebf5e7ef764a62e0e6dad3a18e599` 之上）。
- **已运行且全部通过的命令**：
  - `pnpm brand:export-motion && node scripts/brand-export-motion.mjs --check` → 163 个 `brand/loader` 文件与 24 个补充符号完整复现一致。
  - `pnpm brand:sync && pnpm brand:check` → 同步终端生成模块并通过全部品牌校验。
  - `pnpm test:brand` → `brand:check`、`og:check`、终端 8 个品牌 Vitest 文件（含新增的结果/进行中解耦与居中徽章断言）、`@sairn/website test`（106/106）、`tests/brand-cross-app.test.mjs` 与 `tests/brand-tools.test.mjs`（15/15）全部通过。
  - `pnpm --filter @sairn/terminal typecheck` → 通过。
  - `pnpm exec biome check apps/terminal/src/lib/tests/status-motion-contract.test.ts apps/terminal/src/lib/tests/status-glyph.test.tsx` → 0 错误。
  - `node --test scripts/*.test.mjs` → 95/95 通过。
  - `pnpm --dir apps/terminal test:browser:brand-surfaces` → Chromium 深色与浅色主题 2/2 通过，并目视核对生成截图中的终端暗/亮画布渲染结果。
  - 无头 Chromium 脚本验证 `brand/tools/Sairn-Motion-Library-v1.3.html`：`10–13` 均无 `.srm-mark`、圆心 bbox `(176, 176, 672, 672)`、`success` 终态 `stroke-dashoffset = 0`（路径总长 `421.44`）、`prefers-reduced-motion: reduce` 下运行中动画数为 `0` 且勾号完整可见、控制台与页面错误均为 `0`，并目视核对深色/浅色/单色卡片及 `03 / IN CONTEXT` 演示（含 `48 / 64 / 96 px` 尺寸对照）。
  - `pnpm memory:index && pnpm memory:check && pnpm memory:test`（本记录写入后执行）。
- **限制与未验证项**：浏览器验证为无头 Chromium 驱动，未在真实 Safari/WebKit、Firefox 或物理移动设备上人工验收，也未在真实交易/充值/API 钱包流程中端到端实测。

## 后续与替代关系

- 若后续希望同步收紧 `07–09` 交易进行中插图（`wallet-awaiting`、`submitting`、`awaiting-result`）中 `smallMark` 与下方环的 25% 安全空间，可单开一次针对进行中组的构图任务处理。
- 本记录不替代任何既有工作记录（`supersedes: []`）。
