# CloudFront 全静态部署：S3 壳 + Lambda API

目标拓扑不再有 EC2 与 Caddy：客户端构建放在私有 S3，CloudFront 负责 TLS、缓存、安全头与导航回写，同源 `/api/*` 处理器跑在一个 Lambda 函数 URL 上。应用代码不变，运行形态与 [ADR 0005](../../docs/adr/0005-spa-static-shell.md) 的"静态壳 + API"完全一致，只是宿主从 Node 换成 CloudFront + Lambda。

本目录的脚本只生成配置、打印命令和做验证；没有 `--execute` 时不会碰 AWS（`verify` 只请求公开站点，见「命令输入与演练」）。资源创建由持有授权的人在确认后执行。

> **2026-11-30 起终端托管在另一个 AWS 账号**（[ADR 0061](../../docs/adr/0061-terminal-hosting-new-aws-account.md)）。新账号里：桶 `sairn-terminal-2026`（旧桶名全局唯一、留在旧账号）；主网分发 `ENSQPU35TE25`（`d3idsvlvd8t9ih.cloudfront.net`）、测试网分发 `E25Q52RZGW9P4Q`（`d7ugad1ilu6e4.cloudfront.net`）；Lambda、CloudFront 函数、策略名与旧账号相同（`gatu-terminal-*`）；CSP 报告接收器是新的函数 URL（`edge-config.json`）；发布身份是 IAM 用户 `sairn-edge`，本机 profile 同名，`deploy.mjs` 默认用它（策略见 [iam/sairn-edge-release-policy.json](iam/sairn-edge-release-policy.json)）。官网（`sairn.ai`、桶 `gatu-dist-2026`、分发 `EP2DIBP3T7M3G`）仍在旧账号，照旧用 `gatu-edge`。下文 2026-11-30 之前写下的分发 ID、桶名与「已完成」状态描述的是旧账号；新账号的建设过程见[迁移记录](../../docs/work-memory/sessions/2026-11-29-aws-account-migration-readiness.md)。


> **Sairn 改名与旧域名组退役**：转发主机名的请求头是 `x-sairn-forwarded-host`，路由标记是 `x-sairn-route`，Lambda 环境变量是 `SAIRN_*`。代码不再读写改名前的 `x-gatu-forwarded-host` 与 `x-gatu-route`（[切换方案](../../docs/sairn-domain-cutover-plan.md) PR-B，对应发布 p25）。
> - 线上的 API 源站请求策略（`gatu-terminal-api`）白名单里仍有 `X-Gatu-Forwarded-Host`：2026-10-02 按方案 0.6 加入 `X-Sairn-Forwarded-Host` 后共 10 个头，正好是 CloudFront 的上限。`node deploy/cloudfront/distribution-config.mjs --api-origin-request-policy-config` 现在输出退役后的 9 个头。**p25 发布并验证之后**，再按方案 5.2 把线上策略更新成这 9 个头。
> - p25 发布并验证之前，不要从白名单删除旧头，也不要退回 p23：p23 只写、只读旧头，缺了它 Lambda 还原不出公网 origin，同源 POST 会返回 403。2026-10-03 起线上是 p24b，它和 p24 一样同时写新旧两个头、Lambda 先读新头，所以从 p25 回滚到 p24b 不依赖旧头。回滚目标是 p24b，不是 p24：重新发布 p24 会关掉银行卡入金。
> - Lambda 当前设置的 `GATU_TRUST_VIEWER_ADDRESS=true` 与留空的 `GATU_PUBLIC_ORIGIN` 都等于新代码的默认值，改名后行为不变；下次在控制台调整配置时把变量名改成 `SAIRN_*`。
> - 构建环境变量 `GATU_BUILD_SHA`、`GATU_RELEASE_ID`、`GATU_BUILD_TIME` 改为 `SAIRN_*`；生产 Agent 槽位改为 `VITE_HYPERLIQUID_AGENT_NAME=sairn`（现有外部钱包用户需要重新授权）。2026-10-09 补记：[ADR 0038](../../docs/adr/0038-unnamed-default-agent-for-trading-connection.md) 起普通交易连接改用无名默认 Agent，`VITE_HYPERLIQUID_AGENT_NAME` 已删除，构建不再需要它。
> - AWS 资源名（S3 桶、分发、CloudFront 函数与策略、Lambda、IAM 用户 `gatu-edge`）保持不变，它们只是现有资源的标识。

## 官方终端的托管实践（2026-09-13 只读调试 `app.hyperliquid.xyz/trade/HYPE`）

| 观察 | 证据 | 对 Sairn 的取舍 |
| --- | --- | --- |
| S3 源 + CloudFront，SPA 回写靠"自定义错误响应"：任何不存在的键（`/trade/HYPE`、`/portfolio`、`/no/such/page`、甚至缺失的 `/assets/*.js` 与 `/sw.js`）都返回 `index.html` 200，响应头 `X-Cache: Error from cloudfront` | `curl -D` 各路径，ETag 与 `/index.html` 相同 | 不照搬。Sairn 用 viewer-request 函数把导航改写到 `_shell.html`/文档 `index.html`，文件形态的路径保持 404，避免缺失资源变成 HTML |
| HTML 与资源都没有 `Cache-Control`，靠 ETag/Last-Modified 与 CloudFront 默认 TTL；错误映射的 HTML 在边缘缓存超过一天（`Age: 92651`） | 响应头 | 不照搬。Sairn 在上传时写对象级 `Cache-Control`：`/assets/*` immutable、壳与文档页 `no-cache`、`build-meta.json`/`sw.js` `no-store`、图表包 `must-revalidate`；发布后全量失效 |
| 没有任何安全头（无 CSP/HSTS/XFO） | 响应头 | 不照搬。Sairn 用响应头策略把 `src/config/security-headers.ts` 原样搬到边缘 |
| API 域 `api-ui.hyperliquid.xyz`：nginx 在 CloudFront 后面，`X-Cache: Miss`，CORS `*`，无缓存 | `POST /info` 响应头 | Sairn 的浏览器仍直连公共 `api.hyperliquid.xyz`（同样在 CloudFront 后面，CORS `*`），不经过自家 API |
| 前端不做地区判定，bundle 里没有 geo/ip 查询；限制由其 API 在服务端执行 | bundle 字符串检索 | Sairn 的地区门控是产品契约，保留 `/api/geo`（IPdata，含代理判定）跑在 Lambda 上 |

## 只读核查（2026-09-13）

| 项目 | 结果 |
| --- | --- |
| AWS CLI | 本机 `aws-cli/2.36.2`，默认区域 `ap-northeast-1` |
| 凭证 | 默认 profile 是 **root 账号密钥**。创建资源前先用 root 建一个受限 IAM 用户或角色（CloudFront、ACM us-east-1、S3 指定桶、Lambda 指定函数、IAM PassRole 给 Lambda 执行角色），本机切换到该 profile |
| 现有分发 | `EP2DIBP3T7M3G`：营销站，S3 源 `gatu-dist-2026`，函数 `gatu-rewrite-index` |
| ACM（us-east-1） | 只有 `gatu.ai`/`www.gatu.ai`；`app.gatu.ai`、`testnet.gatu.ai` 需新申请，DNS 验证记录加在 Cloudflare |
| DNS | 无 Route53，切换与回滚靠 Cloudflare 的 DNS-only 记录 |

## 组件

