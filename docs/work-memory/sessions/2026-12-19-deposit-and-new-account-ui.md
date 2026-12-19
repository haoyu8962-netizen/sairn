<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-19-deposit-and-new-account-ui",
  "date": "2026-12-19",
  "title": "双端入金方式分组和待入金新账户概要",
  "kind": "task",
  "status": "verified",
  "topics": ["account-funding", "wallet-onboarding"],
  "summary": "运营方采纳精简方案。只改入金抽屉、方式列表和已核实为空的新账户概要，保留现有资金与签名条件。",
  "thread": null,
  "baseCommit": "21806ca903e86e56c3cde26af22006121d884d8a",
  "commits": ["712bed42a45070bdf50ef2345de2c70f3ae64fa2"],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-19-deposit-and-new-account-ui-review.md" },
    { "path": "docs/account-overview.md" },
    { "path": "docs/mobile-data-presentation.md" },
    { "path": "docs/desktop-grid-layout.md" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "CHANGELOG.md" },
    { "path": "apps/terminal/src/domain/trade/account-overview.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-account-balances.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-account-overview.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-account-overview-labels.ts" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-account-view.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/account-panel.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/deposit/deposit-method-chooser.tsx" },
    { "path": "apps/terminal/src/components/trade/components/funds-modal-shell.tsx" },
    { "path": "apps/terminal/src/lib/tests/account-overview.test.ts" },
    { "path": "apps/terminal/src/lib/tests/new-account-summary.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/deposit-modal-host.test.tsx" },
    { "path": "apps/terminal/tests/browser/account-actions.pw.ts" },
    { "path": "apps/terminal/tests/browser/account-actions.browser.ts" },
    { "path": "apps/terminal/tests/browser/account-actions.fixture.tsx" }
  ],
  "supersedes": []
}
-->
# 双端入金方式分组和待入金新账户概要

## 背景与范围

运营方采纳[上轮评估](2026-12-19-deposit-and-new-account-ui-review.md)的精简方案，要求桌面和手机一起实施。沿用独立工作树，基线为该评估的提交，产品基线仍为 p46 的 `8be6c09e5`。未取得任务标识。

## 结论与依据

- 两个入金入口共用一组底色，标题和说明随内容换行。桌面保持 448px，宽屏入金抽屉居中并限制到 608px，加载与转账步骤共用宽度，避免切换时关闭键左右移动。提款、跨链与全局弹层保持原样。
- 账户概要复用首次引导状态和现有余额流。资金分类只判断有无正数，显示真实零还须确认来源、时效、逐项精确为零和无仓位。继续展示五个风险占位会掩盖已确认的零，全部填零会虚构比率。仅在符合条件时改成账户价值和持仓说明。沿用原按钮及其可用性。

## 验证与限制

- 基线实测。新加的账户模型和双端挂载用例有 13 例在改动前失败，原有 13 例通过。960px 宽下，浏览器测试旧实现读到 960px 弹层，预期 608px。首版实现后这两份 Vitest 文件 26 例通过，首轮浏览器 9 例通过。首次类型检查指出 SDK 三个可选现货字段的类型含 `undefined`，收紧为在运行时校验输入类型，复跑通过。
- 中间版本。两端共用模型和翻译，分别保留原有标题层级与布局。15 个相关 Vitest 文件 955 例通过。macOS WebKit 首轮 7 例中 2 例未按测试预期从第一个按钮移到第二个。独立的两个原生按钮加输入框复现了同样行为，Tab 跳到输入框，Option + Tab 移到第二个按钮。按平台使用默认按钮导航键后，WebKit 22 例通过，未改产品键盘行为。
- 复查实图发现简中说明的「付款」拆行，调整简繁中文的付款方式与到账位置说明，保留第三方、银行卡、银行转账与网络。另补核实现货维持保证金后可用量、仓位数组和缺失的全 DEX 数组。此版 Chrome 选跑 56 例通过。终端全量 Vitest 14,834 例通过，默认跳过 1 例 WebSocket 长测。
- 触屏复查。临时用例首轮 9 例通过，Chrome 的 320、390、960px 三例点在分隔线上方 3px 时误触下方购币。390px 模拟触屏下，分隔线上方 5、3、1px 的坐标按 DOM 命中上方转账按钮，实际点击却被吸附到下方按钮的分隔线。分别试过去掉伪元素和仅让它忽略指针事件，两者都消除复现。保留细线，使用 `before:pointer-events-none`，将上下各 3px 的触屏模拟加入 `account-actions.pw.ts`。新增用例在 Chrome 上先失败，修正后通过。Chrome 与 WebKit 的临时触屏用例复跑 12 例通过，Chrome 正式选跑 57 例通过。只对本地模拟入口计数，不接触支付服务。
- 补查长译文与安全区。桌面测试页的 `desktop-terminal-grid` 类原在网格外层，阿拉伯语下 1001、1366、1600px 的摘要在屏幕外。对照 `MainWorkspace`，将测试页的类移至同一 `Responsive` 组件，补从右到左的可见性断言。未改产品网格。保留项目通用按压过渡，入金行的按下背景使用 `bg-fill-press`，避免深色主题下和底色同为 `--fill-weak`。

### 交付版本

验证对象为 `21806ca90` 上本记录随附的改动。运行环境为独立工作树、Node 22.15.0 和 pnpm 10.21.0，依赖由前一轮离线冻结安装，使用已有检出的本地图表库。测试日志及截图放在本地忽略目录 `.worklog/2026-12-18/deposit-account-implementation/`。

