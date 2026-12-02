<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-p43-i18n-cross-review",
  "date": "2026-12-01",
  "title": "p43 七语交叉复核与最终修复方案",
  "kind": "task",
  "status": "verified",
  "topics": ["i18n-runtime"],
  "summary": "Gemini 4 Neon 按默认 high 强度交叉复核 p42 到 p43 的七语交付，确认两项 P1 测试覆盖缺口：已连接顶栏与有数据账户表格、下单表单窄控件与热切换。维持撤回 SEO P1。记录最终修复方案及验收条件，尚未实施。",
  "thread": { "id": "8c2b79b1-9a6b-4bbf-821a-689e2ab961d0", "title": "协调模型修复并扩展项目语言" },
  "baseCommit": "ebb8dbe911637eff3f5ddb4eca6e798aa070310f",
  "commits": ["13ec6b9d939449920e60952b6c8a343719fcb9c3"],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-11-26-terminal-seven-new-languages.md" },
    { "path": "docs/work-memory/sessions/2026-11-28-account-tables-locale-overflow.md" },
    { "path": "docs/work-memory/sessions/2026-11-29-terminal-visual-audit-batch-2.md" },
    { "path": "docs/work-memory/sessions/2026-11-30-cloudfront-release-p43.md" },
    { "path": "docs/i18n-presentation.md" },
    { "path": ".github/workflows/slider-browser.yml" },
    { "path": "apps/terminal/tests/browser/top-nav-connected.pw.ts" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.browser.tsx" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.fixture.tsx" },
    { "path": "apps/terminal/tests/browser/desktop-order-entry-layout.pw.ts" }
  ],
  "supersedes": []
}
-->
# p43 七语交叉复核与最终修复方案

状态：只读交叉复核完成，修复待实施。范围为终端新增界面语言及相关回归测试。

## 背景与范围

审计基线 `cloudfront-2026-11-15-p42`（`ebb8dbe911637eff3f5ddb4eca6e798aa070310f`），目标 `cloudfront-2026-11-30-p43`（`13ec6b9d939449920e60952b6c8a343719fcb9c3`）。新增界面语言为 `ko`、`zh-TW`、`vi`、`tr`、`ru`、`pt`（巴西葡语）、`id`。

运营方要求用 Gemini 4 Neon 对修正后的报告做一次只读交叉复核。2026-12-01，经 T3 的 Antigravity 提交 `gemini-4-neon` 复核任务，使用模型目录的默认强度 `high`。子任务核对发布提交并返回结论，本文是对其结果和 Codex 源码复核的整理。归档分支从 `origin/main` 的 `9a1b4e8e` 建立，该提交与 p43 之间的树差异只有[发布记录](2026-11-30-cloudfront-release-p43.md)。

## 结论与依据

**`REJECT`，0 项 P0、2 项 P1。** 两项均是已证实的 CI 覆盖缺口。此次只读复核没有获得 p43 现行界面溢出、草稿丢失或协议值变化的实测证据。Gemini 认可 SEO P1 的撤回，未提出独立的新 P0 或 P1。

### P1-1　已连接顶栏和有数据账户表格缺少七语 CI 回归

- **已连接顶栏。** `TOP_NAV_CONNECTED_MATRIX=full` 包含全部维护语言。CI 未启用它，使用只含 `en/es/fr` 的默认用例。测量程序把 `truncated` 写进 JSONL，断言覆盖间距、重叠、视口和折行，未使用裁切字段。只裁掉按钮内文字且盒子仍正常时，CI 可以通过。初次俄语验证曾在 1380px、钱包已连接且可存款的情况下测到 −7.8 至 9.7px 间距，缩短排行榜译文后通过。 [CI 第 124–130 行](../../../.github/workflows/slider-browser.yml) · [顶栏第 11–38、131–144、250–274 行](../../../apps/terminal/tests/browser/top-nav-connected.pw.ts) · [七语实测记录第 427–428 行](2026-11-26-terminal-seven-new-languages.md)
- **有数据账户表格。** 专用套件已用真实目录覆盖 14 种语言，包含桌面 1440／1100px、有展开卡片的手机 390px，以及 320／375／390px 的持仓盈亏。共用 Playwright 配置排除该套件，专用配置未被工作流调用。此前越南语等曾在持仓操作列超宽，葡语部分成交列还做过缩窄列宽的变异验证。当前缺陷是测试未进 CI。 [共用配置第 10–22 行](../../../apps/terminal/tests/browser/playwright.config.ts) · [账户表格第 15–22、534–584 行](../../../apps/terminal/tests/browser/account-tables.pw.ts) · [账户实测与变异记录第 49–54、107 行](2026-11-28-account-tables-locale-overflow.md)

