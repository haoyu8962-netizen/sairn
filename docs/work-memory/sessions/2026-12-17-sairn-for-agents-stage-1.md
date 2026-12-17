<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-17-sairn-for-agents-stage-1",
  "date": "2026-12-17",
  "title": "Sairn for Agents 阶段 1：AI 起草、Sairn 确认",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "wallet-onboarding"],
  "summary": "用户在自己的 AI 里查行情、看账户、起草订单，打开确认链接后在现有交易页核对并确认。各项任务和合并后的整体都由 GPT Astra 6.3 验收通过。开关默认关闭；没有合并、发布、部署，没有真实钱包或真实 AI 客户端的端到端验证。",
  "thread": null,
  "baseCommit": "42098936b",
  "commits": ["f14ea74c0", "336a2a68b", "b76f57259", "3fc55c9d7", "d66c772a3", "5388f65b6", "354c737e4", "1076f7dc4", "99b2465f6", "c52c1c009", "95b84471d", "3e08e07af", "849f8a1ed"],
  "sources": [
    { "path": "docs/adr/0065-agents-entry-and-confirm-link.md" },
    { "path": "docs/adr/0068-stateless-remote-mcp.md" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/terminal-performance-baseline.md" },
    { "path": "packages/hl-core/README.md" },
    { "path": "packages/sairn-agent/README.md" },
    { "path": "apps/remote-mcp/README.md" },
    { "path": "deploy/remote-mcp/README.md" }
  ],
  "supersedes": []
}
-->
# Sairn for Agents 阶段 1：AI 起草、Sairn 确认

## 背景与范围

同步记录，未取得任务标识。2026-12-17 运营方批准三件事：AI 草稿可以用当前登录的任何账户确认（D1）、开通一个无状态远程地址（D7）、网页体积预算按实测增量上调（D11）；随后要求用多个智能体实现，并指定由 GPT Astra 6.3 验收，通过才提交，两轮仍有分歧的问题交运营方裁定。

本次只做阶段 1（逐笔确认），开关 `VITE_AGENTS_ENABLED`、`VITE_AGENTS_AUTO_ENABLED` 默认关闭。规划与进度记在仓库之外的 Sairn for Agents 开发文档。不含自动下单、设备授权、策略、创建域名或云端资源。

## 结论与依据

| 部分 | 提交 | 验收轮数 |
| --- | --- | --- |
| `/agents` 页、导航、两个开关 | `f14ea74c0` | 3 |
| 共享规则与确认链接 `@sairn/hl-core` | `336a2a68b` | 4 |
| AI 草稿的强制确认 | `b76f57259` | 6 |
| 七个只读与起草工具 `@sairn/agent` | `3fc55c9d7` | 8 |
| 远程函数与运维工具；接入工具包并在 CI 里打包 | `d66c772a3`、`5388f65b6`、`354c737e4` | 9 |
| 打开链接、填表、提示行、编号认领 | `99b2465f6` | 9 |
| 合并、发布闸门、体积预算、契约 | `c52c1c009`、`95b84471d`、`3e08e07af`、`849f8a1ed` | 整体 2 |

- 没有出现两轮仍有分歧的问题。
- AI 草稿走现有下单路径，不新增执行路径。表单自己带来源标记，带标记的永远强制确认；编号在发送前先在本浏览器认领，再向交易所查一次，只有明确的 `unknownOid` 才发送（ADR 0065 决策 7）。
- 远程地址没有登录、没有数据库、没有签名代码；共享请求头的值由工具经手，函数的每个版本只接受一个值，轮换一步完成，代价是几分钟 403（ADR 0068 决策 8）。
- 合并后的第一次构建出现两个 `api-wallet-*` 分块，原因是 `/agents` 引用了 API 钱包目录里的复制按钮。按钮移到 `components/ui/copy-value-button.tsx`，检查没有放宽。
- 整体验收第 1 轮指出：工具把默认滑点的估算价说成实际最差价，把 `unknownOid` 说成未提交，契约把网页开关的范围写大。三处都已修改。
- 体积（gzip，开关关 / 开）：首屏 +10,451 / +12,073，总量 +73,277 / +75,194。开关关闭时首屏也会增加，因为开关在运行时读取。
- 发布时打开开关要加 `--allow-ai-trading`；没有 `agents` 字段的旧构建按关闭处理，所以仍能回滚。

## 验证与限制

在集成分支 `feat/agents-stage1` 的 `849f8a1ed` 上，本机 macOS，Node 22.15.0：

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck`（五个包） | 通过 |
| 终端 Vitest 全量 | 892 个文件，14,821 项通过，1 项跳过 |
| `@sairn/hl-core`、`@sairn/agent`、`@sairn/remote-mcp` | 91、241、321 项通过 |
| `pnpm test:cloudfront`、`scripts/*.test.mjs`、品牌跨应用测试 | 182、106、22 项通过；`brand:check`、`og:check` 通过 |
| 官网测试 | Node 22.15.0 下 7 项失败，原因是官网要求 Node 22.23.4 以上；换 Node 24.15.0 后 642 项全过。本次没有改官网 |
| 生产构建，开关全关与全开 | 都通过，含分块环检查和体积预算；总量 3,833,477 / 3,838,269，首屏 1,704,362 / 1,707,233 |
| 远程函数打包与产物扫描 | 通过，扫描没有发现 |
| CI 里的 12 组浏览器测试（Chromium） | 1,135 项通过：滑杆组 279、下单表单与草稿提示 199、资金弹窗 95、全部平仓 85、通知 32、品牌 2、顶栏 21、下单按钮 5、低风险布局 75、选币 68、连接弹窗 224、账户控件 50 |
| 不在 CI 里的 `test:browser:locale-dialogs`（含强制确认框） | 21 项通过 |

类型检查、三个新包和发布脚本的测试最初跑在 `3e08e07af` 上；`849f8a1ed` 只改了 `@sairn/agent` 和 `AGENTS.md`，之后重跑了类型检查、`@sairn/agent` 和 `@sairn/remote-mcp`。浏览器测试的输入是脚本注入的，不代表真实手指或鼠标。

`pnpm memory:test` 12 项通过。`pnpm memory:check` 在这个分支和 `origin/main`（`42098936b`）上都报错：`2026-12-07-website-wave2-main-sync.md` 引用的 `apps/website/scripts/content-rules/protocol-use.mjs` 已被删除，与本任务无关，没有改那条记录。临时补上那个空文件后校验通过（“Work-memory records verified.”），随后删除。

没有做的：真实钱包下单、测试网或主网提交、真实 AI 客户端连远程地址、任何 AWS 或 Cloudflare 操作、官方 MCP 一致性工具、Safari 与 Firefox、真实浏览器里两个标签页同时认领、在一个页面里跑通从打开链接到交易所的整条链路。

## 后续与替代关系

- 打开开关之前：部署远程地址并核对日志和限流，跑协议实测 T1（重复 cloid）与 T12（价格保护），至少三个客户端走通。
- 两台设备几乎同时确认同一草稿时，两笔都可能发出；不要写成已排除。
- 打开超过 10 分钟的链接再换浏览器打开，会显示已过期，要请 AI 重新起草。
- 待运营方定：确认时价格略差是拒绝（现状）还是以显示价为上限发送；桌面提示行是否允许两行；损坏的认领记录是否自动重置。
- 现有问题，未改：普通确认框里点启用交易后立刻关闭弹窗，授权在约 250 ms 内完成时订单仍可能提交。
- 应用内 Docs 页没有写本功能，等开关打开时再加。
