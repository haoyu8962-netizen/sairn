<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-aws-account-migration-readiness",
  "date": "2026-11-29",
  "title": "迁到另一个 AWS 账号：部署前就绪核对",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方要求把站点重新部署到另一个 AWS 账号。在 Chrome 里只读核对新账号：已登录（根用户会话，根用户有 MFA、无访问密钥），CloudFront 分发与函数、S3 桶、ap-northeast-1 的 Lambda、us-east-1 的 ACM 证书、IAM 用户全部为空。本机 gatu-edge profile 仍指向旧账号；DNS 在 Cloudflare，app/testnet 仍 CNAME 到旧账号的两条分发，线上是 p42。结论：新账号还没有任何发布所需资源，需要先按发布手册「执行步骤」从零搭建，并解决桶名全局唯一和别名跨账号迁移两个阻断点。未做任何写操作。",
  "thread": null,
  "baseCommit": "9710733e",
  "commits": [],
  "sources": [
    { "path": "deploy/cloudfront/README.md" },
    { "path": "deploy/cloudfront/iam/gatu-edge-release-policy.json" },
    { "path": "docs/agent-handbook.md" },
    { "path": "docs/work-memory/sessions/2026-11-15-cloudfront-release-p42.md" },
    { "url": "https://app.sairn.ai/build-meta.json" }
  ],
  "supersedes": []
}
-->
# 迁到另一个 AWS 账号：部署前就绪核对

## 背景与范围

同步记录，未取得任务标识。2026-11-29（UTC+8）。运营方要求把 Sairn 站点重新部署到另一个 AWS 账号，并先在 Chrome 里查看新账号是否准备好。本记录只覆盖只读核对；没有创建或修改任何 AWS、Cloudflare、GitHub 资源，没有读取密钥或 `.env*`。账号 ID 不写入记录。

基线：`origin/main` = `9710733e`（含 PR #46、#47 的视觉改动，未发布）；线上 `build-meta.json` 为 `ebb8dbe9 / cloudfront-2026-11-15-p42`。

## 结论与依据

**Chrome 里的新账号（AWS 控制台，只读浏览）。**

| 项目 | 结果 |
| --- | --- |
| 登录 | 已登录。账号与 `deploy/cloudfront/iam/gatu-edge-release-policy.json` 里的旧账号不同。账号内 IAM 用户为 0，会话是根用户。根用户已开 MFA、没有活动访问密钥；IAM 角色 2 个（未逐个查看，推测是服务关联角色），策略 0 |
| CloudFront 分发 | 0 |
| CloudFront 函数 | 0 |
| S3 通用桶（全部区域） | 0 |
| Lambda（ap-northeast-1） | 0（控制台直接跳到入门页） |
| ACM 证书（us-east-1） | 0 |
| IAM 用户 / 发布身份 | 无 `gatu-edge` 或其它发布用户 |
| 响应头策略、源请求策略、缓存策略、OAC、EventBridge Scheduler | 未逐项查看；分发与函数都为空，按发布手册这些也需要新建 |
| 账单 / 账号验证状态 | 未查看（属运营方）。新账号首次建 CloudFront 资源时可能要求账号验证 |

**本机与 DNS。**

- 本机 AWS profile 有 `default` 与 `gatu-edge`；`aws sts get-caller-identity --profile gatu-edge` 的账号与策略文件里的旧账号一致（只比较、未打印）。新账号还没有本机发布凭据。
- `sairn.ai` 的 NS 在 Cloudflare，Cloudflare 控制台在 Chrome 里已登录、能看到 `sairn.ai` 区域。DoH 查询：`app.sairn.ai`、`testnet.sairn.ai` 仍 CNAME 到旧账号的两条 `*.cloudfront.net` 分发；`sairn.ai` 顶点解析到 CloudFront 地址（官网分发，同在旧账号）。

### 迁移需要准备的东西

