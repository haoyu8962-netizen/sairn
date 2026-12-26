<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-agents-web-testnet-integration",
  "date": "2026-12-26",
  "title": "网页草稿与测试网现货执行器集成、买卖和撤权验收",
  "kind": "task",
  "status": "verified",
  "topics": [
    "order-entry",
    "hyperliquid-api"
  ],
  "summary": "将逐笔确认与仅测试网现货执行器集成，复核停买后重启、两边手续费和撤权。模拟、公开盘口和真实成交证据分别记录。",
  "thread": null,
  "baseCommit": "d659579bee62f064450c79825afd8db737cc2564",
  "commits": [
    "65ed51ec518b1ff5726af05d31521194e1c9f063",
    "5496c5a90dd1e885d2d363ca88de129cddd1771d",
    "36a11e12e0c91f7e54fb2555c7a9e23c5da802f7",
    "88e3a88dc756c5608caa0c6533ca8729efc3bf3e",
    "c1018699cfc62fbdb45e7f8f1dbba6377fe77e42"
  ],
  "sources": [
    {
      "path": "docs/adr/0065-agents-entry-and-confirm-link.md"
    },
    {
      "path": "docs/adr/0066-local-executor-core.md"
    },
    {
      "path": "docs/adr/0070-testnet-executor.md"
    },
    {
      "path": "docs/confirmation-surfaces.md"
    },
    {
      "path": "docs/work-memory/sessions/2026-12-26-agents-read-draft-corrections.md"
    },
    {
      "path": "docs/work-memory/sessions/2026-12-26-agents-testnet-stop-and-order-feedback.md"
    },
    {
      "path": "packages/sairn-auto/README.md"
    },
    {
      "path": "packages/sairn-auto/src/network-gate.ts"
    },
    {
      "path": "packages/sairn-auto/src/rules/price.ts"
    },
    {
      "path": "packages/sairn-auto/src/tests/programs.test.ts"
    },
    {
      "path": "packages/sairn-auto/src/tests/socket.test.ts"
    },
    {
      "path": "packages/sairn-auto/src/socket/client.ts"
    }
  ],
  "supersedes": []
}
-->
# 网页草稿与测试网现货执行器集成、买卖和撤权验收

## 背景与范围

运营方要求先合入网页与测试网修复，再完成测试网闭环验收。同步记录，未取得可供本记录核对的任务标识。2026-12-26，时间按北京时间。新建工作树从 `origin/main` 的 `d659579be` 开始，原检出未跟踪的设计素材保持原样。运营方分别同意推送一个集成分支、开一个指向 `main` 的 PR 和通过检查后手动合并，不包括发布、修改线上配置或主网试用。

## 结论与依据

- 集成分支 `integrate/agents-web-testnet` 先快进到网页 `65ed51ec5`，再用合并提交 `36a11e12e` 保留测试网 `5496c5a90` 的历史。测试网的离线核心、交易所适配与命令行此前未在主线，合入包括 22 个前置提交。冲突在 `CHANGELOG.md` 和 ADR 索引，保留两侧新增内容，去掉重复的 Safari 更新说明，标清 ADR 0066 的历史范围。逐一比对后终端、远程服务、只读工具和执行器目录与各自来源相同。
- 网页仍需人逐笔确认。另一个进程在本机执行测试网现货。按两条分支的原有约束保留主网关闭，未包含试用分支。测试网订单须采用现有市场名单、价格保护和授权，停止买入不会撤销交易所授权。仅看到 `stopped` 不能证明已撤权，卖出仍可能提交给交易所。关停执行器、核对未决订单和检查交易所授权需分开记录。
- 既有程序联测在运行中停买并卖出，补测把重启放在两者之间。另用本地许可仍在、模拟交易所已移除授权的场景单独检查撤权，避免停止状态优先显示掩盖判断。没有放宽断言、价格保护或执行时限。

## 验证与限制

