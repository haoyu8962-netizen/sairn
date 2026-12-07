<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b1-number-bidi",
  "date": "2026-12-07",
  "title": "UI/UX 审查批 1：1 234,56 格式在阿拉伯语下数字倒序",
  "kind": "task",
  "status": "recorded",
  "topics": ["i18n-runtime"],
  "summary": "fr-FR 分组符从普通空格 U+0020（双向类别 WS）改为不换行空格 U+00A0（CS），数字在从右到左的行里不再被拆成几段倒序；加属性/契约测试与 Chromium 浏览器验收。图表库未取到，依赖它的门未运行；句子里 $ 与单位的位置是另一个根因，未改",
  "thread": null,
  "baseCommit": "35cb02cbd8aaca44ff22d46b3b3552255a29dc3d",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/config/i18n.ts" },
    { "path": "apps/terminal/src/lib/format.ts" },
    { "path": "apps/terminal/src/lib/tests/number-format-bidi.test.tsx" },
    { "path": "apps/terminal/tests/browser/number-bidi.pw.ts" },
    { "path": "apps/terminal/tests/browser/number-bidi.fixture.tsx" },
    { "path": "docs/number-format-setting.md" }
  ],
  "supersedes": []
}
-->
# UI/UX 审查批 1：1 234,56 格式在阿拉伯语下数字倒序

## 背景与范围

UI/UX 审查（2026-12-07，未入库）第二部分第 3 条：阿拉伯语界面配 `1 234,56` 数字格式时，`10 000` 显示成 `000 10`。总控按已确认的规划把它作为「批 1 · 数字双向隔离」交给修复子代理，文件边界是 `lib/format.ts`、`config/i18n.ts`、它们的测试、新增浏览器夹具、`docs/number-format-setting.md`、`AGENTS.md` 指针、`CHANGELOG.md` 与本记录；不改组件与全局 CSS。同步记录，基线 `35cb02cbd`，任务 ID 未取得（`thread: null`）。

## 结论与依据

- **根因**：`numberSeparatorsByFormatLocale["fr-FR"].group` 是代码里写死的普通空格 U+0020（不是 `Intl` 的原始输出：`format.ts` 用 `en-US` 的 `formatToParts` 再替换 `group` part）。U+0020 的双向类别是 WS，结束一段数字；从右到左的段落把前后两段按从右到左摆放。
- **探针读数**（Chromium headless shell 1217，Playwright 协议驱动，`dir="rtl"`、`unicode-bidi: normal`，按字符 Range 横坐标排序，IBM Plex Sans Latin 子集 16px）：
  - U+0020：`10 000`→`000 10`，`123 456 789,12`→`789,12 456 123`，`$95 000`→`000 $95`；U+2009（细空格，WS）同样拆开。
  - U+00A0、U+202F、`,`、`.`：上述样本都保持逻辑顺序（CS 类，UAX #9 W4）。
  - 与分隔符无关、四种分隔符都一样的现象：无 U+200E 的 `-10 000,5` 负号跑到右侧（规则 11 已用 U+200E 处理）；数字前紧挨阿拉伯文时 `$95,000`→`95,000$`（W2 把数字变成 AN，`$` 不再并入）；`10,000 USDC` 的单位排到左侧。
  - Playwright 自带的 WebKit：U+0020 同样拆开，U+00A0 的裸样本保持顺序；但跨双向段的单字符 Range 宽度达 22px，句子里的测量不可靠（`en-US` 的逗号样本也被测成乱序），所以浏览器验收只以 Chromium 为准。Firefox 未安装（需要 firefox-1511），未运行。
- **字体**：用仓库里的 `fontkitten` 读 `ibm-plex-sans-latin-wght-normal.woff2`：U+0020 与 U+00A0 都有字形、同宽 236/1000 em；U+202F 与 U+2007 没有字形（会落到后备字体，Chromium 测得 1.9px 对 3.8px）；U+200E/U+2066/U+2069 没有字形（格式字符，不绘制）。
- **方案**：`fr-FR` 分组符改为 U+00A0，选项名 `1 234,56` 用同一字符。未采用：U+202F（无字形）；在格式化结果或渲染层加 LRI/PDI（会把不可见字符带进复制与读屏，并且要改组件，越出本批边界）。`isolateNumber` 行为不变（仍隔离含空白的数字，包括 U+00A0），只改注释，因为句子里的 `$`/单位问题仍需要它。
- 协议值、输入框、提交、CSV 与剪贴板：输入框与提交是 `.` 协议串，不经分组；CSV 数值列按交易所原样导出；仓库里程序化复制只复制地址、链接、推荐码与 API 钱包值，不复制格式化数字。`normalizeDecimalInput` 只改写 `,` 小数点，未变。图表 `grouping_separator` 读同一个表，随之变成 U+00A0（图表库未取到，未实测）。

## 验证与限制

工作区基线 `35cb02cbd`，macOS，2026-12-07，未提交的工作区上运行（随后提交）。图表许可库 `pnpm chart:fetch` 两次失败（沙盒内与沙盒外各一次，git 传输中断 `early EOF`），按任务约束没有从别处复制，所以依赖它的项目一律记为未运行或因此失败。

