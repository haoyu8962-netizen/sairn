<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b13-market-bar-token-selector",
  "date": "2026-12-08",
  "title": "UI 审查批 13：手机行情栏与选币器",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "pr-review"],
  "summary": "手机选币抽屉（P35）已修：表面盖满视口，横屏安全区改为物理左右内边距，浏览器套件挂真实 TokenSelectorPopup 量四边、边带命中与像素。选币列表窄于 390px 时价格列 72→75px（两个列间距各让 2px），列头与行共用列模板。数据包络（含 9,999,999.5 起进位成 10,000,000）做成属性测试。A-R15 探针未复现。行情栏触发器热区经三轮尝试后于第四轮撤回；第六轮按运营方 2026-12-08 的决定照官方改：触发器与价格先后排列、互不交叠，48 格九点全中，涨跌放不下时折行，长 USDC 永续名去掉 -USDC，现货长名放不下时以省略号截断（待运营方）；规格钉住不相交、间距、栏高上限与价格选字。新套件接进 slider-browser.yml。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/chart/token-selector-content.tsx" },
    { "path": "apps/terminal/src/components/trade/chart/token-selector-popup.tsx" },
    { "path": "apps/terminal/src/lib/tests/market-selector-data-envelope.test.ts" },
    { "path": "apps/terminal/src/lib/tests/token-selector-subcategory-row.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/mobile-safe-area-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/modal-surface-contract.test.ts" },
    { "path": "apps/terminal/tests/browser/market-selector-layout.e2e.ts" },
    { "path": "apps/terminal/tests/browser/market-selector-layout.fixture.tsx" },
    { "path": "apps/terminal/tests/browser/market-selector-layout.playwright.config.ts" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-market-bar-view.tsx" },
    { "path": "apps/terminal/src/components/trade/chart/token-selector-row.tsx" },
    { "path": ".github/workflows/slider-browser.yml" },
    { "path": "docs/layout-integrity.md" }
  ],
  "supersedes": []
}
-->
# UI 审查批 13：手机行情栏与选币器

## 背景与范围

2026-12-07 的终端 UI/UX 审查（报告未入库）与其复核把三条交给本批：C-R5（手机行情栏与选币列表的长名称、长价格）、P35（横屏时手机选币抽屉两侧安全区透出页面）、A-R15 里「选币子分类行晚到、把表头推下」一条。范围只限手机行情栏、手机选币列表、手机选币抽屉与桌面选币弹层的排版；市场目录、搜索排序、收藏、订阅、路由不在范围内。D15（搜索时收藏置顶）未处理。复核读数（证据，非指令）：补测 C-R5 行情栏 390 / 375 / 320px 长名称伸进价格列、触发器九点 `100100100`、`$1,234,567.89` 在 375 / 320px 被截；选币列表 375 / 320px 的 `0.00000123` 末位被裁，320px 的 `TINY-USDC` 被裁；P35 模拟安全区 44/36 后内容盒缩进、左右边带命中透明幕布；A-R15 给内容组件传入异步分类后表头下移 43 / 45px。

## 结论与依据

**数据包络**（`market-selector-data-envelope.test.ts`，属性测试）。主网快照（2026-11-01）经 `createMarkets`：永续名最长 13 字符（`FARTCOIN-USDC`、`GRIFFAIN-USDC`），现货最长 13 字符（`ANSEM-19/USDC`、`FARTCOIN/USDC`）。价格按 `getTradePriceDecimals`（五位有效数字，永续小数上限 `6 - szDecimals`，现货 `8 - szDecimals`，六位整数起无小数）：低于一千万时永续最长 9 字符，现货最长 10 字符（只在 szDecimals 0、价格低于 0.001 时）；`1,234,567.89` 显示不出来（六位整数起没有小数，且行情栏与选币行不带 `$`），审查用的这个值在包络之外。HIP-3、测试网名称与永续注释显示名不在包络内（选币行此时显示注释名，行情栏触发器显示 `pairName`）。变异：把现货小数上限改成 9、永续改成 7，测试都变红。

**P35 已修。** 根因：抽屉本身用 `left-[var(--sal)] right-[var(--sar)]` 缩进，幕布透明，两侧边带露出页面。改法：抽屉类名提到 `token-selector-content.tsx` 的 `TOKEN_SELECTOR_MOBILE_SHEET_CLASS`，改成 `left-0 right-0` 加 `pl-[var(--sal)] pr-[var(--sar)]`，表面 `bg-modal` 盖满宽度、内容仍避开安全区；幕布类名一并提成 `TOKEN_SELECTOR_MOBILE_SCRIM_CLASS`（值不变，仍是无幕布例外）。提常量是为了让浏览器夹具用到真实类名：共用夹具服务器把 `@/lib/hyperliquid` 换成了不含 `useMarkets` 的替身，夹具不能导入 `token-selector-popup.tsx`。`--sal / --sar` 为 0 时几何与基线相同（规格断言抽屉与内容盒都等于视口）。`modal-surface-contract` 与 `mobile-safe-area-contract` 改为读新常量。

**C-R5 停在此项。** 用独立探针（未入库，夹具同 `market-selector-layout.fixture.tsx`）在基线上量包络最坏组合，英文、深色、macOS Chrome。行情栏：`ANSEM-19/USDC` 16px 粗体 125.83px、13px 为 102.23px；`0.00000123` 18px 102.78px、16px 91.37px；需要宽 = 边距 + 列间距 + 资产按钮 44 + 触发器（名称 + 26，窄档 + 24）+ 价格 + 8（窄档 4）+ 展开按钮 36，宽档 390.61px、窄档 325.60px。`max-[360px]` 在 Tailwind 4 是 `width < 360px`，所以 360px 走宽档。差额：390 / 375 / 361 / 360 / 320px 为 0.61 / 15.61 / 29.61 / 30.61 / 5.60px。基线读数：价格在五个宽度都没有被截（`clientWidth == scrollWidth`）；触发器九点在 375 / 361 / 360px 为 `110110110`（`FARTCOIN-USDC` 配 `0.51234` 在 361 / 360px 也是）；名称与价格文字在 361 / 360px 交叠 1.33 / 1.83px；栏高 67px，涨跌换成两行时 73px。选币列表：列宽 390 / 375 / 360 / 320px 为 156/102/84、181/74/72、166/74/72、126/74/72；名称槽（名称列 − 26 − 9 − 44）为 77 / 102 / 87 / 47px，`ANSEM-19/USDC` 13px 需要 102px；`0.00000123` 需要 74px，窄于 390px 的价格列 72px。按成交量列 74px 计，整行需要 377px：390px 若改分配放得下，375 / 360 / 320px 差 2 / 17 / 57px。只靠列宽、间距与命名字号放不下包络最坏组合，名称（代码）与价格（金额）又都不许截断，所以不改，交运营方。可选做法与代价：

| 做法 | 能解决 | 代价 |
| --- | --- | --- |
| 行情栏名称分两行（基础币 / 报价币） | 所有宽度 | 触发器变两行，徽标行要让位或栏高增加 |
| 行情栏宽档也用窄档字号（13 / 16px），并把窄档边距从 10 收到 8、列间距从 4 收到 0 | 361–389px 与 320px（宽档需要 353.6px） | 主价格从 18px 降到 16px，观感变化 |
| 把 360px 断点改到 390px | 361–389px | 牵动其他用同一断点的手机样式 |
| 选币列表 390px 以上把成交量列从 102 收到 74px | 390px | 俄文等语言的表头排序标签截断更多（有 `title`） |
| 选币列表窄宽下收藏按钮预留从 44 收窄或改到行尾 | 部分 | 触控热区小于 44px 或改变行结构 |
| 选币列表名称两行 | 名称 | 行高 48px 放不下名称两行加徽标行，要改虚拟列表行高 |

