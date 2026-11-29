# ADR 0060：终端视觉第二批：图表强调色中性化、仪表盘画布并入网格底色、字体统一为 IBM Plex Sans

- 状态：已在工作树实施（2026-11-29），分支 `claude/trading-terminal-design-audit-914b62`，未推送、未合入、未发布。三项决定由运营方在 2026-11-29 选定：第二批选型对比页给每道题三个方案，运营方回复「第二批：1-A、2-A、3-A」。
- 关联：[ADR 0028](0028-brand-accent-colors.md)（品牌色。它的第 41 行把 TradingView 样式表和 `--chart-accent` 列为不改；本 ADR 只改样式表里的界面强调色，`--chart-accent` 仍然不变）；[ADR 0059](0059-language-aware-startup-fonts.md)（按语言等待字体子集。本 ADR 删掉 Inter 之后，等待的字体从两种变成一种）；[ADR 0010](0010-blank-until-ready-startup.md)（启动先空白，等字体就绪再显示）；`.claude/rules/design-tokens.md`；`.claude/rules/startup-rendering.md`；`docs/runtime-guardrails.md` §4；[任务记录](../work-memory/sessions/2026-11-29-terminal-visual-audit-batch-2.md)。

## 背景

2026-11-29 对交易终端做了一次只读视觉审计（只写在对话里，任务记录有摘要），其中三个问题需要运营方做设计决定：

1. **图表强调色不属于品牌。** TradingView 样式表里，选中的周期、激活的画线工具、菜单选中项、链接、勾选框、开关和主按钮都用上游带来的蓝紫色（深色 `#b2bcf1`，浅色 `#4c64d9`）。图表是交易页面积最大的区域，而这个颜色不在 Sairn 色板里（改前的值见基线 `9d99f568` 的两份样式表）。
2. **深色模式有三种底色。** 面板 `#0f1a1f`、交易页网格缝隙 `#1b2429`、仪表盘画布 `#04251f`（墨绿）。仪表盘卡片与画布只有 1.09:1，青色画布上还多出一层绿色调。
3. **一个终端里有两种正文字体。** 头部、市场概览、账户表格和资金弹窗用 IBM Plex Sans（`font-market-close`），订单簿和大部分下单表单用 Inter（`font-sans`），官网全站用 IBM Plex Sans。两种字体同屏，切换面板时字形会变；启动时还要预加载、等待两套字体。

## 决策

### 1. TradingView 强调色改为中性（方案 A）

只改 `apps/terminal/public/tradingview-theme-{dark,light}.css` 里的强调色。两份文件各自都带深浅两段，所以四段都改了。

- **文字、图标、边框和半透明选中底**：深色 `#edeef2`（等于 `--action`），浅色 `#15171e`（等于浅色 `--action`）。半透明选中底保留原来的透明度，只把底色换成这两个值。
- **TradingView 会在上面画字或图标的实心填充**：`--themed-color-brand`、`-brand-hover`、`-brand-active`、`checkbox-checked`、`checkbox-checked-hover`、`radio-checked`、`radio-checked-hover`、`active-switch-bg`、`container-fill-primary-accent-bold` 这 9 个角色，加上原来没有设置、回退为图表库蓝底的 `drawer-item-active-bg`，两种主题都用中性灰 `#797f83`（画布 `#0f1a1f` 与 `--action` `#edeef2` 约 45% 的混合）。这些填充上的前景各有来源，而且不只白色：主按钮文字用 `--themed-color-button-text-color`（深色 `#ffffff`，浅色 `#000626`），图表库的红绿按钮也共用这个变量，所以不改它；勾选标记用 `--themed-color-checkbox-icon`；列表选中行的标题用 `--themed-color-item-active-text`（即上一条的 `#edeef2` / `#15171e`）；抽屉选中项用 `drawer-item-active-text`，新设为深色 `#ffffff`、浅色 `#000626`。同一个 `--themed-color-brand` 还被用作链接文字色，所以填充色必须同时满足「上面的字可读」和「自己作文字可读」，`#797f83` 是两者的折中：深色主题白字压在它上面 4.06:1，选中行 `#edeef2` 压在它上面 3.50:1，它作链接压在 `#1d1e26` 上 4.09:1；浅色主题主按钮和勾选标记 `#000626` 压在它上面 4.91:1，选中行 `#15171e` 4.41:1，它作链接压在白底上 4.06:1。改前：深色白字压在 `#b2bcf1` 上 1.85:1，选中行标题与底同色 1:1；浅色主按钮 3.92:1，选中行同样 1:1，链接 5.08:1。所以链接文字的对比是这次唯一变差的组合（两种主题都在 4.1:1 左右），按钮、勾选和选中行都变好。`tradingview-theme-accent-contract` 钉住两份样式表四段里所有角色的取值和这些前景的对比下限。图表库 `.common-tooltip__button` 的蓝底白字直接写在库样式里、没有变量，不在本 ADR 范围内。
- `--chart-accent`（`styles.css`）**不变**。它是 TradingView 自定义调色板 `color1`/`color6`/`color7` 的来源（指标、画线的默认色），也是 Portfolio 和 Vault 业绩图的线色，属于数据色，不是界面强调色。所以图表里由调色板画出的元素仍然是蓝紫色。

### 2. 仪表盘画布并入网格底色（方案 A）

深色 `--bg-dashboard-canvas` 从 `#04251f` 改为 `#1b2429`，与 `--bg-grid-container` 相同；浅色本来就都是 `#f1f3f6`，不变。仪表盘卡片与画布的对比从 1.09:1 变为 1.12:1，卡片仍然主要靠 `shadow-raised` 分层。网格缝隙不变（方案 B 才会改）。

### 3. 字体统一为 IBM Plex Sans（方案 A）