- 首次用冻结锁文件离线安装依赖。只在工作树中使用被忽略的图表库，清单 1,163 个文件相符。以 Node 22.15.0、pnpm 10.21.0 在合并树 `cc9bd8e0c`（提交 `36a11e12e`）运行 `CHECK_BASE=d659579be CHECK_JOBS=1 CHECK_REQUIRE_CHART_LIBRARY=1 npm_config_ignore_scripts=true bash scripts/check.sh`，16 步通过，用时 231 秒。该树无独立的 `*.acceptance.ts(x)`，脚本跳过这一项。测试网原有提交把本机执行器加进检查和 CI，本次合并未更改这些检查。
- 11:22:58 做公开盘口预检。用 `36a11e12e` 的 `TestnetPort`、市场匹配、交易所时钟、快照检查和限价规则，通过测试网 `/info` 单次读取 7 个公开应答，仅查询交易所时间、现货目录、行情和四个订单簿。按执行器买入上限和卖一的顺序，BTC 为 74,235 与 130,000，ETH 为 953.44 与 1,840，HYPE 为 129.66 与 132，SOL 缺买一。四个市场当时都没有保护价内可买的卖盘。只反映这一次快照，不查询账户，不发单。
- 合并后 `88e3a88dc` 只补充两条常规程序联测。用临时 HOME、回环 HTTP 上的模拟交易所、本机套接字与标准输入输出 MCP 客户端，`pnpm exec biome check packages/sairn-auto/src/tests/programs.test.ts`、`pnpm --filter @sairn/auto typecheck` 和包内 `vitest run --maxWorkers=1 --testTimeout=20000 --hookTimeout=40000` 通过，24 个文件、892 项。首轮 Biome 要求一处对象换行，格式化后通过。
- 合成 HYPE 场景从 5,000 测试 USDC 出发，买入 0.59，扣费后 0.589587。停买后重启，同一请求查回原单，新买入被拒。按可卖量卖出 0.58，扣费后为 4,999.73985 测试 USDC，余下 0.009587 小于一个数量单位。买卖各重试同一编号都返回旧结果，模拟交易所只收到两单，未决列表为空。另一场景没有本地停买，模拟交易所不再列出授权时，状态为 `approval-gone`，新买入未发出。均无真实账户、交易所授权或成交。
- 对 `88e3a88dc` 运行 `node --test --test-concurrency=2 scripts/*.test.mjs`，127 项通过，`pnpm --filter @sairn/remote-mcp bundle` 打包与扫描通过。Node 22.15.0 是仓库终端工作流的版本，pnpm 提示官网包要求更高版本。本次未构建官网。
- 客户端接入预检在隔离的临时目录完成，未改动真实客户端配置。Claude Code 2.1.358 注册了命令，`mcp get` 在未信任的临时目录显示 `Not checked`。Codex CLI 0.180.0 能读取工具命令，`approval_mode = "prompt"` 解析成功，负例中的无效值被拒绝。Claude Desktop 20.3155.1 只核对了安装版本和配置 JSON。上述均未验证实际弹窗或登录会话。
- 另用本机 MCP SDK 按上述 JSON 启动两次独立进程，回读 5 个工具及 `place_order` 的交互确认标记。空目录中 `get_status` 两次报告 `EXECUTOR_NOT_RUNNING`，没有调用 `place_order`，无本地许可、账本或授权材料产生。北京时间 11:26:27 用本机只读脚本再查一次相同的公开行情，四个市场仍无符合保护价的买入机会。
- 合并版本终端全量 `pnpm --filter @sairn/terminal test --maxWorkers=3 --testTimeout=20000 --hookTimeout=40000 --reporter=dot` 从 `36a11e12e` 启动，期间只在另一个包新增程序联测和编写记录。897 文件、14,960 项通过，默认不开的 WebSocket 长测 1 项跳过。保留 128 条 React `act` 警告和 MenuRadioGroup 警告。Node 24.15.0 单独复跑执行器的 `programs.test.ts`，包含新增 2 项在内共 7 项通过。
- `88e3a88dc` 的本机 Chromium 夹具用两份独立配置运行。分别在 `apps/terminal` 以 `pnpm exec playwright test -c tests/browser/mobile-trade-all-orders.playwright.config.ts agent-draft-hint` 和 `pnpm exec playwright test -c tests/browser/locale-dialogs.playwright.config.ts forced-order-review` 通过 16 项与 6 项。后者同时覆盖三种尺寸、两类委托和 14 种语言。输入为 Playwright 注入，提交为替身。未重验 Safari 或 WebKit，沿用网页记录中 3 项普通 Tab 失败的限制。Lambda 两个入口的构建、自包含检查及 `node --check` 通过。
- 用 11:22:58 的标记价、买一与卖一做离线回放，仅让本机 `FakeExchange` 收到模拟委托。BTC、ETH、HYPE 未成交，SOL 在提交前返回 `DATA_UNAVAILABLE`。重复同一编号没有重发，模拟余额不变，没有未决单。回放只用价格，不复现完整的真实撮合环境。
- Node 22.15.0 在 `88e3a88dc` 分别启用配对、网页 AI 与自动执行三个开关，关闭全部开关，以及仅关闭自动执行，逐轮执行 `pnpm --filter @sairn/terminal build`、`pnpm --filter @sairn/terminal perf:startup` 和 `node deploy/verify-chart-build.mjs apps/terminal/public apps/terminal/.output/public deploy/manifests/tradingview-charting-library.json`。三轮构建、静态依赖检查、启动预算和图表校验均通过，回读产物中的开关与预期相符。按此顺序，客户端总计为 3,838,917、3,834,509、3,839,310 gzip 字节，桌面启动为 1,923,700、1,920,859、1,923,944，手机启动为 1,833,285、1,830,577、1,833,507。最小总余量 1,566 字节，最小桌面启动增量余量 326 字节。没有调整预算。仅测量产物和启动依赖，不代表真机时延。
- 首次记录的验证范围为本机集成代码、模拟用例与公开行情预检。当时尚未开 PR、合入主线或发布。真实测试网仍缺少本人操作、三款客户端的授权提示、满足价格保护的成交、对账与撤权证据。

