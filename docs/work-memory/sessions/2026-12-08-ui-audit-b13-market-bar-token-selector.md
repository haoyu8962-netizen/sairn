<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b13-market-bar-token-selector",
  "date": "2026-12-08",
  "title": "UI 审查批 13：手机行情栏与选币器",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "pr-review"],
  "summary": "处理 2026-12-07 UI/UX 审查的 C-R5、P35 与 A-R15 选币分类一条。P35 已修：手机选币抽屉表面盖满视口宽度，横屏安全区改为表面的物理左右内边距，独立浏览器规格在 667×375 与 568×320、安全区 44/36、深浅主题与 en/ar/ru 下断言边带最上层是抽屉表面且不透明。C-R5 先定数据包络（主网市场名最长 13 字符，价格永续 9、现货 10 字符，1,234,567.89 到不了），按包络最坏组合行情栏在 390/375/361/360/320px 分别差 0.61/15.61/29.61/30.61/5.60px、选币列表在 375/360/320px 差 2/17/57px，只靠列宽与间距放不下，停在此项交运营方。A-R15 探针未复现：分类行有无只由分类决定，未改动。CI 尚未运行新浏览器规格，需要工作流加一步。",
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
