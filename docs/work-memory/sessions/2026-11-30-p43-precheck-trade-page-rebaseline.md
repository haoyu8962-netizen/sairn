<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-30-p43-precheck-trade-page-rebaseline",
  "date": "2026-11-30",
  "title": "p43 发布预检与交易页重定基线",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方要求把新版本部署到生产（p43）。在发布工作树按发布配置构建 main 9710733e，预检停在 trade-terminal-page：131,687，比基线多 4,009，超出 4,000 的允许增量 9 字节。运营方选「先重定基线」。成对协议构建 PR #46 前后（21729a45 与 9710733e）显示 #46 没有让交易页变大（关 −14、开 0）；超出来自发布配置比协议构建多的 157 字节，而 main 自 11-28 起余量已小于这个差。把基线加 260（127,678 → 127,938），协议构建余 400 / 408，p43 预检构建余 251。没有发布。",
  "thread": null,
  "baseCommit": "9710733e",
  "commits": [],
  "sources": [
    { "path": "docs/terminal-performance-baseline.md" },
    { "path": "scripts/check-client-bundle-budget.mjs" },
    { "path": "docs/agent-handbook.md" },
    { "path": "docs/work-memory/sessions/2026-11-15-p42-precheck-trade-page-rebaseline.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/46" }
  ],
  "supersedes": []
}
-->
# p43 发布预检与交易页重定基线

## 背景与范围

同步记录，未取得任务标识。2026-11-30（UTC+8）。终端刚迁到新 AWS 账号（迁移记录 `2026-11-29-aws-account-migration-readiness.md` 与 ADR 0061 随 PR #48 合入），线上仍是 p42。运营方要求「把新版本部署到生产环境」，即发布 `main`（含 PR #46 的视觉第二批）。本记录覆盖预检与重定基线，不含发布本身。

## 结论与依据

**发布预检（不通过）。** 仓库外新建发布工作树 `~/我的项目/sairn-release-p43-1130`，检出 `9710733e`，`apps/terminal/.env.local` 只软链、未读内容；Node 22.15.0、pnpm 10.21.0 按锁文件安装（35.7 s），`pnpm chart:fetch` 装入 1163 个文件。开关与 p42 相同（配对开，主网赞助充值开，测试网外部钱包开、测试网赞助关，两网银行卡入金开，`VITE_HYPERLIQUID_TESTNET` 为空），`SAIRN_RELEASE_ID=cloudfront-2026-11-30-p43`。`pnpm build` 在预算检查处以 1 退出：`trade-terminal-page` 131,687，+4,009，超 9 字节；其余预算通过（数字见性能基线文档新节）。`build:lambda` 退出 0。

**运营方决定。** 给出「先重定基线 / 先削减体积」两个选项后，运营方回复「先重定基线」。

**成对协议构建。** 两个干净的分离工作树 `~/我的项目/sairn-rb-base`（`21729a45`，PR #46 之前）与 `~/我的项目/sairn-rb-head`（`9710733e`），无 `.env.local`，同一固定身份，`NITRO_PRESET=node-server`，配对关、开各一次并跑 `perf:startup`，八步全部退出 0。`trade-terminal-page`：关 131,552 → 131,538（−14），开 131,530 → 131,530（0）。#46 让总量与静态启动变小（Inter 字体移出样式表）。发布配置比同提交的配对开协议构建多 157 字节；`main` 的协议余量只剩 140（关）/ 148（开）。

**改动。** `scripts/check-client-bundle-budget.mjs` 把 `trade-terminal-page` 基线加 260 到 127,938，允许增量不变；性能基线文档新增「Trade-page re-baseline before release p43」一节写读数、命令、理由与局限。用改后的脚本检查预检产物，退出 0（余 251）。

## 验证与限制

- `node --test scripts/check-client-bundle-budget.test.mjs`：19/19 通过（Node 22.15.0）。
- 构建脚本、全部日志与各次的客户端资源副本在分支工作树 Git 忽略的 `.worklog/2026-11-30/p43-trade-page-rebaseline/`。
- +260 是给发布配置留的余量，不是某次代码改动的实测增长；之后让交易页变大的改动仍要自己成对测量。
- 251 是 `9710733e` 一次预检构建的读数；正式发布从合入本改动后的提交构建，身份不同。
- 没有做浏览器计时、真机或真实钱包验收；没有发布。

## 后续与替代关系

- 本 PR 与 PR #48 合入 `main` 后，在发布工作树切到新的 `main` 重新做发布构建与预检（总量余量 ≥ 1,000，其余 ≥ 200），通过后用 `sairn-edge` 按手册第 8 节发布 p43、打 `cloudfront-2026-11-30-p43` 标签并写发布记录。
