<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-launcher-prompts",
  "date": "2026-12-27",
  "title": "Mac 个人交易启动菜单输错后可重选",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "本机启动菜单对空行和无效输入明确提示并留在原步骤。主网、测试网均需本人选择，保留原有逐笔确认。未发布此修复，真人主网闭环未验收。",
  "thread": null,
  "baseCommit": "73c8831ad773b189793d3e749db0cccb653cef27",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-cloudfront-release-p50.md"},
    {"path":"packages/sairn-auto/Sairn.command"},
    {"path":"packages/sairn-auto/src/tests/personal-launcher.test.ts"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"}
  ],
  "supersedes": []
}
-->
# Mac 个人交易启动菜单输错后可重选

## 背景与范围

运营方在 [p50 发布](2026-12-27-cloudfront-release-p50.md)后的主网验收中反馈启动器退出。上次新开的窗口出现网络选择提示，未见操作菜单或账户输入提示。检查时启动器及个人执行器均未运行。只核对固定提示是否出现，未取得导致退出的确切输入。没有保存终端内容、账户或签名资料。未核实原始会话标题，保留空的会话元数据。

## 结论与依据

p50 的 [Mac 启动器](../../../packages/sairn-auto/Sairn.command)只接受两个精确的网络名，直接回车和拼写错误都会结束脚本，操作编号无效也会退出。在隔离终端中复现了空行和无效网络名的退出。采用两级选择，各自校验输入，无效时保留当前步骤且不调用执行器。保留完整网络名，增加 M、T 和中文名称，网络选中后再显示资金类型。输入 0、结束输入或中断可退出。空行不会选择主网或操作。

变更只涉及 Mac 启动界面、测试与文档。未记忆网络，没有新依赖或常驻进程。脚本仍将原有四种操作映射到同一入口和参数。账户身份、权限、交易限额、签名与撤权核对仍由原有个人执行器负责。

## 验证与限制

基于 `73c8831ad` 的本地工作树，执行器运行代码与 p50 相同。`/bin/zsh -fn packages/sairn-auto/Sairn.command` 和新测试文件的 Biome 检查通过。Node 22.15.0 的 `pnpm --filter @sairn/auto test personal-launcher.test.ts` 通过 10 项。测试复制启动器到临时路径，使用替代运行时，仅检查分派参数。没有 `/bin/zsh` 的环境会跳过这一组。

独立临时脚本用替代运行时做 13 组输入检查。再以伪终端复现 p50 两个退出情形，检查修复后的 8 组交互，包括两级菜单重选、正常退出、Ctrl-D 和 Ctrl-C。没有发出真实请求。Mac 本机曾打开修复后的选择菜单并确认已显示第一屏。未自动输入网络、配置权限、登录客户端或执行真实交易。

本机 macOS、Node 24.15.0 和 pnpm 10.21.0 下，`pnpm --filter @sairn/auto typecheck` 通过。`pnpm --filter @sairn/auto test --maxWorkers=3 --reporter=dot` 通过 29 个文件、1,004 项，含上述 10 项菜单测试。未运行远端 CI，不能推断其他环境安装了 zsh。

Opus 5.6 对菜单、参数、退出行为、测试隔离及文档的只读复核通过，无阻塞项。复核方报告在临时脚本中替换执行入口，并在两种区域设置下各核对 13 组输入。两条建议已处理，本文区分本机与 CI 覆盖，手册首段明确网页已上线、执行器随源码提供且尚无 npm 安装包。

## 后续与替代关系

新增的本地修复未推送或发布，不改动保留的 p50 发布树。继续验收由本人从当前窗口选择网络，操作步骤见[个人账户手册](../../../packages/sairn-auto/PERSONAL.md)。勿将启动器测试计作账户授权、真实委托、查单或撤权证据。