- **红灯**：修复前 `number-format-bidi.test.tsx` 19 个用例 5 个失败（分隔符允许集合、fr-FR 两个方向的数字段、无损还原、旧设置迁移），全是 U+0020 引起；修复后 25/25 通过（之后加了两个独立 Intl 对照用例）。
- **单元**：AGENTS.md「Number and date formatting」整组与 `number-format-setting.md` 回归入口通过（71 个文件 1746 用例）。全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`：860 个文件中 854 通过、1 跳过、5 失败（8 个用例）：4 个文件因图表库缺失（`chart-library-loader-handshake*`、`chart-build-assets`、`build-meta`），`vite-development-cache` 在沙盒内不能监听端口，沙盒外单独重跑通过。第一次全量跑出 22 个失败，其中 14 个文件是测试里写死的 U+0020 期望值，已改成 `\u00a0`（只改期望字面量，不改断言逻辑）。
- **属性**：确定性 mulberry32 种子，三种格式（项目只有 `en-US`、`de-DE`、`fr-FR` 三个选项，另查 10 个旧设置值的迁移）× 两种界面方向，每轮约 1,800 个样本，覆盖整数、小数、九位以上、超出双精度（30 位整数）、`1e-18` 级小数、负数、货币、百分比、带单位与紧凑写法。
- **变异**（只跑 `number-format-bidi.test.tsx`）：对照变异（结果整体倒序）、回退修复（U+0020）、U+202F、U+2009、选项名留 U+0020、丢掉分组符、`formatDecimalString` 丢最后一位、`normalizeDecimalInput` 不改写、从右到左改用 U+2066、`de-DE` 小数点与分组符相同，10 条全部变红；浏览器验收对「回退修复」与「去掉 U+200E」两条变异变红（4/12、6/12 失败）。
- **浏览器**（`CI=1`，清空 `node_modules/.vite-*` 后，Playwright 协议输入、真实渲染读数）：`number-bidi.pw.ts` 12/12（Chromium，1440×900 深色与 320×640 浅色 `hasTouch`）；CI 清单里的共享配置用例加本用例 142/142；`account-tables` 16/16；`locale-dialogs` 2/2；`order-type-locales` 首跑 2 个超时（机器负载，`page.goto` 中断），重跑 5/5；`portfolio-overview` 320px 中文「手续费（吃单 / 挂单）」超出卡片 2.3px，把两份源文件换回基线后同样失败，与本批无关。日志中零 `Failed to run dependency scan` 与 `No matching export`。WebKit 见上文，Firefox 未运行。
- **静态**：改动文件 Biome 通过；`tsc` 113 个错误全部来自缺失的 `@/types/charting_library`（图表库），改动文件无类型错误，`tsc` 5.7.2；`pnpm i18n:extract` 无目录变化。React Compiler：`trade-row`、`orderbook-row`、`balances-tab` 编译后缓存条件仍以 `formatDecimalString` / `formatNumber` / `formatToken` / `formatUSD` 为依赖；本批没有改组件或 `useNumberFormat`。
- **包体**（`VITE_MOBILE_PAIRING_ENABLED=false`，同机先构建基线源文件再构建修复）：总量 +3,679（基线源 +3,704）、trade startup +5,515（+5,463）、mobile runtime +8,064（+8,064）、desktop runtime +9,007（+8,998）、`trade-terminal-page` 131,842（131,839）；本批差异在 ±60 字节内，属哈希与压缩噪声。`true` 态：总量 +6,306、trade startup +6,408、desktop +8,932。预算门（循环检查与预算）通过，但 `inject-shell-preloads` 因找不到 TradingView 运行时包失败，所以两份构建都没有走完；desktop runtime 余量 993 字节（基线源 1,002），低于 1,000 的报警线，这是基线已有的状况。`perf:startup`：client-root 静态闭包 39 个 chunk / 1,318,591 gzip（`true` 态构建）。
- **安全**：`build:lambda`、`check-lambda`、两个 Lambda 入口的 `node --check` 通过；`pnpm test:cloudfront` 125/125；`pnpm test:brand` 通过；`verify-chart-build` 因图表库缺失未能运行。本批不涉及签名、资金、CSP 或依赖，未跑 `pnpm audit`。
- `pnpm memory:test` 12/12；`pnpm memory:check` 因一条旧记录引用的 `public/charting_library/charting_library.js` 不存在而失败（图表库缺失）。`git diff --check` 通过。
- 输入路径：浏览器读数来自 Playwright 协议驱动与脚本测量，jsdom 用例只证明字符串；都不能证明真机、其他系统字体或读屏的效果。

### 复审后的修补与补跑（同日，第二个提交）

gpt-6.2-sol 复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b1-gpt-6.2-sol.md`，Git 忽略）结论「需小修后通过」，提出四条发现与七条未被新测试拦下的变异。总控随后把许可图表库装进工作树（1163 个文件，Git 忽略），上文因缺图表库「未运行」或失败的门在此补跑；上文的原始读数保留为当时的事实。

