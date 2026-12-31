<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-31-personal-client-connect",
  "date": "2026-12-31",
  "title": "个人执行器的 Claude 和 ChatGPT 接入及下单核对",
  "kind": "task",
  "status": "recorded",
  "topics": ["ai-trading", "order-entry"],
  "summary": "新增 Mac 客户端快捷连接、压缩包、本机草稿核对、单市场全平预览和网页引导。隔离验证已覆盖 Claude Code 工具发现与官方隧道客户端本地代理。未验证已登录的客户端或线上发布。",
  "thread": null,
  "baseCommit": "464f48420ee7649177c379e8187171555508a456",
  "commits": [
    "c3b1cb029dbb2f0e0052d9b200dfc2b0f9038dad",
    "35b7abcc257a7ed6dab3858ef27be5ca81f739ab",
    "9d36289b288b7f921965558568a2ed7ad9c5dba0"
  ],
  "sources": [
    {"path":"docs/adr/0078-personal-client-launch-and-review.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"}
  ],
  "supersedes": []
}
-->
# 个人执行器的 Claude 和 ChatGPT 接入及下单核对

## 背景与范围

本次请求是继续完善连接和下单体验。未导出原始会话。目标和验收见 [ADR 0078](../../adr/0078-personal-client-launch-and-review.md)。初始主线为 `464f48420`。本轮不使用个人账户、个人密钥目录、实际登录或实盘交易。

## 结论与依据

已核对 p51 发布记录、[此前 SOL 逐笔验收](2026-12-27-personal-sol-mainnet-acceptance.md) 和现有源码。既有验收不能替代本轮的客户端或签名验证。

- 保留绑定、限额和逐笔确认。第二个窗口校验同一绑定的套接字后生成固定的启动参数，不会把主钱包、密钥或签名交给模型。Claude Code 启动新会话，Desktop 仅复制配置。ChatGPT 需先建本人专用隧道，第二窗口按网络和不透明绑定标识选择配置。未改远端 MCP 的工具范围。
- 本机显示私有草稿，明确剩余时间与请求编号。裸 `review` 只查看，带匹配短码才能发起独立确认。`discard` 不影响交易所。全平仅解析一个市场和方向，确认所依据的数量在预览时已固定。
- 网页保留公共草稿，在允许连接的网络和地区增加个人路径。没有把任何客户端改成已经完整验收。未新增网页或执行器后台轮询。

## 验证与限制

以下是功能提交 `35b7abcc2` 前的阶段检查，操作记录均脱敏。不使用主钱包或已有客户端配置。同步主线后的变化和复测另列。