**A-R15 探针未复现，未改动。** `computeSubcategories`：传统金融、加密是常量，现货与 HIP-3 至少返回 `All`，其余分类为空数组；异步到达的 `spotMarkets` 与 `builderPerpMarkets` 只增加芯片。所以首次打开、冷启动、二次打开时分类行的有无都只由当前分类决定；切换分类是用户点击，行同步出现或消失。`token-selector-subcategory-row.test.tsx` 对九个分类逐个断言目录加载前（空目录、加载中）与加载后有无这一行相同，另断言现货与 HIP-3 加载前只有 `All`、加载后补入报价币与 dex。变异：让现货或 HIP-3 在目录为空时返回空数组，各有 2 条测试变红。审查读到的位移来自直接给内容组件传入从空到非空的分类列表，真实流程到不了；桌面弹层与手机抽屉因此都没有单独量表头 y。

## 验证与限制

- 浏览器规格 `tests/browser/market-selector-layout.e2e.ts`（独立配置，端口 4479，缓存 `node_modules/.vite-market-selector-layout`）：`CI=1 pnpm --dir apps/terminal exec playwright test --config tests/browser/market-selector-layout.playwright.config.ts`，30 项通过（5 个视口 × 深浅 × en/ar/ru），开发服务器无依赖扫描或缺失导出报错。输入路径：脚本注入 `--sal / --sar` 与夹具数据，`elementFromPoint` 命中、计算样式与盒子读数；不是真机刘海。
- 浏览器变异（每条注入后核对类名已改，跑完还原）：整体回退 12 失败；只回退左侧 12；只回退右侧 12；去掉内边距 12；改成逻辑 `ps / pe` 4（阿拉伯文两个横屏视口 × 深浅）；只在 RTL 下回退 4；只在浅色主题下表面透明 15；安全区为 0 时也留 1px 内边距 18。单元契约 `mobile-safe-area-contract` 对整体回退、逻辑内边距、只回退右侧都变红。
- 新浏览器规格没有 package.json 脚本，也没有进 CI：`slider-browser.yml` 对共用配置逐个列出规格文件，加入需要改工作流（不在本批文件边界内）。共用配置的 `testMatch` 是 `*.pw.ts`，本规格命名为 `.e2e.ts`、用自己的配置，避免被共用配置在没有替身的服务器上收集。
- 夹具用的是真实的 `MobileMarketBarView`、`MobileTokenSelectorView`、`Drawer` / `DrawerContent` 与 `TokenSelectorContent`，主题经全局设置 store 的 `setTheme` 生效；`AssetDisplay` 读的 `useMarkets` 换成空目录替身，资产按钮用占位 span。
- 包络只验证 `en-US` 数字格式；字宽读数只有英文、深色、macOS Chrome；最长成交量文字没有量。

## 后续与替代关系

- 运营方在上表里为行情栏与选币列表选定做法后，再改排版并为包络最坏组合加浏览器断言（名称、价格、涨跌逐字符不相交、无省略号、九点命中）。
- 把 `market-selector-layout` 规格接进 CI（`slider-browser.yml` 加一步 `--config tests/browser/market-selector-layout.playwright.config.ts`），或给它加 package.json 脚本。
- 包络之外、不保证：HIP-3 与测试网名称、永续注释显示名、价格一千万及以上、涨跌文字长度。

## 第二轮修改（2026-12-08，第一轮复审之后，追加）

第一轮复审（gpt-6.2-sol，`phase4-review-b13-round1-gpt-6.2-sol.md`，未入库）结论不通过：B1（major）浏览器规格没有挂真实 `TokenSelectorPopup`；B2 `mask-image` 抹掉边带仍全绿；C 三条：包络漏了进位、文档对零安全区内容盒的说法比断言宽、停手范围过大。以下按第二轮的改动记录，上面第一轮的段落保留原样；其中与本段冲突的说法（「行情栏与选币列表未修改」「浏览器规格没有进 CI」「价格永续最长 9 字符」）以本段为准。

**浏览器套件改挂真实弹层。** 夹具（`market-selector-layout.fixture.tsx`）改为把真实的 `TokenSelectorPopup`（含真实 `useTokenSelector`、`TokenSelectorContent`、行与收藏按钮）放进真实的 `Drawer`；读的是真实的弹层节点（`data-slot="drawer-popup"`）与幕布节点。替换的模块只有三处，都在 `market-selector-layout.vite.config.ts` 里指向 `market-selector-layout.browser.ts`：`@/lib/hyperliquid`（`useMarketsInfo`、`useMarkets`）、`@/lib/hyperliquid/markets/use-markets`（`AssetDisplay` 读的目录，返回找不到市场）与 `@sairn/hl-react`（只有 `useInfo`，永续注释返回空表）。行情栏部分仍是真实的 `MobileMarketBarView` 与 `MobileTokenSelectorView`，资产按钮位置画一个 44px 占位块，价格与涨跌文字由夹具按 `getTradePriceDecimals` 与 `useNumberFormat()` 生成，没有经过 `MobileMarketBar` 的数据钩子与 `MarketAssetInfo`。第一轮夹具里自己拼 `DrawerContent` 的做法已删除。两份源码契约（`mobile-safe-area-contract`、`modal-surface-contract`）没有再加大，`docs/layout-integrity.md` 写明它们只证明字面值。

**断言补强。** 抽屉：内容盒四边、内容五段与首行矩形（手写期望值，零安全区与 44/36 两种）、幕布计算背景 `rgba(0, 0, 0, 0)`；边带命中点从命中元素到根，`mask-image` / `-webkit-mask-image` 不是 `none` 或 `clip-path` 不是 `none` 即失败；抽屉节点自身也检查一遍。另加一条英文热切换到阿拉伯文后仍是同一抽屉节点、内容盒仍缩进 44/36。

**包络进位。** 价格长度改为「格式化（含取整）之后」的字符数，按原始价格分段：永续原始价低于 9,999,999.5 时最多 9 字符；9,999,999.5 起进位成 `10,000,000`（10 字符），永续 szDecimals 1 与现货 szDecimals 8 都钉了 `9999999.49` → `9,999,999`、`9999999.5` → `10,000,000` 两侧；现货 10 字符只来自 szDecimals 0 且价格低于 0.001，或进位成 `10,000,000`。第一轮写的「永续最长 9 字符」「现货 10 字符只在 szDecimals 0 时出现」是错的（复审 `probe-run.sh more` 的反例），以此为准。

**停手范围拆分。**

- (a) 行情栏触发器热区：已修。根因是触发器伸进价格列后被后绘制的价格盒盖住；`MobileMarketBarView` 的左列加 `relative z-1`（常量 `marketIdentity`），几何不变。纯视图，只改类名。
- (b) 361 / 360px 的 1–2px 文字交叠：没动。试过宽档列间距 16 → 20px：交叠消失（价格左缘 190.5 / 190 > 名称右缘 189.83），但 390px 最坏组合栏高 67 → 73px（涨跌换成两行），不满足「栏高不变」。只在 360–374px 改间距会让这一段的价格列窄 2px，未采样的数据可能多换一行，证明不了「不让任何一类数据变差」。
- (c) 选币列表价格列：已修。窄于 390px 时价格列 72 → 75px，从两个列间距各拿 1px（`gap-x-2` → `gap-x-1.5`），成交量列 74px 不变、名称列 +1px；390px 起不变。列头与数据行改为共用 `MOBILE_MARKET_TABLE_GRID_CLASS`。
- (d) 仍留给运营方、未实现：行情栏在包络最坏组合下的排法（宽档需要 390.61px、窄档 325.60px），选币列表 320px 的名称槽（48px）。复审第 4 节「待运营方的两项排版取舍」的方案表（名称两行、宽档也用窄档字号、较早切窄档、按内容分列、缩成交量列、收窄收藏预留、列表名称两行，各附实测与代价）作为决策依据引用，不在此复制。

