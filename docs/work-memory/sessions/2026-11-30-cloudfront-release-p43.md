<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-30-cloudfront-release-p43",
  "date": "2026-11-30",
  "title": "CloudFront 生产发布 p43（迁到新 AWS 账号后的第一次发布）",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "运营方要求把新版本部署到生产，并批准合并 PR #48（新账号发布配置）与 #49（交易页重定基线）。两个 PR 的 CI 都通过，以合并提交合入，main = 13ec6b9d。在发布工作树按发布配置构建这个提交，预检通过（总量余 4,813，trade-terminal-page 余 248），同一份产物用新的 sairn-edge 发布身份直接发布为 cloudfront-2026-11-30-p43（三闸门全开）：functions → lambda（新账号版本 1，探活通过）→ sync（1,667 次上传）→ 两次失效 → verify。verify 主网与测试网各有一次全部通过（17/17、18/18），其余几次各有一项 10 秒无应答，每次不同项，curl 直取正常，判为本机网络慢。csp-coverage 没有跑，改用 Chrome 打开 /trade/BTC 核对。标签已推送。真机与真实钱包验收没有做。",
  "thread": null,
  "baseCommit": "0f451e13",
  "commits": ["b2758d7c", "13ec6b9d"],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-11-30-p43-precheck-trade-page-rebaseline.md" },
    { "path": "docs/work-memory/sessions/2026-11-29-aws-account-migration-readiness.md" },
    { "path": "docs/adr/0061-terminal-hosting-new-aws-account.md" },
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/48" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/49" },
    { "url": "https://app.sairn.ai/build-meta.json" }
  ],
  "supersedes": []
}
-->
# CloudFront 生产发布 p43

## 背景与范围

同步记录，未取得任务标识。时间都是 UTC+8，2026-11-30。终端已在当天 16:36 迁到新 AWS 账号，见[迁移记录](2026-11-29-aws-account-migration-readiness.md)与 [ADR 0061](../../adr/0061-terminal-hosting-new-aws-account.md)，当时线上内容仍是 p42。之后运营方的决定依次是：

1. 运营方说「建 `sairn-edge` 发布用户……跟着请把新版本部署到生产环境」，并亲自完成了访问密钥与本机 profile 配置。
2. 预检不通过后，选了「先重定基线」，见[预检记录](2026-11-30-p43-precheck-trade-page-rebaseline.md)。
3. 运营方说「批准合并两个」，指 PR #48 与 #49。
4. 运营方说「CI 已过，继续」。

本记录覆盖从合并 #49 到 p43 上线验证。p42 之后 `main` 上的全部提交随这次发布上线，包括 PR #46 视觉第二批、#48 新账号发布配置、#49 重定基线。

## 结论与依据

**合并。**

- PR #48 四项检查通过，以合并提交合入，锁定头提交 `fa1fd5b5`，`main` = `0f451e13`。
- PR #49 四项检查通过：两个构建作业 4m54s 与 5m50s，两片测试 5m53s 与 5m57s。以合并提交合入，锁定头提交 `b2758d7c`，`main` = `13ec6b9d`。

**预检即发布构建。**

- 环境：发布工作树 `~/我的项目/sairn-release-p43-1130` 检出 `13ec6b9d`。两个 PR 没有改锁文件，所以没有重装依赖。Node 22.15.0。
- 开关与 p42 相同；`SAIRN_BUILD_SHA=13ec6b9d…`，`SAIRN_RELEASE_ID=cloudfront-2026-11-30-p43`。
- 构建结果：`pnpm build` 与 `build:lambda` 都退出 0。467 个 chunk，无循环静态导入，预算脚本全部通过。
- 余量按各项上限减读数计算：

| 预算 | 读数 | 余量 |
| --- | ---: | ---: |
| 总量 | 3,720,189 | 4,813 |
| 静态交易启动 | 1,687,705 | 8,471 |
| 手机运行时增量 | 121,601 | 1,121 |
| 桌面运行时增量 | 209,489 | 3,194 |
| `trade-terminal-page` | 131,690 | 248 |
| `vaults-page` | 30,910 | 366 |
| `token-selector-popup` | 16,243 | 478 |

- 以上均达到手册的发布门槛：总量 ≥ 1,000，其余 ≥ 200。这份产物就是正式身份的构建，所以直接发布，没有再构建一次。
- `index.mjs` 236,016 字节。`_shell.html` 与 `assets/` 不含 `gatu.ai`。

**发布。** 全程用 `AWS_PROFILE=sairn-edge`，这是新账号里只带发布策略的身份，这次是它第一次发布。发布前只读核对了它能访问两条分发、Lambda 与桶。

