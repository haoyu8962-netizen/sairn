<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-cloudfront-release-p50",
  "date": "2026-12-27",
  "title": "Sairn 终端 p50 与个人账户 MCP 验收",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting", "order-entry"],
  "summary": "PR #135 手动合入。p50 两网发布核验与远端标签核对完成，个人执行器合成测试 99 项通过。主网真人验收待本人操作。",
  "thread": null,
  "baseCommit": "c4e5e9c710945474201b285b050331b3d8b675e1",
  "commits": [
    "280660d554abaede1b502df13b3450c9209c883f",
    "602dae25fd118f408922ec7438ae03770cb8b43d",
    "d3fb3e86c86fe1e7c83a1ac40092ab1779d8f115",
    "b5d6c34761cb4d425486f5f784451c6a7fa7476f"
  ],
  "sources": [
    {"path":"docs/agent-handbook.md"},
    {"path":"deploy/cloudfront/README.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"docs/work-memory/sessions/2026-12-26-personal-mcp-integration.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"url":"https://github.com/haoyu8962-netizen/sairn/pull/135"},
    {"url":"https://github.com/haoyu8962-netizen/sairn/actions/runs/52072890912"},
    {"url":"https://app.sairn.ai/build-meta.json"},
    {"url":"https://testnet.sairn.ai/build-meta.json"}
  ],
  "supersedes": []
}
-->
# Sairn 终端 p50 与个人账户 MCP 验收

## 背景与范围

运营方批准将个人账户功能推至公开分支、开一个 PR、检查通过后手动合入、发布一次两网终端。另批准本次沿用两网 AI 草稿与本机执行器连接入口，上线复制账户码，完整核验后推送一个发布标签。既有配对及资金开关沿用 p49。未授权部署独立远程 MCP、对外发布 npm 包或修改云权限。终端上线不代表用户已在本机授权执行器。

## 结论与依据