**逐宽读数（英文、深色，Chrome，夹具同上）。**

行情栏，九点命中「基线 → 本次」，栏高与文字边缘本次与基线相同：

| 宽度 | 最坏组合触发器 | 普通组合触发器 | 栏高（最坏 / 普通） | 名称右缘 / 价格左缘（最坏） |
| --- | --- | --- | --- | --- |
| 390 | 111111111 → 111111111 | 111111111 → 111111111 | 67 / 67 | 189.83 / 203 |
| 375 | 110110110 → 111111111 | 111111111 → 111111111 | 73 / 67 | 189.83 / 195.5 |
| 361 | 110110110 → 111111111 | 110110110 → 111111111 | 73 / 67 | 189.83 / 188.5 |
| 360 | 110110110 → 111111111 | 110110110 → 111111111 | 73 / 67 | 189.83 / 188 |
| 359 | 111111111 → 111111111 | 111111111 → 111111111 | 71 / 65 | 160.23 / 194.89 |
| 320 | 111111111 → 111111111 | 111111111 → 111111111 | 71 / 71 | 160.23 / 173.83 |

展开按钮以中心取 44×44 的九点在全部格子都是 `111111111`，不与触发器重叠；价格在全部格子都没有被裁。

选币列表（列宽「基线 → 本次」；价格 `0.00000123` 需要 74.23px）：

| 宽度 | 列宽 | 价格槽 | 名称槽 | 价格列排序标签槽 | 成交量列排序标签槽 |
| --- | --- | --- | --- | --- | --- |
| 390 | 156/102/84 → 不变 | 84 → 84 | 77 → 77 | 70 → 70 | 88 → 88 |
| 375 | 181/74/72 → 182/74/75 | 72 → 75 | 102 → 102 | 58 → 61 | 60 → 60 |
| 360 | 166/74/72 → 167/74/75 | 72 → 75 | 87 → 88 | 58 → 61 | 60 → 60 |
| 320 | 126/74/72 → 127/74/75 | 72 → 75 | 47 → 48 | 58 → 61 | 60 → 60 |

14 种语言里价格列标签基线上被截的（ru `Последняя цена` 需 78px、es、vi、id）现在多显示 3px；成交量列标签不变（ru、pt 仍被截）。成交量样本最宽 `$999.99M` 61.31px，没有量全市场的成交量上界。

**未运行与原因（补记第一轮遗漏）。** 第一轮没有跑 `pnpm test:brand`（品牌文件未改）与 `pnpm audit`（未改依赖或补丁）。第二轮跑了 `pnpm test:brand`（见下）；`pnpm audit` 仍未运行，原因同上。

**CI 接入。** 运营方经总控授权：`.github/workflows/slider-browser.yml` 末尾加一步分两片运行本套件；`apps/terminal/package.json` 加 `test:browser:market-selector-layout`；共用 `tests/browser/vite.config.ts` 的依赖扫描排除表加 `!market-selector-layout.html`（与其他独立夹具相同的写法）。

**回退总检（第二轮，`mutate2.py`，改自复审的 `mutate.py`；每条注入后存 diff、跑完逐字节还原）。** 浏览器为本套件 41 项，单元为 `mobile-safe-area-contract`、`modal-surface-contract`、`token-selector-wiring`、`dialog-dismiss-control-contract`。

| 变异 | 浏览器 | 拦下的断言 |
| --- | --- | --- |
| `popup-inset`（真实弹层加内联 `left/right: var(--sa*)`） | 13 败 | 抽屉盒 `[0, 0, 宽, 高]` |
| `rtl-js`（真实弹层按 `dir` 加回缩进） | 5 败 | 同上（阿拉伯文各格与热切换） |
| `popup-opacity`（真实弹层背景透明） | 30 败 | 抽屉计算背景 |
| `mask`（`mask-image` 抹掉边带） | 30 败 | 抽屉节点的 `mask-image` 检查 |
| `short-content`（手机内容 `h-[90%]`） | 31 败 | 内容盒四边 |
| `control`、`left`、`right`、`no-padding`、`logical`、`rtl-variant`、`light-only`、`dark-only`、`568-only`、`zero-one`、`half`、`margin`、`max`、`env` | 全部有失败 | 抽屉盒、内容盒或背景 |
| `a-revert`（去掉 `relative z-1`） | 3 败 | 375 / 361 / 360px 触发器九点 |
| `a-narrow2`（≤375px 回退）、`a-rtl2`（`rtl:` 回退）、`a-dir2`（按 `[dir=rtl]` 回退）、`a-light2`（只在浅色回退） | 2 / 3 / 3 / 3 败 | 触发器九点 |
| `a-narrow`、`a-rtl`、`a-dir`、`a-light`、`a-z-only`、`a-relative-only`（只回退 `relative` 与 `z-1` 其中之一） | 全绿 | 未拦下：左列是网格项，`z-1` 单独就成立层叠上下文，`relative` 单独也会让它画在后面的非定位价格列之上，所以只去掉其一不改变绘制，是等价变异 |
| `c-revert`（列表回到 72px） | 3 败 | 375 / 360 / 320px 列宽 |
| `c-header-only`、`c-row-only`（只改列头或只改数据行） | 各 3 败 | 列宽（列头与行都比对手写值） |
| `c-narrow`（只在 ≤360px 回退）、`c-rtl`（只在 RTL 回退） | 2 / 4 败 | 列宽 |

包络测试改动后重放 Vitest 变异：`spot-cap`（现货小数上限 9）、`perp-cap`（永续 7）各 1 条失败，`whole-digits`（六位整数强留两位小数）3 条失败。`spot-scope`、`hip3-scope` 的测试未改，未重放。