**影响修法的证据。** `UserMenu` 有意限制账户标识宽度并加省略号。顶栏字体探测不传文本，只会显式请求拉丁子集。p43 纳入全局 IBM Plex Sans 后，历史记录明确留下了账户表格的 Linux 读数缺口。 [账户标识第 279–293 行](../../../apps/terminal/src/components/trade/header/user-menu.tsx) · [字体探测第 211–214、230–235 行](../../../apps/terminal/tests/browser/top-nav-connected.pw.ts) · [字体切换及 Linux 待验证第 37–45、156–158 行](2026-11-29-terminal-visual-audit-batch-2.md)

**最终修复方案**

1. **顶栏**：复用现有夹具和阈值。在默认 CI 保留现有用例，增列七语的长邮箱、可存款、配对开启场景，覆盖 1379／1380px、1150／1151px 及 1001px。等待目录生效，并用 `fontTextForLocale(locale)` 加载越南语、土耳其语、俄语的指定子集。保留间距、重叠与出屏断言，用现有裁切读数或布局完整性探针断言关键文案完整并在失败时截图。按账户标识节点登记有意省略。 [字体样例](../../../apps/terminal/src/lib/fonts/font-readiness.ts) · [布局完整性探针](../../../apps/terminal/tests/browser/layout-integrity.ts)
2. **账户表格**：在浏览器工作流增加单独并行的 `account-tables` job，复用专用配置与现有 14 语夹具，按测试用例分两个分片。现有主浏览器 job 已有 25 分钟超时设置，单独运行可避免累加到原有分片。给 CI 契约增加对专用配置调用和分片参数的断言。 [浏览器工作流第 26–41 行](../../../.github/workflows/slider-browser.yml) · [专用配置](../../../apps/terminal/tests/browser/account-tables.playwright.config.ts) · [CI 契约](../../../scripts/ci-workflows.test.mjs)

**验收。** 在 `ubuntu-24.04` 的 Chromium 上首跑并记录 CJK 等系统字体的实测结果，只为确有设计依据的差异登记精确例外。日志应显示七语顶栏场景和全部账户表断言均执行。临时给一个顶栏标签制造裁切，缩窄一个已测账户列，确认各自失败后撤回变异。记录分片耗时。

### P1-2　下单表单的七语选中态和热切换未受回归保护

手机与桌面下单 CI 共用的夹具只加载英文和简体中文，保证金模式固定为 `cross`，`switchMarginMode` 为空实现。CI 既漏掉七语的高级订单选中标签，也漏掉了逐仓显示状态。另一个覆盖在位切换和草稿的桌面用例只切英中，且未被工作流选中。俄语逐仓旧译（92px 文字、53px 按钮）和巴西葡语市价旧译都有修正前的超宽读数。 [下单 CI 第 70–95 行](../../../.github/workflows/slider-browser.yml) · [夹具第 90–95 行](../../../apps/terminal/tests/browser/mobile-trade-all-orders.fixture.tsx) · [保证金夹具第 119–145 行](../../../apps/terminal/tests/browser/mobile-trade-all-orders.browser.tsx) · [手机第 343–359、387–410 行](../../../apps/terminal/tests/browser/mobile-trade-all-orders.pw.ts) · [桌面第 289–307 行](../../../apps/terminal/tests/browser/desktop-order-entry-layout.pw.ts) · [草稿用例第 323–391 行](../../../apps/terminal/tests/browser/trade-panel-all-orders.pw.ts) · [窄控件实测第 427、437 行](2026-11-26-terminal-seven-new-languages.md)

