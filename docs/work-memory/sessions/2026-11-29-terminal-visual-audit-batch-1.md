<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-terminal-visual-audit-batch-1",
  "date": "2026-11-29",
  "title": "交易终端视觉审计第一批：止血修复",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity", "docs-governance"],
  "summary": "只读视觉审计之后做的第一批低风险修复，基于 main 9d99f568，与第二批一起经 PR #46 并入 main（合并提交 278261c9）。删掉头部 2% 透明度的写死阴影；限制区横幅改用新的配对令牌 text-on-restricted 和 min-h-12.5；两份样式表删掉没用的 grey-solid 原始色；ADR 0028 里五个查不到的提交哈希在文末按 legacy-commits.txt 换算（正文保留原哈希，见更正）。二维码扫描框的遮罩阴影没改。契约测试、typecheck、biome lint、brand:check 都通过；无头 Chromium 被沙箱拦了，改用应用内浏览器在 1440px 深色和浅色交易页核对了计算样式和对比度。",
  "thread": null,
  "baseCommit": "9d99f568",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0028-brand-accent-colors.md" },
    { "path": ".claude/rules/design-tokens.md" },
    { "path": "apps/terminal/src/styles.css" },
    { "path": "packages/ui/src/globals.css" }
  ],
  "supersedes": []
}
-->
# 交易终端视觉审计第一批：止血修复

## 背景与范围

同步记录，2026-11-29，没有任务标识。前一步是对交易终端视觉和设计系统的只读审计，审计报告只在对话里给了运营方，仓库里没有留存。这一批只做低风险止血。运营方明确排除了三件事：`market-close-*` 更名、字体调整、`feat/site-*` 分支。工作树基于当时最新的 `origin/main` `9d99f568`。

## 结论与依据

运营方要求两处阴影「改用 `--elevation-*`」、横幅「改用 `text-fg-inverse`」。核对后有三处没有照字面执行：

- **头部阴影**（`top-nav-view.tsx`）：原来是 `shadow-[0_1px_0_rgba(20,30,45,0.02)]`，紧贴在已有的 `border-b` 下面，透明度 2%，看不见。`--elevation-raised` 在深色主题是 32%/40% 黑色的投影，换上会让头部多出一圈明显的阴影，这不算止血。所以直接删掉了，没有换成令牌。
- **横幅文字**（`geo-restriction-banner.tsx`）：`text-fg-inverse` 在深色主题会解析成深色墨水（`--text-inverse-strong` `#000626e5`），压在酒红 `#aa112f` 上大约只有 2.4:1，会造成不可读。所以在 `--color-restricted` 旁边加了配对令牌 `--color-on-restricted: #ffffff`（7.4:1），横幅改用 `text-on-restricted`；`min-h-[50px]` 改成间距刻度上的 `min-h-12.5`（同样 50px）。已在 `.claude/rules/design-tokens.md` 登记。
- **二维码扫描框**（`mobile-agent-qr-scanner.tsx:206`）：没改。`shadow-[0_0_0_999px_rgb(0_0_0/0.22)]` 是取景框外的扩散遮罩，不是投影。换成 `--elevation-*` 会去掉遮罩；换成遮罩令牌 `--fill-overlay`（60% 藏青）会把相机画面压暗将近三倍。没有合适的现成令牌，等设计决定。
- `mobile-agent-sync-modal.tsx:507` 的二维码颜色按运营方要求保留。

另外两处照原话做了：

- `packages/ui/src/globals.css` 和 `apps/terminal/src/styles.css` 都删掉了 `--color-grey-solid-*`。删之前在 `apps`、`packages`、`docs`、`.claude`、`scripts`、`tests` 里查过，没有任何引用。
- ADR 0028 原来引用的 `cf9479d0`、`a19e7cd3`、`8274cc3d`、`3ced842e`、`7a511af3` 在当前仓库里都不存在。正文改成对应的提交，原哈希留在括号里；文末加了一张对照表，写明每个对应的依据。`3ced842e` → `2af1e8a0` 和 `7a511af3` → `c04b055d` 是推断，表里标了出来。2026-10-01 的执行记录是历史证据，没有改。

