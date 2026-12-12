<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-integration",
  "date": "2026-12-08",
  "title": "UI 审查 12 个已通过批次的本地集成",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "order-entry", "static-hosting"],
  "summary": "把 2026-12-07 UI 审查已通过复审的批 1–7、12、13、14、15、19 按序 merge --no-ff 到本地分支 integrate/ui-audit-2026-12-07（基线 35cb02cbd，未推送）。冲突全是文档、CHANGELOG、AGENTS 清单、工作流与配置清单的并集，产品代码没有真冲突；合并后修了两处跨批不一致（批 7 测试仍按 fr-FR 普通空格分组、批 15 新夹具以模块方式载入第三方样式违反批 3 的层契约），把总量与桌面运行时两项超限预算按增量放宽，并把新增 CI 步骤钉进 ci-workflows 测试。全量 Vitest 14,266 通过 0 失败；两份浏览器工作流按 CI 命令两片、三片全过，但 slider-browser 每片本机约 32–37 分钟，超过 25 分钟上限。未在 Linux、真机、WebKit/Firefox 验证。2026-12-10 又合入 main 1de393c2e（只改网站与文档，与集成只在 CHANGELOG 重叠），以 main 的预算为底重量并再次只放宽这两项，门禁在最终 HEAD 上全部重跑通过。",
  "thread": null,
  "baseCommit": "35cb02cbd8aaca44ff22d46b3b3552255a29dc3d",
  "commits": ["852b4052b", "3c16a30d6", "52dc85c93", "26bd901ed", "7b1d667ba", "b54fa18c3", "8957a6ecd", "bec0857a0", "494e42a65", "024e2f49b", "b5d25cd71", "9a3c8c6ef", "b3753de19", "b8a2aa60c", "c30f30931", "02856b423", "fddbfc82b", "161fb9c56", "ee6afb141", "d8b2bd342", "b991d011d", "e3d23527b", "369bbe2a7", "3cea8aa2f", "68e5ded45", "0a49e1d29", "ad42c23d4"],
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

## 合入 main（2026-12-10）

运营方要求「合入最新 main」。`git fetch origin` 时 `origin/main` 为 `1de393c2e051f1be97c0ee91015381c4d11d85d9`（基线 `35cb02cbd` 之后 128 个提交，两个 PR：网站第二波与网站托管迁移）。`git merge --no-ff` 得合并提交 `161fb9c56`（`chore(merge): main into ui audit integration`），只合这一次。

**冲突与语义核对。** main 改了 361 个文件：`apps/website` 343、`docs/work-memory` 10、`deploy/website` 3、`docs/adr` 2、根 `package.json`（`test:cloudfront` 加上 `deploy/website/functions` 的测试）、`docs/agent-handbook.md`、`CHANGELOG.md`。与集成分支（相对 `35cb02cbd`）改过的文件交集只有 `CHANGELOG.md`；没有一个文件被两边同时改过代码，也就没有需要通读的产品代码交集。main 没碰终端、`packages`、工作流、`scripts/`、`AGENTS.md`、Playwright 配置与任何登记或契约文件，所以批次依赖的数字格式、样式层、下单表单、行情栏、盘口、账户表、连接弹窗、404 页、`slider-browser.yml` 与 `ci-workflows.test.mjs` 都没有变化，登记计数不需要调整。`CHANGELOG.md` 一个冲突块，在 `Unreleased` 的 `Changed` 里两边都新增，取并集；核对脚本确认集成分支新增的 93 行与 main 新增的 5 行全部在、全部位于 `Unreleased`，main 没有把 `Unreleased` 切成发布版本。锁文件、工作区配置与补丁未变，`pnpm install --frozen-lockfile --prefer-offline --ignore-scripts` 为已是最新；图表库清单未变。`pnpm i18n:extract` 后无变化。