- `functions --execute --origin https://app.sairn.ai`（约 21:45）：两个函数都发布到 LIVE。
- `lambda --function-name gatu-terminal-api --origin https://app.sairn.ai --execute`：新账号里的第一个版本，版本号 1，代码 49,556 字节。探活通过：`/api/health` 返回 204，`/api/geo` 返回真实结论 SG。
- `sync --bucket sairn-terminal-2026 --allow-sponsored-mainnet-deposits --allow-mobile-pairing --allow-mainnet-card-funding --execute`（结束于 21:55）：一次成功。1,667 次上传，0 次删除。报告线上边缘策略允许这次构建的 4 个内联脚本哈希，结尾为 `Release markers match the local build byte for byte: _shell.html, build-meta.json`。
- 失效（21:55:50–21:55:55），两条都已 `Completed`：
  - 主网 `ENSQPU35TE25`：`IEFVJ9P0P65CX2GNYLPJQDD4F8`
  - 测试网 `E25Q52RZGW9P4Q`：`IAMKH5EDI2SDJ0F8JLR96461Z5`

**标签。** 在 `13ec6b9d` 上打附注标签 `cloudfront-2026-11-30-p43`，说明为 `Release p43 (main 13ec6b9d)`，已推送。推送会触发 `Production Builds`。

## 验证与限制

**`verify`（约 21:58–22:02）。** 两网的 `build metadata parity` 都是 `13ec6b9d / cloudfront-2026-11-30-p43 / sponsored-mainnet-deposits=on mobile-pairing=on mainnet-card-funding=on`，壳预加载 121 条。各次结果：

| 网络 | 第 1 次 | 第 2 次 | 第 3 次 | 第 4 次 |
| --- | --- | --- | --- | --- |
| 主网 | 17/17 | 16/17（`/risk` 10 秒无应答） | 16/17（`/api/geo` 无应答） | 16/17（`vendor-icons` 资源无应答） |
| 测试网 | 17/18（`vendor-tanstack-query` 资源无应答） | 17/18（`/.env` 无应答） | 18/18 | — |

失败都是「10 秒内无应答」，而且每次落在不同项上。用 curl 直取这些路径都正常，各约 1.3–2.3 秒：
- 测试网 `vendor-tanstack-query` 资源：200；
- 两网 `/.env`：404；
- 两网 `/risk`：200；
- 主网 `/api/geo`：200。

因此判为本机到 CloudFront 的网络慢，不是发布问题。迁移当天 `csp-coverage.mjs` 在新旧分发上都超时，现象相同。这只是判断，没有在别的网络上复核。

**浏览器。** 在运营方的 Chrome 里打开 `https://app.sairn.ai/trade/BTC`，结果如下：
- `build-meta.json` 的 `release` 是 `cloudfront-2026-11-30-p43`；
- 页面已离开启动占位，订单簿与标题价格正常显示，页面由 Service Worker 控制；
- 控制台没有 CSP 拒绝或站点错误，只有 MetaMask 扩展自己的连接警告。

**未做的验证：**
- `csp-coverage.mjs` 没有跑，上面的 Chrome 检查只是它的替代，覆盖面小得多。
- 本机没有重跑全量终端 Vitest。PR #49 的两片 CI 单测在 `b2758d7c` 上通过，合并提交只多了 #48 的改动，而 #48 自己的 CI 也已通过。
- 真机与真实钱包验收、真实登录与下单、Safari、Firefox 与读屏。
- 在新账号上的回滚演练。

**其他：**
- CHANGELOG 仍在 Unreleased 下，与此前各次相同。
- 发布日志在 `~/我的项目/p43-final-*.log`，没有入库。

## 后续与替代关系

本记录不取代其他记录。

- `trade-terminal-page` 在发布配置下余 248：下一个让它变大的改动仍要先成对测量。
- 迁移记录列出的后续仍然有效：
  - Lambda 预热 Scheduler 与它的角色还没建，需要管理身份；
  - 在正常网络上重跑 `csp-coverage.mjs`；
  - 运营方在不再需要时删除 `sairn-bootstrap`；
  - 旧账号的分发保留一个发布周期作回滚；
  - 之后删除 `_app` / `_testnet` 的 TXT 记录。
- 发布工作树 `sairn-release-p43-1130` 保留到下次发布。`sairn-release-p43` 不是本次创建的，没有动。成对测量用的 `sairn-rb-base` / `sairn-rb-head` 可以删除，删除前先问运营方。