- **更正**：上文写「14 个文件」、交付报告写「15 个」，以 `git diff --name-only --diff-filter=M 35cb02cbd..HEAD` 为准是 **19 个**既有测试文件（2 个 staking、16 个 `src/lib/tests`、1 个 Playwright 的 `referral-code-card.pw.ts`），只改了期望字面量。
- **发现 1（浅色没生效、没有真实窄列、没进 CI）**：属实。夹具改为经真实设置 store 的 `setTheme` 切主题，用例先断言根元素主题类与 `main` 背景色（深色 `rgb(15, 26, 31)`、浅色 `rgb(255, 255, 255)`）；视口改为 1440 深色、320 与 375 浅色、390 深色（后三者 `hasTouch`）；加入真实 `TradeRow`（全宽行 `95,123.45` / `123,456.7891`，半宽紧凑行 `3,456.78` / `1,234.5678`），断言价格与数量的可视顺序并以 `findLayoutIntegrityIssues` 要求没有裁切。唯一登记的例外：320px 全宽行的价格列 53px，`95,123.45` 在三种格式下都被截断（en-US 同样，基线已如此）。`number-bidi.pw.ts` 已加入 `.github/workflows/slider-browser.yml` 的显式清单（总控授权的唯一改动；`scripts/ci-workflows.test.mjs` 不钉这份清单，`node --test scripts/*.test.mjs` 95/95）。
- **发现 2（字体契约可被无效声明骗过）**：属实。改为按 styles.css 的唯一写法解析每条 `@font-face`（只认已知属性，一个 `url("@fontsource-variable/ibm-plex-sans/files/*.woff2") format("woff2-variations")` 源并用 `createRequire` 解析到真实文件，`unicode-range` 只认显式十六进制，通配符与读不懂的 token 一律失败），并新增 `harness/woff2-cmap.ts` 读 WOFF2 的 cmap（格式 4/12）。该读取器在六个子集文件的 0–0xFFFF 上与 `fontkitten` 逐码位一致（0 处差异）。测试要求每个分隔符被某个声明覆盖且文件有字形，并确认 U+202F 落在声明范围内却没有字形。
- **发现 3（「等宽所以列宽不变」超出证据）**：属实，规则 14 改为「字形进宽相同」，并写明 U+00A0 禁止在数字内部换行，最小内容宽度变成整个数字，引用复审的 `WithdrawForm` 读数。
- **发现 4（菜单倒序的说法无依据）**：属实。语言菜单的数字格式选项本来就有 `direction: ltr` 与 `unicode-bidi: isolate`；规则 14 改为说明选项名与配置码位一致的目的，并区分「没有新增控制符」与「规则 11 的 U+200E、规则 13 的 U+2066/U+2069 仍在」。
- **单元变异重跑**（只跑 `number-format-bidi.test.tsx`，现 39 例；每条结束后恢复源文件，`git diff` 核对源码、配置与 styles.css 无残留）：只在 375px 回退（hook）1 例失败；停止加 U+200E 3；空白判断只认 ASCII 空格 1；`ru-RU` 错迁移到 `en-US` 1；`formatToken` 输出空串 9；`formatQuoteAmount` 删分组符 3；字体源指向不存在的路径 1、同形但不存在的文件 1；区间包进 `INVALID(...)` 1；通配 `U+00??` 1；分组回退 U+0020 6、U+202F 5、U+2009 4；选项名回退 1；`normalizeDecimalInput` 返回原值 2。全部变红。
- **浏览器变异重跑**（24 例）：夹具只在阿拉伯语 375px 回退 1 失败；hook 只在 375px 回退 3 失败；夹具忽略所请求的主题 12 失败；分组回退 U+0020 8 失败。全部变红。
- **补跑的门**：`pnpm typecheck` 通过（0 个错误）；`pnpm check` 通过（1949 个文件）；`verify-chart-build` 在两份产物上都通过；`pnpm memory:check` 通过，`memory:test` 12/12；`test:cloudfront` 125/125；`build:lambda`、`check-lambda`、两个入口的 `node --check` 通过。两份完整生产构建都走完，包括预加载注入与内联脚本哈希：`false` 态总量 +3,821（余 6,179）、trade startup +5,542（余 4,458）、mobile runtime +8,068（余 1,932）、desktop runtime +9,021（余 **979**，低于 1,000 报警线，基线已如此，复审读到 986）、`trade-terminal-page` 131,857（余 1,015）、`api-wallet` 余 206、`vaults-page` 余 269；`true` 态总量 +6,492（余 3,508）、trade startup +6,526（余 3,474）、mobile +8,068、desktop +8,970（余 1,030）。`perf:startup`（`true` 态产物）：39 个 chunk / 1,318,661 gzip。全量 Vitest 结果见下一条。
- **全量 Vitest**（有图表库，机器上另有四个批次在跑）：860 个文件中 856 通过、1 跳过、3 失败（4 个用例：`positions-panel-preload`、`chart-build-assets` 的源树摘要、`root-route-transition` 三例），全是 5 秒或 30 秒超时；三个文件用 `--maxWorkers=2 --testTimeout=30000` 单独重跑 53/53 通过。之前因缺图表库失败的四个文件（`chart-library-loader-handshake*`、`chart-build-assets`、`build-meta`）在这次全量里通过（`chart-build-assets` 的摘要用例在重跑中通过）。`number-bidi.pw.ts` 24/24（Chromium，`CI=1`）。

### 第二轮复审后的收口（同日，第三个提交）

