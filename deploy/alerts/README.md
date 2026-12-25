# 生产报警

出故障时把消息发到 Telegram 群，并发一份邮件作后备。设计见 [ADR 0072](../../docs/adr/0072-production-alerts-to-telegram.md)。截至 2026-12-24 没有部署过；命令对着替身测试过，其中部署主区域、存密钥、核对过滤规则和演练另用本机的 AWS CLI 对着本机假接口跑过。

| 文件 | 作用 |
| --- | --- |
| `config.mjs` | 盯什么、到什么程度算出事、消息怎么写；由它生成两份 CloudFormation 模板 |
| `relay.cjs` | 转发函数 `sairn-alert-relay`：把告警发到 Telegram、每天早上 9 点发汇总、每 5 分钟问一次地区检查。原样写进模板 |
| `samples.mjs`、`pattern.mjs` | 日志样例，以及测试用的过滤规则解释器 |
| `operate.mjs` | 运营方用的命令 |
| `../aws-cli-harness.mjs` | 测试用：让本机的 AWS CLI 对着本机假接口跑真实命令 |

不带 `--execute` 时，会改动线上的命令只说明要做什么，不访问任何服务。**每条命令单独批准，由运营方执行。** 两份模板都含告警权限，主区域那份会建两个 IAM 角色，按 [Agent 手册](../../docs/agent-handbook.md) 归运营方本人。

## 第一次部署

| # | 命令 | 做完核对 |
| --- | --- | --- |
| 1 | `node deploy/alerts/operate.mjs check-filters` | `All 26 patterns match what they should.` 只读，由 AWS 自己核对每条过滤规则 |
| 2 | `… deploy-main --execute` | 先列出全部改动再执行；输入后备邮箱（不回显）；结尾 `done`。“用到一半容量”按线上现在的并发上限算 |
| 3 | 打开邮箱，点两封 AWS 订阅确认信里的链接。**48 小时内**，过期 AWS 会删掉这条订阅 | — |
| 4 | 在 Telegram 里建机器人和群：找 `@BotFather` 发 `/newbot`，记下密钥；建群，把机器人拉进去，在群里发一句 `/start` | — |
| 5 | `… set-telegram --execute` | 粘贴密钥（不回显），选群；群里收到一条“⚪ 测试”，命令最后写 `Stored`。发不出测试消息就什么都不改，原来的群照旧 |
| 6 | `… deploy-edge --distribution-id <AI 地址的分发编号> --execute` | 同第 2 步；再确认一封邮件 |
| 7 | `… test --execute` | Telegram 收到两条，邮箱收到两封 |
| 8 | `… status` | 两个模板完成、邮箱都已确认、没有告警在响。部署满一小时后再看一次，不应再有 `no data in the last three hours` 这一行 |
| 9 | 真实演练，在维护窗口做：`node deploy/remote-mcp/operate.mjs stop --region ap-northeast-1 --execute`，等告警，再 `node deploy/remote-mcp/operate.mjs reopen --region ap-northeast-1 --distribution-id <AI 地址的分发编号> --execute` | 约 2–5 分钟内收到“AI 地址连不上”；`reopen` 最后写 `The address is open.`，再收到“已恢复” |

第 7 步只证明从主题到手机这一段是通的，第 1 步证明过滤规则写对了，第 9 步证明整条链路。

第 5 步以前报警只到邮箱，每条还会引出一封“有报警没能发到 Telegram”；第 6 步以前每日汇总会写“网站探测这一路发不出消息”。第 6 步之后会先收到三条“⚪ 还没有数据”，几分钟内各跟一条“已恢复”；没有跟上的那一条是真的连不上。都是正常的。

## 平时

