<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-brand-tools-review-fixes",
  "date": "2026-12-08",
  "title": "品牌设计工具（Share Studio 与 Motion Library）审查与缺陷修复",
  "kind": "task",
  "status": "verified",
  "topics": ["brand-identity"],
  "summary": "修复 brand/tools 两个离线设计工具的数据真实性、截断校验、草稿保存、HTML 转义、布局裁切、焦点保持、ESM 兼容与动效 API 缺陷，重新导出 brand/loader 并补充 tests/brand-tools.test.mjs；待设计方确认的 3 项视觉议题保持独立留待 v1.4。",
  "thread": null,
  "baseCommit": "c2d9abc2fcb2a248614a89f785690861647a8092",
  "commits": [],
  "sources": [
    { "path": "brand/tools/Sairn-Share-Studio-v1.3.html" },
    { "path": "brand/tools/Sairn-Motion-Library-v1.3.html" },
    { "path": "brand/loader/sairn-motion.js" },
    { "path": "brand/loader/sairn-motion.d.ts" },
    { "path": "brand/loader/README.md" },
    { "path": "brand/loader/PROVENANCE.json" },
    { "path": "brand/loader-supplement/PROVENANCE.json" },
    { "path": "scripts/brand-export-motion.mjs" },
    { "path": "tests/brand-tools.test.mjs" },
    { "path": "package.json" },
    { "path": "brand/README.md" },
    { "path": "docs/brand-assets.md" },
    { "path": "docs/adr/0029-brand-status-motion.md" }
  ],
  "supersedes": []
}
-->
# 品牌设计工具（Share Studio 与 Motion Library）审查与缺陷修复

## 背景与范围

- 2026-12-08（Asia/Shanghai）运营方要求在工作树 `x-social-avatar-background-24a392`（分支 `claude/x-social-avatar-background-24a392`，基线 `c2d9abc2fcb2a248614a89f785690861647a8092`）中先审查 `brand/tools/` 下的两个离线设计工具原件，随后授权直接执行修复并确保符合仓库规范。本记录为同步记录；当前会话不暴露外部 thread ID，元数据保留 `thread: null`。
- 实际影响面：
  - `brand/tools/Sairn-Share-Studio-v1.3.html`（分享卡离线工作台，产品运行时不引用，仅由 `scripts/brand-export-motion.mjs` 校验 `const T` 与动效库一致）；
  - `brand/tools/Sairn-Motion-Library-v1.3.html` 及其经 `pnpm brand:export-motion` 导出的 `brand/loader/{sairn-motion.js,sairn-motion.d.ts,README.md,PROVENANCE.json}` 与 `brand/loader-supplement/PROVENANCE.json`；
  - `scripts/brand-export-motion.mjs`（适配 `motionTokens()` 不再暴露内部可变 `PALETTES` 引用）；
  - 新增自动化契约测试 `tests/brand-tools.test.mjs` 并接入 `package.json` 的 `test` 与 `test:brand`；同步更新 `brand/README.md` 与 `docs/brand-assets.md`。
- 保持 `brand/tokens/sairn.tokens.json`、全部 160 个导出 SVG 文件以及终端生成模块 `apps/terminal/src/lib/brand/*.gen.*` 逐字节不变。

## 结论与依据

1. **`Sairn-Share-Studio-v1.3.html` 修复项**
   - **数据真实性**：`tokenBody` 补齐 `!d.demo && d.series.length < 2` 守卫，关闭示例标记且未导入真实序列时不再绘制 `sampleSeries` 模拟曲线；`validateCardFields` 将「价格须等于趋势序列的最后一个点」校验扩展到 `token`。
   - **截断校验闭环**：`tradeBody` 主数字补充 `C.over('heroMetric', ...)` 与 `data-truncated="true"`，全部明细格 `row1`/`row2`/`row3` 补齐表单 `field` 字段，`chart()` 标的标题、`footer` 与 `inviteBody` 横版补充截断标记；`studio.js` 在 `render()` 不再吞掉未匹配的 `inspectLayout` 截断项，`exportAll()` 在预检阶段执行 `assertExportLayout` 以便跳过单个版面异常模板而不中止整套 PNG 打包。
   - **草稿持久化防丢失**：将 `fieldErrors` 改为按模板分桶存储原始输入而不向 `state.cards` 写入 `NaN`；`persist()` 仅把校验通过的模板写入 `localStorage`，其余模板保留上次已保存的合法版本，且在配额恢复或清除草稿后自动恢复持久化；`restore()` 改为逐模板独立恢复，单个损坏模板不再清空全部 6 个模板草稿。
   - **安全与无障碍**：`field()` 中动态单位 `o.unit` 改用 `esc(o.unit)` 转义，杜绝 `ticker` 含 `<` 或标签时的 HTML 注入；`drawNav()`、`drawControls()`、`drawGallery()` 改为原地更新 DOM 状态而不重建控件，保留键盘焦点。
   - **金融格式与排版**：`signedMoney()` 对四舍五入为 `$0.00` 的零值/极小值统一输出 `$0.00`，`dirColor()` 在 `|v| < 0.005` 时返回中性正文色；杠杆徽章保留最多 4 位小数（如 `3.25×`）以与初始保证金一致；横版 `layoutCard` 校验左侧标题区与页脚的纵向余量，横版 `inviteBody` 约束二维码高度；`header()` 英文标签与 `announcementBody` 版本号改用原生 `anchor: 'end'` / `'middle'` 精确对齐；`.ss-stage` 增加 `min-height: 0; overflow: auto` 并调整 `.ss-canvas-wrap` 高度余量消除 1280×800 与 1440×900 底部裁切；`toPng` 按深浅主题填充 Canvas 底色；配图 `<image>` 同时输出 `href` 与 `xlink:href`；`brandMark`/`brandLockup` 统一为套件紧贴 `viewBox`（`290 183.592 472 631` 与 `90 75 1244 330`）；清理未使用死代码并在文件头注明 Apache-2.0/MIT 许可仅适用于内嵌二维码编码器。

