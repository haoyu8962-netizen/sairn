<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-25-account-token-price-retention",
  "date": "2026-12-25",
  "title": "手机 Account 页切回时账户摘要不再重新加载：代币价格改用页面常驻的行情流",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "market-recovery",
    "account-funding",
    "hyperliquid-api"
  ],
  "summary": "Issue 128：Account 页隐藏时释放只有它在用的 allMids，该流订阅后不发快照、首帧最长约 12 秒，摘要因此退回占位（实测 8.9–10.5 秒）。代币价格改取页面常驻的 fastAssetCtxs，allMids 只作回退；修复后同一页面切回 12–38 毫秒就绪且无忙碌采样。余额行在价格未就绪时显示 - 而不是 0。GPT 6.3 三轮对抗评审，末轮 9.5 分接受。限制：不能用快价流的页面切回仍会等待；无中间价的市场改按标记价估值；手机真机、桌面账户面板与 Portfolio 未在浏览器里测。PR 129 已开，未合并、未发布。",
  "thread": null,
  "baseCommit": "5d5ca840c",
  "commits": [
    "663a2386b",
    "6664899f8",
    "72a3a09bf",
    "c5c7b2057"
  ],
  "sources": [
    {
      "path": "apps/terminal/src/lib/hyperliquid/hooks/use-fast-market-prices.ts"
    },
    {
      "path": "apps/terminal/src/hooks/trade/use-spot-token-usd-prices.ts"
    },
    {
      "path": "apps/terminal/src/hooks/trade/use-balance-rows.ts"
    },
    {
      "path": "apps/terminal/src/domain/trade/balances.ts"
    },
    {
      "path": "apps/terminal/src/lib/tests/spot-token-usd-price-retention.test.tsx"
    },
    {
      "path": "docs/runtime-guardrails.md"
    },
    {
      "path": "docs/mobile-data-presentation.md"
    },
    {
      "path": "docs/trading-toolbar-redesign.md"
    },
    {
      "path": "docs/price-source-audit.md"
    }
  ],
  "supersedes": []
}
-->
# 手机 Account 页切回时账户摘要不再重新加载（2026-12-25）

## 背景与范围

同步记录。负责人报告：手机 Account 页数据加载出来后，切到 Markets 或 Trade 再回来会重新加载，而且很慢；要求查因、列方案、问题属实则建 Issue、完成修复并由 GPT 6.3 对抗评审。Issue 是 [128](https://github.com/haoyu8962-netizen/sairn/issues/128)。影响面：手机 Account 摘要、桌面账户面板、Portfolio 摘要与余额列表的代币 USD 估值；不涉及签名、下单和资金动作的守卫。

## 结论与依据

- 原因：Account 视图在 React `Activity` 里，隐藏时释放订阅；store 在引用数归零时删掉数据。它的其他账户流由页面上别的组件保持，只有 `allMids` 没有。`allMids` 订阅后不发快照，约 12 秒一帧（主网直连探测，首帧最长约 11.7 秒），官方文档已把它标为弃用并指向 `fastAssetCtxs`。`getAccountOverview` 在代币价格未就绪时让整个摘要保持 loading。
- 采用：代币价格改取页面常驻的 `fastAssetCtxs`（首帧约 180–291 毫秒，之后约每秒一次），订阅、锁定回退与上报抽成 `useFastMarketPrices`，与行情行共用同一组选项，因为共享条目由先订阅的一方决定阈值。新鲜度、错误和现货目录判断没有放宽，陈旧阈值由 20 秒收紧为 10 秒。
- 未采用：页面级常驻 `allMids`（多一条约 35 KB/12 秒的流，且首次加载仍慢）；store 在释放后保留末帧（改动所有订阅的语义，仍要等新帧）；隐藏时不释放 Account 的 effect（与 `docs/runtime-guardrails.md` §5 冲突）；价格未到先显示部分权益（会显示错误数字）。
- 估值口径：两条流的代码集合在采样时可定价的代币完全一致（主网 1,111、测试网 2,733）。没有中间价的市场，`allMids` 给最近成交价，新来源给标记价；薄盘口上两者可以差几个百分点。
- 评审中补上的问题：余额行原来丢弃价格状态，价格未到就显示 $0.00，并可能被「隐藏小额余额」过滤；快价流锁定会触发它。现在该值为未知（`-`），也不参与过滤。

## 验证与限制

- 浏览器（负责人已登录的开发服务器页面，桌面 Chromium 内核、478px 宽，脚本点击）：修复前切回 9.0–10.5 秒就绪；修复后两批共 7 次，12–38 毫秒，忙碌采样为 0。第二批在 `72a3a09bf` 上测。
- 类型检查通过。终端全量 vitest 在 `6664899f8` 上两个分片通过，唯一失败是 `vite-development-cache` 在沙箱内不能监听端口，沙箱外单独运行通过。`72a3a09bf` 只改测试、注释与文档，只重跑了受影响的测试。
- 变异：旧实现、总是订阅 `allMids`、忽略陈旧或状态、锁定后不回退、Provider 不订阅、漏传价格就绪标记等都被测试抓到。
- GPT 6.3（`gpt-6.3-astra`，只读静态审查，未运行测试）：第一轮三路 7、8、7 分，不接受；第二轮两路 8.5、8 分，不接受（剩测试盲区与一处文档措辞）；第三轮 9.5 分，接受，余下一处文档措辞随本记录改正。报告在本机 `.worklog/issue-128/`，不入库。
- 推送前漏跑了浏览器套件：PR 首次 CI 有四个作业失败（账户表格三片、账户控件稳定性一片）。新 hook 直接从 `@sairn/hl-react` 取订阅，而夹具只替换 `@/lib/hyperliquid`，手机持仓页在夹具里缺 Provider 而没有渲染；生产页面有 Provider，不受影响。三个夹具（账户表格、账户控件稳定性、多语言弹窗）改为替换 `use-fast-market-prices`，本机 macOS 上这三个套件与 Portfolio 套件共 102 项通过。以后给账户视图新增直接读 `@sairn/hl-react` 的 hook 时，要同时查 `tests/browser/*.vite.config.ts` 的替换表并跑这些套件。
- 未验证：手机真机与 Safari；桌面账户面板和 Portfolio 的浏览器表现；修复后的首次加载耗时；官方终端对没有中间价的结果代币如何计价；部分市场缺失的首帧（协议约定不会出现，客户端识别不出）。

## 后续与替代关系

- 已知例外：浏览器没有 `DecompressionStream("deflate-raw")`，或快价流在本连接上已锁定时，仍用 `allMids`，切回仍要等待。若线上 `market_ctxs_fast_fallback` 上报变多，再考虑页面级持有回退流。
- 没有替代既有决策；[ADR 0050](../../adr/0050-websocket-recovery-on-resume.md) 的锁定与回退规则不变。