**预算。** 合并后的预算文件是集成分支上次放宽的值（main 没改这个文件）。先恢复成 main 的值，再量：合并结果总量配对开超 1,896、桌面运行时配对关超 96、配对开超 22；main 尖端自身两种状态都通过。仍按较大增量放宽这两项，使余量回到 main 的水平：总量 +5,739（基线 3,748,443 → 3,754,182），桌面运行时 +1,099（204,163 → 205,262），单独提交 `ee6afb141`。读数表见 `docs/terminal-performance-baseline.md` 新的一节；上一节（对 `35cb02cbd` 的放宽）保留并标注已被取代。放宽后复建两种状态通过：总量余量 6,500 / 4,055，桌面运行时 1,001 / 1,083。未触发报警线（总量 < 1,000、分项 < 200）；最接近的是 `api-wallet` 211 字节（配对关）。

**门禁（最终 HEAD `ee6afb141`，任务记录提交只改本文件）。**
- 全量 Vitest：合并后首跑（`161fb9c56`）880 个文件通过、1 跳过，14,266 例通过、0 失败，261 秒；最终 HEAD 的重跑读数见本节末行。
- `node --test scripts/*.test.mjs` 104/104；`pnpm test:brand` 通过（网站测试 662 例，耗时增至 272 秒）；typecheck、Biome（1,975 个文件）、`i18n:extract`（无变化）、`i18n:compile`、`memory:check`、`memory:test`、`git diff --check` 通过。
- 构建与性能：Node 22.15.0 两种配对状态放宽后通过；`perf:startup`（39 个块、1,318,921 字节）、`verify-chart-build`、`orderbook-cls`（1）、`slider`（22）通过。
- 安全：`build:lambda`、`check-lambda`、两个 `node --check`、`test:cloudfront`（129/129，含 main 新增的网站函数测试）通过；内联脚本哈希与重算一致，404 哈希在壳里。`pnpm audit` 未运行（依赖未变）。
- 浏览器（清缓存、`CI=1`、工作流原命令）：`slider-browser.yml` 第 1 片 552 例、约 2,048 秒，第 2 片 543 例、约 2,302 秒；`account-tables-browser.yml` 三片各 9 例；`locale-dialogs` 13 例；依赖扫描错误 0。main 没有新增浏览器工作流或步骤。
- 变异（最终 HEAD）：对照 1 条与每批 1 条核心回退（12 条）全部拦下；两处集成修复各 1 条（重新以模块导入网格样式、把 fr-FR 分组改回普通空格让批 7 测试看到）也被拦下。main 与批次没有同时改过的代码文件，所以没有该类修复点可加变异。CI 钉住的 12 条变异在最终 HEAD 上仍全红。
- 最终 HEAD 重跑：全量 Vitest 880 个文件通过、1 跳过，14,266 例通过、0 失败，257 秒；`node --test scripts/*.test.mjs` 104/104（沙盒外）。

未验证项同上一节：Linux CI 读数与时长、WebKit/Firefox、真机、线上行为。

## 分 4 片（2026-12-10）

运营方决定推送前把 `slider-browser.yml` 的浏览器回归从两片改成四片。从 `d8b2bd342` 接着做，提交 `b991d011d`（`ci(terminal): run the browser regressions in four shards`）：矩阵改为 `[1, 2, 3, 4]`，13 个步骤的 `--shard` 分母改为 4，作业名改为 `Terminal browser regressions (N/4)`；`timeout-minutes: 25`、各配置的 `workers: 1`、`--fully-parallel`、步骤顺序与集合都没动，`account-tables-browser.yml` 的三片没动。

**结构测试。** `scripts/ci-workflows.test.mjs` 用常量 `BROWSER_SHARDS = 4` 钉住片数：矩阵必须恰好是 `[1, 2, 3, 4]`（只列片号，后面紧跟作业名，夹 `include`/`exclude` 会失败），去掉注释行后每个调用恰好一个 `--shard`，所有分母相同且等于矩阵的片数，作业名的分母也等于它；UI 审查各规格那张表的片数也取这个常量。复审登记的两条 B2 没有修：`playwrightConfigEntries` 仍只认双引号；表里各规格那条测试仍按拼接子串匹配分片参数，但新加的分母检查是逐个读出数字比较的，所以整体没有变松。

