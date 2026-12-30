<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-30-market-ticker-disc",
  "date": "2026-12-30",
  "title": "给仍显示字母的市场补真实图标，补不到的自动画代码圆标",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "hyperliquid-api"],
  "summary": "在售 760 个市场里没有真实图标的从 173 个降到 136 个：9 个 HIP-3 市场和 20 个现货代币按审过的身份借图源的图标，11 个项目用自己的官方图标。剩下的由终端画代码圆标，不发请求。断网后失败的图标在网络恢复时重取。不建大图标库。",
  "thread": null,
  "baseCommit": "474eb90ac",
  "commits": [],
  "sources": [
    { "path": "docs/market-icons.md" },
    { "path": "apps/terminal/src/config/market-icons.ts" },
    { "path": "apps/terminal/src/components/trade/components/market-ticker-disc.tsx" },
    { "path": "apps/terminal/src/components/trade/components/asset-display.tsx" },
    { "path": "apps/terminal/src/domain/market/tokens.ts" },
    { "path": "packages/ui/src/avatar.tsx" },
    { "path": "apps/terminal/src/lib/tests/market-icons.test.tsx" }
  ],
  "supersedes": []
}
-->
# 给仍显示字母的市场补真实图标，补不到的自动画代码圆标

## 背景与范围

承接 [自绘图标与公司标识](2026-12-28-market-icon-artwork.md)。那次之后在售 760 个市场里还有 173 个显示灰底两个字母（现货 152、HIP-3 20、`PEOPLE`），占当天成交额 0.035%。运营方 2026-12-30 要求找出让图标展示出来的方案，复杂度与性能代价合理，做完交 GPT-6.3（低强度）对抗审查。中途改向：「自己画显然不是好方案 我希望可以补充真实的图标」，并问同行怎么做、要不要自建图标库。所以先补真实图标，圆标只兜底。

## 同行怎么做（2026-12-30 调研）

- Hyperliquid 官方终端：自己的站点放一套 `/coins` 文件。本仓库读的就是它。
- Lighter：CoinGecko 的行情接口加 Robinhood 的公司图标地址。
- 通用代币图标库：Trust Wallet 按合约地址存的开源仓库、web3icons（MIT，约 1,850 个代币）。
- 股票图标服务：Brandfetch（免费额度内只能外链，不许自存）、Logo.dev（可自存，免费档要放署名链接）。两家都要注册账号，都不附带商标许可。
- trade.xyz、based.one、hypurrscan、hyperdash、dexari 的页面脚本里没有找到图标主机。

## 结论与依据

- **不建大图标库。** 图源（含借用）已覆盖约八成市场和 99.9% 以上的成交额，自建只会多一份要跟着更新的副本。做法是图源优先，加一份按代币 id 登记的小清单，最后圆标兜底。
- **借图源已有的图标**：`io` 的 ANDURIL、KLSH、KRAK、POLY、U、TCNT 和 `para:MELI` 借 `xyz` 同一公司；`para:DRV`、`para:TREAD` 借图源里同一代币的现货文件；20 个现货代币（dStock 12、xStock 5、Unit 3）按发行方和合约名认定。运营方当天已同意继续显示图源自带的公司标识。
- **11 个项目图标**取自项目官网、品牌包或 web3icons。项目身份用代币 id、合约或 LayerZero 登记核对，不按代码：`io:PRL` 显示 PEARL、标记价 1.44，与 CoinGecko 上的 PRL（Perle，0.058）不是一回事，实际项目是 Pearl。
- **沿用 2026-12-28 的标识规则**：公开规则要求许可的不加。按此去掉了已经做好的 Derive、Variational、tread.fi、Diamante、Flare、NanoByte；其中 Derive 和 tread.fi 改用图源自带的文件。
- **没借的**：Wagyu 的 TAO1、TRX1、ZEC1、TSLA 与 2026-11-20 起价格脱离 XMR 的 `XMR1` 同一部署者；dStock 的 SLV、GLD、SPY、QQQ 是基金，图源只有商品、指数或别家的包装。
- **圆标**：`#3f515d` 底、白字，内联 SVG，不发请求。四个字符以内写全，更长的只写前两个；写前四个会把 `AAPLX` 写成另一个标的 `AAPL`。
- **断网重试只加在失败的图标上**：全部候选失败后才监听 `online`。没有定时重试，否则确实没有文件的市场会一直白白请求。
- **Service Worker 缓存不改**：图标主机不发跨域头，读不出返回的是图还是网页。代价是图源新补的图可能晚出现一次。