- Node.js 24 下执行器类型检查和 32 个文件的 1,101 项测试通过。最初独立包测试用字面路径比较 `/tmp` 和 macOS 的 `/private/tmp` 失败，改用解压文件的真实路径后通过。压缩包在临时目录解压，含空格、中文和单引号，未依赖仓库的 node_modules。
- Claude Code 2.1.358 在临时空配置用控制请求完成初始化与 `mcp_status`，本机测试网服务显示 7 个工具。没有发起模型对话。官方 tunnel-client v0.0.23 在隔离配置验证 `init` 和 `doctor`，本地 `dev proxy` 列出 5 个私有工具并转发模拟状态、预览、查单。没有连接 OpenAI 工作区。这里只验证接入，模拟成交与逐笔核对由测试夹具覆盖。
- 初版终端打包超出压缩预算 7,815 字节。根据仓库流程运行 Lingui `extract --clean`，逐个比对 14 份目录中全部有效条目未受清理影响，新增 12 条消息已翻译，严格编译通过。未提高预算。第一轮脚本发现测试排版与 RadioGroup 回调类型错误，分别整理格式和收窄输入。
- 额外隔离验收用官方客户端本地代理、解压版 stdio 服务和测试套件的 SOL 模拟交易所，分别跑多、空两组。每组经过私有查询、最小量报价、预览、本机模拟独立核对、查单、止损覆盖、指定方向全平和再查单。七次数据同意与两次交易确认分开，重复核对旧短码无二次提交。没有通过公开网络或真实环境下单。此前用返回固定结果的代理检查只证明传输。
- 在隔离 Chromium 中加载真实 AgentsView、样式与语言文件，以固定的可用地区和功能开关运行。两网各在 320、375、760、1024、1440 宽度切换 14 种语言，检查菜单点击范围、横向溢出、切换后保留面板和复制提示内的网络。初次 320 宽的俄语、越南语共四行出现点击区重叠，扩大换行间距后 140 种组合通过。这是本地测量，不含手机实机。
- Claude Opus 5.6 第一轮只读审查提出两项兼容性风险。只读结构化字段的客户端可能漏掉文字警告，现将相同的警告写进 `message`。两种入口应支持相同的隧道运行凭据引用，选 G 时只给隧道进程保留相应环境。用虚构值测得默认配置只给后备变量时 `doctor` 也失败，默认引用和另行明确指定后备引用分别通过。第二轮复核两项修复通过，无剩余阻断意见。
- 在全量终端、浏览器测试同时进行时，第二轮仓库检查中 Mac 启动测试的 `spawnSync /bin/zsh` 有一次超过 3 秒。另一次独立循环也超时。未修改超时或放宽断言。相同模拟输入下单独对比五轮，原版耗时 182–288 毫秒，新版 180–336 毫秒，简化对照 175–307 毫秒，不能据此证明高负载时延有上限。
- Node.js 22.15.0 的终端全量 Vitest 通过 15,151 项，默认关闭的 `websocket-soak` 1 项未跑。仓库隔离 Playwright 的 `agent-draft-hint` 16 项与 `forced-order-review` 6 项通过。没有借用日常浏览器或发起账户操作。
- 串行复跑 `CHECK_JOBS=1 CHECK_REQUIRE_CHART_LIBRARY=1 npm_config_workspace_concurrency=1 bash scripts/check.sh`，305 秒，所有执行项通过。含 hl-core 104、agent 284、auto 1,101、remote-mcp 342、终端契约 1,479 项和 49 个关联测试文件。该分支无单列的 acceptance 测试，脚本报告跳过此项。关联测试和契约包含在全量套件内，不重复计数。
- 压缩包严格限六个文件，重复打包逐字节相同。运行 `pnpm --filter @sairn/auto bundle:personal` 后在输出目录用 `shasum -a 256 --check Sairn-Mac.zip.sha256` 与 `unzip -tq Sairn-Mac.zip` 核对通过。随包说明后有更新，以同步后的校验值为准。
- 最终网页源码在 Node.js 22.15.0 使用固定构建身份运行两次 `pnpm --filter @sairn/terminal build`，按 CI 同时开关移动配对、AI 草稿和本机连接。全开时客户端总量 3,731,263 gzip 字节，交易启动 1,700,738 字节。全关时分别为 3,725,043 和 1,697,889 字节。两次静态导入环、打包预算和壳检查都通过。开关差额含移动配对，不能单独归为本次功能开销。脱敏日志在这棵工作树的 `.worklog/2026-12-31/personal-mcp-connect/`。

## 同步主线后复测

- 在 `9d36289b2` 同步主线 `2d433f2d9`（#152），对照 `35b7abcc2` 核实网页、执行器源码和启动器、构建脚本、锁文件没有变化。同步了[功能索引](../../agents/README.md)和[客户端验收清单](../../agents/acceptance.md)。独立的 `fix/agents-audit-gaps` 处理测试网自动执行器和公共查单，本分支没有合入或删除该分支。
- 新旧压缩包逐文件比对，仅 `PERSONAL.md` 变化。新版解压后的 Claude Code 工具发现、官方隧道客户端本地代理和模拟 SOL 多空两组流程复测通过。当前 Mac 测试包 SHA-256 为 `cd66ab075a37bb76bb4936276afd0dbbda5e62d3e818ad407dd837c7a7df93c8`，校验文件不代表发行签名。
- 在 Node.js 22.15.0 复测 `pnpm agents-docs:check`、`pnpm memory:check`、`pnpm memory:test`（27 项）、`node --test scripts/ci-workflows.test.mjs`（52 项）和 `personal-clients.test.ts`（27 项），均通过。同步后没有重跑整个网页套件或生产构建。

## 后续与替代关系

这次仅交付本地代码与测试压缩包，不替代已有主网验收。没有进行第三方应用登录、真实工作区隧道、Claude Desktop 配置导入、主网签名、触发止损、撤权、线上发布或 Apple 公证。下一步由本人在已登录的客户端按[操作手册](../../../packages/sairn-auto/PERSONAL.md)核对服务、拒绝一次操作，再从测试网开始逐步操作。不得从代理模拟或测试结果推断实盘成功。