**空片。** Playwright 1.59.1 带 `--shard` 时，某一片分到 0 个用例照样以 0 退出，不报 `No tests found`（本机实测：品牌表面规格只有 2 例，第 3、4 片 0 例，均 1 秒、退出码 0）。代价是：给一个不存在的规格路径加上 `--shard=1/2` 或 `--shard=1/4` 也以 0 退出，不带分片才报 `No tests found` 并以 1 退出——这在两片时就已如此，不是这次引入的。所以没有加 `--pass-with-no-tests`（也不需要）；防「路径写错或规格被删光仍通过」靠结构测试：`never lists a test path that matches no file` 钉住工作流里列出的每个路径都存在，UI 审查各规格那组测试钉住它们存在且被所在配置的 `testMatch` 收到。其它旧规格（例如各独立配置里 `testMatch` 指向的文件）没有逐个钉住，删掉其中一个文件不会让任何测试变红——这是两片时就有的缺口，记入后续事项。

**四片实测（与 `b991d011d` 相同的工作流与规格，清缓存、`CI=1`、工作流原命令、不覆盖 worker 数，macOS，仅测试时间）。**

| 片 | 用例 | 通过 | 用时 |
| --- | ---: | ---: | ---: |
| 1/4 | 281 | 281 | 1,906 秒（31.8 分钟） |
| 2/4 | 274 | 274 | 1,265 秒（21.1 分钟） |
| 3/4 | 272 | 272 | 1,339 秒（22.3 分钟） |
| 4/4 | 268 | 268 | 1,892 秒（31.5 分钟） |

四片合计 1,095 例，等于两片时的 552 + 543。依赖扫描错误 0。各片最长的步骤：`account-control-stability` 735 / 93 / 411 / 749 秒——选择不变量的 16 个用例分两半注册在文件首尾，四片下首尾两片各得 8 个（含全部 4 个 999 条用例），中间两片没有；其次是订单簿等共享配置一步（295 / 335 / 26 / 45 秒，第 1、2 片冷启动依赖优化）、下单（174 / 131 / 136 / 271 秒）、连接弹窗（167 / 157 / 153 / 225 秒）。四片都 ≥ 20 分钟，第 1、4 片仍超过 25 分钟上限；Linux CI 的时长未知。逐步读数在本地 `.worklog/integration/logs/s4-gate3.txt`。

**变异。** 新增 8 条全部变红：矩阵改回 `[1, 2]` 而步骤仍是 `/4`；某一步改回 `/2`；矩阵 `[1, 2, 3]`；某一步删掉 `--shard`；作业名分母 `/2`；矩阵与全部步骤一起改回两片（彼此一致但不是四片）；矩阵乱序 `[1, 2, 4, 3]`；矩阵加 `include`。原有 12 条 CI 钉住变异与对照在新测试上全红。每条都还原，工作区为空。

**门禁。** `node --test scripts/*.test.mjs` 104/104，`pnpm check`（1,975 个文件）通过，`pnpm memory:check` 通过，`d8b2bd342..HEAD` 的空白检查无输出，同一范围内 `apps/terminal/src`、`packages`、`scripts/check-client-bundle-budget.mjs` 没有差异。全量 Vitest、生产构建与预算未运行：这次没有改终端源码、`packages` 或预算脚本，`account-control-stability.e2e.ts` 只改了注释。

**提醒。** 作业名从 `(1/2)`、`(2/2)` 变成 `(1/4)`…`(4/4)`。仓库里没有列出必需检查名的文档或脚本（只有历史任务记录引用过旧名字；ADR 0016 写过「将来按 D5 给 `main` 设必选检查」）。GitHub 分支保护是否把旧名字设成了必需检查需要运营方核对；本次没有查看或改动任何 GitHub 设置。

## 拆出账户控件稳定性作业（2026-12-10）

四片后首尾两片仍约 32 分钟。运营方决定把账户控件稳定性套件从浏览器回归作业里拆出来，放进同一工作流里的独立作业。从 `e3d23527b` 接着做，提交 `369bbe2a7`（`ci(terminal): run the account control stability suite in its own job`）。

