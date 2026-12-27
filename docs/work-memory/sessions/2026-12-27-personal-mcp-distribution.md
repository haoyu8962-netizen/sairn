<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-mcp-distribution",
  "date": "2026-12-27",
  "title": "个人执行器源码分发范围及合入前验证",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "个人 MCP 与 Mac 启动器按现有方式随公开 main 提供。合入前验证了验收版代码一致性、独立源码安装、两网本机及私有起草的工具范围。网页维持 p50，不新增发布标签。",
  "thread": null,
  "baseCommit": "6b8cfae51b1fd0d47a60d9b745714b79ed4529a5",
  "commits": ["24985b3239473d9261e7d3a97dd7910db45ff3c1"],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-26-cloudfront-release-p49.md"},
    {"path":"docs/work-memory/sessions/2026-12-27-cloudfront-release-p50.md"},
    {"path":"docs/work-memory/sessions/2026-12-27-personal-agent-proposals.md"},
    {"path":"docs/work-memory/sessions/2026-12-27-personal-sol-mainnet-acceptance.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"docs/adr/0077-personal-agent-proposals.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/package.json"},
    {"path":"packages/sairn-auto/src/tests/boundary.test.ts"}
  ],
  "supersedes": []
}
-->
# 个人执行器源码分发范围及合入前验证

## 背景与范围

运营方要求将已验收的个人执行器改动推送、开 PR，检查通过后手动合入。运营方明确按现有方式分发源码并核验公开版本，不重复部署网页。未取得可核对的原始会话标题，未导出会话。此前的本人逐笔验收单独记在[主网 SOL 记录](2026-12-27-personal-sol-mainnet-acceptance.md)。

## 结论与依据

- 已有 12 个本地提交，覆盖 Mac 菜单与限额设置、临时额度、查单时重新核实保护状态、受托拟定参数、回归测试和验收记录。基线为 `6b8cfae51`。合入 `712256af9` 得到 `24985b323`，两端的 `packages/sairn-auto` 目录树同为 `b7b5b517420b38fa5333b39b02253aa1bd165ddc`。
- 个人执行器由本机运行，`@sairn/auto` 保留私有包标记。终端和远程 MCP 不引入这个包。对比 p50，合入准备时的网页终端、远程 MCP 和共享运行时代码没有变化。此次不上传 npm 包、不改云端配置、不部署网站或远程服务。

## 验证与限制

- 将主线同步到工作树后，按 `712256af9` 为对照，启用 `CHECK_REQUIRE_CHART_LIBRARY=1` 运行 `bash scripts/check.sh` 通过。包含类型检查、翻译、包测试、终端契约与关联测试、工作记忆、发布工具与工作流校验。分支没有额外的终端验收文件。
- 在 `24985b323` 上用 Node 22.15.0 运行全量终端 Vitest，4 个 worker，单项超时 20 秒，钩子超时 40 秒。898 个文件、14,970 项测试通过，默认关闭的 WebSocket 长时压力测试 1 项未运行。单独复查确认图表主题测试正常执行。没有改动网页，未另跑浏览器回归。
- 从同步后的 Git 树导出个人执行器、共享核心、清单、补丁和锁文件到临时目录。用 Node 24 和 pnpm 按锁文件离线安装并通过类型检查。核对 Mac 入口可执行、网络菜单与退出、Claude 启动参数。以临时主目录和合成标识分别启动主网与测试网的个人 stdio MCP，仅列出工具。两网均为本机 7 项、私有起草 5 项。报价包含最小数量方案和价格约束字段，私有起草无提交工具，临时主目录为空。

## 后续与替代关系

此记录只证明合入前的本地检查。公开分发以 PR 合入后可匿名取得的主线版本为准，须再核对执行器目录树、入口权限和实际加载的工具。此次核验不登录客户端、不访问个人密钥目录、不提交交易。网页入口的实际发布依据是 [p49](2026-12-26-cloudfront-release-p49.md) 与 [p50](2026-12-27-cloudfront-release-p50.md) 的记录。
