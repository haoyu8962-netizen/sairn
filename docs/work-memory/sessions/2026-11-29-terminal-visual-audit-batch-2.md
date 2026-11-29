<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-terminal-visual-audit-batch-2",
  "date": "2026-11-29",
  "title": "交易终端视觉审计第二批：图表强调色、仪表盘画布与统一字体",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity", "i18n-runtime", "docs-governance"],
  "summary": "运营方在选型对比页回复「第二批：1-A、2-A、3-A」。TradingView 界面强调色改为中性色（文字用 --action；深色主题里会画白字的实心填充用 #797f83），--chart-accent 不变；深色仪表盘画布 #04251f 改为网格底色 #1b2429；终端只保留 IBM Plex Sans，font-market-close 改为 font-sans 的别名，删掉 Inter 的字体面、预加载和依赖。单元测试 824 个文件全部通过（其中 3 个是单独重跑后通过的），typecheck 与 lint 通过；本机 macOS 跑完 CI 的全部浏览器回归和账户表格，结果变化只有两处原登记截断消失，已删掉这两项登记。Linux CI、真机、Safari/Firefox 都没有验证；没有推送。",
  "thread": null,
  "baseCommit": "3dc21782",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0060-terminal-visual-batch-2.md" },
    { "path": "docs/adr/0028-brand-accent-colors.md" },
    { "path": "docs/adr/0059-language-aware-startup-fonts.md" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": ".claude/rules/design-tokens.md" },
    { "path": "docs/orderbook-layout.md" }
  ],
  "supersedes": []
}
-->
# 交易终端视觉审计第二批：图表强调色、仪表盘画布与统一字体

## 背景与范围

同步记录，2026-11-29，没有任务标识。接在[第一批](2026-11-29-terminal-visual-audit-batch-1.md)之后，同一工作树、同一分支，基于第一批的提交 `3dc21782`。

运营方先要一个能直接看颜色的对比页：已发布的私有 Artifact，三道题，每题左边现状、右边方案，下面是色表和对比度。看完后回复「第二批：1-A、2-A、3-A」。字体选了风险最高的 A（第一批时运营方明确禁止改字体；这次是运营方自己的选择）。决定、取舍和备选方案见 [ADR 0060](../../adr/0060-terminal-visual-batch-2.md)。

## 结论与依据

- **图表强调色**：两份 TradingView 样式表里，文字、图标和边框角色的颜色改为 `#edeef2` / `#15171e`，半透明选中底的底色也随之换成这两个值，各 16 处。查了图表库的 CSS（`public/charting_library/bundles/*.css`）：`--themed-color-brand` 同时用作背景（主按钮、列表选中行、滑块）和文字色（链接）；主按钮文字用 `--themed-color-button-text-color`（默认 `#fff`），红绿按钮也共用它；列表选中行用继承来的文字色。所以深色主题里会画白字的 9 个实心填充角色改用 `#797f83`（深色画布与 `--action` 的混合色）。白字压在它上面和它作为文字压在 `#1d1e26` 上都约 4.1:1；改前白字压在 `#b2bcf1` 上只有 1.85:1。`--chart-accent` 没有改，因为 Portfolio / Vault 业绩图和 TradingView 自定义调色板也在用它。
- **仪表盘画布**：只改 `.dark` 的 `--bg-dashboard-canvas`，同步更新了 `portfolio-surface-contract`。
- **字体**：
  - `--font-sans` 改为 Plex；`:root:lang(zh)` 和 `:root:lang(zh-TW)` 覆盖 `--font-sans`，保留原来 `font-market-close` 的中文回退字体；`--font-market-close: var(--font-sans)`。
  - 删掉 7 个 Inter 字体面、`__root.tsx` 里的 Inter 预加载，`STARTUP_FONT_SPECS` 只剩 Plex。
  - 用 `pnpm remove` 删依赖时，pnpm 顺带重新解析了 yaml、rolldown 等无关包，所以撤掉了它的锁文件改动，改为手动只删 `@fontsource-variable/inter` 的三段；随后 `pnpm install --frozen-lockfile` 通过。
  - 契约测试 `startup-font-display-contract` 改成只认一种字体，并新增检查：`--font-sans` 以 Plex 开头、`font-market-close` 是它的别名、只预加载一个字体文件、样式表里不再出现 Inter。