**改动。** `slider-browser.yml`：`terminal-browser` 去掉「Run account control stability regressions」一步，剩下 12 步、四片、`timeout-minutes: 25`、`--fully-parallel`、步骤顺序不变；新作业 `account-control-stability` 与它同样的触发条件、`runs-on`、检出、图表库、依赖与 Chromium 安装步骤（逐字相同）和 `timeout-minutes: 25`，没有 `needs` 与 `if`，只跑这一步，命令与原步骤相同，分母取自己的矩阵（两片），作业名 `Account control stability regressions (N/2)`。没有新建工作流文件，没动 `paths` 与 `account-tables-browser.yml`。

**片数的选择（`CI=1`、清缓存、不覆盖 worker 数，macOS，仅测试时间；端口 4560 经配置的端口环境变量）。** 取每片不超过 15 分钟的最小片数：两片即满足，所以用两片。

| 片数 | 各片用例 | 各片用时 | 含 999 条用例 |
| --- | --- | --- | --- |
| 2（采用） | 25 / 24 | 476 / 652 秒（7.9 / 10.9 分钟） | 2 / 2 |
| 3 | 17 / 16 / 16 | 447 / 252 / 434 秒（7.5 / 4.2 / 7.2 分钟） | 2 / 0 / 2 |
| 4（取自上一轮四片的浏览器作业内） | 13 / 12 / 12 / 12 | 735 / 93 / 411 / 749 秒（12.3 / 1.6 / 6.9 / 12.5 分钟） | 2 / 0 / 0 / 2 |

**浏览器作业四片（拆分后，实际重跑，同样条件）。**

| 片 | 用例 / 通过 | 用时 | 最长的几步（秒） |
| --- | ---: | ---: | --- |
| 1/4 | 268 / 268 | 826 秒（13.8 分钟） | 下单 172、连接弹窗 169、订单簿等 135 |
| 2/4 | 262 / 262 | 817 秒（13.6 分钟） | 连接弹窗 156、订单簿等 154、下单 131 |
| 3/4 | 260 / 260 | 773 秒（12.9 分钟） | 连接弹窗 149、下单 136、行情选择器 118 |
| 4/4 | 256 / 256 | 993 秒（16.5 分钟） | 行情选择器 255、下单 253、连接弹窗 222 |

浏览器作业 1,046 例加稳定性作业 49 例共 1,095 例，与拆分前相同。两个作业每片都不超过 20 分钟、全部通过，依赖扫描错误 0。行情选择器与下单这两步在不同片、不同轮次间读数波动较大（例如行情选择器 33–255 秒），第 4 片的 16.5 分钟里有这部分波动。Linux CI 时长未测。逐步读数在本地 `.worklog/integration/logs/split-main.txt` 与 `acs-m2.txt`、`acs-m3.txt`。

**结构测试。** `scripts/ci-workflows.test.mjs`：原来的「每个工作流只有一个作业」改为按工作流列出允许的作业，`slider-browser.yml` 是 `terminal-browser` 与 `account-control-stability` 两个，每个都不得有 `needs` 与 `if`。分片测试改为对两个作业各自检查：矩阵恰好是 1..N 且 N 等于该作业的片数常量（4 与 `ACCOUNT_CONTROL_SHARDS = 2`），去掉注释后每个调用恰好一个 `--shard`，分母都等于本作业片数，作业名分母一致，超时不少于 25 分钟；浏览器作业的 12 步按配置逐个钉住顺序；稳定性配置在整个工作流里恰好出现一次，只在新作业里；两个作业的准备步骤逐字相同、`runs-on` 相同。UI 审查规格表里稳定性那一行改为新作业与两片。两条 B2 没有修，也没有放松（新增检查都按数字或整段文本比较）。ADR 0055 决定 4 写着这几个工作流各只剩一个作业，按惯例追加了补记，说明这是运营方的决定，两个作业都没有 `needs` 与 `if`。