来源、规则原文链接和逐项依据在 [market-icons.md](../../market-icons.md)。

## 验证与限制

- 覆盖率脚本按最终配置逐个请求图源（2026-12-31）：在售 760 个，没有真实图标的 136 个（现货 123、HIP-3 13、主站 0），占当天成交额 0.014%，其中 104 个没有成交。
- 11 个项目图标和 5 个后补的借用图标在浅色和深色底上看过（脚本截图），都清楚。
- 图标浏览器测试 4 条通过（浅色、深色、文件解码、断网重试），Chromium，图源由测试拦截。提交 `7413d28b7` 上整套行情选择器测试 71 条通过，审查修正之后只重跑了图标这 4 条。
- 相关单元测试 67 个文件 1,100 条通过；Biome、`brand:check` 通过；类型检查只有缺少私有图表库造成的已知错误。
- 没有看过线上页面，没有真机验收。HyBridge 的文档站当时打不开。

## 对抗审查

GPT-6.3（低强度）只读审查提交 `7413d28b7`，结论「通过」。它用公开接口核对了新增的现货代币 id、发行方分组和四组 `io` 市场价格，没有发现错配；提出两个低优先级问题，都成立并已修：

1. 三个宽字母的圆标超出圆边：`WWB` 的角点半径 28.5，圆只有 28。现在按字宽上限缩小字号，浏览器测试改为检查角点半径，并加了 `WWB` 一行。
2. 图标文件损坏时测试仍通过。新增浏览器测试逐个解码 `public/coins` 的图，并要求整圈不透明；单元测试检查所有 SVG 没有脚本和外部引用。把 `flare.svg` 改坏后新测试如期失败。

新测试另外抓到一个审查没有发现的问题：`constitutiondao.webp` 四周留了透明边，显示会比别的图标小一圈。已从 web3icons 原文件裁掉边距重新导出。

审查之后又派四组代理分头反驳链上归属、项目标识、品牌规则、`io` 配对与剩余市场，被反驳的条目由另一代理复核。成立并已改的：

- Flare 条款第 17 条、NanoByte 条款第 2 条要求事先书面同意，两个图标撤下，改用圆标。
- 漏借五个图源已有的文件：`io:U`、`io:TCNT`、`para:MELI`、`para:DRV`、`para:TREAD`。
- `io:PRL` 的项目查明是 Pearl（pearlresearch.ai），加了官网图标。
- `lisk.svg` 是旧的蓝色，改用官网现在的标和底色。
- 文档更正：dStock 都成交过，只是很少；`XMR1` 是 2026-11-20 才脱离 XMR，不是「早已」；dStock 发行方有公开文档。

20 个现货代币和其余 9 个项目代币的归属没有被推翻。8 个现货代币（5 个 xStock、3 个 Unit）从未成交，归属只有全名和部署者两项依据。含 Flare、NanoByte 文件的提交 `7413d28b7` 只留在本地分支 `review/market-ticker-disc-local-only`，不推送。

GPT-6.3 复审最终提交 `a24f80fad`：通过，第一轮两个问题确认修复，28 条单元测试和 4 条浏览器测试由它重跑通过。两个低优先级意见已改：`%`、`@` 等符号按整字宽计算（现有代币名没有这类字符）；文档误写 `io:U` 与 `xyz:U` 显示名称相同，实际是 `UNITY` 与 `U`，依据改为关键词、描述和价格。

## 后续与替代关系

- 等运营方决定：剩下 11 个公司类市场和 Variational、Diamante、Flare、NanoByte，只有放宽「要求许可就不加」或注册图标服务才能补到真实标识。
- 取代 2026-12-28 记录里「KLSH、KRAK、POLY 用代码圆标、ANDURIL 显示字母」的做法；其余结论不变。
- 图源补上某个文件后，删掉对应的本地文件和登记（步骤见 market-icons.md）。