- 分隔线修正后再次运行 `pnpm --filter @sairn/terminal test --maxWorkers=4`，893 个文件、14,834 例通过，`websocket-soak.test.ts` 按配置跳过 1 例。全量运行中将同一按压样式改用共享常量拼合，调整了浏览器测试页的网格类位置。最终版本重新运行 `pnpm typecheck`、`pnpm exec biome check --staged --no-errors-on-unmatched`（覆盖 11 个文件）和 `pnpm --dir apps/terminal exec vitest run --maxWorkers=2` 相关 15 个文件，类型、格式检查通过，955 例通过。未更改测试跳过条件。
- `pnpm i18n:extract`、`pnpm i18n:compile` 通过。逐个核对两处 UI 的 8 条现用文案，14 个目录共 112 组都有译文。提取器的总缺失数含历史废弃条目，未改无关翻译。
- Chrome 临时布局复跑 9 例通过。320、390、1001、1366、1600px 各检查 14 种语言，概要可滚动到完整可见，文字没有溢出、重叠或换语言导致的区块重挂。模拟 390、568、844、960px 视口的安全区，短边横屏左右 26、14px 时抽屉宽 528px，960px 左右 51、22px 时抽屉宽 608px、左侧 190.5px。底部留白生效，选择转账后关闭键横坐标不变。
- 最终 `pnpm --dir apps/terminal exec playwright test --config tests/browser/account-actions.playwright.config.ts` 按场景选跑，Chrome 57 例、WebKit 23 例通过。覆盖空账户和已有账户切换、金额和按钮位置、焦点、触屏、转账返回和短屏滚动。两端入口在 320、390、960、1363px 下均检查 14 种语言和两类钱包。浏览器测试模拟账户和资金数据，原始快照判定由领域及挂载测试验证。
- 两个浏览器使用模拟邮箱钱包、无提示与安全区为零的测试页。按 1363、390、960px 视口顺序，弹层实际宽 448、390、608px，选项最宽 576px，简中自然高度 246、244、228px，英文 262、278、244px。上轮静态基线的简中高度分别为 266、264、244px。1600px 桌面概要含分隔线与内边距高 103px，390px 手机概要高 108px。读数只用于这些样本，不固定高度。
- 在不含终端本地环境文件的工作树按[固定构建参数](../../terminal-performance-baseline.md#reproduction-protocol)执行 `pnpm --filter @sairn/terminal build` 和 `pnpm --filter @sairn/terminal perf:startup`。配对、助手与助手自动执行开关全关及全开都通过，未调整预算。以下为 gzip 字节，记录绝对读数，未用不同构建身份的差值推算本次改动成本。

| 构建 | 客户端总计 | 静态交易启动 | 手机启动增量 | 桌面启动增量 |
| --- | ---: | ---: | ---: | ---: |
| 上限 | 3,840,876 | 1,712,290 | 126,127 | 216,089 |
| 固定参数，全关 | 3,833,860 | 1,704,716 | 125,331 | 215,559 |
| 固定参数，全开 | 3,839,094 | 1,707,638 | 125,328 | 215,769 |
| 本地模拟 CI 构建标识，全开 | 3,839,211 | 1,707,659 | 125,333 | 215,775 |

桌面启动增量余量较小，另用提交前的完整基线哈希、`ci-20261219001-1` 和构建时钟复跑全开配置，本地通过。客户端总量还余 1,665 字节，桌面启动增量还余 314 字节。没有运行远端 CI。

原样运行 `pnpm memory:check` 仍与上轮相同，[历史记录](2026-12-07-website-wave2-main-sync.md)引用了已删除的 `apps/website/scripts/content-rules/protocol-use.mjs`，报 `ENOENT`。临时取回 `4a9d304d6^` 的该文件，`pnpm memory:index` 和 `pnpm memory:check` 通过，随即移除该文件。未修改旧记录或官网代码。`pnpm memory:test` 12 例通过，`git diff --cached --check` 通过。

### 推送前复核

运营方要求推送并向 `main` 开 PR。上面的交付验证对应 `712bed42a`。推送前只读审查发现，普通现货余额与仓位都为空时，单独存在的托管余额仍可能让界面显示为零。锁定 SDK 的 `SpotStateEvent.spotState` 引用 `SpotClearinghouseStateResponse`，其中 `evmEscrows` 可选。用含非零托管余额的模拟快照复现，账户模型、桌面和手机各 1 例失败，另 25 例通过。

修正仅用于概要的空账户判定。字段省略或数组为空时仍按原条件核实，存在托管项时还要求每笔金额有效且精确为零。保留全部原有资金分类、估值、签名及操作权限。修正后 `pnpm --dir apps/terminal exec vitest run` 选跑 `account-overview.test.ts` 与 `new-account-summary.test.tsx` 28 例通过，`pnpm typecheck` 和 `pnpm check` 通过。

在 `712bed42a` 加上述修正上复跑 `pnpm --filter @sairn/terminal test --maxWorkers=4`，14,836 例通过，默认跳过 1 例 WebSocket 长测。按前述配置复跑账户与资金浏览器测试，Chrome 57 例、WebKit 23 例通过。浏览器使用模拟概要，托管余额的真实 hook 到两端组件由挂载测试覆盖。工作记录检查仍有同一历史缺失文件，按前述临时恢复方式验证通过，仓库内未保留该文件。

补修通过只读复审。以 `712bed42a` 的完整哈希和 `ci-20261219002-1` 在含补修的工作树复跑开关全开的生产构建与 `perf:startup`，所有预算通过，客户端总计 3,839,443、静态交易启动 1,707,743、手机启动增量 125,341、桌面启动增量 215,780 gzip 字节。以上均为本地推送前验证。日志在本地忽略目录 `.worklog/2026-12-19/deposit-account-pr/`。

## 后续与替代关系

承接上轮评估，不改历史证据。本次不含线上发布、真实钱包操作或真机验收。