2. **`Sairn-Motion-Library-v1.3.html` 与 `scripts/brand-export-motion.mjs` 修复项**
   - **API 安全与宽高比**：`common()` 校验 `options.size` 必须为正有限数值，`svgOpen()` 对非方形动效（`skeleton`、`progress`）按 `viewBox` 宽高比计算 `height`；`glyphForPhase()` 改用 `Object.hasOwnProperty.call` 拒绝原型键；`decorative: true` 时不再输出 `<title>` 避免装饰 SVG 弹出悬停提示；`motionTokens()` 浅拷贝 `PALETTES` 防止外部篡改内部状态，`window.SairnMotion` 另暴露 `PALETTES` 供 `scripts/brand-export-motion.mjs` 注入补充符号色板。
   - **模块兼容与工具交互**：`ENGINE_UMD` 改用 `globalThis` 回退并在无根对象时安全跳过，解决在 `"type": "module"` 仓库中加载抛出 `TypeError` 的问题；`replay()` 改用 `.srm-reset` 类切换与回流重播，遵守全局暂停与减少动态效果状态，并在减少动态效果时禁用暂停按钮；符号表补齐 `mono` 面板以及 16 网格与静态版单独下载，并在窄屏（320–640 px）下自适应换行无横向溢出；ZIP 内 `README.md` 补充 `static/` 符号路径与模块加载说明；页面「下载参数 JSON」按钮补齐末尾换行以与 ZIP 一致。

3. **刻意未改的设计方待决项（保持与 ADR 0029 一致）**
   - `partial`、`info`、`warning` 三个补充符号仍保留在 `brand/loader-supplement/`，待设计方确认并交付新版动效库后再按 `brand/loader-supplement/README.md` 删除目录。
   - `submitting` 动效与符号在套件内保留 `p.success` 以便与 `scripts/brand-status-motion.mjs` 的 `kitTone: "success"` 及 ADR 0029 契约保持一致（终端侧继续渲染为中性色）。
   - `smallMark` 与状态徽章/下方节点的间距（低于 `LOGO-KIT.md` 25% 标志安全空间）属于视觉构图坐标调整，未在未经设计方确认前改动导出 SVG 几何。

## 验证与限制

- **验证基线与日期**：2026-12-08，工作树 `x-social-avatar-background-24a392`（基线提交 `c2d9abc2fcb2a248614a89f785690861647a8092` 之上）。
- **已运行且全部通过的命令**：
  - `pnpm brand:export-motion` → 写入 163 个 `brand/loader` 文件、24 个 `brand/loader-supplement` 符号与 `brand/tokens/sairn.tokens.json`（160 个 SVG、tokens JSON 与终端生成代码均零差异）。
  - `node scripts/brand-export-motion.mjs --check` → 复现一致。
  - `pnpm brand:sync && pnpm brand:check` → `Brand check passed.`。
  - `pnpm test:brand` → `brand:check`、`og:check`、终端 8 个品牌 Vitest 文件、`@sairn/website test`、`tests/brand-cross-app.test.mjs`、`tests/brand-tools.test.mjs` 全部通过。
  - `node --test scripts/*.test.mjs` → 95/95 全部通过（提交前暂存 `tests/brand-tools.test.mjs` 后会再次复跑 `scripts/ci-workflows.test.mjs` 核对工作流覆盖）。
  - 无头 Chromium 脚本验证（Playwright 1.59.1）：核对全部 48 种 Share Studio 默认卡片组合（6 模板 × 4 画幅 × 2 外观）、`token` 关闭示例标记、`trade` 主数字与明细格截断、`batch-export` 跳过异常模板打包其余 4 张 PNG、局部损坏 `localStorage` 恢复、`ticker` 转义、键盘焦点保持、`1280×800`/`1366×768`/`1440×900` 导出栏无裁切、`375px` Share Studio 与 `320px` Motion Library 零横向溢出，以及 Motion Library 暂停态重播与 ESM 导入；控制台与页面错误均为 0，外部网络请求均为 0。
  - `pnpm memory:check && pnpm memory:test`（写入本记录后执行）。
- **限制与未验证项**：浏览器实测为无头 Chromium 脚本驱动，未在真实 Safari/WebKit、Firefox 或物理移动设备上人工点测下载、字体渲染与高分屏 PNG 导出。

## 后续与替代关系

- 待设计方确认并在未来 v1.4 交付中合入：补充 `partial`/`info`/`warning` 三个状态符号（届时删除 `brand/loader-supplement/`）、统一 `submitting` 进行中色板、`button-loading` 按钮底色对比度规范，以及状态插图中 `smallMark` 与徽章/节点的 25% 安全空间。
- 下一次涉及品牌工具或动效导出改动前，先查本记录、`brand/README.md`、`docs/brand-assets.md` 与 `docs/adr/0029-brand-status-motion.md`。
- 本记录不替代任何既有工作记录（`supersedes: []`）。