- **每天早上 9 点收到两条**：一条汇总，一条“网站探测这一路也通”。哪条没来，就运行 `status`。汇总写出用量、还没恢复的告警和证书剩余天数；结尾是“自检：正常”，或“要看一下”和要看的事。
- **有意停用远程地址**之前先静默，到期自动恢复。静默结束时如果还没好，CloudWatch 会补发：

  ```bash
  aws cloudwatch put-alarm-mute-rule --region us-east-1 --name sairn-maintenance --rule 'Schedule={Expression=at(2026-12-31T22:00),Duration=PT2H,Timezone=Asia/Shanghai}' --mute-targets AlarmNames=sairn-alert-probe-mcp-health
  aws cloudwatch put-alarm-mute-rule --region ap-northeast-1 --name sairn-maintenance --rule 'Schedule={Expression=at(2026-12-31T22:00),Duration=PT2H,Timezone=Asia/Shanghai}' --mute-targets AlarmNames=sairn-alert-mcp-throttled
  ```

  第二条管停用期间被拒绝的请求。第 9 步演练时两条都不要设。

- **换机器人或换群**：再运行一次 `set-telegram`，5 分钟内生效。
- **改阈值或文字**：改 `config.mjs`，跑测试，再运行 `deploy-main` 或 `deploy-edge`。会替换或删除东西时命令先停下，看过清单再加 `--allow-replacement`。
- 远程地址的并发上限在线上改了（`remote-mcp/operate.mjs reopen`），要重新运行 `deploy-main`，否则“用到一半容量”仍按旧数字算。

## 出问题时

| 现象 | 怎么办 |
| --- | --- |
| 命令说模板卡住了 | 按它给出的那一步做；第一次创建失败的模板里什么都没有，删掉重来 |
| 更新失败 | CloudFormation 自动退回原来的样子，命令会说明 |
| `status` 说某些告警 `no data in the last three hours` | 部署一小时以后还这样，就是括号里那几个指标的日志没有进来或过滤规则不匹配，它们数的那类故障不会响：先看日志组有没有新日志，再运行 `check-filters` |
| 命令说日志组 `/aws/lambda/sairn-alert-relay` 是以前留下的 | 在控制台删掉它再运行；里面只有探测结果 |
| `status` 说某个主题 `NO e-mail` | 确认信过期了。模板里的邮箱没变时 AWS 不会重发：先用另一个邮箱运行一次部署，再用原来的运行一次 |
| 收到“有报警没能发到 Telegram”的邮件 | 机器人被移出群、密钥被撤销或 Telegram 故障；恢复之前报警只到邮箱 |
| 不想要了 | 先删 `us-east-1` 的 `sairn-alerts-edge`，再删 `ap-northeast-1` 的 `sairn-alerts-main`。会留下转发函数的日志组和 SSM 参数 `/sairn/alerts/telegram`，要手工删；不删日志组就不能再次部署 |

执行身份需要：两个区域的 `cloudformation:*ChangeSet*`、`DescribeStacks`，以及模板里各类资源的建改删权限（SNS、CloudWatch、Logs 指标过滤器、Lambda、Scheduler、Route 53 探测、IAM 角色，以及把角色交给函数和定时任务的 `iam:PassRole`）；`lambda:GetFunctionConcurrency`；`logs:DescribeLogGroups`、`TestMetricFilter`；`cloudwatch:DescribeAlarms`、`GetMetricData`、`PutAlarmMuteRule`；`sns:ListSubscriptionsByTopic`、`Publish`（两个区域的 `sairn-alerts` 与 `sairn-alert-relay-failures`）；`ssm:PutParameter`、`DescribeParameters`；`cloudfront:GetDistribution`；`wafv2:GetWebACL`。`sairn-edge` 没有这些。

## 看不到的

- 本机执行器不向我们发送任何数据，它出错这里看不到。
- 官网 `sairn.ai` 与测试网站点没有探测；要加就在 `createProbes` 里加一行。
- 网站和接口能打开但内容是错的。

## 本地检查

```bash
node --experimental-strip-types --test deploy/alerts/*.test.mjs    # 也包含在 pnpm test:cloudfront 里
pnpm --dir apps/terminal exec vitest run src/lib/tests/alert-filters-contract.test.ts
```
