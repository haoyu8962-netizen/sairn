# 远程 MCP 地址的部署步骤

远程地址 `https://mcp.<主域名>/v1/<网络>` 是一个独立的 Lambda 函数，用自己的函数网址放在一条独立的 CloudFront 分发后面（[ADR 0068](../../docs/adr/0068-stateless-remote-mcp.md)，计划 §21.5）。代码在 [`apps/remote-mcp`](../../apps/remote-mcp/README.md)。

| 文件 | 作用 |
| --- | --- |
| `plan.mjs` | 只打印第一次上线的步骤和几份配置 JSON，不访问任何服务 |
| `operate.mjs` | 运营方用的工具：所有会碰到共享请求头的值的操作，以及上线以后的更新、回滚、轮换、停止、恢复、下线 |
| `rate-limit.mjs` | 防火墙的两档限速：读取 AI 厂商公布的出口地址（`ai-egress.json`）、查看、写入、退回 |
| `config.mjs` | 共用的名字、设置与配置 JSON |

`operate.mjs` 默认只说明它会做什么，不访问任何服务；加 `--execute` 才执行。`status` 只读，直接运行。**所有改动云端的命令都由运营方在批准后亲自执行，一次批准对应一条命令。** 文档、脚本与输出里不出现账户编号与密钥，用 `<ACCOUNT_ID>`、`<REGION>` 等占位符，在运营方本机替换。

## 共享请求头的值怎样经手

没有人需要看到、保存或粘贴它。`operate.mjs` 在自己的进程里随机生成 64 个十六进制字符，交给函数（环境变量）和分发（源自定义请求头），以后要用时从 AWS 读回内存。

- 它经管道交给 AWS CLI，不出现在命令行参数、文件、环境变量和剪贴板里；工具打印的每一行都先把它替换掉，ARN 与账户编号也一样。
- AWS CLI 失败时，工具不转述它的原文，只说哪个命令失败，加上已知清单里的错误码或退出码的含义。原因：CLI 会把读不懂的响应整段写进报错，里面可能有工具还没读到、因此认不出来的值。需要细节时，由运营方在 CloudTrail 里看那次调用；CloudTrail 是否隐藏分发配置里的请求头值没有核实，按看得到处理，不要转发或截图。
- AWS CLI 若开着请求历史（`cli_history = enabled`），会把请求内容存到本机，工具发现后拒绝运行。
- 不要自己对这个函数或分发运行不带 `--query` 的 `get-function-configuration`、`get-distribution` 一类命令，它们的回答里有这个值。能读这两项配置的 AWS 身份都能读到它，这是既定边界。

## 为什么不放在现有 `/api/*` 后面

终端的 `/api/*` 用 Lambda 源访问控制（OAC），CloudFront 对 POST 请求签名时不带请求体，调用方必须自己算请求体哈希（`x-amz-content-sha256`，见 [CloudFront 发布](../cloudfront/README.md)）。外部 MCP 客户端做不到，所以远程地址用独立子域名、独立分发和独立函数：函数网址 `AuthType=NONE`，由 CloudFront 附加的共享请求头 `X-Sairn-Edge-Secret` 把关，没有它或不符的请求一律 403（常量时间比较）。直接访问函数网址的人拿不到任何数据，也看不出路径是否存在。

## 第一次上线

`node deploy/remote-mcp/plan.mjs` 打印每一步的命令、由谁做、要不要单独批准和做完核对什么。开放流量放在最后：先有预算告警，函数建好就是停止状态（预留并发 0），分发先以停用、未绑定正式域名的状态创建，接上限速并核对后，由负责人批准才启用并绑定域名，最后用 `reopen` 打开。

