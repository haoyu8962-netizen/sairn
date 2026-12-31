# ADR 0060：终端视觉第二批：图表强调色中性化、仪表盘画布并入网格底色、字体统一为 IBM Plex Sans

- 状态：已在工作树实施（2026-11-29），分支 `claude/trading-terminal-design-audit-914b62`，未推送、未合入、未发布。三项决定由运营方在 2026-11-29 选定：第二批选型对比页给每道题三个方案，运营方回复「第二批：1-A、2-A、3-A」。 2026-12-03 补记：本 ADR 与同日的对抗审查修复（`0cfdbf4a`、`df73fe7c`、`fd6f838b` 等）经 PR #46（合并提交 `278261c9`）于 2026-11-29 进 `main`，2026-11-30 随 p43（`cloudfront-2026-11-30-p43`，`13ec6b9d`）发布（[p43 发布记录](../work-memory/sessions/2026-11-30-cloudfront-release-p43.md)）。
- 关联：[ADR 0028](0028-brand-accent-colors.md)（品牌色。它的第 41 行把 TradingView 样式表和 `--chart-accent` 列为不改；本 ADR 只改样式表里的界面强调色，`--chart-accent` 仍然不变）；[ADR 0059](0059-language-aware-startup-fonts.md)（按语言等待字体子集。本 ADR 删掉 Inter 之后，等待的字体从两种变成一种）；[ADR 0010](0010-blank-until-ready-startup.md)（启动先空白，等字体就绪再显示）；`.claude/rules/design-tokens.md`；`.claude/rules/startup-rendering.md`；`docs/runtime-guardrails.md` §4；[任务记录](../work-memory/sessions/2026-11-29-terminal-visual-audit-batch-2.md)。

## 背景

2026-11-29 对交易终端做了一次只读视觉审计（只写在对话里，任务记录有摘要），其中三个问题需要运营方做设计决定：

1. **图表强调色不属于品牌。** TradingView 样式表里，选中的周期、激活的画线工具、菜单选中项、链接、勾选框、开关和主按钮都用上游带来的蓝紫色（深色 `#b2bcf1`，浅色 `#4c64d9`）。图表是交易页面积最大的区域，而这个颜色不在 Sairn 色板里（改前的值见基线 `9d99f568` 的两份样式表）。
2. **深色模式有三种底色。** 面板 `#0f1a1f`、交易页网格缝隙 `#1b2429`、仪表盘画布 `#04251f`（墨绿）。仪表盘卡片与画布只有 1.09:1，青色画布上还多出一层绿色调。
3. **一个终端里有两种正文字体。** 头部、市场概览、账户表格和资金弹窗用 IBM Plex Sans（`font-market-close`），订单簿和大部分下单表单用 Inter（`font-sans`），官网全站用 IBM Plex Sans。两种字体同屏，切换面板时字形会变；启动时还要预加载、等待两套字体。

## 决策

### 1. TradingView 强调色改为中性（方案 A）

只改 `apps/terminal/public/tradingview-theme-{dark,light}.css` 里的强调色。两份文件各自都带深浅两段，所以四段都改了。