- **浏览器回归读出的变化**：只有两处，都是原来登记的截断消失了：
  - 越南语订单簿数量列 `(USDC)`，在 261.5、262、263 px 不再截断；
  - 英文持仓表「Position Value」，在 1440 / 1100 px 不再溢出单元格。
  - 两项登记已删除：`orderbook-layout.pw.ts` 的 `CUT_UNIT_EXCEPTIONS`、`account-tables.pw.ts` 的 `EN_PENDING`。`docs/orderbook-layout.md` 加了更正说明。越南语那项是运营方 2026-11-28 决定登记的例外，现在不再需要。

## 验证与限制

都是本工作树、本机 macOS 上的结果，时间是提交前：

- 单元测试：`pnpm --filter @sairn/terminal test` 共 824 个文件，820 个通过，1 个跳过，3 个失败。其中 `chart-build-assets` 和 `i18n-reactivity-contract` 是 5 秒超时（当时浏览器测试在同时跑），`vite-development-cache` 是沙箱不让监听端口（`listen EPERM`）。这 3 个文件在沙箱外单独重跑，277 项全部通过。字体、画布和图表相关的契约测试也单独跑过，全部通过。
- `pnpm --filter @sairn/terminal typecheck` 退出码 0；`pnpm lint` 检查了 1887 个文件，没有问题；`pnpm brand:check` 通过；`brand-cross-app` 7 项通过。
- 浏览器回归在沙箱外跑，因为沙箱会拦截 Chromium。各套件都是 CI 里的那一套：
  - 布局：101 项通过、1 项失败，就是上面越南语那项过期登记；删掉登记后 `orderbook-layout.pw.ts` 单独重跑 20 项通过。
  - 下单 47、资金 36、手机全部平仓 81、通知 19、品牌界面 2、已连接头部 13，全部通过。
  - `test:browser:account-tables`：第一次桌面两项卡在持仓「Loading」。为了对照，用带唯一标签的 stash 把改动临时移开，在改前代码上跑：那次越过了这一步，但后面因为 Inter 依赖已经删掉而失败，所以这个对照不完整。之后在当前代码上重跑，已越过这一步，读出的只有「Position Value」那项差异；删掉登记后 6 项全部通过。第一次卡住的原因没有查实，推测是依赖改动后 Vite 重新优化依赖造成的一次性现象。
- 应用内浏览器（开发服务器，复制了主检出的 `.env.local`，没有读内容）：
  - 第一次打开时 Service Worker 还给出了第一批访问时缓存的旧壳，所以仍预加载 Inter；页面刷新后只预加载 Plex。
  - 交易页 174 个可见文本元素全部是 IBM Plex Sans；图表选中的「1h」是 `rgb(237, 238, 242)`，`--themed-color-brand` 是 `#797f83`。
  - Portfolio 画布是 `rgb(27, 36, 41)`，卡片是 `rgb(15, 26, 31)`；把 `lang` 临时改成 zh、zh-TW、ja，回退字体栈分别符合预期。
- 没有做的：Linux CI 的浏览器读数（下一次 CI 才有）、真机、Safari / Firefox、TradingView 设置对话框里勾选框、开关和主按钮的人工走查，以及手机端图表。

## 后续与替代关系

- 推送和开 PR 等运营方批准。CI 的 Linux Chromium 要确认越南语列头和持仓表的读数与本机一致；如果 Linux 上仍然截断，需要恢复越南语例外，并加上 `platforms: ["linux"]`。
- TradingView 自定义调色板（`--chart-accent`）还是蓝紫色，要不要改成中性色或品牌色，需要和业绩图线色一起决定。
- `font-market-close` 现在只是别名，可以安排一次批量改名为 `font-sans`；这会碰到很多文件，要按设计 Token 文档的建议逐文件做。
- 第一批遗留的二维码扫描框遮罩令牌仍待设计决定。
