<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-agents-read-draft-corrections",
  "date": "2026-12-26",
  "title": "AI 工具时间、权益口径与交易草稿修正",
  "kind": "task",
  "status": "verified",
  "topics": [
    "order-entry",
    "hyperliquid-api"
  ],
  "summary": "在现有只读请求预算中校验日期和快照，说明计价范围、草稿金额与跨设备确认限制。",
  "thread": null,
  "baseCommit": "d659579bee62f064450c79825afd8db737cc2564",
  "commits": [],
  "sources": [
    {
      "path": "docs/adr/0065-agents-entry-and-confirm-link.md"
    },
    {
      "path": "docs/adr/0071-remote-mcp-capacity.md"
    },
    {
      "path": "packages/sairn-agent/README.md"
    },
    {
      "path": "packages/sairn-agent/src/mcp/time.ts"
    },
    {
      "path": "packages/hl-core/src/draft-check.ts"
    },
    {
      "path": "apps/remote-mcp/src/tests/official-client.test.ts"
    },
    {
      "path": "apps/terminal/src/components/trade/tradebox/order-confirmation-modal.tsx"
    },
    {
      "path": "apps/terminal/tests/agent-draft-panel-submit.test.tsx"
    },
    {
      "path": "apps/terminal/tests/browser/agent-draft-hint.pw.ts"
    },
    {
      "path": "docs/confirmation-surfaces.md"
    },
    {
      "path": "packages/sairn-agent/src/mcp/tests/draft-order.test.ts"
    },
    {
      "path": "packages/sairn-agent/src/mcp/tests/read-tools.test.ts"
    }
  ],
  "supersedes": []
}
-->
# AI 工具时间、权益口径与交易草稿修正

## 背景与范围

运营方要求修复 12 月 25 日评估中复现的问题，控制复杂度和性能代价，交给 Opus 5.6 对抗评审。同步记录，未取得可核对的任务标识。由干净的 origin/main 起点建立独立工作树 fix/agents-read-draft。在现有只读请求预算中校验日期和快照，说明计价范围、草稿金额与跨设备确认限制。

## 结论与依据

共享校验与结构化结果在工具包内完成。复用已有行情与账户快照，不为起草新增盘口请求，也不在服务端持有账户状态或签名。

- 价格分歧时保留原换算和保护规则，给出数量换算与估值两种依据。合成盘口中输入 100 USDC、标记价 130000、盘口中间价 73500 时数量为 0.00076，估值 55.86。按金额起草仍让终端重新计算，不能承诺成交。反向价差下，输入 100、标记价 30、中间价 33 时，保留两位数量得到 3.33，估值 109.89。按金额起草的市价单实际成交额可能超过输入值。工具和网页帮助提醒核对。确认弹窗提示只选一台设备，未引入跨设备锁。
- 账户工具按范围区分完整值、部分小计与不可估值。未计价的持仓不能用小计零推导为空。历史和 K 线只接受真实日历日期、显式时区和非负时间戳。账户与盘口快照容许上游时钟领先最多 5 秒，原有过期窗口保留。
- 更新了入口、部署状态与验收命令。版本依据见 ADR 0065、0068、0071。两个浏览器套件分别指定配置，防止第二个文件未被发现。

## 验证与限制

验证对象为基于 `d659579be` 的本地修复工作树。使用 Node 24.15.0、pnpm 10.21.0，本机回环 HTTP 和模拟上游。所有数字限于相应版本与用例。

### 功能与失败回归