- **文字、图标、边框和半透明选中底**：深色 `#edeef2`，浅色 `#15171e`，即各主题的 `--action`。半透明选中底保留原来的透明度，只把底色换成这两个值。
- **实心填充与填充上的前景**：按终端主按钮的做法成对设置。填充用 `--action` 的三个状态，常态、悬停、按下：深色 `#edeef2` / `#ffffff` / `#d5d7de`，浅色 `#15171e` / `#32363d` / `#08090d`。涉及的角色有 `--themed-color-brand`、`-brand-hover`、`-brand-active`，`checkbox-checked`、`checkbox-checked-hover`、`checkbox-active`，`radio-checked`、`radio-checked-hover`，`active-switch-bg`、`drawer-item-active-bg`，以及较新组件的 `btn-brand-*-bg/border`、`unitconversion-active`。画在这些填充上的前景一律用 `--on-action`（深色 `#08090d`，浅色 `#ffffff`），涉及勾选标记 `checkbox-icon`、单选框圆心 `radio-checked-bg`、日历强调日期 `calendar-accent-color`、列表选中行标题 `--themed-color-item-active-text`、线宽选择器的选中线 `active-bar`、抽屉按下项 `drawer-item-active-text`、价格单位选中项 `unitconversion-active-text`，以及较新按钮的 `btn-brand-*-content`。工具栏的激活图标读 `--tv-color-item-active-text`，它仍是 `--action`，两者分开设置。旧版主按钮和幽灵按钮的文字变量 `--themed-color-button-text-color` 也被图表库的红、绿按钮共用，所以根上保留改前的值（深色 `#ffffff`、浅色 `#000626`，红绿按钮约 5.6–6.9:1 不变），只在 `.tv-button--primary`、`.tv-button--primary_ghost`、`.tv-button-ghost` 及其 `--state` 变体上把它改成 `--on-action`。开关在按下时的轨道 `container-fill-primary-accent-bold` 上是库写死回退的白色滑块，所以不用 `--action`，深色用 `#696e73`（白滑块 5.15:1）、浅色用 `#32363d`（12.13:1）。选中底用 `--action` 的 15% 透明度；选中后悬停的底（`selected-hovered-button-background`、`icon-background-selected-hover`、`list-item-bg-selected-hover`）用 25%。图表库的加载转圈 `--tv-spinner-color` 用中性的 `--tv-muted-fg`，与终端「等待用中性色」的规则一致。**对比度**（按令牌值计算，`tradingview-theme-accent-contract` 断言 ≥4.5:1）：`--on-action` 压在三个填充状态上，最低是浅色悬停态 12.13:1（白字压在 `#32363d` 上），深色按下态 13.84:1；`--action` 作文字压在图表画布与浮层上，深色 14.31:1 起。这些是令牌配对，不等于逐个控件的实测；浏览器里实际取色只核对过设置对话框的 Ok、Cancel 和勾选框常态（见验证）。改动前后：上游库默认是蓝底白字；本 ADR 上一版（`9b429749`）用中性灰 `#797f83`，浅色主按钮只有 1.11:1；基线 `9d99f568` 的蓝紫色，深色白字压在 `#b2bcf1` 上是 1.85:1，两种主题的选中行标题都与底同色（1:1）。刻意不设、保留库默认蓝色的有：`after-market-close`、`post-market`（盘前盘后时段的数据色）、`replay-mode`、`replay-mode-hover`（本终端没有启用回放），以及 `tooltip-wizard-bg`（向导正文和关闭图标由库写死为白色）。直接写死在库样式里、没有变量的，也不在范围内：`.common-tooltip__button` 的蓝底白字、可访问焦点框 `border-color: #2962ff`（键盘聚焦对话框关闭按钮时可见）、禁用态的回退色。另有几个库变量本身身兼两种角色，这些改前就存在、本 ADR 没有修复：`icon-selected-hover` 既是选中图标的悬停色，又被用作选中行按钮的悬停底；`highlight-search` 既是搜索高亮底，又被用作激活项文字色。`tradingview-theme-accent-contract` 的检查：每个固定角色在两份样式表四段里各声明一次、全文件只出现两次；红绿按钮共用的文字变量根上保留原值，作用域规则恰好覆盖上面列出的按钮；各角色取值正确，令牌配对达到 4.5:1。本地有图表库时（CI 的 `Terminal Tests` 会先取库），它还扫描库的全部 CSS：任何前缀的变量，只要回退色属于库的蓝色系（`#2962ff`、`#1e53e5`、`#1848cc`、`#142e61`、`#bbd9fb`、`#90bff9`、`#143a87`，大小写和三位写法都会规范化），就必须在四段里都有声明或在保留清单里，否则测试失败。嵌套回退 `var(--a, var(--b, #蓝))` 只检查最内层那个变量。
- `--chart-accent`（`styles.css`）**不变**。它是 TradingView 自定义调色板 `color1`/`color6`/`color7` 的来源（指标、画线的默认色），也是 Portfolio 和 Vault 业绩图的线色，属于数据色，不是界面强调色。所以图表里由调色板画出的元素仍然是蓝紫色。（2026-12-16 运营方决定：Portfolio 的 PNL 与 Perps PNL 线改按最新值的盈亏着色，与金库图一致；账户价值线和最新值恰为零的 PNL 线仍用它，令牌本身不变。规则见 `docs/portfolio-statistics.md`。）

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

