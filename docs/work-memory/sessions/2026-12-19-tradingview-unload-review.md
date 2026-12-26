<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-19-tradingview-unload-review",
  "date": "2026-12-19",
  "title": "TradingView 图表的 unload 权限提示与行情退订",
  "kind": "task",
  "status": "verified",
  "topics": ["market-recovery", "static-hosting"],
  "summary": "Chrome 159 在 p47 的图表 iframe 里阻止 TradingView 28.3.0 注册 unload。主网反复离开交易页后，Sairn 的 K 线退订和图表重建正常。本机对照各 6 次，开启该权限消除了提示，但两组旧文档回收结果相同。暂不建议热修。",
  "thread": null,
  "baseCommit": "aa7c44c9a",
  "commits": [],
  "sources": [
    { "path": "deploy/manifests/tradingview-charting-library.json" },
    { "path": "apps/terminal/src/config/security-headers.ts" },
    { "path": "apps/terminal/src/components/trade/chart/tradingview-chart.tsx" },
    { "path": "apps/terminal/src/components/trade/chart/datafeed.ts" },
    { "path": "apps/terminal/src/lib/chart/store.ts" },
    { "path": "docs/runtime-guardrails.md" },
    { "url": "https://developer.chrome.com/docs/web-platform/deprecating-unload" },
    { "url": "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy/unload" },
    { "url": "https://playwright.dev/docs/api/class-page#page-request-gc" }
  ],
  "supersedes": []
}
-->
# TradingView 图表的 unload 权限提示与行情退订

## 背景与范围

同步记录，未取得可核实的任务标识。运营方要求判断 p47 验收时 Chrome 控制台的 `Permissions policy violation: unload is not allowed in this document.` 从何而来、是否需要修改。核对主网 `/trade/BTC` 与本地保存的 p47 产物，版本为 `aa7c44c9a`。只调查，未改业务代码、私有库、线上响应头或部署设置。

## 结论与依据

建议保留当前权限策略，不为清除提示修改图表库或生产配置。启用已弃用的浏览器事件会影响部分浏览器的前进后退缓存资格，未见本次对照有资源回收收益。

- 控制台来源是 `charting_library/bundles/library.f5eaeb6901219f861981.js:906`。清单锁定 Advanced Charts 28.3.0。该处向 iframe 的窗口注册 `unload`，用于中止工作、销毁图表控件、断开图表 API 及清理报价会话。浏览器在注册时就报错。p46 和 p47 的这份库文件相同，PR #120 没有改图表或响应头。
- [Chrome 已默认停用 unload](https://developer.chrome.com/docs/web-platform/deprecating-unload)。[Permissions-Policy 的 unload 指令](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy/unload)控制该事件。主网的交易页及 `/charting_library/sameorigin.html` 都返回 `camera=(self), microphone=(), geolocation=(), payment=()`。两者均未配置 `unload`，图表 iframe 的 `allow` 为空。Chrome 159.0.8154.108 的 `document.featurePolicy.allowsFeature("unload")` 在两层都为 false。用离线响应构造同源 iframe，无响应头和使用本站响应头都复现。此提示与 CSP 的脚本许可分属不同机制。
- `tradingview-chart.tsx` 在 React 卸载时执行 `removeWidget`，清理订阅、计时和图表标记，调用 `widget.remove()`，并在 `finally` 调用 `datafeed.destroy()`。它会取消回调和历史请求，逐个移除实时监听者。`lib/chart/store.ts` 在最后一个监听者离开 5 秒后释放底层订阅，期间新监听者可复用。

## 验证与限制

主网匿名桌面 Chrome，用 Playwright CLI 在同一文档内往返交易页和 Portfolio，观察图表 iframe、可访问标题和发出的 BTC K 线 WebSocket 订退消息。一组每次等图表离开文档后再等 2.2 秒，另一组等 7.1 秒，各往返 3 次。离开时图表 iframe 都为 0，返回均为 1 并出现 BTC 图表。短组仅首次订阅，长组离开后累计退订 1、2、3 次，返回后累计订阅 2、3、4 次。每次创建图表都会触发提示。没有用真实账户，消息计数只证明客户端发出的请求。

在 PR 头 `979b4e7f5` 的干净工作树（文件树与 p47 一致）执行 `pnpm --dir apps/terminal exec vitest run src/lib/tests/chart-datafeed.test.ts src/lib/tests/chart-store.test.ts --maxWorkers=2`，两文件 65 例全部通过。

**本机对照。** 两组使用同一份 p47 发布文件，只在回环地址测试。对照组用与生产相同的权限头。实验组在本机的主文档和同源子文档响应上显式允许当前来源使用 `unload`，并在创建图表 iframe 前额外授予它这个权限。用临时 Playwright 脚本观察这两个文档的实际权限、页面离开事件和图表文档弱引用。初次实验没有成功设置 iframe 属性，实际只有主页面放开，6 次仍全部报错。纠正测试脚本后两组各打开 6 次图表，每次导航到 Portfolio 并确认图表 iframe 移除。独立的测试页面也验证，仅改权限头不足以消除该警告。

| 观测 | 现有配置 | 本机显式允许 |
| --- | ---: | ---: |
| 图表页检测到允许 `unload` | 0/6 | 6/6 |
| 相同控制台报错 | 6 | 0 |
| `pagehide` 计数 | 6 | 6 |
| 最后一轮等候并请求回收后仍可观察的旧图表文档 | 第 1 个 | 第 1 个 |

实验组的独立观察函数收到了 6 次 `unload`。两组最终均只有第一个旧文档的弱引用仍能取到对象，未见随轮次持续增加。弱引用和 [Playwright 请求垃圾回收](https://playwright.dev/docs/api/class-page#page-request-gc)无法证明没有泄漏，也无法确定引用来源。两组本机地址都另有 Privy 嵌入限制，结果只用于图表对照。未登录、未真机测试，未验证长时间运行或其他浏览器。

`pnpm chart:check` 核对 1,163 个文件通过，线上相关脚本与本地相同。证据在本地忽略目录 `.worklog/2026-12-19/tradingview-unload/`。原样运行 `pnpm memory:check` 时，既有历史记录引用已删除的 `apps/website/scripts/content-rules/protocol-use.mjs`，报 `ENOENT`。仅校验期间临时取回 `4a9d304d6^` 的该文件，核对索引和记录后移出，旧记录和官网均未改动。

## 后续与替代关系

下一次升级 TradingView 时，按[图表生命周期约定](../../runtime-guardrails.md#4-tradingview-lifecycle)复测加载、卸载及订阅行为。若出现旧文档持续堆积、重复订阅、图表无法恢复等现象，单独排查资源释放。尚未验证任何新版图表库能够消除提示。本记录补充 p47 发布验收。