按 [发布手册「执行步骤」](../../../deploy/cloudfront/README.md#执行步骤) 从零搭建，全部是新账号里的写操作，需运营方逐项批准；IAM 与账单只能由运营方在控制台完成。

1. **发布身份**：新账号里的 IAM 用户与策略。仓库的策略文件写死了旧账号 ID、三条分发 ID 与两个函数 ARN，要按新资源改一版；新凭据在本机用新的 profile 名（`deploy.mjs` 接受 `--profile`），不能覆盖仍指向旧账号的 `gatu-edge`，否则失去回滚能力。`gatu-edge-deploy` 只够日常发布，建资源需要另一个有创建权限的身份（运营方决定用什么）。
2. **S3 桶名（阻断点）**：桶名全局唯一，`gatu-terminal-2026`、`gatu-dist-2026` 仍在旧账号，新账号必须换名（`deploy.mjs sync --bucket` 可传），或先删旧桶（会断站，也失去回滚）。
3. **ACM 证书**（us-east-1）：`app.sairn.ai` + `testnet.sairn.ai`（官网另需 `sairn.ai` 等），DNS 验证 CNAME 加到 Cloudflare。
4. **Lambda**：`gatu-terminal-api`（Node 22、arm64、512 MB、30 s、函数 URL `AWS_IAM` + Lambda OAC，环境变量 `IPDATA_API_KEY` 由运营方填写）、CSP 报告接收器 `gatu-terminal-api-csp-report`（函数 URL 变了，`edge-config.json` 的 `cspReportUri` 要更新并重新渲染函数）、保温角色与 EventBridge Scheduler、两条分发各两条资源策略。
5. **CloudFront**：两个函数、四个响应头策略 × 两网、API 源请求策略与缓存策略、S3 OAC 与桶策略、主网与测试网两条分发。
6. **别名切换（阻断点）**：同一个备用域名不能同时挂在两条分发上，旧账号的分发仍持有 `app.sairn.ai`、`testnet.sairn.ai`。要按 AWS 关于跨账号移动备用域名的流程操作，或接受一段摘除旧别名再挂新别名的空窗；具体做法动手前对照 AWS 当时的文档确认。切换前按手册第 9 步用 `curl --resolve` 对新分发跑 `verify`。
7. **Cloudflare DNS**：证书验证记录、（若用 TXT 方式迁别名）验证记录，最后把两个 CNAME 改到新分发。
8. **仓库文档**：手册与第 8 节里的资源名、分发 ID、profile、IAM 策略文件随迁移更新（进 `main` 的 PR）。
9. **旧账号**：切换并验证后保留一个发布周期作为回滚，之后由运营方决定停用。

GitHub 设置不受影响（CI 不部署，不读 AWS 凭据）；域名不变，Privy 允许的来源不用改。

## 进展（同日）

运营方选择自建临时管理身份。之后的每一步写操作都先得到运营方的单独批准。

1. 运营方在新账号建 IAM 用户 `sairn-bootstrap`（`AdministratorAccess`，只在迁移期使用），本机 profile 同名。核对：`sts get-caller-identity` 显示 `user/sairn-bootstrap`，账号与旧账号不同；profile 的默认区域起初被填成了 profile 名，由运营方改为 `ap-northeast-1`（发布脚本不传 `--region`，依赖它）。`sairn-terminal-2026`、`sairn-website-2026` 两个桶名 `head-bucket` 返回 404，尚未被占用。
2. 批准后申请 ACM 证书（us-east-1，`app.sairn.ai` + `testnet.sairn.ai`，DNS 验证），证书 ID `e4af8a6d-9989-4179-9c02-c830118038f9`。运营方在终端里又执行了一次同样的申请，ACM 返回同一个 ARN，账号里仍只有一张证书。
3. 批准后在 Chrome 里往 Cloudflare `sairn.ai` 区域加两条验证 CNAME（仅 DNS）：`_5dd4f40fae9a42367f53d084c19e170d.app`、`_60619e65a4b282acd62bb8415774d356.testnet`。DoH 查得到；证书 21:47 变为 `ISSUED`。`app`、`testnet` 的现有解析未动，线上仍是旧账号的 p42。
4. 发现本机已有 `~/我的项目/sairn-release-p43`（构建自 `871a9911`，`cloudfront-2026-11-29-p43`，2026-11-28 构建；目录的 Git 元数据已失效），不是本任务建的，未使用、未发布。
5. 运营方批准第二步后（全部在 `ap-northeast-1`，profile `sairn-bootstrap`）：
   - S3 桶 `sairn-terminal-2026`：四项公开访问封锁全开、版本控制 `Enabled`、`BucketOwnerEnforced`、默认 `AES256`。桶策略（给 CloudFront OAC）要引用分发，留到第三步。
   - 执行角色 `gatu-terminal-api-role`（信任 `lambda.amazonaws.com`，只挂 `AWSLambdaBasicExecutionRole`）。
   - `gatu-terminal-api`：上传 p42 发布工作树的 `dist-lambda/index.zip`（`check-lambda` 通过），`CodeSha256` 与旧账号线上同名函数逐字相同；配置照旧账号：`nodejs22.x`、arm64、512 MB、30 s、`index.handler`，环境变量只有 `SAIRN_TRUST_VIEWER_ADDRESS=true`（旧函数的变量名只有它与 `IPDATA_API_KEY`，`SAIRN_PUBLIC_ORIGIN` 未设）。函数 URL `AuthType=AWS_IAM`，不签名的请求返回 403。`IPDATA_API_KEY` 留给运营方在控制台填写。
   - `gatu-terminal-api-csp-report`：用 p42 的 `csp-report.mjs` 打 zip（`CodeSha256` 与旧账号线上不同，旧函数的包没有取回比较），128 MB、3 s，函数 URL `AuthType=NONE` 加两条公开调用语句。`POST`（csp-report）返回 204，`GET` 返回 405，与手册一致。没有设预留并发（旧账号同样没设）。
   - 尚未建：保温角色与 EventBridge Scheduler、Lambda OAC 与给分发的资源策略（都要等分发）。新的报告接收器 URL 要在发布前写进 `edge-config.json` 的 `cspReportUri` 并重新渲染函数（进 `main` 的 PR）。
6. 运营方批准第三步后（CloudFront，profile `sairn-bootstrap`）：
   - 两个 CloudFront 函数 `gatu-terminal-request`、`gatu-terminal-response`：代码取自旧账号的 LIVE 阶段（`gatu-edge` 只读 `get-function`），请求函数原样，响应函数只把 `REPORT_URI` 换成新账号的 CSP 报告接收器 URL（`diff` 只有这一行），注释与运行时同旧账号。已发布，取回的 LIVE 代码与上传内容逐字节相同。函数里的 CSP 哈希是 p42 页面的，与 p42 产物对应。
   - 用 p42 发布工作树的脚本生成并创建 8 个响应头策略（`gatu-terminal-{base,trade,join,chart}-{mainnet,testnet}`）、API 源请求策略 `gatu-terminal-api`（9 个头）与缓存策略 `gatu-terminal-api-cached`；建了 S3 OAC `gatu-terminal-static-oac` 与 Lambda OAC `gatu-terminal-api-oac`（sigv4、always；旧账号的 OAC 设置 `gatu-edge` 无权读取，按手册取值）。
   - 用 p42 的 `distribution-config.mjs` 生成两条分发配置（不挂别名、默认证书），与旧账号两条分发的 `get-distribution-config` 按行为顺序、源、策略角色、函数关联、错误页与顶层设置逐项对照：只差 (a) 旧分发多一条已退役的 `/mobile-agent-sync-ticket*` 行为，新配置没有，该路径落到默认行为，请求函数本身对它返回 404；(b) 注释里 `gatu` 改为 `sairn`。
   - **`create-distribution` 两次都被拒：`AccessDenied`，「Your account must be verified before you can add new CloudFront resources」，要求联系 AWS Support。** 账号验证只能由运营方处理。分发没有建成，所以桶策略和给分发的 Lambda 资源策略（两者都要引用分发 ARN）也还没加。上面建好的函数、策略与 OAC 保留在账号里，验证通过后直接用生成好的配置创建分发。生成的配置与 ID 清单留在本机会话的临时目录与共享笔记目录 `cf-build-p42/`。
7. 运营方要求「直接创建工单」。在 Chrome 的 AWS Support（新版合并体验）里，运营方此前已开过两次 AI 对话，没有建成工单；沿用其中最近一次对话的「创建工单」，提交了一张：案例类型「账户和账单」、服务「账户」、类别 `Other Account Issues`、严重程度「一般问题」（基础支持计划只有这一档，24 小时内回复）、联系方式「网站」、沟通语言中文；主题 `Account verification needed to create CloudFront distributions`，正文是第 6 步报错的原文加说明（与此前给运营方看过的英文草稿相同）。案例 ID `179596130100926`，状态「正在进行」。另一次 AI 对话没有动。
8. 2026-11-30：运营方转来 AWS 的答复「我们已验证您的账户。您现在可以创建一个 Amazon CloudFront 分发服务了。」按已批准的第三步继续。会话临时目录已被清空，改用共享笔记目录 `cf-build-p42/` 里保存的同一份配置；先核对它引用的 8 个响应头策略、源请求与缓存策略、两个 OAC 都仍在账号里。
   - 分发：主网 `ENSQPU35TE25`（`d3idsvlvd8t9ih.cloudfront.net`）、测试网 `E25Q52RZGW9P4Q`（`d7ugad1ilu6e4.cloudfront.net`），不挂别名，默认证书。
   - 桶策略：只允许 `cloudfront.amazonaws.com` 对 `sairn-terminal-2026` 做 `s3:GetObject` 与 `s3:ListBucket`，条件 `AWS:SourceArn` 为这两条分发；`get-bucket-policy-status` 为非公开。
   - `gatu-terminal-api` 资源策略：每条分发两条语句（`lambda:InvokeFunctionUrl` 与 `lambda:InvokeFunction`，主体 `cloudfront.amazonaws.com`，`SourceArn` 为该分发）。
9. 上传 p42 静态文件：用当前检出的 `deploy.mjs sync`，`--public-dir` 指向 p42 发布工作树的产物，`--profile sairn-bootstrap`，三个 `--allow-…` 按 p42 的 `build-meta.json`。先演练核对命令，再 `--execute`：「The live edge policy allows all 4 inline script hashes of this build」「Release markers match the local build byte for byte: _shell.html, build-meta.json」，退出码 0。之后对两条新分发各 `invalidate`（`/*`）一次并等待完成。
10. 经默认域名 `verify`（`--public-dir` 同上）。Node 的 `fetch` 在命令沙箱里全部 `fetch failed`（同地址 curl 正常），在沙箱外重跑：主网 15/17、测试网 16/18 通过；两站都只有 `geo endpoint` 与 `referral geo` 失败，原因 `503 missing_config`，即新 Lambda 还没有 `IPDATA_API_KEY`。壳、法律页、`build-meta.json`（`ebb8dbe9 / cloudfront-2026-11-15-p42`、三闸门开）、签名 POST、`/join` 与配对页头、404、图表入口与 bundle 边缘命中、117 个 `modulepreload` 与 146 个资源、`sw.js`、4 个内联脚本哈希（`enforce`）、`img-src`、`/api/health` 204、测试网 `noindex` 全部通过。没有跑 `csp-coverage.mjs`（要等挂上正式域名）。
11. 别名切换做法（读 AWS 文档 `alternate-domain-names-move*.html`，2026-11-30）：跨账号移动非通配符域名用 `update-domain-association`（目标账号凭据执行，源分发保持启用），前提是目标分发已关联覆盖该域名的 us-east-1 证书，并有 TXT 记录 `_app.sairn.ai` / `_testnet.sairn.ai`，值为目标分发的 `*.cloudfront.net` 域名。文档称标准（非 Anycast 静态 IP）分发整个过程持续服务；移动生效后再改 CNAME；回滚是把域名再移回源分发（需源账号凭据，`gatu-edge` 策略没有这个权限）。`associate-alias` 跨账号要先禁用源分发，会断站，不用。本机 AWS CLI 2.36.44 有 `update-domain-association` 与 `list-domain-conflicts`。尚未执行。
12. 运营方要求「请你在 Cloudflare 添加」：先用 DoH 确认 `_app.sairn.ai`、`_testnet.sairn.ai` 都不存在（NXDOMAIN），再在 Chrome 里加两条 TXT：`_app` → `d3idsvlvd8t9ih.cloudfront.net`、`_testnet` → `d7ugad1ilu6e4.cloudfront.net`。DoH 已能查到；`app`、`testnet` 的 CNAME 仍指向旧账号分发，未改动。证书尚未关联到新分发，`update-domain-association` 尚未执行。
13. 运营方重新登录控制台后，我在 Chrome 里打开新账号 `gatu-terminal-api` 的「编辑环境变量」，加一行并填好键 `IPDATA_API_KEY`，值由运营方粘贴并保存。核对：函数 `Active / Successful`，变量名为 `IPDATA_API_KEY`、`SAIRN_TRUST_VIEWER_ADDRESS`，代码哈希不变；按手册比较新旧账号两把密钥的 SHA-256，结果一致（未读出或打印值）。
14. 经默认域名重跑 `verify`（沙箱外）：主网 17/17；测试网第一次 17/18，`/mobile-agent-sync` 10 秒内未应答，随后 curl 三次都约 1 秒返回 200 且头正确（`no-store`、`no-referrer`、`x-sairn-route: mobile-agent-sync`），再跑两次测试网 `verify` 都是 18/18。`/api/geo` 返回国家码，推荐地区检查给出有效决定（`blocked`，执行机出口在美国）。
15. 运营方「批准切换」后（2026-11-30，时间为本机 UTC+8）：
   - 16:3x 用 `update-distribution` 把证书 `e4af8a6d-…` 挂到两条新分发（`sni-only`、`TLSv1.2_2021`，不加别名），16:34 两条都 `Deployed`。
   - `list-domain-conflicts` 显示两个域名分别在旧账号的 `…E6L1GWN`、`…402CR9F` 上（与旧分发 ID 吻合）。先迁测试网：`update-domain-association --domain testnet.sairn.ai --target-resource DistributionId=E25Q52RZGW9P4Q`，16:35 起 `testnet.sairn.ai` 的 CSP `report-uri` 已是新接收器（新旧唯一可见差别），正式域名 `verify` 18/18。再迁主网 `app.sairn.ai` → `ENSQPU35TE25`，16:36 起由新分发服务，`/api/health` 连续 204，正式域名 `verify` 17/17（`/api/geo` 国家码 SG，推荐地区决定 `allowed`）。迁移后旧账号两条分发仍启用、别名数为 0。
   - `csp-coverage.mjs`（从 p42 发布工作树运行，本工作树没装依赖）对 `https://app.sairn.ai` 两次都在第一步 `page.goto … waiting until "load"` 超时 60 s；同一页面 curl 2 秒内返回 200、头正确；同一脚本对旧账号分发默认域名同样超时。判断为本机网络环境下某个子资源不结束，与迁移无关，**CSP 浏览器覆盖检查没有完成**。替代证据：在运营方 Chrome 里打开 `https://app.sairn.ai/trade/BTC`，图表、订单簿与行情正常，开启控制台记录后刷新，没有错误也没有 CSP 违规（只覆盖这一页，不等于脚本的 33 步）。
   - 随后在 Chrome 里把 Cloudflare 的 `testnet`、`app` CNAME 分别改为 `d7ugad1ilu6e4.cloudfront.net`、`d3idsvlvd8t9ih.cloudfront.net`（仅 DNS，TTL 自动 = 300 s）。DoH 已返回新目标；两站 `build-meta.json` 为 `cloudfront-2026-11-15-p42`，`/api/health` 204，CSP 指向新接收器。
   - 回滚：把域名再移回旧分发，需旧账号里有 `cloudfront:UpdateDomainAssociation` 与 `UpdateDistribution` 的身份（`gatu-edge` 没有），并把 `_app` / `_testnet` TXT 改成旧分发的域名；DNS 已改到新分发后还要把 CNAME 改回。
16. 运营方「好，开 PR」：仓库侧对齐新账号。`edge-config.json` 的 `cspReportUri` 换成新接收器并重新渲染 `functions/terminal-response.js`（只变 `REPORT_URI` 一行，与线上新函数一致）；新增 `iam/sairn-edge-release-policy.json`（只含终端资源，账号写成 `<ACCOUNT_ID>`）；`deploy.mjs` 默认 profile 改为 `sairn-edge`，测试同步改并把夹具里的账号号换成 `123456789012`；新增测试检查策略文件不含 12 位数字、ARN 用占位符并指向新桶与两条新分发（把一个占位符改成数字后该测试失败，恢复后通过）。发布手册加迁移说明、IAM/桶/保温现状、日常发布与回滚里的桶名和分发 ID、退回旧账号的做法；工作手册第 8、9 节更新；官网 README 注明官网仍在旧账号；新增 [ADR 0061](../../adr/0061-terminal-hosting-new-aws-account.md) 并登记到 ADR 索引。`pnpm test:cloudfront` 等价命令 125/125 通过；Biome 配置不覆盖 `deploy/`；`git diff --check` 与新改文档的相对链接检查通过。

## 验证与限制

- 只读核对：控制台页面截图与页面文本、`aws sts get-caller-identity --profile gatu-edge`（只比较账号是否相同）、Cloudflare DoH 查询与线上 `build-meta.json`。没有用新账号的凭据跑任何 CLI，没有 `--execute`。
- 响应头 / 源请求 / 缓存策略、OAC、Scheduler、账单与账号验证状态没有逐项查看。别名跨账号迁移的做法未对照 AWS 文档核实。

## 后续与替代关系

- 运营方决定：谁、用什么身份在新账号建资源；新桶名；官网是否一起迁；别名切换方式与可接受的空窗。
- 线上自 2026-11-30 16:36 起由新账号服务（仍是 p42，没有新发布，所以不打新的 `cloudfront-*` 标签）。
- 待办：在正常网络下补跑 `csp-coverage.mjs`；进 `main` 的 PR 更新手册与第 8 节的资源名、分发 ID、profile、IAM 策略文件与 `edge-config.json` 的 `cspReportUri`；在新账号建发布用户（替代 `sairn-bootstrap`，之后由运营方删除该管理用户）；补建保温角色与 EventBridge Scheduler；旧账号保留一个发布周期后由运营方决定停用；切换稳定后可删除 `_app` / `_testnet` TXT。