- 最初新增工具回归有 15 项失败。首轮调整又遇到工具列表长度和警告顺序的断言；精简描述并保留价格时间的首条警告。反向价差另加的用例先得到正确估值却未提示可能超过输入金额，补足提示。最终分别以 `TZ=UTC` 和 `TZ=Asia/Shanghai` 执行 `pnpm --filter @sairn/agent test src/mcp/tests/read-tools.test.ts src/mcp/tests/draft-order.test.ts`，各通过 89 项。
- `pnpm --workspace-concurrency=1 --filter @sairn/hl-core --filter @sairn/agent --filter @sairn/remote-mcp test --maxWorkers=3` 通过 92、277、340 项。官方 SDK 在主网和测试网两条本地路由以 legacy 和 auto 模式校验账户覆盖、无效日期和四种未提交草稿，16 种组合均检查结构化字段与链接，包含不同现货资产编号。
- 首轮 `scripts/check.sh` 发现共享模块新增格式化调用超过已有契约。改由工具输出层序列化，专项检查 14 项通过。用本机已有图表库按清单导入后，`CHECK_BASE=d659579be CHECK_JOBS=2 CHECK_REQUIRE_CHART_LIBRARY=1 npm_config_ignore_scripts=true bash scripts/check.sh` 通过 16 项检查，分支没有独立的 `*.acceptance.ts*`。安装阶段不执行共享仓库钩子安装。类型、翻译、Biome、部署工具及契约照常检查，没有放宽阈值。
- `pnpm --filter @sairn/terminal test --maxWorkers=4 --testTimeout=20000 --hookTimeout=30000 --reporter=dot` 通过 14,950 项，跳过默认未启用的 WebSocket 长测 1 项。专项 12 个文件 468 项、语言相关 21 个文件 764 项通过。全量日志含 React 测试更新警告。随后只在面板测试中用 `act` 包住接收链接的状态写入，4 个相关文件 228 项重跑通过且这组没有该警告。新增现货限价和 USDC 市价用例核对真实面板、确认框和模拟 SDK 交接的数量与价格。
- 在 `apps/terminal` 分别执行 `pnpm exec playwright test -c tests/browser/mobile-trade-all-orders.playwright.config.ts agent-draft-hint` 15 项及 `pnpm exec playwright test -c tests/browser/locale-dialogs.playwright.config.ts forced-order-review` 6 项通过。新增双标签页试验第一次点击在防误触期内，两个请求均未入队。按既有一秒保护等待后，观测到两个请求同时等待真实浏览器锁，释放后仅一次模拟提交。另以 `--repeat-each=5` 连过 5 次。未做跨设备原子去重。

### 复杂度与性能

- `VITE_AGENTS_ENABLED=true VITE_AGENTS_AUTO_ENABLED=false pnpm --filter @sairn/terminal run build` 初版总包相对项目预算基准增加 11,680 字节，超过 10,000。精简重复说明后，同配置下对照干净 `d659579be`，gzip 总量从 3,840,646 降到 3,839,704 字节，桌面启动从 1,924,163 降到 1,924,099，手机从 1,833,589 降到 1,833,511。所有预算通过。构建有既有第三方注释和大块提示。关闭逐笔和自动的配置单独构建，核对两种构建的开关。
- `pnpm --filter @sairn/remote-mcp bundle` 扫描通过，部署包从 231,374 到 231,852 字节。用 `packages/sairn-agent/src/mcp/tests/harness.ts` 内存客户端依次列工具、按 100 USDC 和 BTC 极端价差起草、查询合成账户、再查行情。列表从 24,344 到 24,141 字符，草稿 4,288 字符。上游请求依次为 2、3、1 次，复用同一市场快照，没有添加轮询。首次单查账户的请求数另计。
- 直接调用 `apps/remote-mcp/src/tests/capacity-model.ts` 的 `simulate`，并发上限 100，五组模拟的链接数、限频数、并发拒绝数、峰值与上游请求数对照相同。官方单出口假设下 5 分钟 150 人全通过，1 分钟 1,000 人仅 14 人得链接。每秒 50、125 次的上游假设下，1 分钟 1,000 人分别 831 和 1,000 人得链接。后一假设下压缩为 1 秒时 128 人得链接、453 人上游限频、419 人并发被拒。这里使用虚拟时间，未做线上压测或改动配额。

### 组合验证与评审

- 本地分别用 `git merge-tree --write-tree --name-only` 比较 `d659579be` 与测试网修复 `2762983b0`、小额试用修复 `796684274`。两者均只有 `CHANGELOG.md` 与 `docs/adr/README.md` 文本冲突。只在临时副本组合测试网代码和本次逐笔确认修改，保留两份记录的新增条目。未合并分支，没有带入主网试用。测试网网络开关保持主网关闭。
- 用冻结锁文件离线安装，核对应用和包的变更文件内容。组合版五包类型检查通过。共享、工具、远程、测试网本机执行器四包 Vitest 分别通过 97、277、340、876 项，确认链路 228 项通过，远程打包扫描及 `node --test scripts/ci-workflows.test.mjs` 52 项通过。执行器使用隔离 HOME 和模拟交易所。两条执行器分支自己的任务记录另载范围。
- 本工作树的 `pnpm memory:index`、`pnpm memory:check`、`pnpm memory:test`（13 项）和 `git diff --check` 通过。已发起 Opus 5.6 对抗评审，验收结论另记。这里的 verified 只指本地检查，不能据此发布或开放自动交易。

## 后续与替代关系

本次不推送、不发布、不做真实交易，保留既有评估和实测的版本边界。未验证线上部署、真实账户、真机或三个具名客户端各四类订单，也未提交任何真实订单。