第二轮 gpt-6.2-sol 复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b1-round2-gpt-6.2-sol.md`，Git 忽略）确认产品修复与上一轮四条发现已关闭，提出五条发现，都在本批新增的测试基础设施上。按手册 §7「审不收敛时」收口：字体覆盖由真实浏览器读数保证，源码契约对读不懂的写法一律失败，文档只写测试实际覆盖的范围。本提交只改测试、夹具、测试基础设施与文档（`git diff --name-only 329fc5f5e..HEAD`），没有进入产物的文件。

- **字体（major）**：浏览器用例经 DevTools 协议 `CSS.getPlatformFontsForNode` 读出 22 个数字样本与 4 个成交单元格实际绘制所用的字体，要求全部为网页字体 `IBM Plex Sans`（`isCustomFont: true`）；去掉 `document.fonts.check`（它只说明没有字体在加载）。源码契约改为先去注释、只认顶层全小写 `@font-face`，条件块与其他块里的 `@font-face`、大小写变体、描述符取值不符、区间越界或反向都失败，并要求恰好六个子集、每个分隔符与数字恰好由一个声明覆盖。
- **320px 例外**：改为读取不设例外的全部发现，320px 下恰好一条：`95,123.45`（按格式换分隔符）截断，框 53px，内容大于 53px 且不超过 59px（实测 57px）；其他宽度必须为空。
- **WOFF2 读取器**：校验头部总长、压缩数据不越过文件、UIntBase128 不超过 32 位、glyf/loca 的保留变换版本与未定义的变换、解压长度等于目录合计、格式 4 声明长度与字形索引边界、格式 12 的分组与 `maxp.numGlyphs`；新增 `woff2-cmap.test.ts`：Latin 子集的 16 个已知字形 ID（fontkitten 独立读出）、6 个无字形码位，以及头长、压缩长度、签名、截断、溢出、保留变换、格式 4/12 损坏样本。读取器在六个子集的 0–0xFFFF 上仍与 fontkitten 逐码位一致。
- **格式化分支**：新增逐分支固定预期（紧凑阈值两侧、正负金额、高额与普通强平价、默认市场精度、滑点五种），三种格式 × 英语与阿拉伯语（负数前导 U+200E）。
- **句子**：英文界面改用英文句子 `Limit … per day`；每个样本与成交单元格先比对期望文本再比可视顺序；用例标题写明句内只比较数字段，不含 `$` 与单位的位置。
- **CI 清单**：`number-format-bidi.test.tsx` 断言 `slider-browser.yml` 的共享配置步骤列出了 `number-bidi.pw.ts`。

第二轮变异表中「未被拦下」的 18 条，逐条重跑（V = `number-format-bidi` + `woff2-cmap` 两个 Vitest 文件，P = `number-bidi.pw.ts` 24 例；每条结束恢复原文件，`git diff` 核对产品文件、styles.css 与工作流无残留）：

| 变异 | 归类 | 重跑结果 |
|---|---|---|
| `cmap-offset` | 新断言（已知字形 ID） | V 变红 |
| `css-duplicate-face` | 新断言（恰好一个声明覆盖） | V 变红 |
| `css-comment-latin` | 新断言（恰好六个子集）；浏览器字体断言另行兜底 | V 变红 |
| `compact-drop-fraction`、`negative-liquidation-lose-sign` | 新断言（逐分支固定预期） | V 各 3 例变红 |
| `ci-remove-spec` | 新断言（工作流清单） | V 变红 |
| `css-bad-range`、`css-invalid-style`、`css-capital-cyrillic`、`css-family-variant` | 读不懂即失败 | V 各变红 |
| `css-false-media`、`css-false-supports` | 读不懂即失败（块内 `@font-face`） | V 各变红 |
| `browser-no-webfont`、`browser-css-comment` | 不在源码契约保证内，由浏览器字体断言（`CSS.getPlatformFontsForNode`）兜底 | P 各 24/24 变红 |
| `browser-exception-gone`（行宽 400px）、`browser-exception-worse`（内边距加大） | 新断言（320px 恰好一条） | P 各 6 例变红（320px 的六例） |
| `browser-sentence-affix`、`browser-wrong-trade` | 新断言（期望文本） | P 各 24/24 变红 |

门：`pnpm check`、`pnpm typecheck`、数字与日期格式回归组、`number-bidi.pw.ts` 24/24、`node --test scripts/*.test.mjs`、`memory:check`/`memory:test`、`git diff --check` 的结果见交付报告。双开关生产构建、`perf:startup` 与 Lambda/CSP 未运行：本提交不含进入产物的文件。全量 Vitest 留到机器空闲时补跑。

### 第三轮复审后的收口（同日，第四个提交）

第三轮 gpt-6.2-sol 复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b1-round3-gpt-6.2-sol.md`，Git 忽略）：没有产品回归，第二轮 18 条变异全部被拦下；B 类 5 条、C 类 1 条都在测试覆盖与文档表述上。本提交只改测试、夹具、测试基础设施与文档，外加 `scripts/ci-workflows.test.mjs`（总控同意的边界扩展，没有改工作流本身）。

- **紧凑报价金额**：`number-format-bidi.test.tsx` 新增 `formatQuoteAmount` 带选项对象的手写固定预期（紧凑阈值两侧、正负、非紧凑三位小数；三种格式逐一手写，法式分组写成 U+00A0；英语与阿拉伯语），浏览器夹具新增紧凑报价样本 `1 234,56 USDH`，断言文本与数字段可视顺序。
- **CI**：原来对工作流全文的正则断言删除，改在 `scripts/ci-workflows.test.mjs` 用该文件现有的读法（`workflowJobs`、`workflowListItems`、`stepCommands`、`testRunnerCalls`）解析 `terminal-browser` job，断言 job 与步骤都没有 `if`、`continue-on-error`，恰好一个步骤以完整路径运行该用例，命令里没有 `--grep`、`-g`、`--grep-invert`、`--list`、`--pass-with-no-tests`、`--only-changed`、`--last-failed`。它不证明分片实际收集到的用例数。
- **转义 at 规则与同名字体**：源码契约遇到 at 规则名里的反斜杠转义即失败；浏览器用例要求 CDP 对每个节点恰好返回一项字体，并在同一元素里比较 U+00A0 与 U+0020 的进宽（容差 0.05px，Range 按 1/64px 取整；本机读数 3.3125 与 3.328125）。
- **320px 例外绑定元素**：要求唯一一条发现的 `anchor` 为 `0.0.0`（成交行根节点 > 全宽行 > 链接 > 第一格）。
- **320px 深色**：新增 320 深色的法式阿拉伯语用例（字体、进宽、整句文本、裁切）。规则 14 写明浏览器矩阵是采样。
- **整句文本**：英文与阿拉伯文句子各断言完整文本。
- **WOFF2 读取器**：新增样本：Brotli 解出长度比目录少 1 字节、`loca` 保留变换版本 2、非字形表（`head`）保留版本 2、格式 4 非零 `idRangeOffset` 越过子表、格式 12 声明长度装不下分组、格式 12 分组越过 10FFFF。有守卫但没有直接样本的分支：目录在自定义标签处截断、UIntBase128 的前导零与超过五字节、cmap 版本不为 0、编码记录越过表、子表偏移越过表、格式 4 子表越过表、不支持的子表格式；格式 12 的重叠分组仍被接受（已知局限）。

**出口 × 选项对照**（jsdom 固定预期或独立 Intl 对照覆盖的分支；未列的组合未覆盖）：

| 出口 | 已覆盖的选项分支 | 未覆盖及理由 |
|---|---|---|
| `formatUSD` | 默认（阈值两侧、正负、紧凑）、`compact: false`、数字精度、`decimals`、`signDisplay: "always"` | 其他 `Intl` 透传选项：调用方未使用 |
| `formatPrice` | 默认市场精度、负数、极小值、现货上限、`compact`、`trimZeros`、显式 `decimals`、`style: "decimal"`（既有用例） | `trimZeros: false` 配显式 `decimals`：既有 `format.test.ts` 覆盖 |
| `formatLiquidationPrice` | 紧凑与非紧凑、正负、`style: "decimal"` | — |
| `formatToken` | 数字精度、`decimals` + `symbol`、`compact` + `symbol` | 字符串形式的 `symbol` 参数：既有 `format.test.ts` 覆盖 |
| `formatQuoteAmount` | 数字精度、选项对象（`compact` 两侧、正负、`compact: false`） | — |
| `formatPercent` | 默认、数字精度、`signDisplay`（`always`、`never`）、`compact` | — |
| `formatNumber` | 默认、数字精度、字符串精度、`compact`（阈值两侧） | — |
| `formatDecimalString` | 默认、`trimTrailingZeros` | — |
| `formatSlippageBps` | 普通、亚基点、低于显示下限、`lowerBound`、大值 | — |
| `markLeadingSign`、`isolateNumber` | 有符号、无符号、占位符；U+00A0、ASCII 空格、逗点、点 | — |

**第三轮「未被拦下」变异重跑**（V = `number-format-bidi` + `woff2-cmap`，S = `scripts/ci-workflows.test.mjs`，P = `number-bidi.pw.ts` 25 例，经端口 4311 的临时配置运行；每条结束恢复原文件，`git diff` 核对产品文件、styles.css、工作流与夹具无残留）：

| 变异 | 拦下它的断言 | 结果 |
|---|---|---|
| `quote-compact-group` | 报价手写预期；浏览器期望文本 | V 1 失败，P 9 失败 |
| `ci-disable-step`、`ci-filter-single` | CI 步骤断言 | S 各 1 失败 |
| `same-family-greek-escaped`（追加在样式表末尾） | 读不懂即失败（转义 at 规则）；浏览器进宽与「恰好一项」 | V 1 失败，P 25 失败 |
| `actual-other-webfont` | 读不懂即失败（转义 at 规则） | V 1 失败 |
| `geometry-moved-anchor-fixed` | 320px 发现的 `anchor` | P 7 失败 |
| `browser-dark-direct-320` | 320 深色用例的字体断言 | P 1 失败 |
| `cmap-no-stream-length`、`cmap-no-glyph-array-bound` | 对应损坏样本 | V 各 1 失败 |
| `browser-affix-wrong-language` | 整句文本 | P 12 失败 |

同名字体变异第一次插在样式表开头时浏览器侧仍绿：同描述符的后声明优先，开头的声明被原 Latin 面盖过，U+00A0 仍由原文件绘制；按复审的写法追加在末尾后 P 变红。

**门**：`pnpm check` 通过（1950 个文件）；`pnpm typecheck` 通过；数字与日期格式回归组加 `number-format-bidi`、`woff2-cmap` 与上次超时的三个文件 41 个文件 888 例通过；`number-bidi.pw.ts`（`CI=1`）在共享配置的 4179 端口被另一批次占用时未能启动，改经端口 4311 的临时配置（同一共享配置，只换端口，未提交）运行 25/25；`node --test scripts/*.test.mjs` 96/96；`memory:check` 通过、`memory:test` 12/12；`git diff --check` 通过；全量 `pnpm --filter @sairn/terminal test --maxWorkers=4` 860 个文件通过、1 个跳过（13961 例通过、1 例跳过），没有失败。双开关生产构建、`perf:startup` 与 Lambda/CSP 未运行：本提交不含进入产物的文件。

**更正（不改写原句）**：
- 第二轮记录在同一次全量运行里把 `chart-build-assets` 既写成「通过」又写成「摘要超时」：那次全量里它的源树摘要用例超时失败，单独重跑（`--testTimeout=30000`）通过。
- 第二轮记录里「false 态桌面运行时余量 979 字节，低于 1,000 报警线」是错的：手册（`docs/agent-handbook.md` 的发布预检一条）的报警条件是总量余量不足 1,000 字节，或任何其它预算余量不足 200 字节；桌面运行时属于其它预算，979 字节不构成报警。

### 第四轮复审后的收口（同日，第五个提交）

第四轮 gpt-6.2-sol 复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b1-round4-gpt-6.2-sol.md`，Git 忽略）：第三轮的六条发现都已关闭；本提交只改两个测试文件与文档。

- **格式化选项**：第三个提交的对照表把「其他 Intl 透传选项」写成调用方不用，这是错的（更正如下，不改原表）。逐个出口用脚本扫描生产源码（`apps/terminal/src`，不含测试）的全部调用及传入的选项键，结果与覆盖如下。新增固定预期（三种格式 × 英语与阿拉伯语）：Earn 手机统计的 `formatUSD(12345.67, { compact: true, minimumFractionDigits: 0, maximumFractionDigits: 1 })` 与阈值以下一例、抵押品的 `currencyDisplay: "narrowSymbol"`、现货成交量的 `formatQuoteAmount` 固定两位、带符号的报价、`formatToken` 的 `maximumFractionDigits`（低于默认最少五位时最少位数胜出，照现状钉住）与账本的 `0–8` 位、带符号的 token、资金费率四位、`formatNumber` 固定位数与带符号；报价紧凑阈值在恰好 `10000` 与 `-10000` 处各一条手写预期。

> 补注（第六个提交，第五轮复审；下表不改）：这张表按生产调用点采样，不是出口 × 选项的穷举。「全部有固定预期」只指表中列出的键各有至少一条固定预期，不指每种取值或组合；第五个提交时账本八位、推荐 `maximumFractionDigits: 8`、`formatPercent` 的 `signDisplay: "auto"` 与四位补零、`formatUSD`/`formatQuoteAmount` 的 `0` 位小数都还没有能拦下变异的预期，已在第六个提交补上。已知缺口：订单通知的 `maximumSignificantDigits: 8`（`order-notification-copy.ts`）不经过本表的出口，由既有 `order-notification-copy.test.ts` 覆盖，本批没有为它补三种格式的预期；`currencyDisplay: "narrowSymbol"` 在 `en-US` 基底下与默认写法相同，删掉它在输出上看不出，预期只证明输出不变；单独给 `maximumFractionDigits`（不给最少位数）的 `formatPercent`、`formatNumber` 等组合，以及本表没有列出的任何 Intl 选项，都不在保证内。

| 出口 | 生产调用传入的选项键 | 覆盖 |
|---|---|---|
| `formatUSD` | 数字精度、`compact`、`decimals`、`minimumFractionDigits`/`maximumFractionDigits`（Earn、组合图表）、`signDisplay`、`currencyDisplay`（抵押品） | 全部有固定预期 |
| `formatPrice` | `szDecimals`、`marketType`、`style`、`decimals`（`getMarketPriceFormatOptions`）、`compact`（强平价内部） | 全部有固定预期 |
| `formatLiquidationPrice` | `style` | 有 |
| `formatToken` | 数字精度、`symbol`、`decimals`、`maximumFractionDigits`（推荐）、`minimumFractionDigits` + `maximumFractionDigits`（账本）、`compact`、`signDisplay`（TWAP 成交、资金合计） | 全部有固定预期 |
| `formatQuoteAmount` | 数字精度、`decimals`、`compact`、`minimumFractionDigits`/`maximumFractionDigits`（行情概览）、`signDisplay`（平仓、分享） | 全部有固定预期 |
| `formatPercent` | 数字精度、`decimals`、`signDisplay`、`minimumFractionDigits`/`maximumFractionDigits`（资金历史、资金对比） | 全部有固定预期 |
| `formatNumber` | 数字精度、`decimals`、`minimumFractionDigits`/`maximumFractionDigits`、`signDisplay`（行情概览、代币选择）、`compact` | 全部有固定预期 |
| `formatDecimalString` | `trimTrailingZeros` | 有 |
| `formatSlippageBps` | `lowerBound` | 有 |

扫描只按对象字面量的键名统计；以变量传入的选项（`...options`、`LEDGER_FORMAT_OPTIONS`、`fundingTotalFormat`、`FUNDING_COMPARISON_RATE_FORMAT`、`getMarketPriceFormatOptions`）已逐个打开源码核对其键。

- **WOFF2 损坏样本**：原来六个输入合在两个用例里、断言只匹配 `/reserved transform/u`，`loca` 的样本可以被 `head` 的同类错误「代答」。现拆成各自命名的用例，每条断言匹配完整错误文本（含表名与版本）；`glyf`、`loca`、`head` 的变换版本样本改用只有一张表的最小目录（`singleTableWoff2`，另有一条用例证明它本身可读）。各输入钉住的分支：头部长度、压缩数据越界、签名、短头、UIntBase128 溢出、`glyf` 保留版本 1 与 2、`loca` 保留版本 2、`head` 保留版本 2、`head` 未定义变换、解压长度与目录不符（真实文件少 1 字节、单表目录多声明 1 字节）、格式 4 段数组过短、格式 4 字形越过 `maxp`、格式 4 非零 `idRangeOffset` 越过子表、格式 12 字形越过 `maxp`、格式 12 反向分组与越过 10FFFF、格式 12 长度装不下分组。
- **变异重跑**（`number-format-bidi` + `woff2-cmap`；每条结束恢复原文件，`git diff` 核对无残留）：`usd-drop-mobile-precision` 被三种格式的逐分支固定预期拦下（3 例失败，Earn 手机统计一行）；`quote-threshold-exclusive` 被三种格式的报价手写预期拦下（3 例失败，恰好 `10000` 一行）；`cmap-loca-reserved` 被「只有 loca 一张表」的用例拦下（1 例失败）。
- **登记为已知边界（只改文档，不补测试）**：CI 断言不保证矩阵 `exclude`、`--project` 选择、共享配置的 `testIgnore` 没有排除该用例，不保证命令没有被 shell 短路，带引号的 `"if"` 键会被逐行读取漏掉；字体读数不保证同名且进宽相同的替换字体，转义检查只覆盖 `apps/terminal/src/styles.css`、不覆盖它导入的样式表，进宽断言依赖两个空格在同一行；320 深色只采样了阿拉伯语 + 法式一格。规则 14 已按此改写。
- **更正（不改写原句）**：上文「验证与限制」里把 desktop runtime 余量 993 字节（以及基线 1,002 字节）称作报警，按手册发布预检一条（总量余量不足 1,000 字节，或任何其它预算余量不足 200 字节）不构成报警；与第四个提交对 979 字节的更正相同。
- **门**：结果见交付报告。全量 Vitest、双开关生产构建与 Lambda/CSP 未运行：本提交只改两个测试文件与文档，上一个提交已跑过干净的全量 Vitest（860 个文件通过、1 个跳过）。

### 第五轮复审后的收口（同日，第六个提交）

第五轮复审（总控转述）：本提交只改测试与文档，不改产品文件、工作流与 `scripts/ci-workflows.test.mjs`。

- **新增固定预期**（`number-format-bidi.test.tsx` 逐分支表，三种格式 × 英语与阿拉伯语）：账本 `formatToken(1234.56789123, { compact: false, minimumFractionDigits: 0, maximumFractionDigits: 8 })` → `1,234.56789123`，超过八位的 `1234.567891235` → `1,234.56789124`；推荐 `formatToken(…, { symbol: "HYPE", maximumFractionDigits: 8 })` 同两例带 ` HYPE`；`formatPercent(0.000123, { signDisplay: "auto", 四位 })` → `0.0123%`，`0.00012` 四位 → `+0.0120%`，`0.0000123456` 四位 → `+0.0012%`；`formatUSD(1234.567, { 0 位 })` → `$1,235`，`formatQuoteAmount(1234.567, "USDH", { 0 位 })` → `1,235 USDH`。`formatToken` 的 `maximumFractionDigits: 2` 仍显示五位，照现状钉住，未改。
- **阈值相等**：`vaults-domain.test.ts` 加 `formatVaultCompactUsd("1000")` → `$1K` 与 `"999.99"` → `$999.99`；`orderbook-rows.test.ts` 新用例在 85px 盘口取恰好 `10000` → `10K`、`9999` → `9,999`。
- **测试自带分隔符**：逐分支表的期望改由测试内的 `EXPECTED_SEPARATORS`（法式分组写成 `String.fromCodePoint(0xa0)`）换写，不再读生产的 `numberSeparatorsByFormatLocale`，生产表退回 U+0020 时该表自己会失败。
- **WOFF2 断言粒度**：`woff2-cmap.test.ts` 的全部错误断言改成首尾锚定的正则（`/^…$/u`），签名与短头拆成两个用例。上一节「每条断言匹配完整错误文本」在第五个提交时实际是子串匹配，错误文本后面多出内容也会通过；本提交起才是整句匹配。
- **变异**（`number-format-bidi`、`woff2-cmap`、`vaults-domain`、`orderbook-rows` 四个文件；每条结束恢复原文件，`git status` 核对只剩本提交的四个测试文件改动）：`token-drop-max-only-above-five`（`maximumFractionDigits > 5` 时丢弃）、`referral-drop-max`（未给最少位数时丢弃最多位数）、`percent-drop-auto`、`percent-drop-four-without-sign`、`usd-drop-max-zero`、`quote-drop-max-zero` 各被三种格式的逐分支固定预期拦下（每条 3 例失败）；`vault-threshold-exclusive`（`gte` → `gt`）被 `vaults-domain` 的「sums and formats financial strings with Big.js beyond JavaScript precision」拦下；`book-threshold-exclusive` 被新的 85px 用例拦下；`fr-group-ascii`（只跑逐分支表，`-t "writes every compact, signed"`）被法式一格拦下；`head-error-suffix`（错误文本后加 ` version 1`）被「refuses transform version 1 on a table that has no defined transform」拦下。
- **门**：结果见交付报告。浏览器规格、全量 Vitest、双开关生产构建未运行：本提交只改测试与文档，不改产品与样式。

### 第六轮复审后的收口（同日，第七个提交）

第六轮 gpt-6.2-sol 复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b1-round6-gpt-6.2-sol.md`，Git 忽略）结论「需小修后通过」，三条 B1、一条 C。本提交只改测试、浏览器夹具与规格、文档。

- **带分组部件的紧凑记法**：此前的紧凑样本（`12.35K`、`1 234,56 USDH`）都不产生 `group` 部件，只在紧凑记法里把 U+00A0 换回 U+0020 的变异全绿。jsdom 新增「writes the group part of compact notation past the largest unit」：`1e16` 经 `formatNumber`（`10,000T`）、`formatUSD`（`$10,000T`）、`formatToken`（`10,000.00T ETH`）、`formatQuoteAmount`（`10,000.00T USDH`），三种格式 × 英语与阿拉伯语逐一手写，法式分组 U+00A0。浏览器夹具加样本 `number-compact-grouped`（`formatNumber(1e16, { compact: true })`），规格比对其文本，并另断言单独和句中两处的码位序列、数字段可视顺序，单独时整段可视顺序；样本数随之 22 → 24（非对照）、26（含对照），句子行 12 → 13。
- **四位百分比的进位**：原样本 `0.0000123456` 在舍入与截断下都是 `+0.0012%`；新增 `0.00001256` → `+0.0013%`（末位必须进位）。
- **账本走真实 helper**：新增「writes ledger amounts and fees through the ledger helpers with eight decimals」，经 `formatAccountLedgerAmount` / `formatAccountLedgerFee` 与真实的 `LEDGER_FORMAT_OPTIONS`：金额 `1234.56789123` → `+1,234.56789123 USDC`（阿拉伯语带前导 U+200E），费用 `1234.567891235` → `1,234.56789124 USDC`，三种格式手写。规则 14 点名 `LEDGER_FORMAT_OPTIONS` 的一句已同步。
- **更正（不改写原句）**：第四轮一节的补注说订单通知的 `maximumSignificantDigits: 8`「不经过本表的出口」，这是错的：它经由表中的 `formatPrice` 与 `formatToken`（`order-notification-copy.ts`）。应为：该选项组合未列在本表，由既有的 `order-notification-copy.test.ts` 覆盖。
- **变异**（每条结束恢复原文件，`git status` 核对产品文件无残留）：`fr-compact-ascii`（`formatNumberParts` 在 `notation: "compact"` 且分组为 U+00A0 时写 U+0020）在 jsdom 被 fr-FR 的紧凑分组用例拦下（1 例失败），在浏览器（`CI=1`，临时配置只把端口换成 4311，跑完删除）被全部 9 个 fr-FR 用例拦下，首个失败断言是 `number-compact-grouped (bare) text`（期望 U+00A0、读到 U+0020）；`percent-round-only-truncate-typed`（四位、未给 `signDisplay` 时加 `roundingMode: "trunc"`）被三种格式的逐分支表拦下（3 例失败，`+0.0013%` 一行）；`ledger-callsite-max`（`account-ledger-format.ts` 的上限 8 → 5）被三种格式的账本 helper 用例拦下（3 例失败），账本既有两文件仍全绿。
- **门**：结果见交付报告。全量 Vitest、双开关生产构建未运行：本提交只改测试、夹具、规格与文档，不改进入产物的文件。

### 第七轮复审后的收口（同日，第八个提交）

第七轮 gpt-6.2-sol 复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b1-round7-gpt-6.2-sol.md`，Git 忽略）结论「需小修后通过」，一条 B1、一条 C；十种分隔符与顺序回退全部被拦下。本提交只改浏览器规格与文档。

- **紧凑样本读完整原始文本**：`measure` 原来只读 `element.firstChild`，并在写入 `logical` 前跳过方向控制符，紧凑样本的码位断言取自这份结果；复审在句中样本前插入 U+200E、或追加第二个文本节点 `" 19"`，断言都通过。现在 `measure` 另外读出元素完整的 `textContent`（`raw`）与子节点数；`expectCompactGroupedSample` 对单独与句中两处比对 `raw` 的码位（手写，不过滤控制符）并要求恰好一个子节点；共用的 `expectSamples` 对每个数字样本要求恰好一个子节点。其它样本的文本与码位仍按那个文本节点过滤方向控制符后比对，规则 14 已写明。
- **注入**（只在 320 深色法式阿拉伯语用例里、`open` 之后临时插入一段 `page.evaluate`，跑完恢复规格文件；`CI=1`，临时配置只把端口换成 4312，跑完删除）：`raw`（在句中紧凑样本的文本节点开头 `insertData(0, U+200E)`）被「sentence: code points of the whole raw text」拦下（读到多出的 8206）；`split`（向同一元素 `appendChild(document.createTextNode(" 19"))`）被共用检查「number-compact-grouped (sentence) is a single text node」拦下（期望 1、读到 2）。注入前后整份规格 25/25 通过。
- **更正（不改写原句）**：上一节说旧样本 `1 234,56 USDH` 不产生 `group` 部件，不对：它的输入 `1234.56` 低于紧凑阈值，走普通记法，有分组部件。准确的说法是：旧样本没有覆盖「紧凑记法实际产生分组部件」的情况。
- **门**：结果见交付报告。Vitest 本轮未改，未重跑。

## 后续与替代关系

- 浏览器夹具样本区的独立裁切检查（目前 `findLayoutIntegrityIssues` 只读成交行；第七轮复审的范围外建议）。
- 整数账本金额的零位小数显示（`LEDGER_FORMAT_OPTIONS` 最少 0 位，整数金额不带小数，是否要固定位数需另行决定；第七轮复审的范围外建议）。

- 格式化出口 × 选项分支的系统性回归覆盖：目前的固定预期按生产调用点采样（见第四轮一节的补注），需要另行设计按出口与选项组合生成的回归表，并处理 `formatToken` 的 `maximumFractionDigits` 低于五位时被最少位数压过的现状是否要改。

- 句子里的 `$` 与单位位置（W2/AN 根因）：需要在组件层用 `<bdi dir="ltr">` 或 `isolateNumber` 隔离，越出本批文件边界，未改；候选位置是没有自带隔离、在阿拉伯文句子中嵌入金额的展示面。
- `10,000 USDC` 一类「数字 + 单位」在从右到左的行里单位排左侧，三种格式都一样，是否要求单位在右侧需要设计决定。
- （已在第二个提交补跑，见上文「复审后的修补与补跑」）图表库取到后补跑：`tradingview-chart` 全部用例、`chart-*` 契约、`typecheck`、两份生产构建、`perf:startup`、`build:lambda` 与 `verify-chart-build`，并在真实 widget 里看 U+00A0 分组的价格轴。
- （已在第二个提交处理：加入 `slider-browser.yml`）`number-bidi.pw.ts` 还不在 CI 的浏览器清单里（`.github/workflows/slider-browser.yml` 按文件列出用例，且 `scripts/ci-workflows.test.mjs` 钉住结构）；加入清单越出本批文件边界，留给总控决定。
- `portfolio-overview` 320px 中文卡片标题超出 2.266px 是基线已有的失败（复审在基线与待审两侧都读到 3/4），需另行处理。
- 带分组的金额复制后无法原样粘贴回数量与提现输入框（复审读数，基线已如此），需要另行约定分组粘贴的语法和校验层。
- 280px 的成交行里超长数量已有裁切（基线已如此）。
- desktop runtime 包体余量已不足 1,000 字节（基线已如此）。
- CI 的通用防线：校验浏览器回归两个分片实际收集到的用例并集包含每个应跑的规格（矩阵 `exclude`、`--project`、`testIgnore`、shell 短路都会让整片或整个项目静默跳过，不是本批独有的问题）。
- WebKit 的句子测量需要换一种不依赖单字符 Range 的读法（例如逐字符 `getClientRects()` 取首个矩形）后再纳入验收；Firefox 需安装对应 Playwright 版本后补跑。
