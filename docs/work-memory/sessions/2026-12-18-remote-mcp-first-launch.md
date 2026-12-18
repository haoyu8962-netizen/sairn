<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-18-remote-mcp-first-launch",
  "date": "2026-12-18",
  "title": "远程 MCP 地址第一次上线",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方批准后，远程 MCP 地址在真实 AWS 账号上建好、打开（预留并发 20）并做了上线核对：第 15 步的五项 HTTP 检查、手工 MCP 调用与日志核对都符合预期，压测一项没有做。账户并发额度起初只有 10、预留不了，提额当天获批后才打开。终端入口开关仍关闭，分支未合入 main；压测、真实 AI 客户端和更新、回滚、轮换、下线都没有做。",
  "thread": null,
  "baseCommit": "2064ada32",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0068-stateless-remote-mcp.md" },
    { "path": "deploy/remote-mcp/README.md" },
    { "path": "docs/work-memory/sessions/2026-12-17-sairn-for-agents-stage-1.md" }
  ],
  "supersedes": []
}
-->
# 远程 MCP 地址第一次上线

## 背景与范围

同步记录，未取得任务标识。阶段 1 的代码在 `feat/agents-stage1`（`2064ada32`，PR #117，未合入）。2026-12-18 运营方要求正式部署 `mcp.<主域名>`。提额申请与证书申请（同一次批准）、预算告警、日志组与执行角色、源请求策略、建函数先后各自得到批准；批准建函数网址时，运营方说明这次部署任务里其余需要批准的步骤一并批准。预算金额和告警邮箱由运营方给出，证书验证记录和地址的 DNS 记录由运营方在 Cloudflare 添加。

范围只有 [ADR 0068](../../adr/0068-stateless-remote-mcp.md) 的远程地址：十五步上线计划。不含合并 PR、终端发布、打开 `VITE_AGENTS_ENABLED`。

## 结论与依据

- 地址已打开：`reopen` 输出 `The address is open.`，预留并发读到 20。第 1 到 14 步涉及的资源都已建好；额度不够期间继续建了资源，额度到位后才开放流量，证书申请早于计划的第 8 步，第 11 步要求的控制台人工核对限速规则没有做（规则是用 AWS CLI 按参数创建的），所以不能说这十四步都按计划的顺序和核对做完。第 15 步完成了 HTTP、手工 MCP 调用和函数日志的核对，压测期间 `/api/geo` 是否照常响应没有验证。实际做过和量到的逐项记在 ADR 0068 的“首次上线记录（2026-12-18）”，这里不重复。
- 这次上线偏离了现行规则，只限这一次：云端命令由 Agent 用运营方提供的临时管理身份执行，执行角色（IAM）和预算告警（计费设置）也由 Agent 建（运营方当天逐项明确要求），从建函数网址起的剩余步骤用了一次合并批准。操作手册和 Agent 手册的规则没有变（运营方亲自执行、一次批准对应一个动作、IAM 与计费设置归运营方本人），这次不能当作以后的授权依据。
- 工具从仓库之外的一个干净检出（`2064ada32`）运行，因为 `operate.mjs` 要求工作树干净，而集成分支的工作树里有不属于本任务的未跟踪目录。
- 限速用按用量计费的 web ACL（按来源 IP 每 300 秒 2,000 次，阻止），没有用固定价套餐。
- 账户的 Lambda 并发额度起初一共 10、未预留 10：预留 20 被拒绝（`InvalidParameterValueException`），设 0 被接受。提额申请提交后，运营方表示不等提额、要在真实环境里试；为此起草了 `reopen --share-account-concurrency`（分支 `feat/agents-shared-concurrency`，未提交），GPT Astra 6.3 验收了六轮，都没有通过。第六轮结果出来之后，运营方告知提额已获批（额度 1,000），于是改用普通 `reopen`。这个选项没有对真实账号运行过，没有合入，它的发现是否都已解决也没有得到验收确认；去留待运营方决定。

## 验证与限制

2026-12-18，执行部署的机器是 macOS，Node 22.15.0，AWS CLI 2.36.44，工具版本 `2064ada32`：

| 检查 | 结果 |
| --- | --- |
| `get-account-settings`（提额后） | 额度 1,000，未预留 1,000 |
| `operate.mjs reopen --region <REGION> --distribution-id <DISTRIBUTION_ID> --execute` | `/healthz answers 200.`、`The address is open.` |
| `get-function-concurrency` | 20 |
| `operate.mjs status` | `Not stopped.`；分发已在地址上启用、已部署、挂着 web ACL；两边的值一致 |
| `/healthz` | 200 |
| 带不在名单内的 `Origin` 的 POST `/v1/mainnet` | 403 |
| `GET /v1/mainnet` | 405 |
| 70 KB 请求体 | 413 |
| 函数网址，不带共享请求头 | 403 |
| `/v1/testnet` 的 `initialize` 与 `tools/call get_account`（随机测试地址） | 200、200，回答里的账户是缩写形式 |
| 日志组里含 `"get_account"` 的记录（从核对开始算起） | 2 |
| 日志组里含测试地址的记录（两个地址） | 0、0 |
| 终端两个域名的 `/api/geo` | 200、200 |

HTTP 核对用 `curl --resolve`，地址固定到经 DoH 查到的 CloudFront 节点，因为这台机器的系统解析对这个域名返回 `198.18.0.0/15` 段的代理保留地址。MCP 调用是手写的 JSON-RPC（协议版本 `2025-06-18`）。第一次 `get_account` 用了错误的参数名（`address`，应为 `account`），被工具以 `INVALID_ARGUMENT` 拒绝，改正后成功；两次都计入日志条数。

没有做的：压测，以及压测时 `/api/geo` 是否照常响应；官方 MCP 客户端或真实 AI 客户端连这个地址；`update`、`roll-back`、`rotate`、`withdraw` 和单独的 `stop` 在真实账号上运行；固定价套餐；CloudFront 标准日志与防火墙日志（没有开启，不是证据）。

文档改动本身的检查（在 `feat/agents-stage1` 的工作树上，改动未提交时）：`git diff --check` 干净；`pnpm test:cloudfront` 182 项通过（`plan.test.mjs` 会读操作手册）；`pnpm memory:test` 12 项通过。`pnpm memory:check` 失败，原因与本任务无关：`2026-12-07-website-wave2-main-sync.md` 引用的 `apps/website/scripts/content-rules/protocol-use.mjs` 已被删除，`origin/main` 上同样失败。临时补上那个空文件后校验输出 “Work-memory records verified.”，随后删除了占位文件；原样的工作树上这项检查不算通过。没有运行其他代码测试。

## 后续与替代关系

- 预算告警只发通知，不会停止服务；地址被刷时用 `operate.mjs stop`。
- 证书的验证记录要一直留在 DNS 里，否则证书到期不能自动续期。
- 打开终端入口开关之前仍要做的事见阶段 1 的记录（协议实测 T1、T12，至少三个客户端走通）。
- `reopen --share-account-concurrency` 的去留待运营方决定；额度已够，现在用不到它。