**变异（每条写回前先确认匹配成功，跑完按原字节还原）。** 拆分相关 8 条全部变红：稳定性步骤加回浏览器作业（重复）、从新作业删掉（丢失）、新作业矩阵 `[1, 2, 3]` 而分母 2、新作业名分母 3、浏览器作业矩阵改回两片、新作业去掉 `--shard`、新作业装依赖的方式不同、新作业加 `needs`。上一轮 8 条四片变异与原有 12 条 CI 钉住变异加对照在新测试上全部变红（其中「删连接弹窗那一步」因为它是浏览器作业的最后一步，脚本连带删到了下一个作业的开头，变异比原意更大，仍为红）。

**门禁。** `node --test scripts/*.test.mjs` 104/104，`pnpm check`（1,975 个文件）、`pnpm memory:check`、`pnpm memory:test` 通过；`e3d23527b..HEAD` 的空白检查无输出；`d8b2bd342..HEAD` 范围内 `apps/terminal/src`、`packages`、`scripts/check-client-bundle-budget.mjs` 没有差异。全量 Vitest、生产构建与预算未运行：这次只改工作流、结构测试与文档。

**新的作业名。** `Terminal browser regressions (1/4)` 到 `(4/4)`，`Account control stability regressions (1/2)`、`(2/2)`。ADR 0055 写着 `main` 目前没有分支保护；是否已有必需检查仍需运营方在 GitHub 核对，本次没有查看或改动任何 GitHub 设置。

## PR #88 首次 CI 的 Linux 失败与按平台登记（2026-12-12）

总控推送 `3cea8aa2f` 并开了 PR #88。首次 CI（ubuntu-24.04、Playwright 的无头 Chromium）各作业都在 25 分钟内，但四个作业共 11 条用例失败；本机 macOS 上这些用例都通过。

**定位。** 本机 colima（aarch64，2 CPU、2 GiB）里用 `mcr.microsoft.com/playwright:v1.59.1-noble`（arm64，字体与 CI 的 `--with-deps` 那批相同）复现：测试运行器与 Vite 留在 macOS，Chromium 跑在容器里（`playwright run-server` 加 `PW_TEST_CONNECT_WS_ENDPOINT`、`PW_TEST_CONNECT_EXPOSE_NETWORK=<loopback>`），规格里按 `process.platform` 选清单的地方用预加载脚本改报 `linux`。用同一份 IBM Plex Sans 读逐字宽度：Linux 按整像素排字（12px 数字 7px、13px 粗体 8px，macOS 为 7.2 与 7.8px），macOS 读数逐字取整后的和与 Linux 读数完全一致；阿拉伯文在 macOS 上由 Geeza Pro 绘制，容器里落到 FreeSerif。11 条里 10 条原样复现（同样的用例、同样的读数）：

| 规格 | 结论 | 引入 |
| --- | --- | --- |
| `orderbook-layout.pw.ts` 桌面长数值包络（232px 登记的 price/size 重叠消失） | 测试只按 macOS 登记：Linux 上 12px 数字更窄，重叠变少 | 批 12 |
| `market-selector-layout.e2e.ts` 手机市场列表（5 个宽度，`0.00000123` 宽 76px 放进 75px 的价格列） | 产品问题：Linux 上显示成省略号 | 批 13 |
| `order-entry-stability.pw.ts` 320px 手机摘要阿拉伯文标签被切 | 产品问题：取决于阿拉伯回退字体；容器里 4 处（只有「الهامش المطلوب」差 1px），CI 上 28 处，所以只部分复现，CI 运行器的阿拉伯回退字体更宽，是哪款没有核对 | 批 7 |
| `account-control-stability.e2e.ts` 方向列（英文、日文各多一处字压在撤单按钮下，四个宽度） | 测试只按 macOS 登记；底下是 origin/main 上就有的重叠，待列宽方案（A2） | 批 15 |

CI 里被跳过的步骤也在容器里跑完：首次发现 `connection-dialog-shift.e2e.ts:441` 的 ko 1001x700、vi 320x568、tr 1001x700 三格（批 14 的 `REPLACEMENTS` 只按 macOS 登记），单独重跑结果相同；资金一步里 Bridge 320px 的一次超时单独重跑通过（容器慢）；999 条委托的用例在 2 GiB 的容器里崩溃（CI 上通过，不算）。其余步骤都通过。

