<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b12-orderbook-narrow",
  "date": "2026-12-08",
  "title": "UI 审查批 12：订单簿窄宽长数值",
  "kind": "task",
  "status": "recorded",
  "topics": ["market-recovery", "i18n-runtime"],
  "summary": "审查 C-R4。推出真实数据的价格最长长度表（永续/HIP-3/现货 × szDecimals 0–5），确认「混合八位小数快照」到不了；以它加九位数量为包络。桌面订单簿 180–279 px 列宽改为 0.85/1/1.15，≤261 px 内边距 4 px、档位数字 11 px，267/310/282/232 px 下包络内三段文字不相交；211 px 两组数据仍相交，登记为不保证。手机分栏列头改为两端对齐，320 px 下 ja、zh-TW、tr、ar 的 (USDC) 不再被截。手机紧凑簿 320 px 一组、最近成交面板的截断停在待决。本机 macOS Chrome 读数，未上真机。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/orderbook/orderbook-panel-view.tsx" },
    { "path": "apps/terminal/src/components/trade/orderbook/orderbook-row.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-book-view.tsx" },
    { "path": "apps/terminal/src/lib/tests/orderbook-value-envelope.test.ts" },
    { "path": "apps/terminal/tests/browser/orderbook-layout.pw.ts" },
    { "path": "apps/terminal/tests/browser/orderbook-layout.fixture.tsx" },
    { "path": "docs/orderbook-layout.md" },
    { "path": "docs/layout-integrity.md" }
  ],
  "supersedes": []
}
-->
# UI 审查批 12：订单簿窄宽长数值

## 背景与范围

审查条目 C-R4（原报告 Critical，复核「部分成立」）：正常数据、默认宽度下没有复现；九位数量在 1001 px 默认宽度与拖窄后相交，「混合八位小数快照」压力数据下相交更多，手机分栏 320 px 俄语累计列头越界。本批只改盘口与成交面板的排版，订阅、传输、行数据计算、悬停、脉冲、配色、网格默认几何不动。分支 `fix/ui-audit-b12-orderbook-narrow`，基线 `35cb02cbd`。

## 结论与依据

### 数据包络的推导

价格显示的小数位来自 `getSnapshotPriceDecimals(快照, 分组档位小数位 ?? szDecimalsToPriceDecimals)`：取分组档位与快照里各档价格的最大小数位。Hyperliquid 价格至多五位有效数字（整数例外），小数位不超过永续 `6 - szDecimals`、现货 `8 - szDecimals`；HIP-3 在订单簿面板里按永续处理（`selectedMarket.kind !== "spot"`）。所以 1 以下的价格受小数上限约束，1 及以上的价格至多 `1,234,567`（假定整数部分不超过七位）。表见 `docs/orderbook-layout.md`「长数值包络」，由 `orderbook-value-envelope.test.ts` 枚举 szDecimals 0–5、1e-9 到 1e7 的中间价（七个尾数）、`getPriceGroupingOptions` 的全部档位和中间价两侧各 24 档（跨 10 的幂）钉住，1 以下精确等于表值、1 及以上等于 9 个字符。

推论：价格小数位与数量小数位之和恒为 6 或 8，所以八位小数价只出现在 szDecimals 0 的现货，那里数量是整数；`1,234,567.89000000` 这种高价配八位小数的组合到不了。数量没有元数据上限，包络取审查用的九位数量。还有一个包络外的情形：标记价缺失时分组档位为空，价格小数位回退到市场上限（现货 szDecimals 0 时 `12.34500000`）；它在 `orderbook-panel.tsx`，不在本批范围内，列为后续。

### 改动

- 桌面订单簿：`orderbook-row.tsx` 新增三个类常量，列头（`orderbook-panel-view.tsx`）与档位行共用；常量放在行组件里，是因为手机紧凑簿也引入 `OrderbookRow`，放在面板视图里会把整个视图带进 `trade-terminal-page` 分块（第一版这样做，`trade-terminal-page` 只剩 140 字节余量）。180–279 px 用 `0.85fr / 1fr / 1.15fr`（数量列宽不变，列头单位余量不变；价格列让给累计列）；≤261 px 内边距 4 px（列头、档位行、价差栏），档位行数字 `text-2xs`。宽于 279 px 的 `1fr / 2fr / 2fr` 不变，读数显示包络在 282、310 px 已经放得下。容器查询用任意变体 `[@container_orderbook-panel_(…)]`，断点值与 `styles.css` 相同；第一版用 `max-width:17.4375rem` 盖住了 ≤179 px 的两列规则，被新加的「share their column edges」用例拦下，改为范围查询 `(11.1875rem<width<=17.4375rem)`。`styles.css` 的 ≤279 px 等宽规则因此不再生效，该文件不在本批边界内，未删。
- 手机分栏列头：每半边从两列等宽网格改为两端对齐的 flex，价格列头不收缩，累计列头仍 `truncate` 作保护。边缘位置不变（用例逐语言比对列头与首档文字的外缘、内缘，差 < 1 px）。

## 验证与限制

### 读数

