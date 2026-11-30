# ADR 0061：终端托管迁到另一个 AWS 账号

- 状态：已实施（2026-11-30）。线上 `app.sairn.ai`、`testnet.sairn.ai` 自 2026-11-30 16:36（UTC+8）起由新账号服务，内容仍是 p42（`cloudfront-2026-11-15-p42`，`ebb8dbe9`），这次没有新发布。仓库侧的更新（本 ADR、发布手册、发布身份策略、`edge-config.json`）随本 PR 进入 `main`。
- 关联：[CloudFront 发布手册](../../deploy/cloudfront/README.md)；[Agent 工作手册](../agent-handbook.md)第 8、9 节；[ADR 0027](0027-brand-single-source-and-identifier-rename.md)（保留 `gatu-*` 资源名）；[ADR 0051](0051-release-script-rollback-and-lambda-probe.md)（发布脚本）；[迁移记录](../work-memory/sessions/2026-11-29-aws-account-migration-readiness.md)（逐步的命令、核对与结果）。

## 背景

2026-11-29 运营方要求把站点重新部署到另一个 AWS 账号。新账号开始时是空的：没有 IAM 用户，CloudFront、S3、Lambda、ACM 都没有资源。旧账号里的终端由两条分发、一个桶、两个 Lambda 与两个 CloudFront 函数组成，官网用第三条分发与另一个桶。

## 目标与约束

- 站点内容不变，迁移本身不夹带代码改动，出了问题能分清是迁移还是代码。
- 不断站；能退回旧账号。
- 发布脚本、文档与 IAM 策略和新账号一致，下一次发布直接从新账号走。
- 账号级操作（登录、IAM、账单、AWS Support、密钥）由运营方本人完成；仓库与记录里不写账号 ID 与密钥。

## 决策

1. **原样搬 p42。** Lambda 上传 p42 发布工作树里的包（`CodeSha256` 与旧账号线上逐字相同）；CloudFront 函数取旧账号的 LIVE 代码，只把响应函数的 `REPORT_URI` 换成新账号的 CSP 报告接收器；静态文件用当前的 `deploy.mjs sync` 从 p42 产物上传。
2. **资源名。** S3 桶名全局唯一，旧桶仍在旧账号，所以终端桶改名为 `sairn-terminal-2026`；其余资源（`gatu-terminal-api`、`gatu-terminal-api-csp-report`、`gatu-terminal-request` / `-response`、`gatu-terminal-*` 策略）沿用旧名，脚本与文档改动最少。新分发：主网 `ENSQPU35TE25`、测试网 `E25Q52RZGW9P4Q`。
3. **分发配置由脚本生成。** 用 `distribution-config.mjs` 与 `response-headers-policies.mjs` 生成，再与旧分发的 `get-distribution-config` 逐项对照；只差旧分发上一条已退役的 `/mobile-agent-sync-ticket*` 行为（请求函数本身对它返回 404）和注释里的品牌名。
4. **域名用 `update-domain-association` 移动。** 先把 us-east-1 证书挂到新分发（不加别名），在 Cloudflare 加 `_app` / `_testnet` TXT（值为新分发域名），再从新账号把域名移过去，先测试网后主网；确认新分发在服务后才改 CNAME。AWS 文档称标准分发在移动期间持续服务，实测没有观察到中断。
5. **发布身份。** 新账号的发布用户叫 `sairn-edge`（策略 `sairn-edge-deploy`，正文 [sairn-edge-release-policy.json](../../deploy/cloudfront/iam/sairn-edge-release-policy.json)），`deploy.mjs` 的默认 profile 改为 `sairn-edge`。策略文件里账号写成 `<ACCOUNT_ID>`，应用时替换；`deploy.test.mjs` 检查文件里没有 12 位数字。旧账号的 `gatu-edge` 与 [gatu-edge-release-policy.json](../../deploy/cloudfront/iam/gatu-edge-release-policy.json) 保留，用于官网与旧账号资源。
6. **官网不迁。** `sairn.ai`、`gatu-dist-2026`、`EP2DIBP3T7M3G` 仍在旧账号，另行决定。

## 备选方案

- **先摘旧别名再挂新别名（`associate-alias` / `aliases`）**：跨账号时要先禁用或摘除源分发的别名，会有一段域名无人服务，放弃。
- **先删旧桶以复用旧桶名**：会断站且失去回滚，放弃。
- **全部改名为 `sairn-*`**：要同步改脚本默认值、策略、测试与多份文档，收益只是名字一致，留到以后有理由时再做。
- **随迁移发布 `main`（p43）**：迁移与新代码混在一起，出问题难以判断原因；p43 在新账号单独发布。

## 后果与边界

- 线上由新账号服务；旧账号两条终端分发仍启用、没有别名、内容是 p42，作为回滚后备保留一个发布周期，停用由运营方决定。
- 回滚到旧账号：用旧账号里有 `cloudfront:UpdateDomainAssociation` 与 `UpdateDistribution` 的身份把域名移回（`gatu-edge` 没有），先把 `_app` / `_testnet` TXT 改成旧分发域名，再改回 CNAME。没有演练。
- 新账号还没有 Lambda 保温（Scheduler 与其角色），在建好之前有冷启动。
- `sairn-edge` 由运营方创建；在此之前发布要显式 `--profile sairn-bootstrap`（运营方建的临时管理身份，收尾后删除）。
- 新账号建分发前需要通过 AWS Support 的账号验证（案例 `179596130100926`，2026-11-30 通过）。

## 证据

- 用默认域名与正式域名各跑一次 `deploy.mjs verify`：主网 17/17，测试网 18/18（迁移记录第 10、14、15 步）。
- `csp-coverage.mjs` 在本机对新旧两套分发都卡在第一步 `load` 超时，没有完成；在运营方 Chrome 里打开 `/trade/BTC`，没有控制台错误与 CSP 违规。需在正常网络下补跑。
- 本 PR：`pnpm test:cloudfront`（含新增的策略文件检查与默认 profile 断言）。