现有目录完整性契约覆盖七语，响应式契约检查下单组件的 Lingui 依赖。订单簿等也已有七语浏览器场景。这里的 P1 依据是下单界面选中态布局和真实目录切换在该 CI 配置里缺少直接验证。 [目录完整性第 1091–1134 行](../../../apps/terminal/src/lib/tests/catalog-completeness-contract.test.ts) · [响应式契约第 67、110 行](../../../apps/terminal/src/lib/tests/i18n-reactivity-contract.test.ts) · [终端本地化契约](../../i18n-presentation.md)

**最终修复方案**

1. **夹具**：扩展已接入 CI 的 `mobile-trade-all-orders` 夹具，让测试以状态切换 `cross`／`isolated`。加一个紧凑的语言入口调用实际 `dynamicActivate`，复用真实目录和字体等待。保留原有英中全订单用例。使用稳定的订单枚举或组件槽定位，断言另从目录取目标译文，避免维护七份手写字典。
2. **布局**：七语分别覆盖手机 375px 和紧凑桌面 1001px，包含所选逐仓与长触发单。手机 320px 加测已知较长的 `ru/pt/tr/vi`，桌面 1400px 加测高级订单控件。复用已有几何、命中区和文本探针。对达到已设计省略条件的订单标签，核对完整可读名称、可用宽度和下拉箭头的命中范围。
3. **热切换**：在手机和桌面各填一次限价或 TWAP 草稿，切遍七语再切回英文。断言目标语可见标签和可访问名称、原输入节点仍挂载、原数字字符串和已选订单类型等协议值一致。切换过程不新增提交。若检查提交参数，只向已有夹具捕获器提交一次，不发送真实请求。

**验收。** 把布局与热切换拆为可分片用例，在两个浏览器分片中与现有用例一起通过。故意延长逐仓译文或以 locale 为 key 强制重挂载表单，应分别触发裁切和草稿断言，撤回变异后恢复通过。

### 撤回原 SEO P1

七语交付范围为终端界面。两版的终端 SEO 生成、配置和 sitemap 相同，单一交易 URL 延续 p42 的路由设计。Hyperliquid 与 dYdX 的线上交易页也使用单一 URL 的客户端语言偏好。p43 静态壳 `lang="en"` 与交易 Open Graph `zh_CN` 仍并存，原报告的这项观察保留。多语分享预览或独立索引需有单独的交付目标。 [七语范围第 37 行](2026-11-26-terminal-seven-new-languages.md) · [交易 SEO 配置第 5–29 行](../../../apps/terminal/src/config/seo.ts) · [Hyperliquid 交易页](https://app.hyperliquid.xyz/trade/HYPE) · [dYdX 交易页](https://dydx.trade/trade/BTC-USD) · [Google 本地化页面指南](https://developers.google.com/search/docs/specialty/international/localized-versions)

## 验证与限制

- 通过 `git rev-parse` 解析发布标签，以 `git show`、`git grep` 和 `git diff` 读取目标提交的关键源码、矩阵、夹具、工作流及记录。Gemini 返回的顶栏仿真文件后缀写成 `.ts`，Git 树中的原件是 `top-nav-connected.browser.tsx`。Codex 核对了这个路径及逐仓、CI spec 选择和字体的补充证据。
- 归档基线 `9a1b4e8e` 的 CI 配置与 p43 相同，`node --test scripts/ci-workflows.test.mjs` 通过 22/22。这些现有静态断言覆盖的是工作流结构。首次审计的七语目录、目标发布产物与外部站点检查仍以原报告范围为准。本轮未运行生产构建、浏览器、线上下单或母语审校。
- Gemini 复核未取得 Git 外的本地截图、一次性测量脚本、历史 CI 运行日志或私有图表资源。本文引用的像素值均来自仓库工作记录。

## 后续与替代关系

实施时按上面的验收条件补测试及相应 CI 调用，记录实际通过的 SHA。本记录替代本任务对话中的原 SEO P1 判级。先前工作记忆里的发布与实测记录继续作为各自版本的历史证据。