**第二轮验证（本工作树，提交前的同一份代码）。** `pnpm check`、`pnpm typecheck`、`git diff --check` 通过；全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`（沙盒外）860 个文件、13,926 项通过、1 项跳过；`market-selector-layout` 套件 `CI=1`、`--fully-parallel --workers=2` 两轮各 41 项通过，开发服务器零依赖扫描报错；CI 的分片命令加 `--list` 为 21 + 20 = 41 项，共用配置仍是 16 个文件 206 项；`test:browser:slider` 22 项通过；`node --test scripts/*.test.mjs` 95 项通过（沙盒外，`serve-spa-static` 要监听端口）；`pnpm test:brand` 通过（Vitest 64、Node 106 + 7）；`pnpm i18n:extract` 后 `.po` 不变；`pnpm memory:check`、`pnpm memory:test` 通过。双开关构建都通过，余量（关闭 / 开启配对）：总量 6,024 / 3,053，静态启动闭包 4,404 / 3,429，手机运行时 1,905 / 1,904，桌面运行时 939 / 961，`trade-terminal-page` 1,003 / 1,008，`token-selector-popup` 470 / 476，`api-wallet` 208 / 314，`vaults-page` 270 / 271；`perf:startup` 启动闭包 39 个分块 1,318,676 gzip 字节。`build:lambda`、`check-lambda`、两个 `node --check`、`pnpm test:cloudfront`、`verify-chart-build` 都是 exit 0。`pnpm audit` 未运行（没有改依赖或补丁）。

## 第三轮修改（2026-12-08，第二轮复审之后，追加）

第二轮复审（gpt-6.2-sol，`phase4-review-b13-round2-gpt-6.2-sol.md`，未入库）：首轮问题全部关闭；新发现一条 A（第二轮的触发器修法让浅色主题的悬停与按压底色画到价格字形上）、两条 B1（选币列表只量列宽不量横坐标；359px 可单点回退）、两条 C（间距少写一半；行情栏反馈范围写窄）。上面第二轮段落保留原样，下列更正以本段为准。

**更正。** 第二轮写的「从两个列间距各拿 1px」是错的：窄档两个列间距各从 8px 收到 6px，各让出 2px，三列变化为名称 +1 / 成交量 0 / 价格 +3px（`CHANGELOG.md` 与 `docs/layout-integrity.md` 已同步改正）。第二轮读数表里被截断的语种枚举补齐：375px 下法语涨跌排序标签 58 → 61px；葡语价格区两个排序标签 58 → 59px 与 58 → 60px（它们本来就不需要更宽，所以只到内容宽为止）。第二轮写的「交叠的 1–2px 里按压底色会盖住这一小段价格」低估了范围：触发器盒子伸进价格文字盒的范围远大于两段文字的静态交叠（复审量得 360px 英文最坏组合 23.83px、普通组合 20.31px），悬停与按压底色画到了整个伸进部分的价格字形上，普通组合也有。

**触发器热区的第三轮改法。** 撤掉左列的 `relative z-1`，绘制顺序回到基线（价格画在触发器之上）；价格列 `marketQuote` 加 `pointer-events-none`，展开按钮加 `pointer-events-auto`。这样点击穿过价格列落到下面的触发器，热区仍是九点全中；触发器原有的 `hover:bg-trading-panel-hover active:bg-fill-press` 不变，画在价格字形之下，按压仍有可见的底色变化。没有采用复审提的淡出（`TOUCH_PRESS_FADE_CLASS`）：试过，触发器仍画在价格之上，淡出时下拉箭头（`text-trading-panel-subtle`）与名称字形盖住的价格像素会跟着变色，浅色主题下每格 1–4 个像素（`dark en worst` 在 361 / 360px 为 2）。代价：价格与涨跌文字不再响应指针，`title` 属性仍在但鼠标悬停看不到提示框；包络内两者都完整显示，包络外被截断的价格没有可触达的全文，列为待运营方确认。纯视图，只改类名，没有新增依赖。

**价格区像素读数（被替换的价格实色字形像素数，浅色主题；悬停 / 按压（鼠标）/ 按压（触摸），第二轮代码 → 第三轮代码）。** 掩码取自隐藏触发器的价格区截图，与价格计算颜色每通道相差不超过 2 的像素算实色字形；与无指针参考帧相比任一通道变化超过 1 即计为被替换。macOS Chrome，Playwright 协议输入，设备像素比 1。

| 宽度 | 最坏组合 en | 最坏组合 ar | 普通组合 en | 普通组合 ar |
| --- | --- | --- | --- | --- |
| 390 | 41/39/39 → 0/0/0 | 35/34/34 → 0/0/0 | 22/22/22 → 0/0/0 | 18/18/18 → 0/0/0 |
| 375 | 48/47/47 → 0/0/0 | 58/56/56 → 0/0/0 | 46/46/46 → 0/0/0 | 39/37/37 → 0/0/0 |
| 361 | 73/72/72 → 0/0/0 | 79/77/77 → 0/0/0 | 57/56/56 → 0/0/0 | 74/71/71 → 0/0/0 |
| 360 | 73/72/72 → 0/0/0 | 76/74/74 → 0/0/0 | 60/59/59 → 0/0/0 | 69/67/67 → 0/0/0 |
| 359 | 0/0/0 → 0/0/0 | 0/0/0 → 0/0/0 | 0/0/0 → 0/0/0 | 0/0/0 → 0/0/0 |
| 320 | 17/16/16 → 0/0/0 | 18/17/17 → 0/0/0 | 10/9/9 → 0/0/0 | 9/8/8 → 0/0/0 |

深色主题两版都是 0（悬停与按压底色在深色下不改变白色字形的实色像素）；常态（移开指针后）两版都是 0。复审用强制伪类读到的 66 / 68 / 50 与这里的数字掩码不同，量法不同，方向一致。

**给运营方看的可见差别。** 与基线（本批之前）相比：触发器的外观、悬停底色与按压底色都和基线一样；第二轮那种悬停时底色盖住价格数字的现象没有了；价格与涨跌的位置、颜色不变。不同的只有两点：按在价格数字上会打开选币器（触发器伸进价格区的那一段），按在价格右侧的展开按钮仍是展开；鼠标停在价格或涨跌上不再弹出浏览器提示框。

**选币列表规格补强。** 列表矩阵改用与行情栏同一组边界样本（390 / 375 / 361 / 360 / 359 / 320px）；列头与每一行逐列比较物理左右边与手写值（容差 0.5px），阿拉伯文下按物理方向镜像。抽屉边带的绘制检查加上 `filter`（复审的 `popup-filter`）。

**后续（登记，不在本批改）。** `scripts/ci-workflows.test.mjs` 没有钉住 `slider-browser.yml` 里新加的这一步（删掉整步仍 23/23），合并集成时统一处理；价格与涨跌提示框是否需要别的可触达全文，待运营方确认。

**回退总检（第三轮，`mutate3.py`；注入后存 diff，跑完逐字节还原；浏览器 55 项）。**

| 变异 | 浏览器 | 拦下的断言 |
| --- | --- | --- |
| `bar-z1-back`（回到第二轮：左列 `relative z-1`、价格列不去指针） | 10 败 | 浅色悬停 / 按压被替换的价格像素 |
| `bar-pe-removed`（价格列恢复指针事件） | 9 败 | 触发器九点与按压反馈（按下点落在价格列上） |
| `bar-pe-narrow`（≤375px 恢复）、`bar-pe-rtl`（`rtl:` 恢复）、`bar-pe-light`（只在浅色恢复） | 6 / 9 / 9 败 | 九点命中、点击计数或按压反馈 |
| `bar-expand-none`（展开按钮也不响应指针） | 6 败 | 展开按钮 44px 九点 |
| `trigger-hover-over` / `trigger-press-over`（只在悬停 / 只在按压时把触发器提到价格之上） | 5 / 10 败 | 悬停 / 按压被替换的价格像素 |
| `trigger-light-over`（只在浅色主题提上去） | 10 败 | 浅色悬停与按压被替换的价格像素 |
| `list-shift-header-narrow`（窄档列头整体右移 4px） | 5 败 | 列头第 0 列左边 |
| `list-359-only`（只在 359px 回到 72px 与 8px 间距） | 1 败 | 359px 列宽 |
| `popup-filter`（真实弹层 `filter: opacity(0)`） | 有失败 | 抽屉绘制链的 `filter` 检查 |
| `control`、`popup-inset`、`rtl-js`、`popup-opacity`、`mask`、`short-content`、`c-revert`、`c-header-only`、`c-row-only` | 全部有失败 | 同第二轮 |
| `spot-cap`、`perp-cap`（Vitest） | 各 1 败 | 包络长度 |

复审点名的 `bar-base`、`bar-375-only`、`bar-price-z2`、`bar-rtl-variant`、`bar-light-only`、`list-74`、`list-391`、`boundary-expected` 是针对第二轮 `relative z-1` 写法或其脚本里的定义，没有原样重放；第三轮的等价回退见上表（`bar-pe-*`、`trigger-*`、`c-*`、`list-*`）。

**第三轮验证。** `pnpm check`、`pnpm typecheck`、`git diff --check`、`memory:check`、`memory:test` 通过。全量 Vitest（沙盒外）首跑 13,915 通过、5 失败、7 跳过：失败的 6 个文件（`chart-build-assets`、`global-modals-hip3-disclaimer`、`i18n-reactivity-contract`、`mobile-agent-sync-modal`、`positions-panel-preload`、`status-motion-surface-contract`）都是 5 秒超时，当时机器上并行着别的批次；空闲后单独重跑 6 个文件 369 项全部通过。`market-selector-layout`（`CI=1 --fully-parallel --workers=2`）两轮各 55 项通过，用时 108 / 111 秒；两个 CI 分片各实跑一次 28 + 27 项通过，`--list` 也是 28 + 27；共用配置仍是 16 个文件 206 项；开发服务器零依赖扫描报错。`test:browser:slider` 22 项通过；`trade-terminal-page-boot`、`root-startup-fallback`、`mobile-market-bar`、`mobile-market-bar-provider`、`token-selector-trigger-visual-contract` 75 项通过；`node --test scripts/*.test.mjs` 95 项通过。双开关构建通过，余量（关闭 / 开启配对）：总量 6,147 / 3,333，静态启动闭包 4,387 / 3,483，手机运行时 1,902 / 1,908，桌面运行时 944 / 1,032，`trade-terminal-page` 994 / 1,003，`token-selector-popup` 469 / 474，`api-wallet` 208 / 316，`vaults-page` 273 / 274，其余分项都在 598 以上；`perf:startup` 39 个分块 1,318,635 gzip 字节；Lambda、`check-lambda`、`node --check`、`test:cloudfront`、`verify-chart-build` 都是 exit 0。`pnpm audit` 未运行（没有改依赖）；`pnpm test:brand` 本轮未重跑（品牌文件与读取方都没改）。

## 第四轮修改（2026-12-08，第三轮复审之后，追加）

第三轮复审（gpt-6.2-sol，`phase4-review-b13-round3-gpt-6.2-sol.md`，未入库）结论「需小修后通过」：第二轮五条全部关闭。新发现 A 一条（第三轮的 `pointer-events-none` 让价格靠触发器一端的字失去拖选与双击选字的起点）、B1 三条（触发器悬停与两个控件按压的反馈、展开按钮 44px 热区被缩小、只忽略触摸的展开回调都测不出）、B2 两条（抽屉边带被伪元素涂色、价格常态就被遮一条时帧间计数仍为 0）、C 一条（全文可达性写过头）。

**撤回。** 总控决定把行情栏的热区改动整体撤回、交运营方决定。理由：触发器盒子从左列溢出 3–24px 伸进价格列的起始处，而价格与涨跌正是从这条边开始排，这一条像素只能归一个元素——归价格（基线）则 20 格丢触发器 3 个点；归触发器（第三轮）则那里的字失去悬停提示、双击与拖选起点；提层（第二轮）或淡出则反馈画到价格字形上。三种都改了本批条目之外的价格行为（`AGENTS.md`，Change discipline）。`mobile-market-bar-view.tsx` 回到基线：`git diff 35cb02cbd -- apps/terminal/src/components/trade/mobile/mobile-market-bar-view.tsx` 为空。`11cabe2d0` 留在历史里，运营方选「归触发器」时两处类名即可恢复。选币抽屉（P35）与选币列表列宽（c）不动。上面各轮里「(a) 已修」的说法以本段为准：(a) 改为停在此项，待运营方。

**基线九点读数（独立量，`elementFromPoint`，六宽 × 深浅 × en / ar × 两种组合）。** 48 格中 28 格 9/9。20 格各丢 3 个点，都是触发器行尾一侧那一列（英文为右列 `110110110`，阿文为左列 `011011011`）：375px 最坏组合（深浅 × en / ar，4 格），361 与 360px 的两种组合（16 格）。丢的点落处：最坏组合为价格 `span`、涨跌 `div`、涨跌 `div`；普通组合为价格、价格、涨跌，三者都带 `title`。与复审第 4 节「28 格全中、20 格各丢触发器一侧三个点」一致；复审用的是真实触摸协议，这里是命中测试。

**折中做法（临时量，未提交）。** 价格列 `pointer-events-none`、展开按钮 `pointer-events-auto`，价格 `span` 与涨跌 `div` 各加 `pointer-events-auto`。六宽 × en / ar × 两种组合（浅色）的读数与基线逐格完全相同：同样 20 格丢 3 点、落处相同；交叠条里逐像素取样的点全部落在价格或涨跌上（例：360px 英文最坏组合 432 + 672 个样本点，普通组合 420 + 320），没有一个落到触发器；价格靠触发器一端的字仍是悬停目标、双击与拖选起点。原因：价格与涨跌是 `items-start` 的弹性子项，盒宽等于文字宽，正好盖住整条交叠条，所以这个折中不改变任何命中，等于基线。同一探针对「归触发器」做法：48 格全中；那个字上双击，390–360px 的大多数格子与 320px 最坏组合选区为空并记两次触发器点击（390px 英文普通组合与 320px 普通组合那个字没被盖到，仍选中），拖选除 359px 外全部为空。

**规格去向表。**

| 原断言 | 去向 | 原因 |
| --- | --- | --- |
| 「phone market bar trigger」各格触发器九点 `111111111` | 改为逐格登记的基线读数：图样与丢点落处（`expectedTriggerHits`，手写），多一格、少一格或点数不同都失败 | 撤回后 20 格不再是 9/9；登记原因「待运营方：交叠条归属」。这是唯一改写的已有断言 |
| 同一用例里 `de-DE` 九点 `111111111` | 改为登记值（360px 等格为 `110110110`） | 同上 |
| 「feedback」用例按下点在触发器宽度的 0.9 处、九次点击计数为 9 | 按下点改为触发器中心；点击计数改为登记图样里 `1` 的个数 | 0.9 处在 20 格里落在价格上，不再是触发器 |
| 价格字形被替换像素为 0（悬停、按压、常态） | 原样保留 | 基线绘制顺序满足 |
| 其余（栏高、文字边缘、展开九点、列表、抽屉） | 原样保留 | — |

**新增断言。** 鼠标悬停时触发器区域、按下时触发器与展开按钮各自区域相对无指针帧有像素变化（超过 20 个像素，鼠标与模拟触摸两种上下文，深浅主题都量；模拟触摸上下文里按下用的是鼠标协议，真实触摸协议的按下在无头 Chromium 里不进入 `:active`）；展开按钮 44px 热区四边中点与四角内侧 1px 共 8 个点都命中，`::after` 计算宽高 44px、`transform` 与 `scale` 为 `none`；真实触摸协议（`page.touchscreen.tap`）点展开按钮后 `aria-expanded` 为 `true`、`aria-controls` 指向详情、详情可见，再点一次收起（390 / 360 / 320px，en 与 ar；夹具给 `MobileMarketBarView` 加了真实的展开状态）；360 与 320px、en 与 ar、两种组合下，靠触发器一端的价格字符最上层是带 `title` 的价格 `span`，双击选中价格全文，从价格起点拖到终点选中全文（Playwright 鼠标协议）；抽屉左右边带取截图像素，必须全部是抽屉表面颜色（`sheet-occluder`）。未做：`bar-static-strip`（价格常态就被遮一条时帧间计数仍为 0），字形基准要换成独立来源，登记为后续。

**文档。** `CHANGELOG.md` 删掉行情栏那一条（交叠区可点、悬停提示不再出现），本批对用户可见的变化只剩选币抽屉与选币列表价格列。`docs/layout-integrity.md` 行情栏一段改写为「停在此项，待运营方」，含方案表；全文可达性按事实写：包络内完整显示，包络外会省略，全文可从 `title`、双击选中、可访问性树与现货展开详情读到（后两者是复审的读数）。`AGENTS.md` 指针改为行情栏未改、归属待运营方。

**未决（待运营方）。** 交叠条归属（基线 / 归触发器 / 其他），行情栏最坏组合的整体排法，361 / 360px 静态文字交叠，320px 名称槽，D15。后续：`bar-static-strip` 的独立字形基准；`scripts/ci-workflows.test.mjs` 未钉住新 CI 步骤（第三轮已登记）。

**回退总检（第四轮，`mutate4.py`；注入后存 diff，跑完逐字节还原；浏览器 60 项）。**

| 变异 | 浏览器 | 拦下的断言 |
| --- | --- | --- |
| `r3-trigger`（加回 `11cabe2d0` 的两处类名） | 11 败 | 登记的触发器点击数与九点图样、价格字符最上层元素 |
| `r2-z1`（加回第二轮左列 `relative z-1`） | 15 败 | 登记的点击数与九点、按压被替换的价格像素 |
| `bar-no-hover`（删掉触发器悬停底色） | 6 败 | 触发器悬停反馈 |
| `bar-expand-press`（删掉展开按钮按压底色） | 6 败 | 展开按钮按压反馈 |
| `bar-expand-offset`（`after:scale-90`） | 6 败 | 44px 四边内侧命中 |
| `bar-expand-ignore-touch`（只忽略 `pointerType === "touch"`） | 3 败 | 真实触摸点开后 `aria-expanded` |
| `sheet-occluder`（伪元素给边带涂色） | 12 败 | 边带截图像素 |
| `list-shift-header-narrow` / `list-359-only` / `list-74` / `list-391` / `c-revert` | 5 / 1 / 5 / 1 / 有失败 | 列头左边或列宽 |
| `popup-filter`、`control`、`popup-inset`、`rtl-js`、`popup-opacity`、`mask`、`short-content` | 全部有失败 | 抽屉几何、背景、mask、filter |
| `spot-cap`、`perp-cap`、`boundary-expected`（Vitest） | 各 1 败 | 包络 |

**第四轮验证。** `pnpm check`、`pnpm typecheck`、`git diff --check`、`memory:check`、`memory:test` 通过。全量 Vitest（沙盒外）首跑 13,926 通过、1 跳过，没有超时。`market-selector-layout`（`CI=1 --fully-parallel --workers=2`）两轮各 60 项通过，各用时 165 秒；两个 CI 分片各实跑一次 30 + 30 项通过，`--list` 同为 30 + 30；共用配置仍是 16 个文件 206 项；开发服务器零依赖扫描报错。`test:browser:slider` 22 项通过；`trade-terminal-page-boot`、`root-startup-fallback`、`mobile-market-bar`、`mobile-market-bar-provider`、`token-selector-trigger-visual-contract` 75 项通过；`node --test scripts/*.test.mjs` 95 项通过。双开关构建通过，余量（关闭 / 开启配对）：总量 6,458 / 3,434，静态启动闭包 4,503 / 3,460，手机运行时 1,906 / 1,915，桌面运行时 961 / 994，`trade-terminal-page` 1,006 / 1,015，`token-selector-popup` 470 / 477，`api-wallet` 212 / 317，`vaults-page` 272 / 277，其余分项都在 598 以上；`perf:startup` 39 个分块 1,318,654 gzip 字节；Lambda、`check-lambda`、`node --check`、`test:cloudfront`、`verify-chart-build` 都是 exit 0。`pnpm audit` 与 `pnpm test:brand` 未运行（没有改依赖、品牌文件与读取方）。

## 第五轮修改（2026-12-08，第四轮复审之后，追加）

第四轮复审（gpt-6.2-sol，`phase4-review-b13-round4-gpt-6.2-sol.md`，未入库）：撤回与基线九点证实，另有 minor 两条（B1：鼠标悬停可以冒充按压、中心按压漏掉可点的边缘）、nit 三条（C：包络外「会被省略」过宽、折中方案少列一条实现条件与量法来源、按压点迁移理由少了 RTL），以及六条构造性绕过。本轮只改浏览器规格、`docs/layout-integrity.md` 与本记录，没有改产品文件；已有断言原样保留，新断言另加。

**对前文的更正（不改原文，以本段为准）。**

- 第四轮「规格去向表」第三行写「0.9 处在 20 格里落在价格上」，范围不对。复审 `probe.cjs` 读到：0.9 点只在 10 个英文格落空；另外 10 个阿文格的空点在 0.1 处（阿文的行尾在物理左侧）；中心 48 格全中。中心点本身不错，错的是原因只写了英文一侧。
- 第四轮「折中做法」一段写价格与涨跌「盒宽等于文字宽，正好盖住整条交叠条」，说法不对。覆盖靠的是命中盒：复审在 360px 英文最坏组合量得涨跌 `div` 盒宽 112px、文字 Range 宽 76.70px。折中做法也少列了一个条件：展开按钮要恢复 `pointer-events-auto`，所以是三个子元素（价格 `span`、涨跌 `div`、展开按钮）各自恢复指针。
- 第四轮「文档」一段转述的「包络外会省略」已在 `docs/layout-integrity.md` 改为「可能省略」，只写已测的两个值（360px，`10,000,000` 98 / 98 没有省略，`1,222,222,222` 112 / 125 被省略）与已测的入口。
- 方案表里提层一行的读数来自第二轮复审的强制伪类与作者的掩码量法，第四轮复审同口径复测相同；淡出一行是作者自报，复审没有按原采样复测。两行已在文档里注明。

**新增断言（`market-selector-layout.e2e.ts`）。**

- 反馈用例改名为 `… hover and press never repaint the price, press shows at both hittable ends of the trigger, and each registered trigger point opens the selector`，并注明行情栏夹具只记录触发器点击（落在价格或涨跌上的点不计数）。
- 普通鼠标上下文、浅色：触发器按压帧与悬停帧相比超过 20 个像素不同；展开按钮先悬停取帧再按下，按压帧与悬停帧相比也要超过 20 个像素。深色不断言这一条：第四轮复审的像素表里，深色触发器悬停与按压相对无指针帧的变化范围逐宽相同，按压与悬停在截图上分不开。深色仍断言按压帧与无指针帧不同。
- 中心按压保留；另在登记图样中间一行为 `1` 的两端列各按一次：逻辑行首与逻辑行尾，阿文物理镜像。在丢点的 20 格里，行尾一侧取到的是中心列。每次要求按下时的计算底色等于中心按压的底色，按压帧与无指针帧相比超过 20 个像素；浅色鼠标上下文另与悬停帧比较。
- 构造性绕过里便宜的三条一并补上：展开按钮 `::after` 的计算 `left` / `top` / `translate` 等于基线值（`17px` / `14px` / `-50% -50%`）；触发器盒内上、中、下三行每隔 1px 取样，命中只能是触发器、价格 `span` 或涨跌 `div`，圆角带里的点跳过；新增一个用例，在 360px（en 与 ar）用普通鼠标点击展开按钮，`aria-expanded` 与详情随之切换。

**回退总检（第五轮，`mutate5.py`；注入后先存 diff 再跑，跑完逐字节还原；行情栏变异用 `-g "market bar"`，先 `--list` 得到 24 项；其余跑全套）。**

| 变异 | 浏览器 | 拦下的断言 |
| --- | --- | --- |
| `bar-desktop-active`（两个控件的按压底色限定为 `(hover:none)`，复审变异） | 第四轮规格 2/2 绿；本轮 6 败 | 浅色鼠标上下文触发器按压帧与悬停帧不同 |
| `bar-edge-press`（触发器物理右侧 20% 按下时底色透明，复审变异） | 第四轮规格 2/2 绿；本轮 12 败 | 逻辑行尾（英文 0.9）与逻辑行首（阿文 0.9）按压底色 |
| `bar-expand-subpixel`（`::after` 横向多平移 0.5px） | 6 败 | `::after` 的计算 `translate` |
| `bar-expand-ignore-mouse`（展开回调忽略 `pointerType === "mouse"`） | 1 败 | 鼠标点击后 `aria-expanded` |
| `bar-quote-cover`（价格容器向触发器伸出 10px 透明热区） | 11 败 | 触发器三行 1px 取样、登记九点、逻辑行尾按压 |
| `bar-static-strip`（价格首字常态被 8px 色块遮住） | 24 项全绿，**未拦下** | 登记为后续 |
| `r3-trigger`（加回 `11cabe2d0` 的两处类名） | 11 败 | 登记点击数、九点、价格首字最上层元素 |
| `r2-z1`（加回第二轮左列 `relative z-1`） | 15 败 | 同上，另有悬停 / 按压替换的价格像素 |
| `bar-no-hover` | 6 败 | 触发器悬停反馈 |
| `bar-expand-press` | 12 败 | 展开按压反馈；新加的按压与悬停不同 |
| `bar-expand-offset` | 6 败 | 44px 四边内侧命中 |
| `bar-expand-ignore-touch` | 3 败 | 真实触摸点开后 `aria-expanded` |
| `sheet-occluder`（全套） | 12 败 | 边带截图像素 |
| `list-shift-header-narrow` / `list-359-only`（全套） | 5 / 1 败 | 列头左边 / 359px 列宽 |
| `popup-filter`（全套，`--max-failures=1`） | 首败即停 | 抽屉几何读数（`toMatchObject`） |

各变异的定向 Vitest（安全区、弹窗表面、选币器接线、关闭控件契约，4 个文件 61 项）都通过：这些变异只在浏览器里可见。

**仍未补、登记为后续。** `bar-static-strip`（价格常态就被一条 8px 色块遮住时，帧间计数仍为 0）需要独立来源的字形基准，本轮仍绿；`sheet-scrim-string-bypass`（词法契约里期望字串放进无关属性）要改 `modal-surface-contract.test.ts`，在 `apps/terminal/src` 下，本轮范围不含；`ci-drop-step`（删掉 CI 步骤后 `scripts/ci-workflows.test.mjs` 仍过）按总控要求不改该文件。

**第五轮验证。** `pnpm check`、`pnpm typecheck`、`git diff --check` 通过；`memory:check`、`memory:test` 通过。`market-selector-layout`（`CI=1 --fully-parallel --workers=2`）两轮各 61 项通过（多出的 1 项是新加的鼠标点击展开用例），用时 313 秒与 443 秒（Playwright 自报 5.2 / 7.3 分钟）；CI 两片（`--fully-parallel --shard`）`--list` 为 31 + 30；共用配置仍是 16 个文件 206 项。本轮没有改产品文件，全量 Vitest、双开关构建、Lambda 与 `pnpm audit` 未运行（第四轮已在同一产品代码上跑过，产品文件本轮零差异）。

## 第六轮：行情栏照官方改（2026-12-08，运营方决定之后，追加）

**依据。** 运营方 2026-12-08 决定行情栏「照官方改」。官方读数来自总控的只读实测（`phase2c-official-four-decisions.md`，未入库）：触发器与价格是先后排列、互不交叠的两个盒子；390 / 360 / 320px 的 HYPE 触发器可点区域到 184.5px，价格从 204.5px 起；长名称去掉 `-USDC`（`FARTCOIN-USDC` 显示为 `FARTCOIN`）；320px 下涨跌折成两行落在价格下方；价格没有 `title`。

**改动（只改类名与纯展示结构，没有新 hook、store 或运行时依赖）。**

- `mobile-market-bar-view.tsx`：`marketGrid` 由两列网格改为弹性一行（`flex`，宽档间距 12px，窄于 360px 为 8px）；`marketQuote` 为 `grow shrink-0`，价格列按价格自身宽度占位、不收缩；`marketChange` 为 `w-0 min-w-full`，不参与占位、按价格列宽折行；窄档去掉 `max-[360px]:gap-1`，价格与展开按钮之间保持 8px。
- `mobile-token-selector-view.tsx`：触发器去掉 `shrink-0`，名称行加 `max-w-full`，名称 `min-w-0 overflow-hidden text-ellipsis`；新增纯函数 `shouldHideMobileQuoteSuffix(kind, pairName)` 与 `MOBILE_COMPACT_NAME_MAX_LENGTH = 9`，为真时后缀 `span` 加 `sr-only`（名称的 `title` 与文本仍是全名）。`token-selector-trigger.tsx` 把结果传给视图；浏览器夹具用同一个函数。
- 价格的 `title`、`aria-hidden` 占位与展开按钮不变（价格保留 `title`，与官方不同）。

**名称缩写的契约核对。** `docs/spot-market-names.md` 规定现货显示名在每个界面都是同一个名字；同一底层资产可以有多个报价币，现货去掉 `/USDC` 会与同名永续或不同报价币的同名现货混淆，所以现货不缩写（停在此项）。HIP-3 永续的短名已去掉 DEX 前缀，不同 DEX 的同名市场靠报价币与徽标区分，也不缩写。只有主 DEX 的 USDC 永续、全名超过 9 个字符时去掉 `-USDC`：主 DEX 永续名称唯一，名称下方仍有 `Perp` 与杠杆徽标。9 个字符取自官方两个样本（`HYPE-USDC` 保留，`FARTCOIN-USDC` 去掉），官方确切规则没有读到。触发器的可访问名称是 `Select token`（基线如此，未改），全名在名称 `title`、DOM 文本与选币器列表里。

**过程中发现并改掉的两处。** 一是第一版把价格列写成 `flex-1`，基准为 0，结果收缩的是价格（360px 起最坏组合价格被裁）而不是名称；改为 `grow shrink-0`。二是名称所在的列 `items-start`，名称行不随列收缩，名称与下拉箭头画出触发器盒，360px 最坏组合的箭头画到价格上；名称行加 `max-w-full` 后名称按省略号收缩，规格新增「触发器内容不溢出」断言钉住。三是窄档价格与展开按钮间距若保持 4px，320px 最坏组合价格右缘贴到展开按钮 44px 热区左缘，从价格起点拖到终点时终点落在展开按钮上、选区越过价格（第五轮的价格拖选断言报出）；窄档改为 8px，规格新增「展开热区不与价格、涨跌文字相交」。

**读数。** 见 `docs/layout-integrity.md`（行情栏：已按官方做法处理）的读数表：48 格九点全中；触发器盒与价格、涨跌文字盒在所有格子都不相交，宽档间距 12px、窄档 8px；361 / 360px 的静态文字交叠消失；栏高没有一格超过基线最大 73px，变高的只有 390px 最坏组合（67 → 73），320px 普通组合变矮（71 → 65）；加载占位时最坏组合不截名称，栏高 67 / 65px。

**仍待运营方。** 现货长名称放不下时怎么让：包络最坏组合（现货 `ANSEM-19/USDC`）在 375 / 361 / 360 / 320px 以省略号截去名称末尾 12 / 26 / 27 / 13px。这是按契约不能去掉现货报价币之后的兜底，官方样本里没有。可选：（a）保持省略号；（b）375px 及以下名称改用窄档 13px；（c）价格在 375px 及以下改用 16px；（d）允许名称折行、栏变高（超过 73px，需要另行同意）。缩写阈值 9 个字符也请运营方确认。

**规格去向表。**

| 原断言 | 去向 | 原因 |
| --- | --- | --- |
| `expectedTriggerHits` 登记 20 格丢点（en `110110110`、ar `011011011`，落处价格 / 涨跌） | 清成全部 `111111111`，`lost` 为空；「待运营方：交叠条归属」关闭 | 触发器与价格不再交叠 |
| `BAR_HEIGHT` 最坏 390px 67、普通 320px 71 | 改为 73 与 65，其余不变；另加不超过 73px 的上限断言 | 390px 最坏组合涨跌折两行；320px 普通组合涨跌不再折行 |
| `BAR_TEXT_EDGES`（英文名称右缘、价格左缘逐宽手写值） | 删除，改为：触发器盒与价格、涨跌文字盒不相交；名称可见部分止于价格之前（阿文镜像）；名称、箭头与徽标不溢出触发器 | 手写边缘值随排法全部改变，结构断言覆盖原意（名称与价格不交叠） |
| 视觉契约 `marketGrid` 含 `grid-cols-2 …`，用例名「keeps the complete market pair visible in narrow viewports」 | 改为 `flex min-h-[61px] min-w-0 items-center gap-x-3 px-4 py-2.5`、不含 `grid-cols-2`，另钉 `grow shrink-0`、`w-0 min-w-full`、触发器 `min-w-0` 且无 `shrink-0`、名称省略号；用例改名 | 排法改变；名称不再总是完整可见 |
| 反馈用例的两端按压列 | 不改代码：图样全 1 后两端列为 0.1 / 0.9 | 由登记图样推出 |

新增：名称截断只出现在登记的四格（`expectedNameCut`，待运营方）；名称 `title` 与文本为全名，普通组合可见名称为 `FARTCOIN`；展开 44px 热区不与价格、涨跌文字相交；加载占位（价格为空，en / ar，两种组合）九点全中、不相交、不溢出、栏高不超过 73px；`shouldHideMobileQuoteSuffix` 的单测（主 DEX 长 USDC 永续为真；`HYPE-USDC`、现货、HIP-3、非 USDC、缺类型、空名为假）。

**回退总检（`t2mut.py`；注入后先存 diff 再跑，跑完逐字节还原；视觉契约单测 4 项 + 浏览器 `-g "market bar"` 24 项，先 `--list`）。**

| 变异 | 单测 | 浏览器 | 拦下的断言 |
| --- | --- | --- | --- |
| `restore-overlap`（行情栏视图整份恢复到基线网格，触发器视图保持新版） | 1 败 | 6 败 | 价格紧跟触发器的间距、390px 最坏 / 320px 普通栏高。补「间距」断言之前只有栏高拦下 2 项：新触发器可收缩，基线网格里也不再交叠，只是名称截得更多、价格不紧跟 |
| `overlap-360-only`（只在 360px 恢复两列网格） | 1 败 | 1 败 | 价格紧跟触发器的间距（补这条之前浏览器 24 项全绿） |
| `overlap-rtl-only`（只在 RTL 恢复两列网格） | 1 败 | 6 败 | 间距、登记的名称截断、栏高 |
| `overlap-light-only`（只在浅色恢复两列网格，样式表注入） | 通过 | 6 败 | 同上 |
| `overlap-spot-only`（现货触发器不收缩，恢复溢出） | 通过 | 6 败 | 触发器盒与价格文字相交、登记九点、名称截断、逻辑行尾按压 |
| `abbreviate-spot`（现货也去掉 `/USDC`） | 1 败 | 6 败 | 栏高（名称变短后涨跌不再折行）、可见名称；单测的现货为假 |
| `abbreviate-all-kinds`（任何类型都去掉报价币） | 1 败 | 6 败 | 同上；单测的 HIP-3 为假 |
| `change-nowrap`（涨跌不折行） | 1 败 | 6 败 | 栏高 73 → 67 等 |
| `change-sizes`（涨跌参与价格列占位） | 1 败 | 6 败 | 栏高等 |
| `quote-shrinks`（价格列改回 `min-w-0 flex-1`，可收缩） | 1 败 | 6 败 | 栏高、320px 最坏组合价格拖选越界 |
| `narrow-quote-gap`（窄档价格与展开按钮间距回到 4px） | 通过 | 1 败 | 320px 价格拖选终点落在展开按钮上 |
| `name-no-truncate`（名称行去掉 `max-w-full`，不随列收缩） | 通过 | 4 败 | 登记的名称截断（名称不缩而画出触发器） |
| `restore-both`（两份视图都恢复到基线） | 2 败 | 24 项超时 | 夹具引用新导出 `shouldHideMobileQuoteSuffix`，基线视图没有它，页面起不来；这一条只说明夹具依赖新导出，不算有效的读数 |

**第六轮验证。** `pnpm check`、`pnpm typecheck`、`git diff --check` 通过；`memory:check`、`memory:test` 通过。全量 Vitest 第一次与回退总检之前的浏览器探针同时跑，11 个文件 44 项失败（`mobile-agent-sync-modal` 33 项等，多为 5 秒 / 10 秒超时，都不引用行情栏或选币器文件），逐个文件单独重跑全部通过；回退总检结束、机器空闲后再跑全量（`--maxWorkers=4`）：13,927 通过、1 跳过，exit 0。`market-selector-layout`（`CI=1 --fully-parallel --workers=2`）两轮各 61 项通过，222 秒与 217 秒；CI 两片各实跑一次 31 + 30 项通过，`--list` 同为 31 + 30；共用配置仍是 16 个文件 206 项；开发服务器零依赖扫描报错。`test:browser:slider` 22 项通过；`trade-terminal-page-boot`、`root-startup-fallback`、`top-nav`、`mobile-market-bar`、`mobile-market-bar-provider`、`token-selector-trigger-visual-contract`、`i18n-reactivity-contract` 共 368 项通过；`node --test scripts/*.test.mjs` 95 项通过。双开关构建通过，余量（关闭 / 开启配对，字节）：总量 6,373 / 3,889，静态启动闭包 4,435 / 3,484，手机运行时 1,915 / 1,910，桌面运行时 1,007 / 1,008，`trade-terminal-page` 907 / 913，`token-selector-popup` 471 / 473，`api-wallet` 210 / 315，`vaults-page` 273 / 275，其余分项都在 598 以上；`perf:startup` 39 个分块 1,318,608 gzip 字节；Lambda、`check-lambda`、`node --check`、`test:cloudfront`、`verify-chart-build` 都是 exit 0。`pnpm audit` 与 `pnpm test:brand` 未运行（没有改依赖、品牌文件与读取方）。
