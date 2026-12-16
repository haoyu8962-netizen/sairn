# ADR 0064：官网托管迁到新 AWS 账号

- 状态：已实施（2026-12-08）。新分发已接管 `sairn.ai` 与 `www.sairn.ai`，发布后检查通过；过程与证据见[任务记录](../work-memory/sessions/2026-12-08-website-new-aws-account.md)。
- 关联：[ADR 0061](0061-terminal-hosting-new-aws-account.md)（终端迁到同一个新账号，官网当时留在旧账号）；[官网发布手册](../../deploy/website/README.md)；[切换方案](../sairn-domain-cutover-plan.md)阶段 3（官网分发与别名的来历）。

## 背景

2026-12-08 `https://sairn.ai/` 与 `https://www.sairn.ai/` 无法访问，浏览器只显示错误页。核对结果（任务记录有逐条命令）：

- Cloudflare 上 `www.sairn.ai` 仍是指向旧账号官网分发 `d1bgo95x2hobvu.cloudfront.net`（`EP2DIBP3T7M3G`）的 CNAME，apex 是拉平到同一目标的记录；CloudFront 的权威服务器对这个分发域名已经不返回地址，所以 apex 拉平后也没有答案。
- 旧账号的发布身份 `gatu-edge` 的每个请求都返回 `InvalidClientTokenId` / 访问密钥不存在。
- `app.sairn.ai`、`testnet.sairn.ai` 在新账号，正常。

旧账号里的官网分发、桶 `gatu-dist-2026` 与函数 `gatu-rewrite-index` 都已无法访问；仓库里没有停用旧账号或下线官网的记录。旧账号是关闭、暂停还是只删了资源，没有登录旧账号就无法确认。运营方决定不再追查旧账号，直接把官网迁到终端所在的新账号。

## 目标与约束

- 尽快恢复 `sairn.ai` 与 `www.sairn.ai`，行为与旧官网一致：私有桶经 OAC 读取，目录路径补 `index.html`，403、404 → `/404.html`（状态码 404），两个主机名都直接返回 200。
- 旧桶里的内容取不回来，只能从仓库重新构建发布；构建要求行情快照不超过 7 天，所以要刷新快照并处理快照指出的问题。
- 不改动终端的任何资源；新资源用 `sairn-*` 名字，与终端沿用的 `gatu-*` 分开。
- 每一项 AWS 改动由运营方批准；Cloudflare 记录由运营方添加；仓库与记录不写账号 ID 与密钥。

## 决策

1. **新资源。** 桶 `sairn-website-2026`（`ap-northeast-1`，阻止全部公共访问，`BucketOwnerEnforced`，开启版本控制，桶策略只允许分发 `EVSL4VJHU5OAX` 经 OAC 读取）；OAC `sairn-website-oac`；函数 `sairn-website-rewrite-index`（viewer-request，`cloudfront-js-2.0`）；分发 `EVSL4VJHU5OAX`（`d39xq0rqno0bb9.cloudfront.net`）；us-east-1 证书 `297528c9…`，只覆盖 `sairn.ai` 与 `www.sairn.ai`。终端证书 `e4af8a6d…` 不动。
2. **改写函数入库。** 旧的 `gatu-rewrite-index` 源码从未入库、也已取不到，按手册记录的行为重写为 [`deploy/website/functions/website-rewrite-index.js`](../../deploy/website/functions/website-rewrite-index.js)：以 `/` 结尾补 `index.html`，最后一段没有扩展名补 `/index.html`，其余不变。测试在同目录，接入 `pnpm test:cloudfront`。
3. **分发配置与旧分发对齐。** 缓存策略用托管的 CachingOptimized（按对象的 `Cache-Control`，与手册的三个缓存分组配合）；`redirect-to-https`、压缩、HTTP/2 与 HTTP/3、IPv6、默认根对象 `index.html`；不加响应头策略，因为旧官网也没有（[官网重建规划](../website-rebuild-plan.md)第 17 节的响应头策略仍是待批准的后续事项）。
4. **先建分发、后挂别名。** 证书靠 Cloudflare 上的两条验证 CNAME 签发；签发前分发只用默认域名。旧分发仍占着两个别名，直接挂别名返回 `CNAMEAlreadyExists`，所以先把证书挂到分发上，再用 `update-domain-association` 逐个移动：`www` 的 CNAME 已指向新分发，凭它即可移动；apex 是拉平记录，不能证明归属，按 AWS 文档加 TXT `_.sairn.ai` → `d39xq0rqno0bb9.cloudfront.net`（不是 `_sairn.ai`，那个名字不在本区内），约两分钟后移动成功。
5. **内容随快照更新。** 刷新后的快照里交易所把 `io:ANTH` 从 Pre-IPO 改归股票、下架了 `xyz:OURA`，Pre-IPO 只剩 `io:OAI`。运营方选择从精选市场删去 `io:ANTH`，Pre-IPO 配额改为 1，首页主打只展示 OpenAI；`PRE_IPO_TERMS` 去掉 ANTH，`PRE_IPO_DOCS` 清空。按股报价的代码路径不再有线上数据，测试改用合成样例覆盖。

## 备选方案

- **先找回旧账号**：账号状态不明，可能要走 AWS Support，耗时不可控；运营方选择直接迁移。
- **复用终端证书或终端分发**：终端证书不覆盖 `sairn.ai`、`www`，重签会动到线上终端；官网与终端的缓存和函数完全不同，放弃。
- **ANTH 改作股票展示**：要替换已有的股票卡片，运营方选择直接删去。

## 后果与边界

- 旧官网的历史文件（2026-07 版本的 `logo.svg`、`og.png` 等）随旧桶一起没了；外部引用这些地址会得到 404。
- 新账号的发布身份 `sairn-edge` 还没有官网桶与分发的权限；在[发布身份策略](../../deploy/cloudfront/iam/sairn-edge-release-policy.json)补上并由运营方应用之前，官网发布要显式用临时管理身份 `sairn-bootstrap`。
- `gatu-edge` 与旧账号资源在仓库里的说明保留为历史，不再是发布目标。