| # | 步骤 | 谁做 | 单独批准 |
| --- | --- | --- | --- |
| 1 | 核对并发额度：`UnreservedConcurrentExecutions` 至少 900（预留 100 + 留给网站和其他函数的 800）。不够就先申请提额，暂停后续步骤。只读 | 运营方 | 否 |
| 2 | 本机打包与扫描：`pnpm --filter @sairn/remote-mcp bundle` | Agent 或运营方 | 否 |
| 3 | 建 AWS 预算告警（月度费用，实际 80%、预测 100% 发邮件；金额与邮箱由运营方定），在建任何资源之前 | 运营方 | 是 |
| 4 | 建日志组并设保留期 30 天，再建函数 | 运营方 | 是 |
| 5 | 建执行角色，只允许写这个日志组 | 运营方 | 是 |
| 6 | 建函数（`operate.mjs create-function`）：`nodejs22.x`、arm64、512 MB、超时 25 秒；生成共享请求头的值，发布版本，读回核对代码与环境，把预留并发设为 0（停止），再建别名 `live`。只有第 14 步能打开它 | 运营方 | 是 |
| 7 | 在别名 `live` 上建函数网址（`AuthType=NONE`、`BUFFERED`），加两条权限语句（只加第一条时函数网址对任何请求都回 403，见 CloudFront 发布手册第 4b 步） | 运营方 | 是 |
| 8 | 在 us-east-1 申请 `mcp.<主域名>` 证书，在 Cloudflare 加验证记录 | 运营方 | 是 |
| 9 | 建源请求策略：只转发 `Accept`、`Content-Type`、`MCP-Protocol-Version`、`Mcp-Method`、`Mcp-Name`、`Origin`；不转发 Cookie、查询字符串和 `Host` | 运营方 | 是 |
| 10 | 建分发（`create-distribution`）：停用、没有备用域名、默认证书、不缓存，源读取超时 30 秒 | 运营方 | 是 |
| 11 | 给停用的分发接上限速：固定价套餐（或同样规则的 web ACL），按来源 IP 每 5 分钟 2,000 次（免费档不能自定义返回码）；用 `status` 核对仍停用、已挂 web ACL。工具只看得到挂了 ACL，看不到里面的规则：阈值、5 分钟窗口、按来源 IP 计数和阻止动作要在控制台里人工核对 | 运营方 | 是 |
| 12 | 负责人批准上线后启用（`enable`）：加上 `mcp.<主域名>` 与证书，其余配置原样保留；没有 web ACL 就拒绝 | 运营方 | 是（负责人） |
| 13 | Cloudflare 加 `mcp` 的 CNAME 指向分发域名（仅 DNS） | 运营方 | 是 |
| 14 | 打开地址（`reopen`）：预留并发 100（既是保底也是上限），`/healthz` 不是 200 就重新停止。DNS 还没传开时会这样，过一会儿再运行。没看到结果就中断了，先 `stop` 再 `reopen` | 运营方 | 是 |
| 15 | 上线核对（计划 §25.1 第 5、7 条）：`/healthz` 200；带不在名单内的 `Origin` 403；`GET /v1/mainnet` 405；70 KB 请求体 413；直接访问函数网址、不带共享请求头 403；用测试账户地址调用一次 `get_account`；压测远程地址时 `/api/geo` 照常响应。日志核对见下 | 运营方 | 是 |

日志核对：先在函数日志组里按 `"get_account"` 计数，至少 1 条才说明测试调用被记下了；再按测试地址计数，应为 0。前一步没有记录时，后一步的 0 不能当证据。CloudFront 标准日志和防火墙日志都没有开启，防火墙的请求采样也关着：它们**未采集，不能作为“日志里没有地址”的证据**。以后开启其中任何一种，也要先证明它采集到了测试请求，再搜敏感字段。

函数环境变量（由 `operate.mjs` 写入，不手工设置）：

| 变量 | 必填 | 含义 |
| --- | --- | --- |
| `SAIRN_MCP_EDGE_SECRET` | 是 | 共享请求头的值，至少 32 个可见 ASCII 字符。缺失或不合格时函数对所有请求（含 `/healthz`）回 503，日志只写 `config-invalid`，不写值 |
| `SAIRN_MCP_INFO_URL`、`SAIRN_MCP_INFO_TOKEN` | 否 | 主网改从哪里读，见“扩容”。两个都算密钥。用 `configure` 设置和清除 |
| `SAIRN_MCP_ALLOWED_ORIGINS` | 否 | 允许的浏览器来源，逗号分隔，每项必须是 `https://` 的完整来源。默认空：带 `Origin` 的请求全部 403，不带的照常处理。用 `--allowed-origins` 改 |

## 上线以后

每条命令都带 `--region <REGION>`，除 `stop` 外还要带 `--distribution-id <DISTRIBUTION_ID>`（`status` 可以不带）；AWS 身份用 `--profile`，默认与终端发布相同。每一条都是运营方执行、单独批准。