全部是本机 macOS Chrome（Playwright 自带通道 `chrome`），Playwright 协议输入，读的是真实渲染；没有真机、WebKit、Firefox、Linux 读数。

| 宽度 | 数据 | 改前 | 改后 |
| --- | --- | --- | --- |
| 267（1440 默认） | 七位整数价 + 基础币九位 | 数量与累计相交 4.00 px | 0 |
| 232（1100 拖到最小） | 同上 | 15.66 px | 0 |
| 211（1001 拖到最小） | 同上 | 22.67 px | 2.83 px（不保证） |
| 211 | 现货八位小数价 + 计价币九位 | — | 价格与数量 0.56 px（不保证） |
| 282、310 | 包络三组 | 0 | 0 |

211 px 的分析：11 px 下三段文字合计约 207 px，内容宽度 195 px（4 px 内边距），差约 12 px；任何列分配都放不下，再小一档是 10 px（`text-3xs`），超出「更小一档」的授权。手机紧凑簿 320 px（梯子 126.08 px）：现货八位小数价旁计价金额小于 1（`0.000012`，部分成交剩余可能出现）时与价格相交 8.47 px；`getCompactOrderbookSizeText` 不能把非零数量缩成 0，紧凑行的内边距与估宽常量在 `lib/ui/orderbook-layout.ts`，不在本批边界内。390、375 px 通过。

最近成交（第 5 条，探针未入库：在 `orderbook-layout.html` 里临时把真实 `TradeRow` 放进 `orderbook-panel-container`，量完已删）：

| 面板 | 截断（省略号） |
| --- | --- |
| 267 | `123,456,789.12`（89 > 81 px） |
| 310 | `0.00001234`（68 > 57 px） |
| 282 | `1,234,567`（57 > 52）、`0.00001234`、`0.000012`（54 > 52） |
| 232 | `123,456,789.12`、`123,456,789`、BTC `1,234.56789`（71 > 68） |
| 211 | 上述各项 |

停在此项的原因：行里的价格、数量各自 `truncate`；去掉截断让文字溢出，在 232、211 px 会互相压住，从右往左的布局里价格（物理 `text-left`）会伸出面板。合并价格与数量为一个跨两列的 flex（价格不收缩、数量在放不下时才截断）能让 267–310 px 不再截断，但数量在 211 px 仍会被截，而截断不能落在金额上；表头内边距在 `trades-panel.tsx`、列模板在 `styles.css`，都不在本批边界内。

### 质量门

见本批最终报告（单元、属性、浏览器、变异与回退总检、类型、包体、安全门的命令与读数）。浏览器用例的入口是已有的 CI 步骤 `tests/browser/orderbook-layout.pw.ts --config tests/browser/playwright.config.ts`，没有新文件、新配置；`--list` 收集到新用例。摘要（本机，2026-12-08）：

- `CI=1` 下（Playwright 自带 Chromium，端口改到 4450 的临时配置，跑完删除）`orderbook-layout`、`orderbook-hover`、`orderbook-level-pulse` 97 个用例通过；加上 `desktop-grid-layout` 的一次是 100 个通过。
- `test:browser:orderbook-cls`（端口 4179）改前改后同为 `control=0.001975 initialization=0 size=0 rank=0`。
- 回退总检：列分配、内边距、字号各自回退，只在 232 px 档或只在 267 px 档回退，只在从右往左（行组件里按 `dir` 回退）、只在计价币单位下回退，列头不用共享列类，价差栏内边距回退，分栏列头回到网格，占位行高度不同源，待处理清单少一项，都至少有一个用例变红。用 Tailwind `rtl:` 变体写的从右往左回退没有变红：注入后英文的 211 px 读数也变了，说明这个变体写法本身没有只作用于从右往左，未深究。
- 包体（`VITE_MOBILE_PAIRING_ENABLED=false` / `true`，同一工作树两次构建）：总量余量 6,025 / 3,486，`trade-terminal-page` 885 / 895，桌面运行时 913 / 991，`api-wallet` 212 / 316，`vaults-page` 276 / 273。

## 后续与替代关系

待运营方决定：

1. 211 px（md 列边界拖到最小）不保证包络：可选提高订单簿最小列数（`desktop-grid-layout.ts`，要升存储键）、窄档隐藏累计列、窄档数量缩写或 10 px 数字，各有代价（几何契约、信息隐藏、ADR 0046 不缩写、可读性）。
2. 手机紧凑簿 320 px 的小于 1 的计价金额：改 `lib/ui/orderbook-layout.ts` 的紧凑行内边距（与估宽常量一起），或接受现状。
3. 最近成交截断：需要 `trades-panel.tsx` 与 `styles.css` 一起改；方案见上。
4. `styles.css` 里 `.orderbook-grid` 的 ≤279 px 等宽规则已被覆盖，可删并同步 `responsive-panel-layout.test.ts`。
5. 标记价缺失时价格小数位回退到市场上限（包络外），`orderbook-panel.tsx`。
6. 审查读到的俄语 320 px `YPE)` 越界在基线上没有复现；改后 14 种语言都通过。
