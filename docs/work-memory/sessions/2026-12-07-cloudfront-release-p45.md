<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-cloudfront-release-p45",
  "date": "2026-12-07",
  "title": "CloudFront 生产发布 p45",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "运营方在预检通过后批准发布 p45。预检的产物（main 577d2ad3e，正式身份，三闸门全开）用 sairn-edge 身份直接发布为 cloudfront-2026-12-07-p45：functions → lambda（版本 3，探活通过）→ sync（1,677 次上传）→ 两次失效 → verify（主网 17/17、测试网 18/18，均一次通过）。CSP 覆盖 33 步无违规。附注标签已推送。没有真机验收。",
  "thread": null,
  "baseCommit": "577d2ad3e",
  "commits": ["5e7fad3a7"],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-07-p45-release-precheck.md" },
    { "path": "docs/work-memory/sessions/2026-12-04-cloudfront-release-p44.md" },
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "url": "https://app.sairn.ai/build-meta.json" }
  ],
  "supersedes": []
}
-->
# CloudFront 生产发布 p45

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。时间是 UTC，2026-12-07。发布前线上是 p44（`767e7ac64`，`cloudfront-2026-12-04-p44`）。

运营方的决定，按先后：

1. 要求「做 p45 发布预检」。见[预检记录](2026-12-07-p45-release-precheck.md)。
2. 对「是否批准用这份产物发布 p45」回复「批准发布 p45」。

本记录覆盖从批准到上线验证与打标签。p44 标签之后 `main` 上的 20 个提交随这次发布上线，即 PR #79 到 #83 共 5 个合并。

## 结论与依据

**发布前核对。** 沙盒外 `git fetch origin --tags`：`origin/main` 仍是 `577d2ad3ead1b7bf70be0016a4036d629c7c9b66`，与预检构建的提交相同；`gh pr list --state open` 返回为空。`aws sts get-caller-identity --profile sairn-edge` 的身份是 IAM 用户 `sairn-edge`。产物是预检在 `~/我的项目/sairn-release-p45-1207` 里构建的那一份，没有再构建；读数与开关见预检记录。

**发布。** 全程用默认的 `sairn-edge` profile，在发布工作树里运行。

- `functions --execute --origin https://app.sairn.ai`（02:04–02:05）：渲染出 4 个当前、1 个上一版内联脚本哈希；退出 0，响应函数 `gatu-terminal-response` 发布到 LIVE（`LastModifiedTime` 02:05:11）。请求函数那一段输出没有单独抄录。
- `lambda --function-name gatu-terminal-api --origin https://app.sairn.ai --execute`（02:05）：版本 3，代码 49,583 字节，`CodeSha256=DeiXwfR5sDhcs9peq+b9P1ofsEun+hHmDCrQg0rikvg=`。探活通过：`/api/health` 返回 204，`/api/geo` 返回真实结论 SG。读到的输出里没有环境变量。
- `sync --bucket sairn-terminal-2026 --allow-sponsored-mainnet-deposits --allow-mobile-pairing --allow-mainnet-card-funding --execute`（02:05–02:08）：`release gates: sponsored-mainnet-deposits=on mobile-pairing=on mainnet-card-funding=on`，1,677 次上传，结尾 `Release markers match the local build byte for byte: _shell.html, build-meta.json`。
- `invalidate`：主网 `ENSQPU35TE25` 的失效 `I9J09DTOACK38WE0LXNQGT8FTM`，测试网 `E25Q52RZGW9P4Q` 的失效 `I7PP2Z9HHZE45KNK7U2R6G3MN0`，都在 02:08 发起。
- **标签**：附注标签 `cloudfront-2026-12-07-p45` 打在 `577d2ad3e` 并推送，`git ls-remote` 核对它解引用到该提交。

## 验证与限制

- `verify`（失效发起约 95 秒后，02:10 开始）：主网 17/17、测试网 18/18，都是一次通过、退出 0。两网的 `build metadata parity` 都是 `577d2ad3 / cloudfront-2026-12-07-p45 / sponsored-mainnet-deposits=on mobile-pairing=on mainnet-card-funding=on`。p43、p44 出现过的单项 10 秒无应答这次没有出现。
- `node apps/terminal/tests/browser/csp-coverage.mjs https://app.sairn.ai` 退出 0，完整读过输出：33 步的 `violations` 全是 0，`scriptSrcViolations`、`otherViolations`、`consoleErrors` 都是空数组，`functional` 为 7 个桌面面板、3 个手机导航项，没有 report-only 头。两步被跳过，与 p44 相同：`desktop walletconnect` 与 `mobile chart page`。这是脚本读取，不是真人查看。
- 发布后 `https://app.sairn.ai/build-meta.json` 与 `https://testnet.sairn.ai/build-meta.json` 的提交与发布号都是 `577d2ad3…` 与 `cloudfront-2026-12-07-p45`。
- 没有做的：真机验收、钱包登录与任何资金流程、iOS Safari 与跨版本首次导航的 Service Worker 验收；推送标签触发的 `Production Builds` 结果没有读；没有演练回滚。
- 这次上线的手机回执浮在页头上（PR #83）没有在真机、WebKit、Firefox 与 320px 宽度上测过；PR #82 的几项决定仍未经运营方确认。
- `vaults-page` 余 276、`api-wallet` 余 314，下一次发布预检先看这两项。

## 后续与替代关系

- 回滚产物：上一版是 `~/我的项目/sairn-release-p44-1204`（p44）。`~/我的项目/sairn-release-p45-1207` 保留到下一次发布。更早的 `sairn-release-p43-1130`、`sairn-release-p43`、`sairn-release-p42`、`gatu-release-p41` 在发布当天按运营方的要求（「清理更早的发布工作树」）删除：删除前核对过四个目录的已跟踪文件相对各自的提交没有改动、提交都在 `origin/main`、没有 `.worklog/`、`.env.local` 只是软链、没有进程以它们为工作目录；`gatu-release-p41` 与 `sairn-release-p43` 的 Git 元数据已失效，用主仓库加临时索引比对后直接删除目录，另两个用 `git worktree remove`。预检记录「后续」里的同一句写于删除之前。
- 本记录与预检记录经 PR #84 以合并提交 `1a2a5407c` 合入 `main`（该 PR 没有触发 CI 检查）；本条与上一条的清理说明是合入之后补记的。
- 本记录不取代任何记录；它接在[预检记录](2026-12-07-p45-release-precheck.md)之后。
