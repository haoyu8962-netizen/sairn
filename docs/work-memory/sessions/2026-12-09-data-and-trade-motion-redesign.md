<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-09-data-and-trade-motion-redesign",
  "date": "2026-12-09",
  "title": "数据（04–06）与交易进行中（07–09）动效解耦标志并统一状态语言",
  "kind": "task",
  "status": "verified",
  "topics": ["brand-identity"],
  "summary": "将动效库 04–06（数据）与 07–09（交易进行中）全部与品牌标志解耦（标志仅保留给 01–03），07–09 改为与 10–13 同心同外径的居中空心环并将 submitting 动效与符号在套件内统一为中性色，04–06 重构为居中无圆框几何数据图形，重新导出并同步终端产物、契约测试与文档。",
  "thread": null,
  "baseCommit": "a379dcbc299c1e7911a3b457743effadc33a792c",
  "commits": [],
  "sources": [
    { "path": "brand/tools/Sairn-Motion-Library-v1.3.html" },
    { "path": "brand/loader/sairn-motion.js" },
    { "path": "brand/loader/sairn-motion.tokens.json" },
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
# 数据（04–06）与交易进行中（07–09）动效解耦标志并统一状态语言

## 背景与范围

- 2026-12-09（Asia/Shanghai）运营方要求继续排查 `Sairn-Motion-Library-v1.3.html` 中未调整的 `04–06 / 数据` 与 `07–09 / 交易` 分组，确认两类同样违反 `brand/LOGO-KIT.md` 25% 安全空间且与 `10–13` 存在视觉跳变后，批准按推荐的方案 1 执行重构并统一 `submitting` 中性色。本记录为同步记录；当前会话不暴露外部 thread ID，元数据保留 `thread: null`。
- 实际影响面：
  - `brand/tools/Sairn-Motion-Library-v1.3.html`（同步更新 `/lib/catalog.js`、内嵌 `ENGINE_UMD`、首屏副标题、尺寸规则与 ZIP `README`）；
  - 经 `pnpm brand:export-motion` 重导的 36 个 SVG（`04–09` × 3 外观 × 动态/静态）、8 个 `submitting` 状态符号 SVG（深浅底 × 24/16 网格 × 动态/静态）、`sairn-motion.js`、`sairn-motion.tokens.json`、`README.md` 与两份 `PROVENANCE.json`；
  - `scripts/brand-status-motion.mjs`（移除 `submitting` 的 `kitTone: "success"` 覆写）及经 `pnpm brand:sync` 重生成的 `apps/terminal/src/lib/brand/brand-motion.gen.ts` 与 `status-motion.gen.css`（`status-glyph.gen.ts` 保持零改动）；
  - 测试与文档同步：`status-motion-contract.test.ts`、`status-glyph.test.tsx`、`tests/brand-tools.test.mjs`、`docs/brand-assets.md`、`docs/adr/0029-brand-status-motion.md`（追加 2026-12-09 续记）、`CHANGELOG.md`。

## 结论与依据

1. **全库 16 种动效分为 4 个清晰视觉家族**
   - `01–03`（品牌 / 加载）：仅此组保留 Sairn Signal Gate 标志（`01`/`02` 四边留白 `29.1%–46.0%`、最小尺寸标志高 `39.4 / 29.6 px ≥ 24 px`；`03` 使用 16 网格简化轮廓）。
   - `04–06`（数据，居中无圆框几何图形，`minSize: 48`）：
     - `04 / ai-analyzing`：2×2 信号分析矩阵（四枚 `192 × 192, rx = 48` 圆角方，3 `signal` + 1 `choice`，顺时针四相依次点亮，周期 `2000 ms`）；
     - `05 / data-syncing`：双通道反向同步箭头（上 `signal` 右指、下 `choice` 左指，`stroke-width = 66`，错半周期 `±10..±14 px` 水平推进，严格 ≤ `maxPanelTranslation: 24`）；
     - `06 / reconnecting`：断开双端圆角连接弧（`signal`, `stroke-width = 64`）与居中起伏桥接块（`choice`, `136 × 136, rx = 40`，`translateY(0 → -20px)`，周期 `2800 ms`）。
   - `07–09`（交易进行中，居中空心状态环，`minSize: 48`）：
     - 与 `10–13` 结果徽章完全同心 `(512, 512)`、同外径 `r = 336`（空心环 `r = 307, stroke-width = 58`），贯通「空心为进行中，实心为终态」语法，消除弹层中进行中切到结果的跳变并使 `64 px` 下状态环直径提升约 71%；
     - `07 / wallet-awaiting`：琥珀环 + 双暂停条（`72 × 244, rx = 30`，间距 `60`）；
     - `08 / submitting`：中性色环（`#A5BFBC` 深底 / `#536C70` 浅底）+ 居中右箭头（`stroke-width = 68`，`srm13-send` 平移 `±20 px`）；`G.submitting` 符号同步改为 `ring: 'neutral'`；对比度实测在 `loopFloor` 最暗帧下深底 `3.23:1`、浅底 `3.29:1`（`#EEF3ED` 下 `3.25:1`）、单色 `7.28:1`，均满足 ≥ `3:1`；
     - `09 / awaiting-result`：琥珀环 + 三枚圆点（`r = 48`，中心 `376 / 512 / 648`）。
   - `10–13`（结果终态）与 `14–16`（工具）：保持不变，`10–13` 合并共用统一 `token()` 生成函数，渲染 SVG 逐字节不变。

## 验证与限制

- **验证基线与日期**：2026-12-09，工作树 `x-social-avatar-background-24a392`（基线 `a379dcbc299c1e7911a3b457743effadc33a792c` 之上）。
- **已运行且全部通过的命令**：
  - WCAG 对比度脚本核算：`status.neutral` 在深底 `0.55`（`3.23:1`）、浅底 `0.78`（`3.29:1` / `3.25:1`）及单色 `0.78`（`7.28:1`）均 ≥ `3:1`。
  - `pnpm brand:export-motion && node scripts/brand-export-motion.mjs --check` → 163 个 `brand/loader` 文件与 24 个补充符号复现一致。
  - `pnpm brand:sync && pnpm brand:check` → 通过。
  - `pnpm exec biome check` → 0 错误。
  - `pnpm test:brand` → `brand:check`、`og:check`、终端 8 个品牌 Vitest 文件、`@sairn/website`（106/106）、`tests/brand-cross-app.test.mjs` 与 `tests/brand-tools.test.mjs`（15/15）全部通过。
  - `pnpm --filter @sairn/terminal typecheck` → 通过。
  - `node --test scripts/*.test.mjs` → 95/95 通过。
  - `pnpm --dir apps/terminal test:browser:brand-surfaces` → Chromium 深/浅主题 2/2 通过，并目视核对生成截图中的终端暗/亮画布 7 枚状态插图与全部符号。
  - 无头 Chromium 实测 `brand/tools/Sairn-Motion-Library-v1.3.html`：确认仅 `brand-intro` 与 `page-loading` 含 `.srm-mark`、`submitting` 符号为 `#A5BFBC`、`prefers-reduced-motion: reduce` 下运行中动画数为 `0`、控制台与页面错误为 `0`，并目视核对全部 16 张动效卡片的深色/浅色/单色外观。
  - `pnpm memory:index && pnpm memory:check && pnpm memory:test`（本记录写入后执行）。
- **限制与未验证项**：浏览器核对基于无头 Chromium，未在真实 Safari/WebKit、Firefox、物理移动设备及真实交易/充值/跨链/API 钱包弹层流程中人工点测。

## 后续与替代关系

- 本记录延续并补充 [2026-12-09-result-motion-redesign](2026-12-09-result-motion-redesign.md) 中遗留的 `07–09`（及 `04–06`）解耦与 `submitting` 中性色对齐，不替代既有历史记录（`supersedes: []`）。