| 文件 | 作用 |
| --- | --- |
| `apps/terminal/src/edge/lambda-handler.ts` | Lambda 函数 URL 适配器：把事件转成 `Request`，用 `x-sairn-forwarded-host` 还原公网 origin（同源校验依赖它），从 `CloudFront-Viewer-Address` 取客户端 IP，路由到 `/api/geo`、`/api/referral-geo`、`/api/client-error-report`（含旧路径别名）、`/api/leaderboard`、`/api/health`（204，保温与验证用）；其余 404（含已退役的配对票据路径） |
| `apps/terminal/src/lib/api/payload-hash.ts` | 浏览器端 POST 辅助：CloudFront 对 Lambda 源的 OAC 签名不读请求体，viewer 必须自带 `x-amz-content-sha256`（AWS 文档要求），否则 Lambda 以签名不匹配拒绝。`createJsonPostHeaders(body)` 同步计算 SHA-256 并附上 `content-type`，`/api/referral-geo`、`/api/client-error-report`（含 `keepalive` 上报）与配对票据请求都经它发出；GET/HEAD 不需要 |
| `scripts/inject-shell-preloads.mjs` | `pnpm build` 末尾把交易页启动闭包（静态闭包 + 移动/桌面运行时 profile，来自与预算检查相同的 chunk 图分析）写进 `_shell.html`：JS 用 `modulepreload`，CSS 用 `preload as="style"`；再按 `build-meta.json` 的 `chartLibraryScript` 预加载 TradingView 入口（带 `media="(min-width: 1001px)"`）；仅桌面或仅移动需要的启动块与图表 iframe 的 `runtime.*`、`library.*` bundle、`sameorigin.html`、暗色主题样式写进 `<meta name="sairn-preload-desktop|mobile|sairn-chart-prefetch">`，由引导块 `src/lib/preload/surface-preloads.ts` 按 `matchMedia` 追加（Chromium 忽略 `modulepreload`/`prefetch` 链接上的 `media`）；包在 `<!--sairn-shell-preloads-->` 标记里；缺文件或 bundle 不唯一即构建失败 |
| `pnpm --filter @sairn/terminal build:lambda` | 用 Vite SSR 构建把处理器打成单文件 `apps/terminal/dist-lambda/index.mjs`（约 230 KB，不含 `public/`，无浏览器全局访问），与客户端共用构建身份。发布时只把入口文件打进 zip，所以入口不能拆出公共块：`node deploy/cloudfront/deploy.mjs check-lambda`（不碰 AWS）做两层检查：`dist-lambda` 里（递归）不得有符号链接，除 `index.mjs` 与 `csp-report.mjs` 外不得有别的 `.mjs`/`.js`/`.cjs` 文件（扩展名不分大小写；`vite.lambda.config.ts` 会清空目录，拆出的公共块命名为 `shared-*.mjs`；发布只会再加 `.zip`）；入口的文本里没有相对导入，两个入口互相导入也算（文本扫描，允许关键字与说明符之间零个或多个空白、块注释和行注释，宁可把字符串里的片段误报成导入而拒绝发布）。词法检查不是解析器，也不再扩展更多写法（`createRequire` 读相对文件这类不检查），更新后的探活才是最后一道网。`lambda` 在打包前做同样两层检查；`Production Builds` 工作流每次都构建 Lambda 包并跑这项检查与两个入口的 `node --check`（[ADR 0051](../../docs/adr/0051-release-script-rollback-and-lambda-probe.md)） |
| `functions/terminal-request.js` | viewer-request：所有应用路径（含 Docs、Support 与法律页，ADR 0020）改写到 `_shell.html`，服务端路径与文件路径原样放行（一段或两段的 `/trade/…` 市场路径先于文件后缀判断，末段带点的 `/trade/xyz:BRK.B`、`/trade/BTC/USD.C` 也改写到壳，2026-11-19），`/_serverFn/*` 直接 404，写入 `x-sairn-forwarded-host`，先丢弃访客自带的 `x-sairn-route`，再给 `/join*` 标记 `referral-join`、给 `/mobile-agent-sync`（不区分大小写、允许尾斜杠）标记 `mobile-agent-sync` |
| `functions/terminal-response.js` | viewer-response（由 `render-functions.mjs` 从 `terminal-response.template.js` 渲染，勿手改）：所有策略共用一份目录模板，只有 `frame-ancestors`、`img-src`、`script-src` 三个槽位不同——图表包路径用同源 iframe 版本，其余用终端版本，并在 `edge-config.json` 配置了 `cspReportUri` 时下发候选策略的 `Content-Security-Policy-Report-Only`；`x-sairn-route` 标记暴露为 `x-sairn-route` 响应头；标记为 `mobile-agent-sync` 时写 `cache-control: no-store` 与 `referrer-policy: no-referrer`（配对页与其它应用路径共用同一个壳对象，无法靠对象元数据区分；响应头策略先于本函数应用，所以这里写入的值不会被策略的 `Override` 覆盖，见 [AWS 说明](https://aws.amazon.com/blogs/networking-and-content-delivery/amazon-cloudfront-introduces-response-headers-policies/)；`no-store` 只约束下游缓存，不改变边缘对壳的缓存）。提交的文件里 `SCRIPT_HASHES_CURRENT`/`SCRIPT_HASHES_PREVIOUS` 两行为空，发布时由 `deploy.mjs functions` 填入本次构建与线上现行的内联脚本哈希（见 4c）。CloudFront 响应头策略最多接受 1,783 字符的 CSP，而应用策略是 1,946 字符，所以 CSP 由函数下发；`pnpm test:cloudfront` 会在渲染结果与 `security-headers.ts`、`edge-config.json` 不一致时失败 |
| `function-code.mjs` | 提交的函数与发布之间的契约：读取并校验 `edge-config.json`（`cspReportUri`、`cspScriptHashes`），向函数代码写入与读回两组哈希，轮换规则（本次构建为 CURRENT，线上 CURRENT 变 PREVIOUS，同一构建重发保留 PREVIOUS），以及 10 KB 上限 |
| `scripts/collect-inline-script-hashes.mjs` | `pnpm build` 末尾扫描 `_shell.html`、各 `<route>/index.html` 与根目录其它 HTML（不含 `charting_library/`）的内联脚本，按浏览器解析后的文本算 CSP `sha256-…` 哈希（HTML 解析器把 CR/CRLF 归一为 LF、把脚本里的 U+0000 换成 U+FFFD，TanStack 流屏障序列化的路由匹配 id 正含 NUL，按文件字节算的哈希浏览器不认）并写到 `apps/terminal/.output/edge/inline-script-hashes.json`；发现内联事件处理器或 `javascript:` URL 即让构建失败。`deploy.mjs` 的 `functions`、`sync`、`verify` 直接复用同一实现，从产物现算 |
| `apps/terminal/tests/browser/csp-coverage.mjs` | 浏览器覆盖：`node apps/terminal/tests/browser/csp-coverage.mjs <origin>` 用 Playwright 全新上下文在页面脚本之前注册 `securitypolicyviolation` 监听，遍历桌面与移动交易页、连接与充值弹窗、`/portfolio`、`/leaderboard`、`/join`、Docs/Support 与法律页，输出每步违规、`script-src` 的内联/`eval` 报告与控制台错误。发布哈希策略后必须跑：`verify` 与收集器共用同一实现，只有浏览器能证明哈希算法与解析器一致 |
| `response-headers-policies.mjs` | 从 `security-headers.ts` 生成四个策略（不含 CSP）：base、trade（带该网络的 Hyperliquid API `preconnect`）、join（`no-store`/`no-referrer`/`noindex`）、chart（`X-Frame-Options: SAMEORIGIN`，缓存由对象元数据决定：未哈希入口重新验证、哈希 bundle 与内容哈希入口副本 immutable）；testnet 版本全部附加 `noindex` |
| `distribution-config.mjs` | 生成 DistributionConfig：S3 源（OAC）+ Lambda 源（OAC），`/api/leaderboard` 走 Lambda 但按源的 `s-maxage` 在边缘缓存（缓存策略 `gatu-terminal-api-cached`，按完整查询串区分），其余 `/api/*`、`/client-error-report` 走 Lambda 且不缓存，`/join*` 不缓存，所有静态行为挂 viewer-response 函数（CSP），导航行为再挂 viewer-request 函数，图表/资源路径 CachingOptimized，交易路径挂 trade 策略，404 映射到 `/404.html`。不传 `--alias`/`--certificate-arn` 时使用默认 `*.cloudfront.net` 证书，供证书签发前先行验证；`--api-origin-request-policy-config` 输出 Lambda 源请求策略（白名单 9 个头，CloudFront 上限 10，转发 viewer 地址但不转发 Host） |
| `deploy.mjs` | `functions`（先读入两份函数源码与本次构建的内联脚本哈希，任何一份缺失都在第一次云端写入之前拒绝；执行时再把线上函数的现行集合与 `--origin` 采样到的页面哈希填进提交的 `terminal-response.js`，写到 `apps/terminal/.output/edge/terminal-response.js`，然后按请求函数、响应函数的顺序从文件更新并发布两个 CloudFront Functions；没有构建产物或哈希为空时拒绝；`--functions-dir <目录>` 改用另一份函数源码，回滚时指向旧发布工作树的 `deploy/cloudfront/functions`）、`sync`（[ADR 0051](../../docs/adr/0051-release-script-rollback-and-lambda-probe.md)：按路径分类：`objectCacheControl` 判为 `immutable` 的文件（`assets/` 下的全部文件、文件名带 20 位哈希的图表 bundle 与带 16 位哈希的图表入口副本）用 `aws s3 sync`：桶里已有同名、同大小、且不比本地文件旧的对象就跳过。重跑一次中断的 `sync` 和从旧工作树回滚时会跳过它们；全新构建的文件修改时间总比桶里的新，所以正常发布仍会把它们全部重传一遍。脚本不校验文件名里的哈希是否真对应内容，前提是构建不会在这些路径下用用过的名字产出不同内容（Vite 按内容哈希命名 `assets/` 下的文件）。其余文件一律 `aws s3 cp` 无条件上传，不看修改时间与大小，所以从旧工作树回滚时壳与标记一定会写回。每个 `--include` 是一个文件键；含 `*`、`?`、`[`、`]` 的键会被 AWS CLI 当作通配符，所以生成任何命令之前就拒绝这类文件名并列出它们，因而每个过滤器只匹配它自己的文件。和 `reupload` 一样，每条命令最多带 500 个文件键，文件更多的阶段拆成几条命令依次执行（失败说明会写出同阶段还有几条没有运行）。顺序是内容哈希文件 → 其余非 HTML 文件 → 壳以外的 HTML → `build-meta.json` → 用本次 `_shell.html` 覆盖 ADR 0020 之前构建遗留的六个 `<route>/index.html`（本次构建仍包含的按普通页面上传）→ `_shell.html`，壳永远是最后一条；从不 `--delete`；某一步失败时只陈述本次运行的事实：哪些阶段在本次运行里已返回成功；失败那条命令涉及的对象状态未知（S3 单键写入是原子的，每个对象要么不存在、要么保持原内容、要么是本次构建的，不会是半个；命令报错时写入也可能已经成功）；后面的阶段本次没有写；运行前桶里是什么本命令不知道（之前中断的运行可能已经写过一部分，包括 `build-meta.json`）。处理方式是原样重跑 `sync`，再 `verify`；构建里出现 `.map` 时拒绝上传；先按下文「发布闸门」核对 `build-meta.json` 记录的开关与运营方的确认参数，`--execute` 时不一致即拒绝、演练时只打印警告；`--execute` 时再用 `get-function` 核对线上策略已含本次构建的全部内联脚本哈希，否则拒绝上传；结束时取回桶里的 `_shell.html` 与 `build-meta.json`，与本地构建逐字节比较 SHA-256，不一致即报错）、`reupload --only <前缀>`（用桶内复制 `--metadata-directive REPLACE` 重写已有对象的元数据，从不上传本地文件；选中的文件键含 `*`、`?`、`[`、`]` 时同样在生成命令前拒绝，否则这个过滤器会在桶里匹配到别的对象并改写它们的缓存策略；`sync` 每次都会重写非哈希文件的 `Cache-Control`，所以只有内容哈希文件的缓存策略变化时才需要它）、`invalidate`（`/*`）、`lambda`（检查输出目录里除两个入口外没有别的 `.mjs`/`.js`/`.cjs` 文件、入口没有相对导入 → zip → `update-function-code`（`--query` 只取 `Version`、`CodeSize`、`CodeSha256`、`State`、`LastUpdateStatus`，脚本捕获应答后按同一白名单打印一行，不会输出环境变量）→ `wait function-updated` → 经 `--origin` 探活 `/api/health` 与 `/api/geo`（与 `verify` 同一实现，最多 3 次、间隔 3 秒；每次请求连同读取响应体有 10 秒的截止时间，服务端不应答或响应体不结束也会按时失败，所以整个探活在约 66 秒内结束，`verify` 的这两项同样受这个截止时间约束，它的其余请求各带同样时长的中止信号；失败即非零退出并给出重传上一版的命令；zip、更新或等待失败时说明本次运行已知的状态和只读的核对命令，见「更新失败后的核对与恢复」）；`--execute` 必须带 `--origin`，不提供这两个路径的函数传 `--skip-probe`）、`check-lambda`（见上一行）、`verify`（经公网检查交易页与法律页（`/terms`）返回的壳与本地构建逐字节一致、CSP 与网络专属 preconnect、`build-meta.json` 的全部公开字段与本地构建一致、`/api/geo` 的两位国家码及两项布尔字段、带 `x-amz-content-sha256` 的同源 `POST /api/referral-geo` 的 HTTP 可达性与有效决定、`/join` 头与标记、`/mobile-agent-sync` 的 `no-store` / `no-referrer` 与标记、缺失文件 404、六个法律路径及其 `<route>/index.html` 逐页与本地构建一致（不含该页时等于壳，含该页时等于该页，供回滚使用）、哈希图表入口、`sw.js` 及壳列出的启动资源与构建一致（见下文）、`/api/health` 204、壳二次请求边缘命中、图表 bundle immutable 且边缘命中、本地构建里每个预渲染页（ADR 0020 起只有壳）的内联脚本哈希都在线上对应策略头里（`report-only` 看 report-only 头；`enforce` 看强制头且 `script-src` 不含 `'unsafe-inline'`）、`img-src` 按 `cspImageSources` 所指的头不再放行任意 `https:`、testnet `noindex`） |

缓存策略（`objectCacheControl`）：`assets/*`、`charting_library/bundles/*`（TradingView 文件名自带 20 位内容哈希）与构建发出的入口副本 `charting_library/charting_library.<16 位内容哈希>.js` `immutable` 一年；壳 `public, max-age=0, s-maxage=60, stale-while-revalidate=300`，网络导航与 SW 后台刷新使用条件请求，边缘缓存一分钟并在后台刷新，发布时的 `/*` 失效清除边缘旧版本（浏览器 SW 缓存见下文）；未哈希的 `charting_library.js`、`sameorigin.html`、主题样式重新验证；`build-meta.json` 与 `sw.js` `no-store`。2026-09-15 入口改为内容哈希命名后，旧的 immutable 对象要执行一次 `reupload --only charting_library/charting_library.js`（当时 `aws s3 sync` 不会重写内容未变的元数据），`verify` 会检查它已回到重新验证。2026-11-12 起（ADR 0051）`sync` 对非内容哈希文件一律用 `aws s3 cp`，每次发布都会按当前策略重写它们的 `Cache-Control`；只有内容哈希文件的策略变化时才建议 `reupload`（重跑与回滚时 `sync` 会跳过已有对象，不重写它们的元数据），例如 `node deploy/cloudfront/deploy.mjs reupload --bucket gatu-terminal-2026 --only charting_library/bundles/ --execute`，再失效。

2026-09-16 热访问补充（SW v9，代码实现不代表已发布）：同源 GET 导航由 Service Worker 使用 stale-while-revalidate。配对页 `/mobile-agent-sync`（不区分大小写）与 `/join` 一样不经过 SW：共享壳的缓存条目带着别的路由的响应头，而且可能落后一个版本，配对页需要边缘函数写的 `no-store` / `no-referrer` 与最新的壳（含头部擦除脚本）。应用路径共用 `shell-v9` 缓存中的唯一条目，六个文档路径各按完整 URL 存入 `documents-v9`；`/join`、`/join/*`、文件扩展名与边缘服务端路径始终放行。只存未重定向的 200 `text/html`，完整保留 CSP 和其它响应头；命中直接返回，`event.waitUntil` 在后台获取并替换；未命中走网络。不启用 navigation preload，字体/图标策略不变。

2026-09-27 更正（[ADR 0020](../../docs/adr/0020-legal-pages-in-app-shell.md)，代码实现不代表已发布）：六个文档路径不再单独预渲染，也不再单独缓存。SW 升到 v10，删除 `documents-*` 缓存，六个路径与其他应用路径共用 `shell-v10` 的唯一条目，激活时清理 `shell-v9` 与 `documents-v9`；viewer-request 函数把它们改写到 `_shell.html`。对齐官方（任何路径都回到 SPA 壳，不存在过期的独立页面）：`sync --execute` 上传完成后用本次的壳覆盖六个遗留的 `<route>/index.html`，`verify` 逐页核对，避免显式的文件路径继续读到内容和 CSP 哈希都已过期的旧页面。不删除这些对象：跨 ADR 0020 回滚时，`functions` 会先发布旧请求函数（把 `/terms` 改写到 `/terms/index.html`），删除会让这段时间返回 404 并中断 CSP 哈希采集。

2026-10-28 补充（代码实现不代表已发布）：带语言参数 `?lang=` 的应用导航不走缓存优先，改为网络优先：拿到未重定向的 200 `text/html` 就返回并替换 `shell-v10` 的条目；只有网络失败或返回 5xx 时才回退到缓存壳（这两种情况的结果与普通导航相同），没有缓存时 5xx 原样返回、网络失败照常失败；重定向、4xx 等其他应答即使有缓存也原样交给浏览器（普通导航这时会用缓存壳）。原因是语言链接常是发布后回访者的第一次访问，缓存里上一版的壳会启动不认识该参数的旧入口（`docs/i18n-presentation.md`）。旧壳仍可能出现在两种情况：已受旧 SW 控制的那一次导航仍由旧 SW 回答，新 SW 在之后的导航生效；网络失败或 5xx 回退时缓存里仍是不认识该参数的旧壳（2026-11-02 审查补记）。

发布时 `/*` 失效只影响 CloudFront，不清浏览器 CacheStorage，因此第一条导航可能仍显示上一版壳。已核对 `deploy.mjs` 的 `buildSyncCommands` 不包含 `--delete`：旧壳引用的哈希资源继续留在 S3；`prepareResponseFunction` 配合 `terminal-response.template.js` 合并 CURRENT/PREVIOUS 的内联脚本哈希，保留上一版一个发布周期。SW 保存的旧 Response 还自带当时的 CSP（不与新正文/新头混用）。保持现有“发布函数 → 上传资源和页面 → 失效 → 验证”顺序；不要在同步时清理旧哈希资源。`sw.js` 仍在 `NO_STORE_FILES` 中（`no-store`），`routes/__root.tsx` 注册仍用 `updateViaCache: "none"`；有问题的 SW 可在下次访问时更新替换，新版本激活会清理它认识的退休缓存（v11 降回 v10 时 `assets-v11` 不在 v10 的清理名单里，见「回滚」），但发现更新的当次导航可能仍由旧 SW 回答。上线后需验证连续导航、离线后恢复、跨版本首次导航与 iOS Safari；本次 Node harness 不替代这些验收。

2026-11-12 补充（[ADR 0052](../../docs/adr/0052-service-worker-startup-asset-cache.md)，代码实现不代表已发布）：SW 升到 v11，缓存为 `shell-v11`、`assets-v11`、`fonts-v11`、`icons-v11`，激活时清理 v10 与其他版本的 `assets-*`。同源 `/assets/` 的不可变文件（范围与 `objectCacheControl` 的 `assets/` immutable 规则一致；`charting_library/` 的哈希文件不经 SW，图表的哈希字体也不经字体缓存）由 SW 缓存优先回答。壳里的 `sairn-locale-catalogs` 列出六个懒加载语言目录，SW 把它们与启动资源一起保留和预取。写壳路径与 v10 相同：每次导航拿到可缓存的壳就写入；写入因配额失败时 SW 删掉资源缓存后重试一次（期间有别的壳写入成功就不重试），其它写入失败按 v10 吞掉。每次写壳后，SW 在后台以缓存里的壳为依据对账资源：只保留新壳与上一次完整对账的壳引用的资源，预取缺的，60 秒封顶，失败一律忽略，不影响写壳。SW 只缓存 `Cache-Control` 含 `immutable`、不含 `no-store` 与 `no-cache`、内容类型与扩展名相符（`.js` 为 JavaScript 类型、`.css` 为 `text/css`）的响应；2026-11-12 核对线上 `.js`、`.css`、`.woff2` 分别返回 `text/javascript`、`text/css`、`font/woff2`，均为 `public, max-age=31536000, immutable`。部署若改了 `/assets/` 的 `Cache-Control`（去掉 `immutable`），只阻止新的写入，已经存下的条目照旧命中；要让已有条目失效，得在 `sw.js` 里升 `CACHE_VERSION`。资源请求的缓存查询最多等 1.5 秒，存储挂住时照常走网络。资源清单存在资源缓存自己里，资源缓存被删（例如启动失败页的重新加载）时清单随之消失。旧版本页面再懒加载已被淘汰的分块时从网络取，依赖上文「`sync` 从不 `--delete`、旧哈希资源留在 S3」。字体缓存此前从未写入（克隆时机错误），此版本起生效。部署脚本、上传顺序与 CSP 不需要改：预取是同源请求，`sw.js` 仍是 `no-store`。

`pnpm test:cloudfront` 运行以上生成器、函数与部署脚本的 node 测试。

## 执行步骤

1. **IAM 身份**（新账号：用户 `sairn-edge` 挂客户管理策略 `sairn-edge-deploy`，正文是 [iam/sairn-edge-release-policy.json](iam/sairn-edge-release-policy.json)，其中的 `<ACCOUNT_ID>` 在应用时换成本账号 ID，文件本身不写账号 ID；`deploy.test.mjs` 检查这一点。IAM 由运营方在控制台或用管理身份创建，本机 `aws configure --profile sairn-edge`。以下为旧账号的记录）旧账号（已完成，2026-09-13 建用户、2026-09-17 收紧策略）：IAM 用户 `gatu-edge` 挂载客户管理策略 `gatu-edge-deploy`，策略正文即仓库中的 [iam/gatu-edge-release-policy.json](iam/gatu-edge-release-policy.json)（只含两个桶的对象读写、三个分发的失效与配置更新、两个 CloudFront 函数的更新发布、`gatu-terminal-api*` 的代码更新与日志读取、ACM 只读）；改策略时以该文件 `aws iam create-policy-version --set-as-default` 应用。本机 `aws configure --profile gatu-edge` 使用该用户的密钥。`deploy.mjs` 默认以 `gatu-edge` profile 执行每条 `aws` 命令（`--profile <name>` 或 `AWS_PROFILE` 可覆盖），带 `--execute` 时先 `sts get-caller-identity`，身份为账号 root 时拒绝发布。账号 root 的访问密钥已于 2026-09-17 停用。
2. **证书（us-east-1）**：
   ```bash
   aws acm request-certificate --region us-east-1 --validation-method DNS \
     --domain-name app.sairn.ai --subject-alternative-names testnet.sairn.ai
   aws acm describe-certificate --region us-east-1 --certificate-arn <arn> \
     --query 'Certificate.DomainValidationOptions[].ResourceRecord'
   ```
   把 CNAME 记录加到 Cloudflare（DNS-only），等待 `ISSUED`。
3. **S3 桶**（私有，禁用公共访问，开启版本控制便于回滚；新账号的桶是 `sairn-terminal-2026`，2026-11-30 建，四项公开访问封锁、版本控制、`BucketOwnerEnforced`，桶策略只允许两条分发经 OAC 读取）：`aws s3api create-bucket --bucket gatu-terminal-2026 --region ap-northeast-1 --create-bucket-configuration LocationConstraint=ap-northeast-1`。桶策略给 CloudFront OAC 授予 `s3:GetObject` 与 `s3:ListBucket`（有 ListBucket 时缺失对象返回 404 而不是 403，Lambda 的 403 语义得以保留）。
4. **Lambda**：Node.js 22 运行时，处理程序 `index.handler`，环境变量 `IPDATA_API_KEY`、`SAIRN_PUBLIC_ORIGIN=https://app.sairn.ai`、`SAIRN_TRUST_VIEWER_ADDRESS=true`，内存 512 MB（arm64，冷启动更短），超时 30 s（与 CloudFront 源读取超时一致，[ADR 0006](../../docs/adr/0006-startup-preloads-and-edge-caching.md) 决策 8；此处原写 10 s，2026-11-13 更正，线上实际值未用 AWS 核实）；创建函数 URL，`AuthType=AWS_IAM`，并建 Lambda 类型的 OAC 供 CloudFront 签名调用。保温：用 root 创建执行角色 `gatu-terminal-api-warm-role`（信任 `scheduler.amazonaws.com`，只允许 `lambda:InvokeFunction` 该函数）和 EventBridge Scheduler `gatu-terminal-api-warm`（`rate(5 minutes)`，`FlexibleTimeWindow OFF`，目标为函数本身，输入是一条 `rawPath=/api/health` 的合成函数 URL 事件），`gatu-edge` 策略不含 `scheduler`。**新账号尚未建保温角色与 Scheduler**（2026-11-30），在建好之前函数会有冷启动。分发建好后给每条分发加**两条**资源策略（AWS 文档如此要求，只加第一条时 CloudFront 得到 403 `AccessDeniedException`）：
   ```bash
   aws lambda add-permission --function-name gatu-terminal-api --statement-id cloudfront-mainnet \
     --action lambda:InvokeFunctionUrl --principal cloudfront.amazonaws.com \
     --source-arn arn:aws:cloudfront::<account>:distribution/<mainnet-id>
   aws lambda add-permission --function-name gatu-terminal-api --statement-id cloudfront-mainnet-invoke \
     --action lambda:InvokeFunction --principal cloudfront.amazonaws.com \
     --source-arn arn:aws:cloudfront::<account>:distribution/<mainnet-id>
   ```
   首次上传：`pnpm --filter @sairn/terminal build:lambda && node deploy/cloudfront/deploy.mjs lambda --function-name gatu-terminal-api --origin https://app.sairn.ai --execute`（分发与 DNS 就绪之前探活必然失败，那时改传 `--skip-probe`，等分发可用后用 `verify` 检查）。主网与测试网共用同一函数时，把 `SAIRN_PUBLIC_ORIGIN` 留空并依赖 `x-sairn-forwarded-host`。
4b. **CSP 报告接收器**（[ADR 0007](../../docs/adr/0007-csp-report-only-hardening.md)）：`build:lambda` 同时产出 `dist-lambda/csp-report.mjs`。创建 `gatu-terminal-api-csp-report`（nodejs22.x、arm64、128 MB、3 s、处理程序 `csp-report.handler`、复用执行角色），`put-function-concurrency 2`，函数 URL `AuthType=NONE`，资源策略给 `*` 加**两条**语句：`lambda:InvokeFunctionUrl`（`--function-url-auth-type NONE`）和 `lambda:InvokeFunction`（`--invoked-via-function-url`）。只加第一条时函数 URL 对任何请求都回 403 `AccessDeniedException` 而 `aws lambda invoke` 正常，与第 4 步 CloudFront 源的双权限是同一规则。核对：`curl -X POST -H 'content-type: application/csp-report' --data '{"csp-report":{"document-uri":"https://example.com/","effective-directive":"img-src","blocked-uri":"https://example.invalid/x.png"}}' <函数 URL>` 返回 204，`GET` 返回 405。把函数 URL 写进 `deploy/cloudfront/edge-config.json` 的 `cspReportUri`，运行 `node --experimental-strip-types deploy/cloudfront/render-functions.mjs`，再用 `node deploy/cloudfront/deploy.mjs functions --execute` 更新并发布两个函数。更新接收器代码：`node deploy/cloudfront/deploy.mjs lambda --function-name gatu-terminal-api-csp-report --lambda-entry csp-report.mjs --skip-probe --execute`（接收器不提供 `/api/health` 与 `/api/geo`，所以跳过探活；改完用上面的 `curl` 核对）。报告在 CloudWatch 日志组 `/aws/lambda/gatu-terminal-api-csp-report` 里以 `csp_violation` 事件出现。现状（2026-09-14）：接收器已上线，`cspReportUri` 已填入并发布到两条分发；`put-function-concurrency` 受账号并发下限限制，暂未设置预留并发。
4c. **内联脚本哈希**（ADR 0007 决策 5，[计划](../../docs/csp-inline-script-hashes-plan.md)）：预渲染页各有三段内联脚本（主题引导、TanStack 流屏障、收尾），流屏障含资源文件名与预渲染时间戳，每次构建哈希都变，所以哈希不进仓库：`deploy.mjs functions --execute` 在发布时从产物算哈希作为 CURRENT，用 `get-function` 读线上函数的 CURRENT 作为 PREVIOUS（失效完成前边缘最多还会服务上一版页面 60 s），并用 `--origin` 抓取线上正在服务的页面、把它们的哈希一并保留——若上次发布在 `functions` 之后中断，线上函数记的是一个从未上传的构建，只有页面本身能说明该保留什么；两组一起写进函数；`sync --execute` 上传前核对线上策略已含本次构建的哈希，顺序错了会被拒绝。`edge-config.json` 的 `cspScriptHashes`：`report-only`（强制策略保留 `'unsafe-inline'`，只有 report-only 头带哈希与 `'report-sample'`）或 `enforce`（现状，2026-09-14 起：强制策略也用哈希并附 `report-uri`；图表 iframe 策略不变）。`cspImageSources` 用同一对取值切换 `img-src` 收窄（`'self' data: blob:` 加 `app.hyperliquid.xyz`、`*.privy.io`、`explorer-api.walletconnect.com`、`*.walletconnect.com`、`*.coinbase.com`；现状 `enforce`，2026-09-14 起）。两项都为 `enforce` 时候选策略与强制策略相同，函数不再下发 report-only 头，否则每条违规会报两次。紧急撤回：改回 `report-only`，重新渲染并 `functions --execute`，秒级生效。回滚一版页面不用改函数（PREVIOUS 仍在）；回滚更早版本按下面「回滚」一节做（先用那次构建的产物执行 `functions --execute`，再从旧工作树 `sync`）；按 S3 对象版本恢复没有核对过。
5. **CloudFront 函数**：
   ```bash
   aws cloudfront create-function --name gatu-terminal-request --function-config Comment="sairn shell rewrite",Runtime=cloudfront-js-2.0 --function-code fileb://deploy/cloudfront/functions/terminal-request.js
   aws cloudfront create-function --name gatu-terminal-response --function-config Comment="sairn route marker",Runtime=cloudfront-js-2.0 --function-code fileb://deploy/cloudfront/functions/terminal-response.js
   aws cloudfront publish-function --name <name> --if-match <etag>
   ```
6. **策略**：
   ```bash
   node --experimental-strip-types deploy/cloudfront/response-headers-policies.mjs --network mainnet > /tmp/rhp-mainnet.json
   # 对数组中的每个策略：aws cloudfront create-response-headers-policy --response-headers-policy-config file://<单个策略 JSON>
   node deploy/cloudfront/distribution-config.mjs --api-origin-request-policy-config > /tmp/orp.json
   aws cloudfront create-origin-request-policy --origin-request-policy-config file:///tmp/orp.json
   node deploy/cloudfront/distribution-config.mjs --api-cache-policy-config > /tmp/api-cache.json
   aws cloudfront create-cache-policy --cache-policy-config file:///tmp/api-cache.json
   ```
7. **分发**（主网、测试网各一个，共用 S3 桶与 Lambda）：
   ```bash
   node deploy/cloudfront/distribution-config.mjs --network mainnet --alias app.sairn.ai \
     --certificate-arn <arn> --bucket-domain gatu-terminal-2026.s3.ap-northeast-1.amazonaws.com \
     --s3-oac <id> --lambda-url-domain <xxx>.lambda-url.ap-northeast-1.on.aws --lambda-oac <id> \
     --api-origin-request-policy <id> --api-cache-policy <id> --policy-base <id> --policy-trade <id> --policy-join <id> --policy-chart <id> \
     --function-request <arn> --function-response <arn> > /tmp/cf-mainnet.json
   aws cloudfront create-distribution --distribution-config file:///tmp/cf-mainnet.json
   ```
8. **首次发布**：
   ```bash
   pnpm build
   node deploy/cloudfront/deploy.mjs sync --bucket gatu-terminal-2026 --execute
   node deploy/cloudfront/deploy.mjs invalidate --distribution <id> --execute
   ```
8b. **挂别名与证书**（证书 `ISSUED` 之后、切 DNS 之前，顺序不能颠倒——2026-09-15 曾先切 DNS，用户在这段时间里看到的是证书不匹配错误）：`node deploy/cloudfront/deploy.mjs aliases --distribution <mainnet-id> --alias app.sairn.ai --certificate-arn <arn> --execute`，测试网同理；命令读取现行配置、只改 `Aliases` 与 `ViewerCertificate`（`sni-only`、`TLSv1.2_2021`），`update-distribution` 后等待 `Deployed`（约 3–5 分钟）。
9. **切换前验证**（分发 `Deployed` 后，DNS 未改）：用 `curl --resolve app.sairn.ai:443:<分发 IP>` 逐项检查，或临时把本机 hosts 指向分发后运行 `node deploy/cloudfront/deploy.mjs verify --origin https://app.sairn.ai --network mainnet`。特别确认畸形 `/join/%` 的响应状态，以及 `/api/geo` 在真实公网 IP 下返回 200。
10. **切换 DNS**（已完成，2026-09-15）：Cloudflare 把 `app.gatu.ai`、`testnet.gatu.ai` 改为 CNAME 到各自分发（DNS-only）。2026-10-02 起两个分发的别名换成 `app.sairn.ai`、`testnet.sairn.ai`，见[切换方案](../../docs/sairn-domain-cutover-plan.md)。
11. **退役 EC2**（已完成，2026-09-17）：发布 p21 后由用户停机 `i-058ca09d0533fc11d`；`deploy/deploy.sh` 及其 Caddy/systemd 文件先转为历史资料，并于 2026-09-18 从仓库移除（提交 `5d393572` 仍保留原文）；CI 不再校验 Caddyfile。回滚不再有 EC2 路径，做法见下文「回滚」。

## 命令输入与演练

- `--execute`、`--skip-probe` 和三个 `--allow-…` 只接受裸旗标。带值选项支持 `--参数 值` 与 `--参数=值`，值不能为空或是下一个旗标。只有 `reupload --only` 和 `aliases --alias` 可重复。命令拒绝不适用的选项、缺少的必需参数和重复的单值参数。`--origin` 只接受绝对 HTTP(S) origin，可带端口和末尾的 `/`。这些检查都在读取 AWS 身份（`sts get-caller-identity`）之前完成。2026-11-19 之前的脚本把 `--execute=false` 和 `--allow-…=false` 当作已给出，现在这类写法直接报错。
- `sync`、`reupload`、`invalidate`、`aliases`、`functions`、`lambda` 不带 `--execute` 时只读本地输入并打印计划，不发 HTTP 或 AWS 请求，不生成文件。`aliases` 执行时才读分发配置和 ETag、写配置 JSON（只新建、不覆盖已有文件，权限 `0600`；同名文件已存在时直接报错且不删除它；自己写成的文件在 `update-distribution` 返回后无论成败都删除）；此前它的演练会读取线上配置并把待提交的 JSON 留在临时目录，现在不再这样，需要预览时自己用 `aws cloudfront get-distribution-config` 读取。`functions --origin` 演练只检查本地源码和构建，执行时才采样线上页面、读取 LIVE 函数并写入生成文件。`lambda` 演练检查入口和输出目录，执行时才生成 ZIP。
- `check-lambda` 只查本地文件。`verify` 是联网验收命令，直接请求 `--origin`，不接受 `--execute`。按本地壳检查所有列出的同源启动资源，包括脚本、样式、字体、桌面和移动的专属清单、图表预取和存在时的语言目录清单。验收要求至少 20 个不同的 `modulepreload`，核对这些资源及 `sw.js` 的 HTTP 状态、MIME（`.js` 接受 `text/javascript`、`application/javascript`，`.css` 为 `text/css`，`.woff2` 为 `font/woff2`，`.html` 为 `text/html`；2026-11-12 线上实测即为这些值）、与 `objectCacheControl` 相同的缓存头和 SHA-256。`build-meta.json` 按完整 JSON 对象比较，包括测试网开关。地区验收单列签名 POST 的 HTTP 200 和是否取得结构有效的决定，`allowed` 与 `blocked` 都是有效决定，`unavailable` 令整体验收失败。

## 日常发布

```bash
pnpm build && pnpm --filter @sairn/terminal build:lambda
node deploy/cloudfront/deploy.mjs functions --execute --origin https://app.sairn.ai
node deploy/cloudfront/deploy.mjs lambda --function-name gatu-terminal-api --origin https://app.sairn.ai --execute
# --allow-… 按本次构建的 build-meta.json 填写（sync 双向核对）；三个闸门自 2026-10-11 起默认全开
node deploy/cloudfront/deploy.mjs sync --bucket sairn-terminal-2026 \
  --allow-sponsored-mainnet-deposits --allow-mobile-pairing --allow-mainnet-card-funding --execute
node deploy/cloudfront/deploy.mjs invalidate --distribution ENSQPU35TE25 --execute
node deploy/cloudfront/deploy.mjs invalidate --distribution E25Q52RZGW9P4Q --execute
node deploy/cloudfront/deploy.mjs verify --origin https://app.sairn.ai --network mainnet
node deploy/cloudfront/deploy.mjs verify --origin https://testnet.sairn.ai --network testnet
```

### 发布闸门

会暴露资金或凭证路径的构建开关，上传时由 `--allow-…` 参数再确认一次；只在 `apps/terminal/.env.local` 里打开不算确认。**现行规则（运营方 2026-10-11 决定，取代下表「何时可以打开」里作为发布前提的验收条件）：三个闸门默认全开，发布前不再逐次询问运营方，发布人员直接带上全部三个 `--allow-…` 参数；只有运营方明确要求关闭某个闸门时才改。下表的验收条件保留为上线后仍要完成的验收事项，不再阻断发布。**构建把实际生效的值写进 `build-meta.json`（`cctpDeposits`、`mobileSync`、`privyFiatFunding`，与应用运行时用同一个解析函数），`sync` 读的是构建产物而不是环境文件，所以构建之后再改环境文件不会影响判断。

| 闸门 | `build-meta.json` 字段 | 确认参数 | 何时可以打开 |
| --- | --- | --- | --- |
| 主网赞助充值 | `cctpDeposits.mainnetSponsoredWallet` | `--allow-sponsored-mainnet-deposits` | 见 [CCTP 充值](../../docs/cctp-deposits.md) 的发布模式 |
| 移动配对 | `mobileSync.enabled`（2026-09-24 之前的构建为 `importFromQr` 或 `createAndReveal`，两种形状都能读） | `--allow-mobile-pairing` | 原前提（自 2026-10-11 起不再阻断发布，见上）：[真机清单](../../docs/mobile-phone-access-device-validation.md) 记录完成；清单仍待在已发布构建上记录 |
| 主网银行卡入金 | `privyFiatFunding.mainnet` | `--allow-mainnet-card-funding` | 原前提（自 2026-10-11 起不再阻断发布，见上）：仅在[上线验收清单](../../docs/privy-card-funding-launch-checklist.md)的前两个阶段全部通过之后（[ADR 0034](../../docs/adr/0034-privy-card-funding.md)「上线前提」）：Privy 控制台开启入金方式、审阅后的法律文本已发布、新的响应函数（含 Stripe 的 CSP 来源）已用 `functions --execute` 发布、本地的沙盒与最低金额真实购买已通过、只打开测试网开关的沙盒发布已在测试网站点验收。2026-10-03 的 p24b 是运营方知情后跳过前两个阶段打开两网开关的，见[发布记录](../../docs/work-memory/sessions/2026-10-03-cloudfront-release-p24b.md) |
| AI 交易（确认链接，阶段 1） | `agents.enabled` | `--allow-ai-trading` | 默认关闭，没有包含在上面「默认全开」的决定里；打开前由运营方另行批准（[ADR 0065](../../docs/adr/0065-agents-entry-and-confirm-link.md)）。p46（2026-12-18）是运营方单独批准的一次例外：验收没有做完就打开了，见[发布记录](../../docs/work-memory/sessions/2026-12-18-cloudfront-release-p46.md)。那次批准只覆盖 p46，规则没有变：之后的发布在验收通过、运营方明确决定打开之前仍按[工作手册](../../docs/agent-handbook.md)第 8 节把开关写成空值（线上的入口会随之消失）；验收未完成而要继续开放，需要运营方再次明确批准 |
| 本机执行器连接（阶段 2a） | `agents.autoEnabled` | `--allow-ai-auto-trading` | 还需要 `agents.enabled`。两网共用同一构建，须先征得运营方明确同意。开启后主网（7 天）和测试网（30 天）同时在 `/api-wallet` 开放[连接本机执行器](../../docs/adr/0074-sairn-executor-approval.md)，主钱包须逐次审核授权。p46 的批准不覆盖它，p46 构建里它是关闭的。关闭不影响查看和撤权，也不会停止已获授权的独立程序。先验证网页开关和入口，再交付配套命令行。 |

规则是双向精确匹配：构建打开了闸门而没有带参数，拒绝；带了参数而构建没有打开，也拒绝（说明运营方以为在发的版本和实际产物不一致）；`build-meta.json` 没有前三个闸门的字段（旧构建）同样拒绝，需用当前源码重新构建；没有 `agents` 字段的构建早于这个功能，按关闭处理，所以仍能回滚到它。`sync` 每次都会打印一行 `release gates: …`；不带 `--execute` 的演练只给出警告。`verify` 会比较线上与本地构建的全部公开字段。测试网的两个充值开关与测试网银行卡入金开关参与比较，`sync` 无需为这三个测试网开关传确认旗标。

未从旧 EC2 校验器移植的部分：`VITE_PRIVY_APP_ID` 非空、`VITE_HYPERLIQUID_TESTNET` 为空、禁止 `.env.production*` 这几条（`VITE_HYPERLIQUID_AGENT_NAME` 自 ADR 0038 起不再存在）属于环境文件拼写检查而不是暴露确认；其中「哪个文件生效」已由读取构建产物覆盖，其余仍靠发布前人工核对 [`env.build.example`](../env.build.example)。

顺序说明：CloudFront 函数最先发布，因为新页面的内联脚本哈希必须先进入线上策略（`sync` 会核对，见 4c），失效完成前的旧页面由函数里保留的上一版集合覆盖；Lambda 先于静态文件更新，因为新壳可能依赖新的 API 行为；Lambda 的更新一完成就对两个网络生效（两站共用一个函数），所以 `lambda` 在 `wait function-updated` 之后立即经站点探活 `/api/health` 与 `/api/geo`，失败时先按提示用上一版发布工作树的 `dist-lambda` 重传，不要继续 `sync`；`sync` 从不删除旧对象，正在打开旧壳的浏览器仍能取到旧资源；`invalidate` 用 `/*` 是为了让 `no-cache` 的壳与文档页立即刷新，资源本身是内容哈希不受影响。

每次发布在两网 `verify` 之后再运行 `node apps/terminal/tests/browser/csp-coverage.mjs https://app.sairn.ai`，并完整阅读它的步骤与违规统计。构建放在仓库外的独立工作树里，`apps/terminal/.env.local` 只软链、不读取，所有开关在命令行显式写出，这样产物不依赖开发机的本地开关；具体做法与每次发布的取值见 [Agent 工作手册](../../docs/agent-handbook.md)第 8 节和工作记忆里的发布记录。

## 更新失败后的核对与恢复

- `functions`：两份源码、本次构建的哈希与（执行时）线上函数和采样页面都准备好之后，才按请求函数、响应函数的顺序更新并发布。某一步失败时，报错列出本次已返回成功的发布、失败的函数与步骤（`describe-function`、`update-function`、更新后的 `describe-function`、`publish-function`）、读到的 ETag 和计划发布代码的 SHA-256：`update-function` 失败时该函数 DEVELOPMENT 的代码状态未知；`publish-function` 失败时 LIVE 是否已是新代码未知。此时不要继续 `lambda` 或 `sync`；需要确认时用 `aws cloudfront get-function --name <函数> --stage LIVE <文件>` 取回代码比对 SHA-256。确认没有别的发布在改这两个函数后，原样重跑同一条 `functions` 命令：同一构建再次发布时线上的 PREVIOUS 集合保持不变（`rotateScriptHashes`）。
- `lambda`：zip 失败时没有尝试更新，修好后重跑。`update-function-code` 失败时更新可能已经生效（命令报错不代表 AWS 没有接受）；`wait function-updated` 失败（等待器每 5 秒查一次、60 次后以 255 退出）时更新请求已返回成功但没有确认完成。两种情况都不探活，报错给出本地 zip 的 `CodeSha256`（与 Lambda 返回的格式相同，SHA-256 的 base64）和只取状态字段的查询命令 `aws lambda get-function-configuration --function-name <名> --query "{Version: Version, RevisionId: RevisionId, CodeSha256: CodeSha256, State: State, LastUpdateStatus: LastUpdateStatus, LastUpdateStatusReason: LastUpdateStatusReason}"`；不带 `--query` 会打印环境变量（含 IPdata 密钥）。`CodeSha256` 相同说明 `$LATEST` 已是这个包。`LastUpdateStatus` 不再是 `InProgress` 后原样重跑同一条 `lambda` 命令，它会重新上传、等待并探活；`Failed` 时看 `LastUpdateStatusReason`。
- 探活失败的处理不变（[ADR 0051](../../docs/adr/0051-release-script-rollback-and-lambda-probe.md)）：两个网络已经在用这个包，停下，不要继续 `sync`，先用报错里的命令重传上一版的包，再看失败明细（`/api/geo` 也可能是 IPdata 自身故障）。

## 回滚

**状态：没有演练过。** 下面的步骤按 2026-11-12 的脚本（[ADR 0051](../../docs/adr/0051-release-script-rollback-and-lambda-probe.md)）读码整理，上传规则只在不触网的测试里验证过（内存桶模拟 `aws s3 sync` 的跳过规则）。第一次真实回滚时逐步核对输出，并把结果写进发布记录。

回滚目标是上一版保留的发布工作树（`gatu-release-pNN`，见 [Agent 工作手册](../../docs/agent-handbook.md)第 8 节）里**已经构建好的产物**：不要在里面重新 `pnpm build`，重新构建会改变内联脚本哈希与构建身份。命令用**当前检出里的脚本**运行，经参数指向旧产物：旧工作树里的 `deploy.mjs` 是旧版本，对大小相同的壳与 `build-meta.json` 会跳过上传并报成功（2026-11-12 审查 P1-2），旧版的 `lambda` 还会打印函数的环境变量。下面以 `OLD` 表示旧工作树的绝对路径，`--allow-…` 按 `OLD` 的 `build-meta.json` 写（`sync` 会双向核对）。

```bash
OLD=/path/to/gatu-release-pNN
node deploy/cloudfront/deploy.mjs functions --execute --origin https://app.sairn.ai \
  --public-dir "$OLD/apps/terminal/.output/public" --functions-dir "$OLD/deploy/cloudfront/functions"
node deploy/cloudfront/deploy.mjs lambda --function-name gatu-terminal-api --origin https://app.sairn.ai \
  --lambda-dir "$OLD/apps/terminal/dist-lambda" --execute
node deploy/cloudfront/deploy.mjs sync --bucket sairn-terminal-2026 --public-dir "$OLD/apps/terminal/.output/public" \
  --allow-sponsored-mainnet-deposits --allow-mobile-pairing --allow-mainnet-card-funding --execute
node deploy/cloudfront/deploy.mjs invalidate --distribution ENSQPU35TE25 --execute
node deploy/cloudfront/deploy.mjs invalidate --distribution E25Q52RZGW9P4Q --execute
node deploy/cloudfront/deploy.mjs verify --origin https://app.sairn.ai --network mainnet --public-dir "$OLD/apps/terminal/.output/public"
node deploy/cloudfront/deploy.mjs verify --origin https://testnet.sairn.ai --network testnet --public-dir "$OLD/apps/terminal/.output/public"
```

- `functions`：用旧构建的内联脚本哈希作 CURRENT，线上（要撤下的版本）的 CURRENT 作 PREVIOUS，再加上 `--origin` 抓到的正在服务的页面哈希，所以撤下的页面在失效完成前仍被允许；函数源码取自旧工作树。渲染结果写到旧工作树的 `.output/edge/terminal-response.js`。只适用于带哈希槽位的函数（4c 之后的构建）。
- `lambda`：上传旧工作树的 `dist-lambda/index.mjs`，打包前检查输出目录与入口都没有拆出的块，更新后立即探活。
- 产物目录的绝对路径不能含 `*`、`?`、`[`、`]`：AWS CLI 把每个过滤器拼在源目录后面再匹配，目录名里的这些字符会让 `--exclude "*"` 失效。
- Service Worker 随回滚降级：`sw.js` 属于无条件写回的文件，回滚到 v11 之前的版本（p41 及更早）会把线上 worker 换回 v10。v10 激活时只清理它认识的前缀，`assets-v11` 会留在已装过 v11 的设备上（两个版本的启动文件加按需加载的分块，数 MB），没有代码再读它，也不会给出旧内容，只占站点配额；再次发布 v11 时它被直接复用并对账。可以接受这段残留；如果要撤的正是 v11 worker 本身，应发布一个版本号更高、清理名单含 `assets-` 的 worker，而不是长期停在 v10。
- `sync`：旧产物里按路径判为 `immutable` 的文件桶里都还在（`sync` 从不删除），会被跳过；其余文件、六个遗留法律页、`build-meta.json` 与 `_shell.html` 都用 `aws s3 cp` 无条件写回，最后逐字节核对壳与 `build-meta.json`。撤下版本新增的哈希资源留在桶里，没有页面再引用它们。
- `reupload` 不能用于回滚：它只在桶内复制、重写元数据，从不上传本地文件。
- 只回滚 Lambda（例如 `lambda` 的探活失败）时只跑第二条命令，`OLD` 是上一版的发布工作树。
- 退回旧账号（2026-11-30 迁移之后，旧账号的两条分发仍启用、内容是 p42、没有别名）不是上面的步骤：用旧账号里有 `cloudfront:UpdateDomainAssociation` 与 `cloudfront:UpdateDistribution` 的身份把域名移回 `ET9CNVE6L1GWN` / `E3Q2SAX402CR9F`（`gatu-edge` 没有这两项权限），先把 Cloudflare 的 `_app` / `_testnet` TXT 改成旧分发的 `*.cloudfront.net` 域名，移回后再把 `app` / `testnet` 的 CNAME 改回旧分发（[ADR 0061](../../docs/adr/0061-terminal-hosting-new-aws-account.md)）。
- 未核对的路径：跨 [ADR 0020](../../docs/adr/0020-legal-pages-in-app-shell.md) 之前版本的回滚（旧构建自带法律页，请求函数也不同），以及按 S3 对象版本恢复（桶是否开启了版本控制，本次没有核实）。

## Lambda 输出与 IPdata 密钥

2026-11-12 之前，`lambda --execute` 让 `update-function-code` 的应答直接进入终端，应答里有函数的 `Environment.Variables`，其中包括 `IPDATA_API_KEY`。p41 的发布日志里出现过这一段（当场已从日志删除）；**此前各次发布的日志、终端回滚记录与会话记录也可能含有这个密钥**。是否轮换 IPdata 密钥由运营方决定，轮换要在 IPdata 控制台与 Lambda 配置里完成，不属于发布脚本的职责。现在的脚本只打印 `Version`、`CodeSize`、`CodeSha256`、`State`、`LastUpdateStatus`（ADR 0051 决策 4），其余直接打印应答的命令已逐个核对，不含密钥。

### 按 IP 限制地区查询（可选，运营方在控制台操作）

`/api/referral-geo` 每次请求都会消耗一次 IPdata 查询，`/api/geo` 按 IP 缓存成功结果 10 分钟（每个执行实例各自缓存）。Lambda 里的限流按执行实例计，拦不住持续刷接口的人，额度用完后新访客的地区会变成无法验证、不能开仓。先在 IPdata 控制台看套餐额度、日常用量和超额后的行为；额度宽裕或超额可计费时可以不做下面这一步。

1. 在 `us-east-1` 建一个 CloudFront 用的 web ACL，默认动作 Allow，关联两个终端分发。
2. 规则一：速率规则，动作 Block，范围限定为 URI 路径完全等于 `/api/referral-geo`，按 IP 聚合，5 分钟 20 次（形状参照 `deploy/remote-mcp/config.mjs` 的 `createRateRule()`）。规则二可选：路径 `/api/geo`，5 分钟 300 次。
3. 先用 Count 观察几天，再改成 Block。被拦的请求得到 403：`/api/geo` 的 403 显示为「地区无法验证」，交易停用，页面每 5 至 60 秒自动重查；`/api/referral-geo` 的 403 只让那一次推荐或质押操作失败。
4. 记下 ACL 的 ARN。日常发布与 `aliases` 命令不会改动它；**重建分发后要重新关联**，因为 `distribution-config.mjs` 创建分发时 `WebACLId` 为空。

费用（2026-12-27 查 AWS 价目）：一条规则到 2027 年 1 月底约每月 6 美元，之后约每月 14.60 美元，另加每百万请求 0.60 美元，按两个分发的全部请求计。限制：它按单个地址限流，挡不住大量地址或轮换的 IPv6 网段；真正封顶只能靠套餐或超额设置。

## 与已退役 EC2 部署的差异

- 移动配对已改为纯客户端片段信封传输（[ADR 0015](../../docs/adr/0015-link-device-alignment.md) D7 方案 B），不再有票据端点：viewer-request 函数对 `/mobile-agent-sync-ticket*` 直接返回 404，Lambda 不再接收该路径，`build-meta.json` 的 `mobileSync` 只保留一个 `enabled` 开关（ADR 0015 D8）。`VITE_MOBILE_PAIRING_ENABLED` 自 p30 起按运营方决定在生产构建中打开（见「发布闸门」），真机清单仍待记录。
- `verify_geo_provider` 的等价检查是 `deploy.mjs verify` 的 geo 项：它从执行机的公网 IP 发起，要求 200、两位国家码及布尔型 `proxy` 和 `tradeRestricted`。
- referral 深链的标记从 HTML meta 变为 `x-sairn-route` 响应头；客户端路由仍在水合后写入 meta。
- 错误上报进入 Lambda 的 CloudWatch 日志：`release` 与 `build` 是服务端自己的构建，`clientRelease` 是出错页面的发布标识（2026-12-27 之前打开的页面没有这个字段）。堆栈位置写成 `asset:<哈希>:<行>:<列>`，在该发布的 `.output/public/assets` 或 S3 的 `assets/` 里按哈希找到文件（旧文件不会删除）；生产构建没有 source map，指向的是压缩后的代码。只回滚 Lambda 时，新页面的报告会因为多出的字段被拒收，用户无感；`/api/leaderboard` 的缓存是每个执行实例内存级的。
