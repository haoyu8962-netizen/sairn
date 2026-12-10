<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-integration",
  "date": "2026-12-08",
  "title": "UI 审查 12 个已通过批次的本地集成",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "order-entry", "static-hosting"],
  "summary": "把 2026-12-07 UI 审查已通过复审的批 1–7、12、13、14、15、19 按序 merge --no-ff 到本地分支 integrate/ui-audit-2026-12-07（基线 35cb02cbd，未推送）。冲突全是文档、CHANGELOG、AGENTS 清单、工作流与配置清单的并集，产品代码没有真冲突；合并后修了两处跨批不一致（批 7 测试仍按 fr-FR 普通空格分组、批 15 新夹具以模块方式载入第三方样式违反批 3 的层契约），把总量与桌面运行时两项超限预算按增量放宽，并把新增 CI 步骤钉进 ci-workflows 测试。全量 Vitest 14,266 通过 0 失败；两份浏览器工作流按 CI 命令两片、三片全过，但 slider-browser 每片本机约 32–37 分钟，超过 25 分钟上限。未在 Linux、真机、WebKit/Firefox 验证。",
  "thread": null,
  "baseCommit": "35cb02cbd8aaca44ff22d46b3b3552255a29dc3d",
  "commits": ["852b4052b", "3c16a30d6", "52dc85c93", "26bd901ed", "7b1d667ba", "b54fa18c3", "8957a6ecd", "bec0857a0", "494e42a65", "024e2f49b", "b5d25cd71", "9a3c8c6ef", "b3753de19", "b8a2aa60c", "c30f30931", "02856b423"],
  "sources": [
    { "path": "scripts/ci-workflows.test.mjs" },
    { "path": "scripts/check-client-bundle-budget.mjs" },
    { "path": "docs/terminal-performance-baseline.md" },
    { "path": ".github/workflows/slider-browser.yml" },
    { "path": "apps/terminal/tests/browser/account-control-stability.fixture.tsx" },
    { "path": "apps/terminal/src/lib/tests/order-summary-units.test.ts" },
    { "path": "docs/order-entry-surface-parity.md" }
  ],
  "supersedes": []
}
-->
# UI 审查 12 个已通过批次的本地集成

## 背景与范围

总控按运营方「先集成已通过的」派出的集成任务：把 2026-12-07 UI 审查中复审通过的 12 个修复分支合到一个本地集成分支，解决冲突，在合并结果上跑完整门禁。只合并与做合并后必需的一致性修复，外加总控授权的两件事（A 放宽实际超限的包体预算；B 把新增 CI 步骤钉进 `scripts/ci-workflows.test.mjs`）。不推送、不开 PR、不改写各修复分支。同步记录；2026-12-08 合完批 1–7 后因额度中断，2026-12-10 从断点继续（中断前的临时日志随 scratchpad 清空而丢失，下面 2026-12-08 的读数来自当时的会话记录，不是保留的日志文件）。

分支 `integrate/ui-audit-2026-12-07`，从 `origin/main` `35cb02cbd` 建立。合并顺序与提交：

| 序 | 分支（核对的提交） | 合并提交 |
| --- | --- | --- |
| 1 | `fix/ui-audit-b1-number-bidi`（`7a6e7f691`） | `852b4052b` |
| 2 | `fix/ui-audit-b2-order-form-stability`（`208c9fa8f`） | `3c16a30d6` |
| 3 | `fix/ui-audit-b3-style-layers`（`cd1173f34`） | `52dc85c93` |
| 4 | `fix/ui-audit-b4-position-card-reverse`（`89e437135`） | `26bd901ed` |
| 5 | `fix/ui-audit-b5-funds-inputs`（`33129d6da`） | `7b1d667ba` |
| 6 | `fix/ui-audit-b6-low-risk-layout`（`24d3776f7`） | `b54fa18c3` |
| 7 | `fix/ui-audit-b7-order-summary`（`e14c30f52`，含批 2） | `8957a6ecd` |
| — | 批 1 与批 7 的 fr-FR 分组一致性修复 | `bec0857a0` |
| 8 | `fix/ui-audit-b12-orderbook-narrow`（`4f2b5515c`） | `494e42a65` |
| 9 | `fix/ui-audit-b13-market-bar-token-selector`（`3e6492d63`） | `024e2f49b` |
| 10 | `fix/ui-audit-b14-connection-dialog-shift`（`8a9c30383`） | `b5d25cd71` |
| 11 | `fix/ui-audit-b15-account-panel-tables`（`0445d17a0`） | `9a3c8c6ef` |
| 12 | `fix/ui-audit-b19-static-fallback-theme`（`d38e7e78a`） | `b3753de19` |
| B | CI 步骤钉住 | `b8a2aa60c` |
| — | 批 3 与批 15 的样式层一致性修复 | `c30f30931` |
| A | 预算放宽 | `02856b423` |

合并提交标题用 `chore(merge): ui audit batch <N> <短名>`：任务书写的 `merge:` 不是 commitlint 接受的类型（`scope-empty` 也要求有范围），所以改用这个写法。前 8 个提交（到 `bec0857a0`）没有 `Co-Authored-By` 尾注，之后的提交有；按总控要求不改写已有提交。

