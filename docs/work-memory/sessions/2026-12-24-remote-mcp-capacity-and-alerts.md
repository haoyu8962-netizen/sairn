<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-24-remote-mcp-capacity-and-alerts",
  "date": "2026-12-24",
  "title": "远程 MCP 地址扩容与生产报警：本地完成，没有上线",
  "kind": "task",
  "status": "recorded",
  "topics": ["hyperliquid-api", "static-hosting"],
  "summary": "运营方要求 AI 地址支持多人同时使用，并把生产报警发到 Telegram。瓶颈是 Hyperliquid 按 IP 每分钟 1,200 点的限频，不是并发。本地写完：每人用量从约 124 点降下来、主网来源可以整体换成付费接口、并发 100、防火墙分档、报警发到 Telegram 群并发邮件后备。模拟里官方接口约每分钟 25–30 人，每秒 125 次的付费来源每分钟 1,000 人全部拿到链接。没有推送、没有部署、没有碰任何线上设置。",
  "thread": null,
  "baseCommit": "9e6d7d45b",
  "commits": ["e41ff389e", "4bdd1754b", "ee6f3c826", "957f6ac2b"],
  "sources": [
    { "path": "docs/adr/0071-remote-mcp-capacity.md" },
    { "path": "docs/adr/0072-production-alerts-to-telegram.md" },
    { "path": "deploy/remote-mcp/README.md" },
    { "path": "deploy/alerts/README.md" },
    { "path": "apps/remote-mcp/src/tests/capacity.test.ts" },
    { "path": "docs/work-memory/sessions/2026-12-18-remote-mcp-first-launch.md" }
  ],
  "supersedes": []
}
-->
# 远程 MCP 地址扩容与生产报警：本地完成，没有上线

## 背景与范围

同步记录，未取得任务标识。运营方 2026-12-24 问 500、1,000、1 万、10 万人同时用 AI 下单会怎样、出错怎样第一时间通知管理员，随后批准在本地做两件事：AI 地址扩容（目标“1,000 人同一分钟内下单，99% 以上成功”），以及把生产报警发到 Telegram。推送、发布、付费接口、AWS 改动和线上压测不在范围内，逐项另批。

改动在分支 `feat/agents-capacity`：`packages/sairn-agent`（远程工具读数据的部分）、`apps/remote-mcp`、`deploy/remote-mcp`、新目录 `deploy/alerts`、一个终端契约测试。没有改网页和本机执行器。

## 结论与依据

- **瓶颈是交易所按 IP 的限频。** 用真实工具代码和假交易所模拟，只把并发从 20 提到 200，结果不变。设计与取舍见 [ADR 0071](../../adr/0071-remote-mcp-capacity.md)。
- **设计先评审再写代码。** 初稿是另建一个行情函数、用 CloudFront 给所有实例共用。评审指出目标本来就取决于账户查询的付费来源，它也提供行情，于是改为主网来源整体可换。
- **服务端不替用户重试限频。** 第一版收到 429 会等 1–2 秒再试两次。代码评审指出流量超过来源的能力时这样更糟，模拟证实（每秒 50 次、每分钟 1,000 人：530 对 831），删掉。
- **报警用 AWS 自带的部件**，转发函数发到 Telegram，邮件后备，见 [ADR 0072](../../adr/0072-production-alerts-to-telegram.md)。

代码评审分三路（工具 7.5、部署 5.5、报警 6 分，没有 P0），再逐条核对。成立的问题都已修改，对以后有用的几条：

| 问题 | 教训 |
| --- | --- |
| 把整个请求经管道交给 `--cli-input-json file:///dev/stdin`，真实的 AWS CLI 会把它读两次，第二次为空，命令全部失败；替身接受了，所以测试全绿 | 会改动线上的 CLI 命令，要用真实的 CLI 对着本机假接口跑一次。`deploy/aws-cli-harness.mjs` 就是做这个的 |
| Lambda 在两个请求之间冻结实例；前一个请求发起的共用加载，会在下一个请求进来时以“中止”失败 | 跨请求共用的加载，要认得发起它的请求已经结束 |
| 只在出错时才写的指标，设了“缺数据按正常”也可能响很久：CloudWatch 会沿用旧数据点 | 计数类告警写成 `FILL(m, 0)` |
| SNS 按属性过滤时，没有任何属性的消息连“属性不存在”也不匹配，后备邮件一封都收不到 | 按正文过滤 |
| `reopen` 在 AWS 拒绝时把正在服务的地址停掉 | 分清“AWS 明确拒绝，什么都没变”和“不知道写没写进去” |

修改后又请两位没有参与的评审复核（工具 9、部署 8 分），再逐条核对：没有 P0、P1、P2，剩下的都是 P3，也已修改。其中一条没有定论的疑问另查了官方文档：`FILL` 遇到从未写过的指标会怎样，AWS 没有写，所以给每条过滤规则设默认值 0，并让 `status` 点名没有数据的告警。复核之后的这次修改没有再请人评审。

## 验证与限制

2026-12-24，macOS，Node 24.15，AWS CLI 2.36.44，提交 `957f6ac2b`：

- `pnpm --filter @sairn/agent test` 251 项、`pnpm --filter @sairn/remote-mcp test` 336 项、`pnpm test:cloudfront` 252 项、终端 `alert-filters-contract` 8 项通过；两个包的类型检查、Biome、远程函数的打包扫描、`git diff --check` 通过。
- 两份 CloudFormation 模板通过 `cfn-lint` 1.64.0。
- 把共用加载的两处修复分别改回去，`isolation.test.ts` 对应的新用例失败，还原后通过。
- 容量数字是模拟的，延迟和用户行为是假设，见 ADR 0071 的“验证”。
- **没有做**：任何 AWS 操作；付费来源的实测与比对；真实的 Telegram 消息；从日志到手机的演练；线上压测；全套终端测试（没有改终端的产品代码）。

## 后续与替代关系

- 上线顺序：先报警，后扩容，每一步单独批准，步骤在两份 README 里。推送和合并也等运营方决定。
- 等运营方：是否买每秒 125 次的付费来源（QuickNode Accelerate，每月 249 美元）。买之前要改隐私说明，并用同一批请求比对它与官方接口的回答。
- 接续 [2026-12-18 首次上线记录](2026-12-18-remote-mcp-first-launch.md)，不替代它；那次没做的压测仍没做。