**这次只修了测试登记的三类**（运营方「先修测试登记」）。按 `account-tables.pw.ts` 的先例（`process.platform === "linux"`、`LINUX_*` 命名），macOS 清单一项不改；因为 Linux 上有的登记项会消失，这三处用「Linux 上代替对应项」的写法，而不是只往 macOS 清单上追加：

- `orderbook-layout.pw.ts`：`LINUX_ENVELOPE_PENDING` 68 项（macOS 95 项里 27 项 Linux 不出现，不登记；上限为 Linux 读数加 0.5px），Linux 上代替 `ENVELOPE_PENDING`。
- `account-control-stability.e2e.ts`：`LINUX_BASELINE_CELL_HITS` 在 Linux 上代替英文与日文的 `BASELINE_CELL_HITS`，注明与 macOS 清单一样是待处理项（origin/main 上就有，等 A2）。
- `connection-dialog-shift.e2e.ts`：`LINUX_REPLACEMENTS` 在 Linux 上代替三格的 `REPLACEMENTS`，「只登记采样到的格」自检也覆盖这三个键。ko 一格的读数来自容器的中日韩回退字体（WenQuanYi Zen Hei），CI 运行器可能用别的字体，CI 上可能仍不一致。

两处产品问题（手机市场列表价格列、阿拉伯文摘要标签）没有改，也没有加 Linux 登记，推送后在 CI 上会继续失败，等运营方定修法。没有改产品代码、预算脚本与工作流。

**验证。** macOS（`CI=1`）：订单簿包络用例 1/1，整份 `orderbook-layout.pw.ts` 45/45；方向列四个宽度 4/4；连接弹窗三格加自检 4/4，整份规格 220/220。容器（同上混合方式）：三组受影响用例 1/1、4/4、4/4；整份 `orderbook-layout.pw.ts` 45/45、`connection-dialog-shift.e2e.ts` 220/220，`account-control-stability.e2e.ts` 46/49，失败的 3 条是 999 条委托的选择用例在 2 GiB 容器里点击超时（环境问题，CI 上通过）。每类两条变异（改一个 Linux 值、删一个 Linux 项）在容器里都变红，跑完按原字节还原。局限：混合方式与 CI 的已知差异是平台判断（已校正）与内存；没有在 GitHub 运行器上直接读，也没有在真实 Linux 桌面上读。

## PR #88 第二轮 CI：两处产品问题只在 Linux 上登记为待处理（2026-12-12）

`0a49e1d29` 推送后的第二轮 CI（run 48952943398）只剩两处产品问题，读数与第一轮相同：`market-selector-layout.e2e.ts:602` 在 375/361/360/359/320px 共 5 条（`en 0.00000123`，Expected ≤ 75，Received 76；390px 通过），`order-entry-stability.pw.ts:1212` 在 320px 1 条（阿拉伯文，26 行）。运营方决定「先登记待处理」，产品代码不改。

**登记。** 与上一轮同样按 `process.platform === "linux"` 只在 Linux 上生效，macOS 的断言不变，每条写明原因、「产品缺陷，待运营方决定修法」和推荐修法：

- `LINUX_PRICE_OVERFLOW_PENDING`（5 个宽度各 1 项，价格 `0.00000123`，上限 76）：登记的价格在 Linux 上必须仍然溢出、且不超过上限，其余价格必须放得下。上限取 `scrollWidth` 的读数；它是整数，「读数加 0.5px」的规则也得到 76。CI 只读到 `en`（用例在第一种语言停下），其余 13 种语言的读数来自容器。推荐修法：价格列加宽至少 2px。
- `LINUX_AR_SUMMARY_PENDING`（320px）：失败原文，按绘制第一个阿拉伯文标签的平台字体（CDP `CSS.getPlatformFontsForNode`）分两组——FreeSerif（容器，4 行：en-US 与 de-DE 下「الهامش المطلوب」差 1px）与其他字体（CI，26 行：三种数字格式下三个标签）。Linux 上未登记的失败与不再出现的登记行都会失败。推荐修法：320px 下让这几个标签换行。

