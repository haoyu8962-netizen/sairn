<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-19-cloudfront-release-p47",
  "date": "2026-12-19",
  "title": "CloudFront 生产发布 p47（双端入金与零余额概要）",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting", "account-funding"],
  "summary": "已从 main aa7c44c9a 发布 PR #120 为 p47。AI 交易确认链接入口保持开启，自动交易关闭。主网 17/17、测试网 18/18 通过，CSP 记录 33 步、跳过 2 步、零违规。按运营方决定，标签仅留本地。未做真机或真实资金操作。",
  "thread": null,
  "baseCommit": "aa7c44c9a",
  "commits": ["8be6c09e5", "712bed42a", "979b4e7f5"],
  "sources": [
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "path": "docs/work-memory/sessions/2026-12-19-deposit-and-new-account-ui.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/120" },
    { "url": "https://app.sairn.ai/build-meta.json" },
    { "url": "https://testnet.sairn.ai/build-meta.json" }
  ],
  "supersedes": []
}
-->
# CloudFront 生产发布 p47

## 背景与范围

同步记录，未取得可核实的任务标识。时间为 2026-12-19 UTC。运营方要求发布 [PR #120](https://github.com/haoyu8962-netizen/sairn/pull/120)，明确本次继续开放「AI 交易」确认链接入口，保持自动交易关闭，发布标签只留本地。第一阶段的真实客户端成交等验收未因此完成，本次决定不改变以后版本的开关规则。

p46（`8be6c09e5`）至本次 `origin/main`（`aa7c44c9a2b55308497d0b983e3c02f731af7595`）只有一次合并。PR 头 `979b4e7f5` 的 14 项检查通过，无审查意见，合并提交与该提交的文件树一致。范围是[双端入金方式与待入金新账户概要](2026-12-19-deposit-and-new-account-ui.md)，包括托管余额的判定。未合入的 PR #118 不在范围内。

## 结论与依据

发布前核对主网和测试网的完整构建元数据、`/trade/BTC` 页面，均与上版工作树 `sairn-release-p46-1218` 的 p46 产物相符。上一版 Lambda 自包含检查通过。用 `sairn-edge` 发布身份，未修改权限。在仓库外的 `sairn-release-p47-1219` 分离检出上述合并提交。Node 22.15.0、pnpm 10.21.0，终端本地环境文件仅软链，依赖按锁文件安装，图表库清单 1,163 个文件全部吻合。

**生产部署。** 以下步骤使用当前提交的 `deploy/cloudfront/deploy.mjs` 和预检通过的同一份产物。

- 07:46:00–07:46:28 执行 `functions --origin https://app.sairn.ai --execute`。策略保留 4 个当前、1 个上一版内联脚本哈希。随后分别查询两个函数，均为 LIVE、DEPLOYED。
- 07:46:31–07:46:44 执行 `lambda --function-name gatu-terminal-api --origin https://app.sairn.ai --execute`，更新为版本 5，49,584 字节。经主网站点的 API 探活通过，健康接口返回 204，地区接口给出有效结论。
- 07:46:49 开始执行 `sync --bucket sairn-terminal-2026 --allow-sponsored-mainnet-deposits --allow-mobile-pairing --allow-mainnet-card-funding --allow-ai-trading --execute`。上线策略已覆盖 4 个内联脚本哈希。07:50:23 完成，报告 1,687 次上传，桶内 `_shell.html` 和 `build-meta.json` 与本地产物逐字节一致。计划中另外两个文件是空的图表样式表，未出现上传行，随后核对两网返回内容均与本地相同。
- 07:50:36 分别创建主网 `I3XG6M7ZJ7MYFPYI65OV2FXW9D`、测试网 `I8M9JVGHBBAVFA79XADK7M60FK` 的全路径缓存失效。AWS 两条查询均返回 `Completed`。

## 验证与限制

**发布预检。** 在正式提交上指定完整构建提交号与 `cloudfront-2026-12-19-p47`，由构建记录时间。显式沿用 p46 的开关。主网赞助充值、移动配对、主网和测试网银行卡入金、测试网外部钱包入金、AI 交易确认链接开启，测试网赞助充值、AI 自动交易关闭，网络覆盖值为空。已比对 `build-meta.json`。

- `pnpm build`、`pnpm --filter @sairn/terminal build:lambda`、`node deploy/cloudfront/deploy.mjs check-lambda`、`pnpm --filter @sairn/terminal perf:startup` 均退出 0。489 个客户端块无静态循环依赖。未发现源映射文件，壳和 `assets/` 没有旧域名。部署测试 `pnpm test:cloudfront` 182 项通过。发布脚本演练通过。
- 从 `check-client-bundle-budget.mjs` 复核正式产物，未重新构建。gzip 总量 3,839,413 字节，余 1,463（要求至少 1,000）。静态交易启动 1,708,076、手机增量 125,327、桌面增量 215,742，分别余 4,214、800、347。其余最小余量为 `vaults-page` 的 253（非总量各要求至少 200）。
- 发布前复查 `origin/main` 与构建提交一致，两网仍在 p46。

**线上验收。** 两网 `verify` 于 07:52:03 开始，主网 17/17、测试网 18/18 一次通过。各核对 124 个模块预加载链接、161 个启动资源，以及交易页、6 个文档路由、完整元数据、Service Worker、地区与推荐接口、图表资源和安全头等。另查两网各 34 项，全部通过。逐字节对比 28 个应用资源（含弹窗、账户、入口、样式和语言包）、两个空样式表、`/trade/BTC`、`/agents`、`/agents/order` 及 `build-meta.json`。

在无登录的 Chrome 会话中用 Playwright CLI 检查主网。1440×900 从 More 菜单、390×844 从手机导航点进 AI Trading，两端都显示入口页的四个小节。直接访问不带草稿的 `/agents/order` 均显示 Order link 和无订单提示。浏览器有预加载警告，桌面交易页的 TradingView 脚本报告 `Permissions policy violation: unload is not allowed in this document.`。新开一次独立的 Chrome 会话复现同一提示，BTC 图表切换 1 小时 → 5 分钟 → 1 小时成功，选中项与图表标题均更新。该图表库文件及提示组件的样式文件与 p46 逐字节相同。

主网 `node apps/terminal/tests/browser/csp-coverage.mjs https://app.sairn.ai`（07:52:36–07:54:47）退出 0，逐项核对 33 条记录。31 步执行，2 步因找不到可见入口未运行（`desktop walletconnect`、`mobile chart page`）。7 个桌面面板、3 个手机导航项。无 CSP 违规，脚本自身的 `consoleErrors` 为空，无 report-only 头。上述 Chrome 另测中的权限提示不属于 CSP 违规。

**本地标签。** 验收后创建附注标签 `cloudfront-2026-12-19-p47`。用 `git rev-parse` 核对其指向上述完整提交号，`git ls-remote` 确认远端无该标签。未推送标签，未触发对应的 GitHub 标签构建。

**证据边界。** 发布工作树 `.worklog/2026-12-19/terminal-p47/` 保留本机命令结果。浏览器为无登录的自动化会话，未做真机、钱包连接、真实入金、交易、跨版本 Service Worker 导航或回滚演练。登录后的新账户界面验证范围见 PR 的实现记录。未更改官网或独立的远程 MCP 服务。

记录校验时，文档工作树先补齐图表库。原样运行 `pnpm memory:index` 和 `pnpm memory:check` 时，一条旧记录所引用的 `apps/website/scripts/content-rules/protocol-use.mjs` 已删除，报 `ENOENT`。仅在文档工作树中校验期间临时取回 `4a9d304d6^` 的历史文件，索引与记录校验通过，随后移走临时文件。未修改旧记录或官网代码。`pnpm memory:test` 12 项通过。

## 后续与替代关系

保留 p46 的原产物用于回滚。p46 同样开启了 AI 交易确认链接，回滚必须按对应元数据指定发布参数。保留 p47 工作树供下次发布使用。其他检出仅查远端标签会漏掉 p47，下一次发布先核对两网 `build-meta.json` 与页面，并避免复用 p47 编号。本记录不取代其他记录。