| 命令 | 做什么 |
| --- | --- |
| `status` | 只读：正在运行的版本与提交、最近的几个版本（回滚时选用）、允许来源、是否停止、分发是否启用和部署完、限速是否挂着、两边的值是否一致。不带分发编号时只看函数 |
| `update` | 打包当前提交（工作树必须干净）→ 用现在的值和允许来源发布新版本 → 读回核对 → 切别名 → `/healthz` 不是 200 就把别名指回原来的版本 |
| `roll-back --to <版本号>` | 取出那个版本的**代码**，配上**现在**的值和允许来源重新发布，其余同上。接上自己的来源以后，不认识来源的旧版本（“扩容”第 2 步以前的）会被拒绝：先 `configure --info-source official`，再回滚。旧版本自己的环境从不再用，所以轮换以前的版本也能这样回滚 |
| `configure --info-source own\|official` | `own`：在终端里问来源的网址和口令（不回显），来源不回答或时间差超过 60 秒就拒绝 → 用**正在运行的代码**发布新版本，只换这项设置 → 其余同 `update`。`official`：清掉来源，改回官方接口。来源出故障时用它退回 |
| `rotate` | 生成新值 → 用正在运行的代码发布新版本并切别名，新版本只接受新值 → 分发改发新值，等到部署完成 → 重新读两边，核对一致 |
| `stop` | 预留并发设 0，Lambda 用 429 拒绝新的调用；已经在运行的调用自己结束（最长 25 秒）。其他命令在停止状态下照常能用，做完仍是停止。有别人的 `reopen` 可能正在运行时，见下 |
| `reopen` | 唯一会打开地址的命令，第一次上线也用它：预留并发 100。地址本来开着、预留数不同时改成 100；AWS 拒绝时这条命令什么都没改，消息写出地址现在的状态。不能确定 AWS 写没写、或没能核对完，就恢复原来的数字；连这个也不能确认才停止，消息里写明 `STOPPED`；停不下来时写明 `it may be open: run stop`。分发没有启用在正式域名上、没部署完、没挂限速（web ACL）或两边的值不一致时拒绝；写入前后各核对一次别名与分发，期间有人停止或改动过、核对失败，或原来是停止状态而 `/healthz` 不是 200 时，重新停止。`/healthz` 答了 200 之后再读一次并发，这时已经被别人停掉就写 `the address is stopped`，不说已经打开 |
| `withdraw` | 先停止，停用分发并去掉域名，等部署完再停止一次（期间可能有人运行过 `reopen`）；限速保留。运行之前先删 Cloudflare 的 `mcp` 记录 |
| `enable` | 同上线第 12 步；下线以后恢复：`enable` → 加回 DNS 记录 → `reopen` |