## 验证与限制

- `vitest run`：`modal-surface-contract`、`design-token-ratchet`、`orderbook-color-contrast`、`top-nav`、`typography-scale-contract`、`class-merge-theme-scales`，共 6 个文件、77 项，全部通过。
- `pnpm --filter @sairn/terminal typecheck`：退出码 0。第一次跑报了 113 个错误，全部是因为缺少 Git 忽略的 `apps/terminal/public/charting_library/`（私有图表库）。从主检出复制一份之后通过。
- `pnpm lint`（`biome lint`）：检查了 1887 个文件，没有问题；改过的两个 TSX 文件单独跑 `biome check` 也没有问题。
- `pnpm brand:check` 通过；`brand-semantics-contract`、`status-motion-contract`、`root-startup-fallback` 共 24 项通过；`node --test tests/brand-cross-app.test.mjs` 7 项通过。完整的 `pnpm test:brand` 卡在 `og:check`：沙箱拒绝了 Playwright 的 Chromium（`bootstrap_check_in … Permission denied`），所以 `og:check` 和官网测试没有跑。
- 浏览器：Playwright 起不来，改用应用内浏览器打开本工作树的开发服务器（端口 3015；从主检出复制了 `.env.local`，没有读内容）。在 1440×900 的 `/trade/BTC` 深色和浅色主题下，用脚本检查了视口内 167 个可见文本元素，按祖先背景计算对比度。深色主题没有低于 4.5:1 的；浅色主题只有一处报警：绿色「Long」胶囊按钮上的白字，背景是兄弟元素，脚本没算进去，截图确认显示正常。两个主题都没有横向溢出，头部 `box-shadow` 都是 `none`。横幅在当前地区不会出现，所以只用一个临时元素核对了它的类：白字、`#aa112f`、最小高度 50px，横幅本身没有渲染出来。这是脚本读数加截图，不是人工视觉评审；手机端、对话框和已连接钱包的状态都没有覆盖。

## 后续与替代关系

- 二维码扫描框的遮罩需要一个专用令牌，或者由设计决定遮罩用什么颜色。
- 第二批（TradingView 强调色、深色画布收敛、字体统一方向）等运营方选择。

## 更正（2026-11-29，对抗审查后）

- ADR 0028 的哈希更正有两处错误，做法也不对。仓库有迁移表 `docs/work-memory/legacy-commits.txt`，按它 `8274cc3d → 93fb6702`、`7a511af3 → ae6c888e`；本记录上文按主题推断的 `7f1ee958`、`c04b055d` 是错的。`docs/work-memory/README.md` 要求旧记录里的提交号不改写，所以 ADR 0028 正文已经恢复原哈希，只在文末用表格换算，表格取迁移表的值。另外三项（`cf9479d0`、`a19e7cd3`、`3ced842e`）与迁移表一致。这是第二批之后 Codex 对抗审查发现的，修正记录在[第二批记录](2026-11-29-terminal-visual-audit-batch-2.md)的「对抗审查」一节。
- 补记：第一批提交前跑过 `pnpm memory:check`（通过）和 `pnpm memory:test`（12 项通过），上文漏写了。
- 两个提交标题超过了 `.claude/rules/git.md` 规定的 72 字符（`0c9a6321` 74 字符，第二批的 `9b429749` 也是）。commitlint 没有拦截；分支没推送，但改写会让后续记录里的提交号失效，所以没有改写。

## 收尾（2026-11-29 补记）

- 本批两个提交（`0c9a6321`、`3dc21782`）和第二批一起，经 [PR #46](https://github.com/haoyu8962-netizen/sairn/pull/46) 用普通合并提交并入 `main`，合并提交是 `278261c9`。合并前 CI 八项全部通过。合并的经过见[第二批记录](2026-11-29-terminal-visual-audit-batch-2.md)的「收尾」。
- 没有发布：线上仍是 `cloudfront-2026-11-15-p42`。