- 终端的 `--font-sans` 改为 `"IBM Plex Sans Variable", "IBM Plex Sans", ui-sans-serif, system-ui, -apple-system, sans-serif`。`--font-market-close` 改成 `var(--font-sans)` 的别名，所以现有的 `font-market-close` 类不用改。
- 中文的回退字体：`:root:lang(zh)` 列出 PingFang SC / Microsoft YaHei，`:root:lang(zh-TW)` 列出 PingFang TC / Microsoft JhengHei，与原来 `font-market-close` 的字体栈相同。其他语言回退到 `system-ui`，`system-ui` 会按 `<html lang>` 选字体。**行为变化**：日语、韩语、印地语、阿拉伯语在原 Plex 界面上的回退字体，从 PingFang SC（日文汉字会显示成中文字形）改为系统界面字体。原 Inter 界面上的回退字体对这些语言本来就是 `system-ui`，所以现在两类界面一致。
- 删除 7 个 Inter `@font-face`、`__root.tsx` 里的 Inter 预加载，以及依赖 `@fontsource-variable/inter`。锁文件只删这个包的三段，没有重新解析其他包。
- 启动门控 `STARTUP_FONT_SPECS` 只等 `400 14px "IBM Plex Sans Variable"`。语言样例 `LOCALE_FONT_SAMPLES` 不变：Plex 声明的子集与原来的 Inter 相同，只少 Greek Extended，现有 14 种语言都用不到这个子集。
- `packages/ui/src/globals.css` 的 `--font-sans` 仍然是 Inter。终端的 `@theme` 排在后面会覆盖它，而按 `.claude/rules/ui-library.md`，应用层的 Token 改在应用的样式表里，不改包本身。
- 图表 iframe 和启动出错页仍然用系统字体（`chart-font-family-contract`，ADR 0010 的补充），这次不改。

## 备选方案

运营方在对比页上看过每个方案的现状对照和色表：

| 问题 | 未选方案 | 不选的理由（对比页上写给运营方的取舍） |
| --- | --- | --- |
| 1 | B：强调色改为品牌 `--signal` | 薄荷色和涨色 `#77c7af` 的 ΔE2000 只有约 7.7，图表上「选中」与「上涨」容易混淆 |
| 1 | C：保留蓝紫色，只把图表浮层 `#1d1e26` 统一成 `#212d33` | 品牌问题还在 |
| 2 | B：网格缝隙和画布都改为 `#273035`，层级差拉到 1.3:1 | 交易页会更「分格」，网格几何需要重新截图回归 |
| 2 | C：保持现状，只登记文档 | 割裂感一直存在 |
| 3 | B：全部改用 Inter | 几十个重新设计过的界面要换字体，终端和官网仍是两套 |
| 3 | C：先不动字体，只统一等宽数字 | 风险最低，但字体问题推到下一批 |

## 后果与边界

- 字体选 A 是三项里风险最高的：Plex 的字宽与 Inter 不同，订单簿列头、账户表格和下单面板的文字宽度都会变。2026-11-29 本机 macOS 的浏览器回归里，变化的结果只有两处，都是原来登记的截断消失了：越南语订单簿数量列的 `(USDC)` 在 261.5–263 px 放得下了，英文持仓表的「Position Value」在 1440 / 1100 px 也不再溢出单元格。两项登记已删掉（`CUT_UNIT_EXCEPTIONS`、`EN_PENDING`），其余语言和视图的读数不变。Linux 的读数还没有：订单簿布局在 CI 的浏览器回归里，下一次 CI 会读到；账户表格套件不在任何 CI 工作流里，需要有人在 Linux 上单独跑 `test:browser:account-tables`。`docs/orderbook-layout.md` 里 2026-11-28 那组列头读数是在 Inter 下量的，现在只作为历史读数。
- 字体流量：首屏少预加载一个 Inter 拉丁子集，冷启动少等一个字体文件；产物里不再有 Inter 字体文件。
- TradingView 用自定义调色板画出的元素（指标默认色、画线默认色、部分图标）仍然是 `--chart-accent` 的蓝紫色；要改它，需要另外决定业绩图的线色。
- 选中项改成中性色后，链接文字对比从约 5.1:1（浅色）、9:1（深色）降到约 4.1:1，低于小字号 4.5:1 的要求；这是用同一个变量同时作填充和文字的代价。深色主题里选中的周期按钮与普通按钮只差一点亮度（`#edeef2` 对 `#ffffffc7`），主要靠已有的 `font-weight: 600`（`[data-ht-active="true"]`）和半透明底来区分。
- 改动没有涉及签名、下单、资金、地区限制等任何执行路径。

## 验证

本 ADR 只记录要求的检查；实际执行的命令和结果见任务记录。

- 单元与契约测试：`tradingview-theme-accent-contract`（两份 iframe 样式表四段的强调色角色、填充色与前景对比下限）、`terminal-token-cleanup-contract`（第一批：横幅配对令牌与高度、头部无字面阴影色、`grey-solid` 不回来）、`startup-font-display-contract`（只剩一种字体、`--font-sans` 以 Plex 开头、`--font-market-close` 是别名、中文两条 `:lang` 规则、Plex 各子集的 `unicode-range` 与依赖包 `wght.css` 完全一致、只预加载一个字体）、`locale-font-subset-contract`、`root-startup-fallback`、`font-readiness`、`portfolio-surface-contract`（`#1b2429`）、`chart-theme-colors`、`brand-semantics-contract`。
- 浏览器：CI 的浏览器回归各套件，以及 `test:browser:account-tables`（14 种语言的截断检测）。
- 没有做的：真机、Safari / Firefox，以及 TradingView 设置对话框里勾选框、开关和主按钮的人工走查。