- **轮换期间地址不可用。** 从切别名到分发部署完成（通常几分钟），所有请求得到 403。换来的是函数的每个版本只接受一个值，没有“新旧都有效”的中间状态。客户端重试即可，没有会话会丢。
- **函数的每项设置都原样带到下一个版本**（密钥、允许来源、主网来源）。线上版本里有工具不认识的设置时，所有发布命令在改动之前拒绝；接上来源以后，不要再用旧检出里的 `operate.mjs`，旧工具会抹掉它。
- **命令中断了就再运行一次同一条命令**（`reopen` 除外，见本条后面），不需要判断停在哪一步。轮换中断时 `status` 会说两边的值不一致，`update`、`roll-back`、`reopen`、`enable` 都会拒绝并要求先 `rotate`；重跑会换成另一个新值。`update`、`roll-back` 切别名之前中断不影响线上；切了别名、还没核对完 `/healthz` 就中断时，新版本已经上线，重跑会再核对一次，答不上来就提示改用 `roll-back --to`（版本号看 `status`）。`reopen` 中断后要先 `stop` 再 `reopen`：写入并发之后才中断的话，地址已经开着而没有核对过，直接重跑只会检查一遍，答不上来也不会关上（它分不清这是中断留下的，还是一直在服务的地址）。例外是 `create-function` 与 `create-distribution`：别名或分发已经建好时再运行会拒绝，说明那一步已经完成，分发编号在控制台里看。`create-function` 接着做一个没建完的函数之前，先核对它的执行角色与 `--role-arn` 相同、没有手工加的设置，不符就在任何改动之前拒绝。
- **值泄露时**：可以先 `stop`，再 `rotate`，最后 `reopen`。不先停也行，旧值在 `rotate` 切别名生效后失效。没有轮换就 `reopen`，泄露的值仍然有效，工具无法知道它泄露过。
- **工具说“完成”是什么意思**：AWS 接受了改动，分发报告部署完成，`/healthz` 从运行工具的这台机器答了 200。别名切换和并发设 0 传到所有 Lambda 主机要多久，AWS 没有给出上限，我们也没有量过；紧急停止或值泄露后的轮换，要再从外面核对实际流量：`stop` 之后 `/healthz` 应答 429，函数日志里不再出现新的请求。
- **正在运行的代码有害时**：`stop` → `roll-back` 或 `update` → `reopen`。
- `$LATEST` 是上一次留下的内容，没有命令依赖它：每次发布都重写代码、运行设置和整个环境；工具不写的设置（层、网络、文件系统、死信队列、角色）只要被人手工改过，就拒绝切别名并说明是哪一项，要先手工改回去。
- **两个人同时操作时**：切别名以命令开始时读到的修订号为条件，改分发以开始时读到的 ETag 为条件，所以后写的一方失败并说明原因，不覆盖前一方；两次轮换交错时，两边的值不一致一定有一方报错，再运行一次 `rotate` 就恢复。`stop` 先改一次别名的说明（修订号随之改变）再把并发设 0，整个做两遍，所以正在进行的更新、回滚和它们失败后的自动退回都切不动别名。
- **`stop` 遇上正在运行的 `reopen`**：`reopen` 在写入并发前后各核对一次修订号，发现变了就重新停止，所以两条命令都正常结束后地址是停止的；例外是在 `stop` 第二次改别名说明之后才开始的 `reopen`，它算更晚的决定，可以打开地址（`stop` 最后一次清零若晚于它的写入，结果仍是停止）。另外， Lambda 的并发设置不支持带条件写入，`reopen` 在写入与第二次核对之间可能把刚停止的地址短暂打开：通常六次 AWS 调用左右，读取失败时会重试，最多约三十次，可能超过一分钟；它恰好在这中间被强制结束，或连重新停止的那次写入也失败，地址就一直开着。所以紧急停止时先确认没有别人在运行 `reopen`；不能确认就等它结束，再运行一次 `stop`，并用 `status` 核对。
- 分发编号不是这个地址的分发时，所有命令都在改动之前拒绝，防止误改终端的分发：源站必须是本函数的网址，`CallerReference` 必须是创建时固定的那个（控制台里复制出来的分发不是），启用时域名必须只有 `mcp.<主域名>`。
- 运行时、内存、超时以 `config.mjs` 为准，所以用最新提交里的工具。
- 删除分发、函数、角色、日志组、预算是另外的决定，各自单独批准，工具不做。

执行身份需要的权限：对函数 `sairn-remote-mcp` 的 `lambda:GetFunction`、`GetFunctionConfiguration`、`GetFunctionConcurrency`、`GetFunctionUrlConfig`、`GetAlias`、`ListVersionsByFunction`、`CreateFunction`、`UpdateFunctionCode`、`UpdateFunctionConfiguration`、`PublishVersion`、`CreateAlias`、`UpdateAlias`、`PutFunctionConcurrency`，对执行角色的 `iam:PassRole`，以及这条分发的 `cloudfront:GetDistribution`、`CreateDistribution`、`UpdateDistribution`；挂证书和 web ACL 时 AWS 可能另外要求 `acm`、`wafv2` 的读取或关联权限。现有的终端发布身份（`deploy/cloudfront/iam/`）没有这些权限，由运营方决定用哪个身份；账户根身份会被拒绝。

截至 2026-12-17，没有对真实账号执行过任何一条命令。2026-12-18 第一次上线在真实账号上做到第 15 步：按上表建好各项资源，`create-function`、`create-distribution`、`enable`、`reopen` 和只读的 `status` 由本工具执行，地址已打开（预留并发 20），第 15 步做了 HTTP、手工 MCP 调用和函数日志的核对，结果记在 [ADR 0068](../../docs/adr/0068-stateless-remote-mcp.md) 的“首次上线记录”里，其中“压测远程地址时 `/api/geo` 照常响应”一项没有做；限速用的是按用量计费的 web ACL，不是固定价套餐。那天量到的一件事：账户的 Lambda 并发额度一共只有 10 时，预留 20 被 AWS 拒绝（`InvalidParameterValueException`），提额获批后才打开。更新、回滚、轮换、下线和单独的停止没有在真实账号上演练过。对这些命令的验证只到：对着按 Lambda 与 CloudFront 行为写的替身，除只读的 `status` 以外每条命令都在每个中断点断开并重跑过（建函数与建分发已经完成时，重跑被拒绝）；轮换与轮换、更新、回滚、启用，以及停止与更新、回滚、轮换、启用、下线，都在任意两步之间交错运行过（先 A 到第 a 步，再 B 到第 b 步，A 做完，B 做完），停止与恢复试过所有先后次序，下线与恢复也交错过；命令名和参数用本机 AWS CLI 对着本机的假接口核对过。替身里每次改动立刻生效，所以它不能说明真实服务的传播时间，也不包括已经在运行的请求。固定价套餐对 `update-distribution` 有没有额外限制，要在真实账号上确认。