## 结论与依据

**冲突。** 产品代码（`apps/terminal/src`、`packages`）没有一处真冲突。冲突全部是两边都追加内容的地方，按合并顺序取并集：`CHANGELOG.md`（11 次合并）、`AGENTS.md`（批 5、6、13、14、15：视觉契约 Vitest 清单补行尾反斜杠后合并；浏览器套件段落按句子合并，批 15 的句子插在段落中间，按原锚点插回）、`docs/layout-integrity.md`（批 5、6、13、14、15，均为两边新增小节）、`slider-browser.yml`（批 6、13、14 的新步骤，批 19 与批 1 在共享步骤的规格清单）、`apps/terminal/package.json` 脚本、`playwright.config.ts` 的 `testIgnore`、`tests/browser/vite.config.ts` 的依赖扫描排除清单、`locale-dialogs.pw.ts`（批 4、5 各在文件末尾追加一段，无重名声明）、`account-tables.fixture.tsx`（批 3 删掉 react-grid-layout 样式导入，批 4 加了一条导入，两边都保留）。14 个语言的 `.po` 自动合并：三个改过它们的批次（2、7、15）只改了 `#:` 引用行，没有新增或改动译文，提取后无差异。

**防丢核对。** 对 12 个分支逐个比较它们改过的每个文件：分支新增的行在 HEAD 上找不到的共 12 行，全部有出处——3 个 AGENTS 清单项多了行尾反斜杠；浏览器套件段落在 5 个分支里的版本，每一句都在 HEAD 的合并段落里（9/8/8/7/8 句，缺 0）；批 7 的 3 行 fr-FR 期望值按下面的修复改为 U+00A0；批 7 文档的一句原样保留并在句尾追加补记。没有断言或登记项丢失。

**合并后两处跨批不一致（已修，各单独成提交）。**
1. 批 1 把 fr-FR 分组符改成不换行空格 U+00A0（`docs/number-format-setting.md` 规则 14），批 7 在批 1 之前写的测试仍期望普通空格：合批 7 后的微循环里 `order-summary-units.test.ts` 与 `order-summary.test.tsx` 各 1 例失败，浏览器规格 `order-entry-stability.pw.ts` 的 `SCALE_ORDER_VALUE` 同样会失败。期望值改为 ` `，产品代码不动，`docs/order-entry-surface-parity.md` 的「已知基线问题」句尾追加补记（`bec0857a0`）。
2. 批 3 的 `third-party-css-layer-contract` 禁止以模块方式载入第三方样式；批 15 新建的 `account-control-stability.fixture.tsx` 仍有 `import "react-grid-layout/css/styles.css"`。全量 Vitest 第一次运行里该契约失败。按批 3 对其他夹具的做法删去这一行（网格样式经 `account-tables.css` → `styles.css` 的 `layer(vendor)` 进入），契约转绿，`account-control-stability` 复跑 49/49，登记值未改（`c30f30931`）。

**登记计数一致性（四件事之一）。** 合并后全量 Vitest 中各登记计数契约（`decimal-display-contract`、`loading-placeholder-contract`、`status-motion-surface-contract`、`action-progress-label-contract`、`mobile-data-presentation-contract`、`design-token-ratchet`、`dashboard-surface-radius-contract`、`modal-surface-contract` 等）全部通过，没有一个登记计数需要改；这些文件也没有被两个批次同时改过。

**浏览器规格读数（四件事之二）。** 批 12 的 `ENVELOPE_PENDING`、批 13 的行情栏读数、批 15 的 `HEADER_TAKEOVERS_PENDING` 与 `BASELINE_CELL_HITS`、批 3 的样式层，在合并结果上全部通过，登记值一字未改。

**预算（授权 A）。** 合并后两项超限：总量（配对开）超 1,574，桌面运行时（配对关）超 28。按仓库惯例取两种配对状态里较大的增量上调基线，使各自回到合并前 `main` 的余量：总量 +5,122（3,748,443 → 3,753,565），桌面运行时 +1,063（204,163 → 205,226）。其余分项没动。读数与余量表在 `docs/terminal-performance-baseline.md`「UI audit integration total and desktop-runtime re-baseline」。

**CI 钉住（授权 B）。** 沿用 `number-bidi` 那条测试的钉法，按表为 8 个新增规格各生成一条测试：工作流与 job 存在且无条件；恰好一个步骤经对应配置运行该规格（共享配置须在路径里列出规格，独立配置须不带路径过滤）；步骤无 `if`/`continue-on-error`；带 `--fully-parallel --shard=…/N`；无 `--grep` 等收窄参数；配置的 `testMatch` 收得到、`testIgnore` 不排除；独立配置的 `.pw.ts` 被共享配置忽略（不重复跑）。12 条变异在新测试上全红，其中 11 条在原测试上是绿的。`paths` 未加 `apps/terminal/public/404.html`（运营方未定）。

## 验证与限制

全部在 macOS、本机 Chromium（Playwright 自带）上实跑，`CI=1`；浏览器输入路径是 Playwright 协议注入，不是物理输入。

