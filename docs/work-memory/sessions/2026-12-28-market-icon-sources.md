<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-28-market-icon-sources",
  "date": "2026-12-28",
  "title": "行情选择器取不到的图标：取图规则、借用图标与底色",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "hyperliquid-api"],
  "summary": "754 个在售市场里 245 个取不到图标，238 个是图源没有文件，7 个是本仓库取错名。修正 k 前缀与 LZCC 改名，23 个 HIP-3 市场按核对表借用同一标的的图标，透明图标按官方底色表垫底。",
  "thread": null,
  "baseCommit": "4d3abb508",
  "commits": [],
  "sources": [
    { "path": "docs/market-icons.md" },
    { "path": "docs/spot-market-names.md" },
    { "path": "apps/terminal/src/config/market-icons.ts" },
    { "path": "apps/terminal/src/domain/market/tokens.ts" },
    { "path": "apps/terminal/src/components/trade/components/asset-display.tsx" },
    { "path": "packages/ui/src/avatar.tsx" },
    { "path": "apps/terminal/src/lib/tests/market-icons.test.tsx" }
  ],
  "supersedes": []
}
-->
# 行情选择器取不到的图标：取图规则、借用图标与底色

## 背景与范围

运营方 2026-12-28 问手机行情选择器里部分图标取不到的原因。查明后运营方决定：修正取错的文件名、给看不清的图标垫底色，并让同一标的借用另一家部署方的图标；完成后由 GPT-6.3 对抗审查。图标组件是全站共用的，所以持仓、历史、命令菜单等处的图标一起变。不在内：给图源没有的市场补图、图标加载失败后的重试、Service Worker 的图标缓存。

## 结论与依据

- 用公开接口列出 754 个在售市场（主站永续 177、HIP-3 214、现货交易对 363），按应用自己的规则逐个请求图标，再用 Chrome 逐个加载，两种结果一致：245 个取不到。图源没有文件时返回 200 和应用网页，不是 404。
- 7 个是本仓库的问题。`kPEPE`、`kSHIB`、`kBONK`、`kLUNC`、`kFLOKI`、`kNEIRO`：官方去掉前缀 `k` 再取图。`LZCC`（1255，Canton Coin）：官方显示名表新增了 `CC`，本仓库的表停在 2026-11-01。其余 238 个（主站 1、HIP-3 77、现货 160）图源没有文件。
- 安全策略放行图标域名；Service Worker 不是这些图标缺失的原因。
- 借用只按人工核对表，不按代码匹配：`STX` 在主站是加密币，在 `xyz` 是股票。核对依据、未列入的几对与规则写在 [市场图标](../../market-icons.md)。
- 底色照官方表：白底 26 个、深底 16 个。底色跟着图标文件走，所以 `Avatar` 增加按当前图片地址取类名的 `getImageClassName`，回退到另一个文件时底色一起变。扫描 501 个图标文件，没有发现官方表之外、在深色主题下看不清的透明图标。
- `LZCC` 改名同时改变交易页地址，与官方一致；旧地址进入默认市场，写在 [现货显示名与地址](../../spot-market-names.md)。

## 验证与限制

- 新增 `market-icons.test.tsx`（审查后 12 条）；`market-selector-layout` 浏览器套件新增 2 条（深浅色），在真实选币抽屉里核对每个市场最终加载的文件和计算后的底色。
- 浏览器套件全量 70 条通过（macOS Chrome，约 8 分钟）。此前一次跑出 69 条通过、1 条失败（下拉手势用例找不到抽屉），当时同一工作树正在改源码做变异检查，机器负载也很高；单独重复 3 次与文件不动后的全量重跑都通过。原因是推断，没有从 trace 里证实。
- 变异检查：去掉 `k` 规则、把规则放宽到所有 `k` 开头、去掉借用、让底色跟着第一个地址走，单测都失败。
- 终端单测全量分两片同时跑时，机器负载过高，出现大量 5 秒超时；失败的文件放宽超时后单独重跑，只剩私有图表库没有安装造成的失败（`build-meta`、`chart-build-assets`、`chart-library-loader-handshake*`）。`mobile-agent-sync-modal` 在没有本次改动的工作树上同样超时。
- `@sairn/hl-core` 104 条、`@sairn/agent` 284 条、官网图标 17 条通过；类型检查的错误只在图表相关文件。
- 用真实图标文件在夹具里截过 390px 深浅色画面。没有看过：真实应用页面、真机、WebKit、Firefox。

## 对抗审查（GPT-6.3，2026-12-28）

首轮审 `3d925968c`：有条件通过，7.5/10。五条发现都核实成立并修正：

- 测试网 `KNETIQ:kHYPE` 自己的图标失败后，按裸代码回退会套用新加的去 `k` 规则，画成 HYPE。规则改为只用于主站永续；主网没有这种名字。
- 借图来源只在在售市场里找，漏了 `xyz:COPPER` ← 已下架的 `flx:COPPER`。把 371 个 HIP-3 市场（含已下架）重查一遍，又找到审查没有列出的 `xyz:XBI` ← `vntl:BIOTECH`（描述写明跟踪 XBI ETF）。借用由 21 对变成 23 对。
- 单测从生产表读预期，改错映射也能通过。改为在测试里单独写出全部 23 对与官方底色表逐项比较。
- 图标下载慢时先出现一个实心空圆。底色改为图片加载完才画，与官方一致；浏览器用例扣住响应核对这一点。
- 文档把 `io` 的依据写成「关键词相同」，实际多为部分重合，`SKHX` 没有交集。已改写并单独记录 `SKHX` 的依据。

修正后再做五处变异（错配 `io:AAPL`、删 `para:TTWO`、把 `NEAR` 改成不存在的名字、裸代码回退恢复去 `k`、加载前就画底色），`market-icons.test.tsx` 每次都失败；复原后 12 条通过。

## 后续与替代关系

- 54 个 HIP-3 市场、160 个现货交易对和 `PEOPLE` 仍显示字母；自行补公司标识属于官网计划里待定的商标问题。
- `Avatar` 加载失败后不会自动重试；Service Worker 会缓存图源的任何回答，新补的图标晚一次访问才出现。两项都待运营方决定是否另做。
- 按裸代码回退到主站图标的旧逻辑没有动：它为已下架的 HIP-3 币画历史记录里的图标，但只看代码，将来可能画错标识。
