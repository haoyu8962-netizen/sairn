<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-website-new-aws-account",
  "date": "2026-12-08",
  "title": "sairn.ai 无法访问的排查与官网迁到新 AWS 账号",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting", "brand-identity"],
  "summary": "sairn.ai 与 www 因旧账号官网分发不再解析、gatu-edge 密钥失效而无法访问；官网在新账号重建（桶 sairn-website-2026、分发 EVSL4VJHU5OAX、改写函数入库、新证书），快照刷新后首页去掉已改归股票的 io:ANTH。2026-12-08 新分发接管 sairn.ai 与 www，发布后检查通过。",
  "thread": null,
  "baseCommit": "35cb02cbd8aaca44ff22d46b3b3552255a29dc3d",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0064-website-hosting-new-aws-account.md" },
    { "path": "deploy/website/README.md" },
    { "path": "deploy/website/functions/website-rewrite-index.js" }
  ],
  "supersedes": []
}
-->
# sairn.ai 无法访问的排查与官网迁到新 AWS 账号

## 背景与范围

2026-12-08 运营方报告 `https://sairn.ai/` 无法访问。本记录与工作同步写成（Claude Code 桌面会话，`thread` 无可核对的 ID）。范围：排查原因；按运营方决定把官网迁到终端所在的新账号（[ADR 0064](../../adr/0064-website-hosting-new-aws-account.md)）；为通过构建而做的官网内容更新。终端资源没有改动。

## 结论与依据

观察（2026-12-08 约 16:00 UTC+8，本机经代理，DNS 结论取自权威服务器与公共 DoH）：

- Cloudflare 权威（`holly` / `lakas`）：apex 无 A/AAAA/CNAME 答案（NOERROR，0 条）；`www` → `d1bgo95x2hobvu.cloudfront.net`；`app`、`testnet` 指向新账号分发并返回 200。域名 ACTIVE，到期 2028-10-01，MX/SPF 在。
- `dns.google` 与 CloudFront 权威对 `d1bgo95x2hobvu.cloudfront.net` 不返回地址；终端的 `d3idsvlvd8t9ih.cloudfront.net` 正常返回四个地址。
- `gatu-edge`：`sts get-caller-identity` 与 CloudFront 调用返回 `InvalidClientTokenId`，S3 返回 `InvalidAccessKeyId`（密钥不存在）。
- Chrome：两个主机名都显示浏览器错误页；控制台里的新账号只有两条终端分发。

推断（未核实）：旧账号被关闭或暂停，或其资源与密钥被删除。仓库里没有相关记录。运营方决定不查旧账号，直接迁移。

迁移中的决定与理由见 ADR 0064。内容方面，`markets:snapshot` 报告 `io:ANTH` 改归 `stocks`、`xyz:OURA` 下架；运营方选择删去 ANTH（另一选项是改作股票卡片）。

## 验证与限制

已执行（新账号，`sairn-bootstrap`，每项经运营方批准）：

| 步骤 | 结果 |
|---|---|
| ACM `request-certificate`（`sairn.ai`、`www.sairn.ai`） | `297528c9…`；Cloudflare 加两条验证 CNAME（DNS only）后 `ISSUED` |
| 桶 `sairn-website-2026` | 公共访问全阻止、`BucketOwnerEnforced`、版本控制开启、SSE-S3；桶策略只允许 `EVSL4VJHU5OAX` |
| 函数 `sairn-website-rewrite-index` | `test-function`：`/risk`、`/risk/` → `/risk/index.html`，`/` → `/index.html`，`/_astro/a.css` 不变；已发布 LIVE |
| OAC `sairn-website-oac` | `ERYVFWQZ088N9` |
| 分发 `EVSL4VJHU5OAX` | 先以默认域名 `Deployed`（桶为空时 403） |
| 上传构建产物（三个缓存分组） | 默认域名：`/`、`/risk`、`/risk/` 200，`/nope` 404；woff2 为 `font/woff2`、immutable |
| Cloudflare：apex 与 `www` CNAME 改指 `d39xq0rqno0bb9.cloudfront.net`（DNS only） | 两条均显示「DNS 记录更新成功」；公共 DoH 解析到新分发 |
| `update-distribution` 挂两个别名 | 两次 `CNAMEAlreadyExists`（第一次指 DNS 仍指旧分发，DNS 改后变为「已关联到其他资源」）；`list-domain-conflicts` 显示 apex 仍在旧账号的 `…P3T7M3G` |
| 证书先挂到分发（无别名），再 `update-domain-association` | `www.sairn.ai` 凭 CNAME 移动成功；apex 报 `Could not verify Domain Name ownership` |
| Cloudflare TXT | 先误建在 apex 上（输入 `_sairn.ai` 被当作 apex），改名为 `_.sairn.ai`（AWS 文档的 apex 格式）；约 2 分钟后 apex 移动成功 |
| 部署完成后的「发布后检查」（经 `--resolve` 指到公共 DoH 给出的地址） | `/`、`www`、`/risk`、`/risk/`、`favicon.ico`、`og-website-1200x630.png`、`robots.txt`、`sitemap-index.xml` 200；`/nope-404`、`/blog/welcome/` 404；`_astro/*.css` `public,max-age=31536000,immutable`，HTML `no-cache`；证书 SAN 为 `sairn.ai`、`www.sairn.ai` |

本地检查（工作树，基线 `35cb02cb` 加本任务改动）：`pnpm test:cloudfront` 129 通过；`pnpm --filter @sairn/website test` 106 通过；`build` 成功；`test:dist` 初次 9 项因写死 ANTH / 十张卡片 / OURA 失败，改为从 `FEATURED_MARKETS` 推导、按股报价改用合成样例后 95 项通过。`pnpm memory:test` 通过；`pnpm memory:check` 因已有记录引用本工作树未拉取的图表库而失败，与本任务无关。

未做：浏览器里打开线上页面（本机 DNS 经代理，检查用 curl 完成）；Safari/Firefox、真机；社交卡片抓取。旧账号不再核实（运营方 2026-12-08 决定忽略）。

## 后续与替代关系

进度：全部完成（见上表）。Cloudflare 上留下的 `_.sairn.ai` TXT 只用于这次移动，可由运营方决定是否删除；两条 ACM 验证 CNAME 要保留，证书续期依赖它们。

后续事项：

1. 把官网桶与分发的发布权限补进 `sairn-edge-release-policy.json`，由运营方应用；之后官网发布不再用 `sairn-bootstrap`。
2. 官网响应头策略（[官网重建规划](../../website-rebuild-plan.md)第 17 节）仍待批准。
3. 旧账号：运营方 2026-12-08 决定不再使用、不再追查，不列为后续事项。两个别名已移到新分发，旧分发无法再占用它们。
4. 按股报价（`quotedPerShare`）路径目前只有合成测试样例，没有线上数据。

替代关系：`deploy/website/README.md` 里 `gatu-dist-2026`、`EP2DIBP3T7M3G`、`gatu-edge` 的发布说明被本次替代；ADR 0061 决策 6「官网不迁」由 ADR 0064 接续。