- 微循环：每次合并后 `pnpm check`、`pnpm typecheck`、该批改过的 Vitest 文件与 `scripts/ci-workflows.test.mjs`，批 1–6、8–15、19 一次通过；批 7 首次 2 个文件失败（上面第 1 处），修后 8/8。
- 中循环：批 1–6（共享配置 86、order-entry 161、account-tables 27、trade-cta 5、locale-dialogs 13、account-actions 95、low-risk 69）；批 7（order-entry 181）；批 12（orderbook-layout 45）；批 13（market-selector-layout 61）；批 14–15（connection-dialog-shift 220、account-control-stability 49、account-tables 27）；批 19（static-fallback-theme 105）。全过，依赖扫描错误 0。
- 全量 Vitest（`c30f30931`，沙盒外，机器空闲）：880 个文件通过、1 跳过；14,266 例通过、1 跳过、0 失败，236 秒。这是一次零失败的整套运行。第一次整套运行（修第 2 处之前）有 2 个文件失败：层契约（真实不一致，已修）与 `vite-development-cache`（沙盒禁止监听端口，沙盒外单独复跑通过）。
- `node --test scripts/*.test.mjs` 104/104（钉住提交后）；`pnpm test:brand` 通过；`packages/ui` 没有测试脚本，其组件测试在终端 Vitest 中。
- 门 3：清掉 `.vite-*` 后按工作流原命令（不覆盖 worker 数）跑 `slider-browser.yml` 两片：第 1 片 552 例通过，约 1,946 秒；第 2 片 543 例通过，约 2,244 秒；`account-tables-browser.yml` 三片各 9 例通过（158/224/195 秒）；依赖扫描与 `No matching export` 均为 0。
- 门 4：对照变异 1 条被拦下；每批 2 条核心回退共 24 条，全部被拦下（批 14 的 PWA 回退第一次我配错了测试文件，未拦下；换成该批自己的 `wallet-modal-pwa-entry.test.tsx` 后拦下）。批 12 两条在浏览器 `orderbook-layout` 拦下，其余在 Vitest 拦下。每条变异后按原字节还原并核对 `git diff` 为空。
- 门 5：`pnpm typecheck`（tsc 5.7.2）、`pnpm check`（1,975 个文件）、`pnpm i18n:extract` 后工作区无变化、`pnpm i18n:compile` 均通过。
- 门 6：Node 22.15.0、无 `.env.local` 的生产构建两种配对状态在放宽后通过；`perf:startup`、`verify-chart-build`、`test:browser:orderbook-cls`（1）、`test:browser:slider`（22）通过。同一树两次构建总量相差最多约 600 字节；放宽后配对开的静态交易启动只剩 885 字节，低于预检的 1,000 字节提醒线。
- 门 7：`build:lambda`、`check-lambda`、两个 `node --check`、`pnpm test:cloudfront`（125/125）、`verify-chart-build` 通过；构建产物里的内联脚本哈希与重算一致，404 页的主题脚本哈希与壳相同。`pnpm audit` 未运行：锁文件、工作区配置与补丁相对基线无变化。`csp-coverage.mjs` 未运行：未改 CSP 配置，哈希已按产物核对。
- 额外核对：批 13 改过的 `token-selector-trigger.tsx` 桌面分支，用临时夹具渲染真实组件（模拟行情数据、英文、深色），1440/1100/1001px 下 HEAD 与换回基线文件的读数逐字一致（宽 218.563–265.5px、高 36px、九点命中 9/9、无溢出）。这不是真实桌面页面里的读数；临时文件已删除。全仓库搜索各批删去的标识符与文档标题，没有残留引用。

证明不了的：Linux CI 上的读数（批 15 的 `HEADER_TAKEOVERS_PENDING` 只在 macOS 比对，`BASELINE_CELL_HITS` 没有平台守卫）、CI 实际时长、WebKit/Firefox、真机与物理输入、线上 CloudFront 行为。没有登录、连接钱包、签名或触发任何真实交易与资金操作。本地证据在 Git 忽略的 `.worklog/integration/`。

## 后续与替代关系

- **slider-browser 时长**：本机按 CI 命令每片约 32–37 分钟（仅测试时间，不含装依赖与 Chromium），超过 job 的 25 分钟上限；Linux CI 的实际时长未知。最长的是 `account-control-stability`（每片 7.7–10.2 分钟）、`connection-dialog-shift`（5.3–6 分钟）、order-entry（4.7–6.3 分钟）。可选方案：把这三项移到第三个 job（或像 `account-tables-browser.yml` 那样单独成工作流并在 `ci-workflows.test.mjs` 里钉住 `paths` 一致），或提高分片数；需总控或运营方决定，本次未改。
- 授权 B 未覆盖：`paths` 是否加 `apps/terminal/public/404.html`（运营方未定）。
- 预算：配对开的静态交易启动余量 885 字节、`api-wallet` 余量 210 字节（配对关），下次合入要先量。
- 各批复审留下的后续事项与待运营方的决定不变，见各批任务记录。
