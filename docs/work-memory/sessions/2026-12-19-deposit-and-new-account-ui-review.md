<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-19-deposit-and-new-account-ui-review",
  "date": "2026-12-19",
  "title": "入金方式选择页与新账户零余额的双端设计评估",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "wallet-onboarding"],
  "summary": "设计建议，未实施。宽屏底部抽屉收窄，入金方式共用一块底色。只在确认为零且无仓位的新账户上突出账户价值，保留各端的数据占位规则。含 p46 组件静态排版读数与限制。",
  "thread": null,
  "baseCommit": "8be6c09e58ae3faf41e4148695e56fd8ccd88073",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/tradebox/deposit/deposit-method-chooser.tsx" },
    { "path": "apps/terminal/src/components/trade/components/funds-modal-shell.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/account-panel.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-account-view.tsx" },
    { "path": "apps/terminal/src/domain/trade/account-overview.ts" },
    { "path": "apps/terminal/src/domain/trade/account-mode-setup.ts" },
    { "path": "apps/terminal/src/domain/trade/onboarding.ts" },
    { "path": "docs/adr/0001-account-overview-cross-shell-model.md" },
    { "path": "docs/adr/0041-automatic-unified-account-for-new-accounts.md" }
  ],
  "supersedes": []
}
-->
# 入金方式选择页与新账户零余额的双端设计评估

## 背景与范围

运营方用两张局部标注询问入金选择页的底色、双端高度与零余额新账户的概要。任务标识未取得，未归档截图。主检出停在 `4664b5897`，保留原有未跟踪目录。独立工作树以当时的 `origin/main` 和发布标签 `cloudfront-2026-12-18-p46` 共同指向的 `8be6c09e5` 为准。只评估方案，未更改产品或发布。

## 结论与依据

- 入金。标注是按钮（928 × 66 CSS px），蓝色选区不能当作产品底色。深色弹层沿用 `bg-modal`，两个独立入口保留图标、说明、箭头、单独的可用状态与焦点，合用现有卡片底色，用一条细线分开。建议桌面仍居中、宽 448px，手机保留底部抽屉，宽屏抽屉居中、宽度上限建议 608px，左右各 16px，选项最宽 576px。标题与关闭控件固定，弹窗高度随内容调整，短屏只滚动正文。避免限制长翻译、费用说明及地区限制提示的行数。
- 账户。已连接的 `default` 仍属不支持交易的模式，概要的 `snapshotReady` 为假。即使首次引导已判定 `awaiting-funds`，桌面仍可能整列显示横线。手机已有展示层占位零。标注本身不能确定该账号的模式或数据状态。
- 建议先确认当前账户和网络处于 `awaiting-funds`，且完整、最新的全 DEX 永续与现货快照显示实际为零、没有仓位。满足时突出 `Account Value` 与格式化的 `$0.00`，下方写「暂无持仓」，暂时省去风险明细。现有入金入口和权限不动。资金分类检查的是有无正数，单靠分类、当前市场余额或四舍五入后的金额不能证明精确为零。加载、过期、错误、数据冲突、手动选模式与未连接保持原规则。首次到账且账户模式和数据就绪后恢复完整指标。老账户保留原有概览。精简仅涉及概要，桌面网格最小高度和相邻面板不跟着收缩。
- 备选是保持现有五行。只有来源能确认的金额才显示格式化零。保证金率、杠杆没有有效值时保留横线并去掉空进度条，避免用 0% 或 0x 暗示已经算出结果。不同模式的已知零仍按真实结果显示。

## 验证与限制

基线同上。用真实 `FundsModalShell` 与 `DepositMethodChooser` 在 jsdom 导出 DOM，配同一提交发布工作树的 CSS 和 IBM Plex Sans 字体，在本地 HTML 预览里测量内容自然高度。去掉入场状态、固定定位和高度上限，底部安全区为 0，无额外提示。建议样式只应用于静态副本。选项合组去掉独立描边与 12px 间距，内边距 12px，最小高度 66px，选项标题 14/20，说明 12/18 并平衡换行，弹窗标题下间距 12px。以下均为 CSS px，箭头两侧是当前与建议高度，不能用作固定高度。

| 视口宽度 | 邮箱钱包 · 英文 | 邮箱钱包 · 简中 | 外部钱包 · 英文 |
| --- | --- | --- | --- |
| 1363（桌面） | 286 → 262 | 266 → 246 | 330 → 302 |
| 390（手机） | 304 → 278 | 264 → 244 | 348 → 318 |
| 960（宽屏抽屉） | 244 → 244 | 244 → 228 | 268 → 266 |

- 960px 宽时复现标注按钮 928 × 66。比较 512、544、560、576、600、608、640px 上限。俄语外部钱包在 512px 时高 318px，608px 时为 266px。608px 让简中邮箱钱包两项说明均可在本机单行显示，继续加到 640px 对这些样本的高度没有改善。个别译文依然会变高，如法语邮箱钱包在 960px 从 244 到 260px。
- 取 14 种现有语言的选择页文案、两类钱包，在 320、375、390、608、960、1000、1001、1363px 测当前和建议样式。所测选项和文案无横向溢出，两项边界没有重叠。首次简中手机对照差一行，检查发现静态样本仍沿用英文根节点字体。按项目简中字体栈重测后，390px 邮箱钱包的现状高度从初测的 284px 更正为 264px。独立交互示意在 320、360、390、540、728px 容器下检查了中英、深浅、三种尺寸和两版切换。仅示意切换，不能执行入金。
- `pnpm --dir apps/terminal exec vitest run --maxWorkers=3` 选跑账户概要、双端面板、模式设置及宿主、入金选择、弹窗宿主和资金滚动契约，8 个现有文件 295 例通过。另有本地临时 3 例通过，覆盖两种外壳导出及模拟 `default` 全零快照下引导为 `awaiting-funds`、概要为 `unavailable` 的组合。运行时有 jsdom 动画补齐与 React act 警告。临时用例、静态副本与示意放在本地 `.worklog/2026-12-18/deposit-account-review/`，不入库。
- 共享预览读数时已找不到标注弹层，没有重新操作账号。未运行真实资金流程、真机、完整浏览器回归、全量单测或生产构建。未测键盘、安全区、滚动与切换步骤时的控件位移。加载占位有单独的最小高度，实施时要核对加载过渡。
- 新工作树初次生成索引缺少本地私有图表库，从已有检出补齐被忽略的副本。基线及本次 `pnpm memory:check` 原样运行均因[旧记录](2026-12-07-website-wave2-main-sync.md)引用已删除的 `apps/website/scripts/content-rules/protocol-use.mjs` 报 `ENOENT`。临时取回 `4a9d304d6^` 的该文件后，`pnpm memory:index` 和 `pnpm memory:check` 通过。检查后已移除该文件，未改旧记录。`pnpm memory:test` 12 例通过。

## 后续与替代关系

提案待定，未替代现行规范。若采纳，需要同步核对[账户概要](../../account-overview.md)、[被动数据占位](../../mobile-data-presentation.md)与[网格规则](../../desktop-grid-layout.md)，并验证短屏滚动、触控、长译文、钱包切换与首次到账。