**容器与 CI 的差异怎么处理。** 阿拉伯文的回退字体在容器里是 FreeSerif，CI 运行器上是更宽的另一款，读数不同；一份清单无法在两处都既不放宽又不判过期，所以按实际字体分组。CI 运行器画阿拉伯文的是哪款字体没有读到，「其他字体」这一组因此按字体名是通配的（行本身是精确的），要等一次 CI 运行报出字体名后收窄成那一款。

**验证（2026-12-12，`ad42c23d4` 的内容）。** macOS（`CI=1`）：市场列表 6/6、摘要 3/3 通过，断言未放宽。容器（arm64 镜像，混合法，平台判断改报 `linux`）：市场列表 6/6、摘要 3/3 通过。五个变异全部变红：删掉 320px 的市场登记、给 390px 加一条不存在的市场登记、删掉一行 FreeSerif 登记、加一行不存在的 FreeSerif 登记、让容器改用 CI 那一组（首次运行红在「no longer occur」；重跑时超时，之后未变异的摘要在容器里复跑 3/3 通过，超时归于容器）。CI 那 26 行与第一轮 CI 日志逐字节相同。「其他字体」那一组只能在 CI 上验证，本地没有能画出那 26 行的环境。另跑 `node --test scripts/*.test.mjs` 104/104（沙箱里有一项因不能监听端口报 EPERM，沙箱外重跑通过）、`pnpm check`、终端 typecheck、`pnpm memory:check`、`pnpm memory:test` 12/12、`git diff --check`。

**顺手的文档更正。** `docs/layout-integrity.md`「Linux 读数（2026-12-12，PR #88）」：连接弹窗三格的差异来自容器里跑完 CI 跳过的步骤，不是首次 CI；订单簿上限的读数说明改为实际读法（拖拽得到的五个宽度各 4 格，其余宽度只有深色英文 1 格）。

**后续。** 两处产品缺陷待运营方定修法（价格列加宽 ≥ 2px；阿拉伯文标签 320px 下换行）；`LINUX_AR_SUMMARY_PENDING` 的「其他字体」组待 CI 报出字体名后收窄。

## 后续与替代关系

- **slider-browser 时长**：2026-12-10 拆出账户控件稳定性作业后，本机浏览器作业每片 12.9–16.5 分钟、稳定性作业每片 7.9–10.9 分钟，都在 25 分钟上限内；Linux CI 未测。更早：四片时每片 21–32 分钟；合入 main 后重量为每片约 34 / 38 分钟（合入前 32 / 37 分钟）；本机按 CI 命令（仅测试时间，不含装依赖与 Chromium），超过 job 的 25 分钟上限；Linux CI 的实际时长未知。最长的是 `account-control-stability`（每片 7.7–10.2 分钟）、`connection-dialog-shift`（5.3–6 分钟）、order-entry（4.7–6.3 分钟）。可选方案：把这三项移到第三个 job（或像 `account-tables-browser.yml` 那样单独成工作流并在 `ci-workflows.test.mjs` 里钉住 `paths` 一致），或提高分片数；需总控或运营方决定，本次未改。
- 授权 B 未覆盖：`paths` 是否加 `apps/terminal/public/404.html`（运营方未定）。
- 结构测试未逐个钉住旧的独立配置规格文件存在（带分片时 Playwright 不报 `No tests found`），删掉其中一个不会变红。
- PR #88 第二轮 CI 的两处产品缺陷（手机市场列表价格列、320px 阿拉伯文摘要标签）只在 Linux 上登记为待处理，待运营方定修法；阿拉伯文登记里「其他字体」一组待 CI 报出字体名后收窄。
- 预算：合入 main 后 `api-wallet` 余量 211 字节（配对关）、`vaults-page` 269 字节，下次合入要先量。
- 各批复审留下的后续事项与待运营方的决定不变，见各批任务记录。