[PR #135](https://github.com/haoyu8962-netizen/sairn/pull/135) 在 2026-12-27 手动合入。合入前复核分支与主线同步，16 项检查通过，无评论或未解决的审查讨论，未开自动合并。合并提交 `b5d6c3476` 的父提交为主线 `602dae25f` 和分支 `d3fb3e86c`，合并前后的树均为 `ab55e79f9`。p49 到本次合并共 38 个提交，包含此前合入的 #127、#130 和 #133。执行器的 Opus 5.6 审查与覆盖范围见[开发记录](2026-12-26-personal-account-mcp.md)和[首次集成](2026-12-26-personal-mcp-integration.md)。

## 验证与限制

### CI 与同步主线

初始提交 `280660d55` 和最终分支提交 `d3fb3e86c` 各有一次第 4 片浏览器回归被取消，发生在连接弹窗测试第 34 和 37 项，汇总检查随之失败。日志尾部没有断言失败，取消原因未由日志直接确认。两次均原样重跑对应分片及汇总后 16/16 成功，未改超时或测试。两轮之间因 #133 合入后分支落后 4 个提交，运营方另批准一次原分支补推。同步前后的功能补丁一致，14 种语言均保留唯一的按钮及提醒译文。

本地用 Node 22.15.0 与 pnpm 10.21.0 在最终合并树运行终端 Vitest，898 个文件、14,970 项通过，仍有 125 条 React act 警告。与首次集成相比，#133 移除一条文案对应的 14 项检查并增加 3 项看板契约检查。默认跳过的 WebSocket 长测另以 60 秒模拟通过，未跑 30 分钟。同步后的本地构建测了开关开启组合，关闭组合由 CI 覆盖。

### 生产预检

从主线合并提交在仓库外独立检出。两网上线前的页面外壳、构建元数据、API 钱包脚本均与保留的 p49 产物逐字节相同。旧版 Lambda 自包含检查和图表验证通过。核对两个域名对应的分发均启用且已部署。正式工作树按锁文件安装依赖，图表库 1,163 个文件与清单匹配。

正式构建使用 `SAIRN_BUILD_SHA=b5d6c34761cb4d425486f5f784451c6a7fa7476f` 和 `SAIRN_RELEASE_ID=cloudfront-2026-12-27-p50`。按[发布手册](../../../deploy/cloudfront/README.md)运行 `pnpm build`、`pnpm --filter @sairn/terminal build:lambda`、`check-lambda`、`perf:startup` 和 `node deploy/verify-chart-build.mjs`，均通过。使用原产物发布，未二次构建。两项 AI 开关均开启。移动配对、主网赞助充值、测试网外部钱包充值和两网银行卡入金保持开启，测试网赞助充值保持关闭。所有公开布尔开关与 p49 一致。

489 个客户端分包没有静态循环。gzip 总计 3,832,954 字节，余 7,922。API 钱包 19,141 字节，余 826。交易启动集合中手机运行时增量 125,327，桌面增量 215,779，最小分项余 310。两种启动集合均不含 API 钱包分包。仅该分包包含账户码生成前缀，未检出个人执行器目录和进程入口标记。正式构建五步演练均通过，未登录的隔离 Chromium 会话以本地静态文件模拟两网，1,366 和 390 像素、英文和简体中文组合 8/8 通过。

### 发布和线上核验

以终端发布身份按顺序更新两个边缘函数、共享 Lambda、静态资源和两网缓存。Lambda 更新后从主网域名探测健康与地区接口成功。上传前线上脚本策略匹配。静态同步四组和 12 次单文件复制完成，存储中的页面外壳与元数据逐字节吻合。

两条分发的缓存失效均由 AWS 等待命令确认完成。`node deploy/cloudfront/deploy.mjs verify` 对主网 17/17、测试网 18/18 通过，涵盖法律页、元数据、地区规则、API 探测、静态资源、缓存与安全策略等。两个域名的 `/api-wallet`、`/build-meta.json`、`/assets/api-wallet-CbK7IE_B.js` 六个响应均与正式构建逐字节一致。线上独立 Chromium 再跑两网、两种宽度、中英文 8 组，均加载指定脚本并通过。每组确认未登录时连接本机执行器按钮在视口内且禁用、连接钱包按钮可见、不能复制账户码。钱包区域无跳到外部交易前端的链接，无未处理页面异常或交易请求。

本机 Node 24.15.0 下核对 `Sairn.command` 语法、可执行权限、空输入退出以及 personal 的 `--help`。Claude Code 2.1.358 的帮助列出相应限制选项。只检查启动器和客户端帮助，不进入真实执行器或账户目录。

执行 `node apps/terminal/tests/browser/csp-coverage.mjs https://app.sairn.ai` 并检查全部输出。主文档覆盖桌面 7 个面板、手机 3 项导航，33 步中 31 步执行，脚本违规、其他违规和控制台错误均为 0。桌面 WalletConnect 与手机图表两步因定位不到目标跳过。另在隔离的 Chromium 会话中从手机 Markets 进入 Chart，确认选中且图表框可见。桌面 Other wallets 目录及搜索中未见独立的 WalletConnect 项，选 MetaMask 后显示扫码提示和二维码图形。未扫码，未核实通用 WalletConnect 或真实钱包连通性。两条补测均无未捕获页面错误或交易请求。扩大监测到子框架后，每次在 Privy 自己的框架内记录到两次 `script-src` 拒绝 `eval`，Sairn 主文档和图表框架没有相应事件。未调整任何策略。p49 本地发布记录中也有相同两项跳过。两标签之间的 Privy 配置、钱包选择弹窗、终端策略定义、覆盖脚本和依赖锁文件没有改动。

核验后只推送一个带注释的标签 [cloudfront-2026-12-27-p50](https://github.com/haoyu8962-netizen/sairn/tree/cloudfront-2026-12-27-p50)。`git ls-remote --tags` 核对远端标签对象 `1a4726532` 与本地一致，解析到线上提交 `b5d6c3476`。保留本次构建和 p49 回滚产物，未演练回滚。标签另行触发的 [Production Builds](https://github.com/haoyu8962-netizen/sairn/actions/runs/52072890912) 最终成功。核对运行对应本标签与线上提交，配对和 AI 开关一起开启、一起关闭的两个构建均通过。

### 个人执行器复核

在同一合并树以 Node 22.15.0 运行 `pnpm --filter @sairn/hl-core test executor-pairing` 和 `pnpm --filter @sairn/terminal test api-wallet`，配对协议 7 项、API 钱包 13 个文件共 277 项通过。覆盖点击才复制、账户码时效及网络、授权结果回读和状态恢复。后者与终端全量测试有重叠，不叠加统计。

在 p50 发布树以 Node 24.15.0 运行 `pnpm --filter @sairn/auto test personal- --maxWorkers=2 --reporter=dot`，4 个文件共 99 项通过。用临时目录和模拟交易所核对账户码、首次绑定、逐笔确认与拒绝、真实 stdio MCP 子进程经套接字提交和查单、断线与未明结果处理、停止与撤权，以及私有起草的只读和预览范围。没有使用主网账户、本人凭据或真实订单。

另外在发布树用合成配置生成两网 Claude Code 命令，仅由 `zsh -f` 解析为参数，不执行 Claude。核对空工具列表、手动权限、禁用 Chrome、限定 MCP 配置及中文路径均能原样传入。使用测试专用临时主目录，从根目录启动实际 stdio 入口，仅调用 MCP `tools/list`。主网、测试网各有本机 7 项和私有起草 5 项，只有本机列表含 `place_order` 和 `stop_trading`。临时目录未写入账户状态。未登录客户端或建立真实隧道。

## 后续与替代关系

[个人账户手册](../../../packages/sairn-auto/PERSONAL.md)及 [ADR 0075](../../adr/0075-personal-account-mcp.md) 适用于已有个人账户，手动模式无须清空永续余额。首次绑定仍须无其他具名授权。绑定后出现其他具名授权时保留查询、只减仓保护、平仓和受支持的撤单。只发布网页终端，个人执行器随主线源码提供。未发布 npm 包、部署独立 MCP 或修改云权限。Claude Code 等本机客户端可请求逐笔交易，ChatGPT 私有通道限查询与起草。

本记录的验证范围为生产终端与本机合成测试。仍需本人核对主网账户、设置允许市场与额度、签名授权并启动、接入客户端、主动拒绝一次并确认未发单。只有本人决定提交时才核对真实回执、持仓和保护。结果不明按原编号查单，不重复提交。停止后须在网页单独撤权再清理本机绑定。未取得可核对的原始会话标题，故保留空的会话元数据。