- 字体选 A 是三项里风险最高的：Plex 的字宽与 Inter 不同，订单簿列头、账户表格和下单面板的文字宽度都会变。2026-11-29 本机 macOS 的浏览器回归里，变化的结果只有两处，都是原来登记的截断消失了：越南语订单簿数量列的 `(USDC)` 在 261.5–263 px 放得下了，英文持仓表的「Position Value」在 1440 / 1100 px 也不再溢出单元格。两项登记已删掉（`CUT_UNIT_EXCEPTIONS`、`EN_PENDING`），其余语言和视图的读数不变。PR #46 的浏览器 CI（Linux Chromium）随后确认越南语在 Linux 上也放得下，而且原来只在 Linux 上登记的阿拉伯语累计列 `(USDC)` 截断也消失了，这一项登记也已删除；账户表格套件不在任何 CI 工作流里，需要有人在 Linux 上单独跑 `test:browser:account-tables`。`docs/orderbook-layout.md` 里 2026-11-28 那组列头读数是在 Inter 下量的，现在只作为历史读数。
- 字体流量：首屏少预加载一个 Inter 拉丁子集，冷启动少等一个字体文件；产物里不再有 Inter 字体文件。
- TradingView 用自定义调色板画出的元素（指标默认色、画线默认色、部分图标）仍然是 `--chart-accent` 的蓝紫色；要改它，需要另外决定业绩图的线色。
- 深色主题里选中的周期按钮与普通按钮只差一点亮度（`#edeef2` 对 `#ffffffc7`），主要靠已有的 `font-weight: 600`（`[data-ht-active="true"]`）和半透明底来区分。**2026-12-30 更正**：这句不成立。图表库从不输出 `data-ht-active`，也不读取 `--tv-color-toolbar-button-background-active`，所以加粗和半透明底都没有出现过；浅色主题的 `#15171e` 对 `#000933` 更是看不出差别（[#145](https://github.com/haoyu8962-netizen/sairn/issues/145)）。强调色保持中性不变，选中态改由样式表用现有的 15% 选中底色画出，规则见 `docs/runtime-guardrails.md` §4。
- 改动没有涉及签名、下单、资金、地区限制等任何执行路径。

## 验证

本 ADR 只记录要求的检查；实际执行的命令和结果见任务记录。

- 单元与契约测试：`tradingview-theme-accent-contract`（两份 iframe 样式表四段的强调色角色、填充色与前景对比下限）、`terminal-token-cleanup-contract`（第一批：横幅配对令牌与高度、头部无字面阴影色、`grey-solid` 不回来）、`startup-font-display-contract`（只剩一种字体、`--font-sans` 以 Plex 开头、`--font-market-close` 是别名、中文两条 `:lang` 规则、Plex 各子集的 `unicode-range` 与依赖包 `wght.css` 完全一致、只预加载一个字体）、`locale-font-subset-contract`、`root-startup-fallback`、`font-readiness`、`portfolio-surface-contract`（`#1b2429`）、`chart-theme-colors`、`brand-semantics-contract`。
- 浏览器：CI 的浏览器回归各套件，以及 `test:browser:account-tables`（14 种语言的截断检测）。
- 浏览器取色（2026-11-29，应用内浏览器，开发服务器）：两种主题下，设置对话框的 Ok、Cancel 和已勾选框的常态颜色与令牌一致；之后又在深色主题下用临时元素在图表 iframe 里取色：主按钮 `#edeef2` 底、`#08090d` 字；红、绿按钮保持库原色 `#b22833`、`#056656` 配白字；加载转圈是中性的 `rgba(255, 255, 255, 0.78)`；开关滑块是白色，按下时轨道变量解析为 `#696e73`（按下状态本身无法用脚本触发）。单选框的样式块要到用它的组件打开时才加载，当时没有加载，所以没有取到；浅色主题的这几项也没有复核。
- 没有做的：真机、Safari / Firefox；悬停、按下、禁用、键盘焦点等交互状态的逐个走查；自动化浏览器套件（它们不渲染 TradingView）。
