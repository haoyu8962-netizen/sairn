<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-cloudfront-release-p51",
  "date": "2026-12-27",
  "title": "终端 p51 与官网发布",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "从 main 4d3abb508 发布终端 p51（订单簿修复与审计修复上线）和官网（行情快照与首页实时订单簿演示）。两个 AI 入口按运营方单独批准保持开启。主网 17/17、测试网 18/18，CSP 33 步零违规；官网 70 个文件与本地逐字节一致。没有真实钱包、真实订单与真机验收。",
  "thread": null,
  "baseCommit": "4d3abb5089a5f3bc2bccdd04230ac8ab201f5e45",
  "commits": [
    "4d3abb5089a5f3bc2bccdd04230ac8ab201f5e45"
  ],
  "sources": [
    {"path":"docs/agent-handbook.md"},
    {"path":"deploy/cloudfront/README.md"},
    {"path":"deploy/website/README.md"},
    {"path":"docs/work-memory/sessions/2026-12-27-audit-followups.md"},
    {"path":"docs/work-memory/sessions/2026-12-27-website-market-snapshot-refresh.md"},
    {"url":"https://github.com/haoyu8962-netizen/sairn/actions/runs/52124566297"},
    {"url":"https://app.sairn.ai/build-meta.json"},
    {"url":"https://testnet.sairn.ai/build-meta.json"}
  ],
  "supersedes": []
}
-->
# 终端 p51 与官网发布

## 背景与范围

同步记录，时间为 2026-12-27（UTC）。运营方要求发布到生产环境，并对两个问题作了选择：

- **AI 入口：** 「AI 交易」和「连接本机执行器」两个入口都保持开启。这次批准只覆盖 p51，两个入口的上线验收仍未完成，发布规则不变，下一次发布前要再问。
- **范围：** 终端（主网与测试网）和官网都发，终端先发；包含推送标签 `cloudfront-2026-12-27-p51`。

p50 之后进入 `main` 的 PR 有 #134、#136、#137、#138、#139、#140、#141。没有部署独立的远程 MCP，没有改云权限或 DNS。

## 结论与依据

- 终端两网线上是 `cloudfront-2026-12-27-p51`，提交 `4d3abb508`，开关与 p50 完全相同，另外显式写了 `VITE_COMPACT_ORDERBOOK_L2_ENABLED=true`。
- 官网线上是同一提交的构建，首页日期从 12-16 变为 12-27。法律页正文没有变化，只有页脚的行情日期变了，所以没有要求运营方重新书面确认。

## 验证与限制

### 终端预检

发布工作树 `~/我的项目/sairn-release-p51-1227` 分离检出 `4d3abb508`，`.env.local` 只软链、没有读内容。Node 22.15.0、pnpm 10.21.0，正式身份构建一次，直接发布这份产物。第一次下载图表库时会话中断，没有留下文件，重跑后核对通过。

gzip 总量 3,836,912，余 3,964。其余最小余量是 token-selector 的 321，桌面运行时余 430，手机运行时余 502。Lambda 自包含检查、图表核对、`perf:startup` 和五步演练通过。

上线前两网外壳与保留的 p50 产物逐字节相同，线上 Lambda 的 `CodeSha256` 等于 p50 的包。用 `pnpm serve` 的入口在本机打开正式产物：BTC（1440 与 390 像素）和 HYPE（1100 像素）的订单簿 25 秒里每秒都有变化。

### 终端发布与线上核验

- 顺序为 `functions`、`lambda`（版本 9，探活通过）、`sync`（1,688 次上传，外壳与元数据逐字节一致）、两次失效。
- `verify` 主网 17/17、测试网 18/18，均一次通过。
- CSP 覆盖 33 步，零违规、零控制台错误；跳过两步（桌面 WalletConnect、手机图表页），与 p49、p50 相同，这次没有补测。
- 线上主网三个订单簿样本 25/25 秒有变化。测试网 HYPE 的页面 15 秒没有变化；随后 25 秒同时读取页面与交易所 `l2Book`，两边都没有变化，最优价每次一致，是市场没有挂单变化。同时读取的测试网 BTC 正常更新。
- 发布后服务端收到 9 条 `market_ctxs_compact_fallback`。探测确认测试网每次打开都会上报一条、主网没有；9 条等于核验时打开的测试网页面数。p49 与 p50 的日志里也有同类上报。
- 标签触发的 [Production Builds](https://github.com/haoyu8962-netizen/sairn/actions/runs/52124566297) 成功。推送标签第一次因网络失败，核对远端没有该标签后重推。

### 官网

- Node 24.15.0：`markets:snapshot --check` 通过，源码测试 668 项、产物测试 187 项通过。这次没有重新抓取快照，用的是当天 06:01Z 的快照（PR #139）。`terminal:check` 在 p51 上线后通过。
- 用 `sairn-bootstrap` 按资源、其余文件、HTML 的顺序上传 70 个文件，没有要删除的页面，失效完成。
- 线上 70 个文件与本地逐字节一致，56 个 `_astro/` 文件都是 `immutable`，404 与已撤下的博文返回 404。7 个页面在 1440 和 390 像素下无横向溢出、无坏图、无报错。
- 首页「Live market」标签 16 秒后切到实时，之后 30 秒的采样一直是实时状态。

### 没有验证

真实钱包连接、真实订单与签名、真机、社交卡片抓取、WebKit 与 Firefox。浏览器读数都来自 Chromium 与脚本输入。没有演练回滚。

## 后续与替代关系

- 终端回滚产物是 `~/我的项目/sairn-release-p50-1227`，回滚时五个 `--allow-…` 都要带。官网备份在 `~/website-backups/2026-12-27`。
- 官网快照到 2027-01-03T06:01Z 超过 7 天，之后官网构建失败；下一次发布官网前先刷新。
- 官网发布仍使用临时管理身份 `sairn-bootstrap`，`sairn-edge` 没有官网权限。
- 本记录不取代其他记录。
