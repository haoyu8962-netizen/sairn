<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-cloudfront-release-p49",
  "date": "2026-12-26",
  "title": "Sairn 终端 p49 发布与两网本机执行器入口核对",
  "kind": "task",
  "status": "verified",
  "topics": [
    "static-hosting",
    "order-entry"
  ],
  "summary": "PR #132 手动合入 main 后发布 Sairn 终端 p49。两网实测本机执行器入口，主网、测试网发布检查分别 17、18 项通过。标签已核对。真人授权、交易和撤权未验收。",
  "thread": null,
  "baseCommit": "a728a177e7ea8d1e175711770968eb3813fef4d3",
  "commits": [
    "8e05d73c6e0fb3e4efaf884956603da034a26992",
    "c4e5e9c710945474201b285b050331b3d8b675e1"
  ],
  "sources": [
    {
      "path": "docs/agent-handbook.md"
    },
    {
      "path": "deploy/cloudfront/README.md"
    },
    {
      "path": "docs/adr/0074-sairn-executor-approval.md"
    },
    {
      "path": "docs/work-memory/sessions/2026-12-26-sairn-executor-approval.md"
    },
    {
      "url": "https://github.com/haoyu8962-netizen/sairn/pull/132"
    },
    {
      "url": "https://app.sairn.ai/build-meta.json"
    },
    {
      "url": "https://testnet.sairn.ai/build-meta.json"
    }
  ],
  "supersedes": []
}
-->
# Sairn 终端 p49 发布与两网本机执行器入口核对

## 背景与范围

运营方分别批准本次两网连接入口、一次终端发布和核验成功后推送一个版本标签。沿用阶段 1，开启阶段 2a。共用前端支持在本机生成公开请求，另一台设备在 Sairn 核对并授权。主网授权 7 天，测试网授权 30 天。授权作用于账户级交易，校验码只用于发现错贴。公开执行器仍只支持测试网。

本次不发布营销站、独立 MCP 或私有执行器，不变更云权限。没有对用户账户执行登录、授权、签名、下单、停买或撤权。

## 结论与依据

[PR #132](https://github.com/haoyu8962-netizen/sairn/pull/132) 的 17 项 CI 通过，合入前无评论或未解决的审查讨论。已手动合入，未开启自动合并。合并提交 `c4e5e9c71`、受审分支最终提交 `8e05d73c6` 的树均为 `333558a8d`。原主线为 `ab2cdcebb`。前一版为 `cloudfront-2026-12-20-p48`，其后至本次合并共 114 个提交，包含合入前已在主线的 110 个提交。授权页面和执行器的范围、四轮 Opus 5.6 复核及本地模拟见[开发记录](2026-12-26-sairn-executor-approval.md)。

## 验证与限制

### 版本和发布预检

- 发布工作树从 `origin/main` 的合并提交独立检出，不修改共享检出。发布前核对线上主网、测试网的 `/api-wallet` 壳、`build-meta.json` 和 API 钱包脚本，各 3 项均与保留的 p48 产物逐字节一致。用当前脚本核验 p48 的 Lambda 入口与图表，均通过。未执行回滚。
- Node 22.15.0 和 pnpm 10.21.0，按[发布手册](../../../deploy/cloudfront/README.md)和[协作手册第 8 节](../../agent-handbook.md)以正式身份运行 `pnpm chart:check`、`pnpm build`、`pnpm --filter @sairn/terminal build:lambda`、`check-lambda`、`perf:startup` 和 `node deploy/verify-chart-build.mjs`，均通过。主网赞助充值、测试网外部钱包充值、两网银行卡入金与移动配对沿用上版，测试网赞助充值仍关闭。两项 Agents 开关均为真。五项发布确认与产物一致。
- 489 个客户端块无静态循环。总计 3,836,837 gzip 字节，距上限 4,039。API 钱包 19,192 字节，余量 775。手机与桌面交易启动增量分别为 125,312 和 215,773 字节。其他全部预算最小余量 253。未放宽预算。浏览器拦截所有远端请求，以本地正式产物分别加载两个域名，未登录时连接按钮可见且禁用。五个发布步骤不带 `--execute` 的演练成功。

### 线上核验

按[日常发布顺序](../../../deploy/cloudfront/README.md)执行 `functions`、`lambda`、`sync` 和两网 `invalidate`，均成功。Lambda 更新后的在线健康与地区探测通过。静态上传完成后，存储桶的版本标记与页面外壳和本地构建逐字节一致。没有调整权限或更改配置。

- `node deploy/cloudfront/deploy.mjs verify` 在主网 17/17、测试网 18/18 通过，含页面、资源、法律文档、API、地区检查、缓存、安全策略和测试网搜索限制。
- 两网分别读取 `/api-wallet`、`build-meta.json`、构建中的 API 钱包脚本，六个响应解压后与正式产物逐字节一致。两个域名的版本同为 `cloudfront-2026-12-26-p49` 和 `c4e5e9c71`。与两网 p48 的布尔开关逐一对照，只有 `agents.autoEnabled` 从关变开。
- 独立的 Chromium 无登录上下文分别实开主网和测试网，覆盖 1,366 与 390 像素宽度。四次默认语言检查、四次用页面语言菜单切换简体中文后检查均通过。四种组合中“连接本机执行器”均在视口内且禁用，“连接钱包”可见，命中本次构建的脚本。API 钱包区域没有跳往外部交易前端的链接，未捕获未处理页面异常或交易请求。
- `node apps/terminal/tests/browser/csp-coverage.mjs https://app.sairn.ai` 成功退出。逐项查看 33 个步骤，其中执行 31 个，跳过桌面 WalletConnect 与手机图表。脚本违规、其他 CSP 违规和控制台错误均为 0，桌面面板 7 个，手机导航 3 项。与 [p45](2026-12-07-cloudfront-release-p45.md) 的跳过项一致。补充检查中，手机先进入 Markets 再选 Chart，选中态和图表 iframe 均可见，未见 CSP 违规。桌面展开更多钱包可见列表，没有独立的 WalletConnect 或扫码选项，未选择任何钱包，该步骤仍未验证。
- 上述核验完成后，单独推送带注释标签 [`cloudfront-2026-12-26-p49`](https://github.com/haoyu8962-netizen/sairn/tree/cloudfront-2026-12-26-p49)。`git ls-remote --tags` 核对远端标签对象与本地一致，解析到 `c4e5e9c71`。此处仅记录发布与标签核对，不把标签触发的独立工作流计入 PR 检查。

## 后续与替代关系

本记录补充开发记录中“未发布”的时间点。未登录浏览器只能证明入口和发布状态。真实账户授权、确认签名、启动本机执行器、逐笔拒绝或同意、委托及成交核对、停买和站内撤权均留给本人验收。页面只列命名授权，不能用空列表证明没有其他交易权限。如遇旧授权、未决单或来源不明，先核对原账户、原订单和已有账本，避免重复授权或下单。