## PR #131 的 Linux 断连测试

- 首轮 PR 的提交为 `c1018699c`。[分片 1/2 的日志](https://github.com/haoyu8962-netizen/sairn/actions/runs/51892094079/job/160435665260)显示测试网包 891 项通过，`socket.test.ts` 失败 1 项。服务端收到第一段内容便关闭连接，Linux 的读操作先报 `ECONNRESET`。原用例只接受写操作的 `EPIPE`，同一用例在本机 macOS 的 Node 22.15.0 下通过。
- 从原用例分出独立断连测试，保留真实 Unix 套接字，断言已收到的字节数大于零、请求被拒且错误码限于上述两个，并拒绝把断连归为 `ExecutorNotRunningError`。用例失败时也关闭监听。连接后中断可能已有委托到达，工具仍报告结果不明。测试只涉及本机，不改运行时代码、检查脚本或工作流。
- 以 `c1018699c` 加上述测试修正，在隔离 HOME 运行。Node 22.15.0 的 Biome、执行器类型检查、套接字与 MCP 31 项通过，执行器包 `vitest run --maxWorkers=3 --reporter=dot` 24 文件 893 项通过。Node 24.15.0 复跑套接字、MCP 与程序联测 38 项通过。
- 临时副本中注入两种断连错误码，旧断言遇到 `ECONNRESET` 如期失败，修正后两种都通过。将 `ExecutorNotRunningError` 伪装成 `EPIPE`、把断连码换为 `EPERM`、将收取字节计数置零，三种反例均被检出。首次临时副本无法解析 pnpm 的相对路径，改用原工作树的 Vitest 入口完成。此处记录的是本机验证，更新后 Linux CI 以 PR 上的实际结果为准。

## 后续与替代关系

合入、部署、真实测试网成交各按独立证据验收。三款客户端的真人授权与逐笔提示、买卖成交、费用、重启对账和撤权仍按[执行器验收表](../../../packages/sairn-auto/README.md#verification-still-needed)逐项记录。网页实测另见[逐笔确认的客户端验收表](../../confirmation-surfaces.md#逐笔确认的客户端验收表)。保留之前的评估和未成交记录。