### 工具结构变化后的客户端复验

升级或回滚涉及 `tools/list` 的输出结构时，分别验旧会话与新会话。客户端可能一直按旧的严格结构检查新结果。即使只是新增字段，`get_account` 和 `draft_order` 也可能被客户端判为格式错误。

本地运行 `pnpm --filter @sairn/remote-mcp test src/tests/official-client.test.ts -t 'refreshes cached'` 可用官方 SDK 和模拟上游复验这两项工具在旧会话中拒绝新字段、更新工具列表后恢复的过程。真实客户端仍需按下列步骤分别核对。

1. 在隔离环境让客户端先读取旧列表，保持会话，切到新版本。用合成数据核对查询和草稿响应，记下工具刷新前是否有校验错误，不能把错误解释成零余额或下单失败。
2. 重新加载 MCP 工具列表（`tools/list`）。客户端不支持刷新时新建会话。再查一次账户并起草一份市价单，核对服务版本对应的计价字段、`not_submitted` 和确认链接。不要签名或发单。若仍失败，保留脱敏版本及错误，按上面的回退步骤处理。
3. 每次都单独记录客户端版本、工具版本、刷新方式和结果。真实客户端状态记在[逐笔确认的验收表](../../docs/confirmation-surfaces.md#逐笔确认的客户端验收表)。不能用 SDK 演练代替具名客户端验收。

## 扩容

设计与数字见 [ADR 0071](../../docs/adr/0071-remote-mcp-capacity.md)。每一步单独批准，按这个次序：

| # | 步骤 | 做完核对 | 怎样退回 |
| --- | --- | --- | --- |
| 1 | 先部署报警（[`deploy/alerts`](../alerts/README.md)） | 演练消息收到 | 删除报警模板 |
| 2 | `operate.mjs update`：上线减量后的工具代码，来源仍是官方接口 | `/healthz` 200；用测试账户调用 `get_account` 与 `draft_order` | `roll-back` |
| 3 | `rate-limit.mjs refresh`，提交清单，再 `apply --backup <文件>` | `show` 列出两条规则，“They are the same.” | `restore --backup <文件>`，规则和地址一起恢复 |
| 4 | `operate.mjs reopen`：并发改为 100 | `status` 显示 100；`/api/geo` 照常；再运行一次 `deploy/alerts/operate.mjs deploy-main`，让“用到一半容量”按新数字算 | 把 `config.mjs` 的数字改回去再运行一次 |
| 5 | 选定供应商，用同一批请求比对它与官方接口的回答；在供应商后台关掉超额计费 | 逐字段一致，时间差不到几秒 | — |
| 6 | `operate.mjs configure --info-source own` | 主网调用 `get_markets`、`get_account` 正常；供应商后台看到请求 | `configure --info-source official` |
| 7 | 压测远程地址，同时量 `/api/geo` | 成功率达标，`/api/geo` 全程 200 | 停止压测；必要时 `stop` |

- 第 5 步之前要改隐私说明：用户告诉 AI 的账户地址会发给这家供应商。
- 厂商清单会变。`rate-limit.mjs show` 只比较线上与已提交的清单；每月运行一次 `refresh`，有变化就提交并 `apply`。过期的后果是新出口落回每 5 分钟 2,000 次那一档。
- `rate-limit.mjs` 只动远程地址那条分发的 web ACL；分发编号不对、里面有别人加的规则或它不认识的设置时，在改动之前拒绝。备份文件不能覆盖，每次换一个名字。新建的地址清单传开要几分钟，`apply` 最多等五分钟；仍不行时规则没有变，换个备份名再运行一次。AWS 的回答丢失时，它会重新读一次规则再下结论。
- 执行身份另外需要 `wafv2:GetWebACL`、`UpdateWebACL`、`ListIPSets`、`GetIPSet`、`CreateIPSet`、`UpdateIPSet`。

## 本地检查

```bash
pnpm --filter @sairn/remote-mcp test
pnpm --filter @sairn/remote-mcp typecheck
node --test deploy/remote-mcp/*.test.mjs        # 也包含在 pnpm test:cloudfront 里
```
