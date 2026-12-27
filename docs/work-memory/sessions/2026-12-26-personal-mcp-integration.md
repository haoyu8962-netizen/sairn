<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-personal-mcp-integration",
  "date": "2026-12-26",
  "title": "个人账户交易入口同步主线与发布前验证",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "static-hosting"],
  "summary": "将 Sairn 个人账户 MCP 分支与已含 #127 和 #130 的主线合并验证，区分网页发布、个人执行器源码和真人验收。",
  "thread": null,
  "baseCommit": "ad6139c5ea97350e54c9f242c9887e27cfc35899",
  "commits": ["4bdcf1ae8e99edb498c05ceac184e9cb3dd52afd", "3d0e1cbb2964e75ec1380d2d23bd0abf7e50539f"],
  "sources": [
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"docs/work-memory/sessions/2026-12-26-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"deploy/cloudfront/README.md"},
    {"url":"https://github.com/haoyu8962-netizen/sairn/pull/130"}
  ],
  "supersedes": []
}
-->
# 个人账户交易入口同步主线与发布前验证

## 背景与范围

运营方要求推送个人交易分支、向主线开 PR、CI 通过后手动合入并发布，再由本人完成主网验收。个人入口使用本机 API 钱包。Claude Code 等本机 MCP 客户端可请求提交，本机逐次确认。私有 ChatGPT 连接仅查询和起草，公共 MCP 没有取得个人账户的执行权限。[操作手册](../../../packages/sairn-auto/PERSONAL.md)说明启动和撤权步骤。

## 结论与依据

从线上 p49 到集成时的主线，新增 #127 文档与 #130 手机账户区调整。将主线 `ad6139c5e` 合入功能分支 `4bdcf1ae8`，两个分支共同修改的文件只有更新日志和 ADR 索引。合并预演与实际合并的树均为 `765b549c0`，无需手改冲突。对照 `3d46b5324`，本任务的执行器、共用协议、钱包组件、译文和相关测试没有变化。[开发记录](2026-12-26-personal-account-mcp.md)保留历轮 Opus 5.6 的范围与发现，运行代码末轮 9.1 分，补充测试复核 9.4 分。未对主线手机改动重新计分。

## 验证与限制

发布前对两网分别下载 `/api-wallet`、`build-meta.json` 和 API 钱包脚本，六项均与保留的 `cloudfront-2026-12-26-p49` 构建逐字节相同。提交 `c4e5e9c71`，两个 AI 开关均已开。用本次脚本对保留的 p49 运行 `check-lambda` 和 `deploy/verify-chart-build.mjs` 均通过。没有执行回滚。

本机 Node 24 下检查个人命令的 `--help`、启动器语法和空输入退出。已安装的 Claude Code 2.1.358 帮助列出 `--restricted`、`--no-chrome`、空工具表、手动权限模式、严格 MCP 配置等所需选项。没有在真实客户端中启动个人服务。

### 同步主线后的检查

检出树 `765b549c0` 对应合并提交 `3d0e1cbb2`。Node 22.15.0、pnpm 10.21.0 下运行 `pnpm --filter @sairn/terminal test --maxWorkers=4 --testTimeout=20000 --hookTimeout=40000 --reporter=dot`，897 个文件、14,981 项通过，耗时 305.85 秒，WebSocket 长测默认跳过 1 项。日志中仍有 126 条 React `act` 警告。未运行官网构建，pnpm 对官网工作区提示其最低 Node 版本更高。

同一工作树以 `WS_SOAK_RUN=true WS_SOAK_DURATION_MS=60000` 单独运行 `websocket-soak.test.ts`，本地模拟 60 秒通过，未处理的异步拒绝为零。未跑 30 分钟版本。

在不含本地环境文件的工作树使用 CI 的生产预设与版本格式，移动配对和两个 AI 开关同步切换。运行 `pnpm --filter @sairn/terminal build`、`perf:startup` 和 `node deploy/verify-chart-build.mjs`，并用仓库的 `analyzeClientBundle` 读取启动依赖和分包。开启时共 489 块，无静态循环。gzip 总计 3,837,971 字节，余量 2,905，API 钱包 19,450 字节，余量 517，最紧的分项余 250。关闭时共 488 块，无静态循环。gzip 总计 3,831,812 字节，API 钱包 18,896 字节。两个构建均通过预算、启动依赖和图表检查。开启时仅 API 钱包分包出现账户码前缀，关闭时没有。两个构建中的 API 钱包分包均未进入手机或桌面交易页启动集合，均未检出个人执行器目录和 MCP 入口标记。这些数据未涵盖正式环境配置，开关组合差异不能只归因于账户码。

用仓库的两个本地 Playwright 配置以单进程运行 `forced-order-review.pw.ts` 和 `agent-draft-hint.pw.ts`，分别 6 项及 16 项通过。覆盖不同语言与宽度下的强制确认、布局切换、两个标签同时确认和本地存储副本丢失后的重提检查。均为浏览器夹具，未连接真实钱包。

运行 `CHECK_BASE=ad6139c5ea97350e54c9f242c9887e27cfc35899 CHECK_JOBS=2 CHECK_TIME_LIMIT=2400 CHECK_REQUIRE_CHART_LIBRARY=1 bash scripts/check.sh`，212 秒，已执行步骤全部通过。包含翻译提取、类型检查、Biome、四包测试、发布工具、终端契约和改动关联测试。没有独立的 `*.acceptance` 文件，该项跳过。与全量 Vitest 有重叠，未叠加统计。记录完成后单独复核工作记忆及差异。

## 后续与替代关系

本记录止于本地集成，远端检查、合入和正式发布以 PR 和后续记录为准。生产版还要按[手册](../../agent-handbook.md)以实际主线提交和发布编号核对预算、开关及两网产物。生产网页发布不包含独立远程 MCP 部署或 npm 发包。真人绑定、授权签名、主动拒绝、实际委托与成交核对、停止及撤权均未在本轮自动检查中执行。
