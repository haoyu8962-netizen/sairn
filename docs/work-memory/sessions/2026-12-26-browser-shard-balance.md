<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-browser-shard-balance",
  "date": "2026-12-26",
  "title": "浏览器回归第 4 片反复超时，两套布局测试移到独立作业",
  "kind": "task",
  "status": "recorded",
  "topics": ["docs-governance"],
  "summary": "market-selector-layout 与 connection-dialog-shift 移到 slider-browser.yml 的 selector-connection-layout 作业分两片；四片推算最慢约 25 分钟，改动后的 CI 时长尚未实测",
  "thread": null,
  "baseCommit": "602dae25f",
  "commits": [],
  "sources": [
    { "path": ".github/workflows/slider-browser.yml" },
    { "path": "scripts/ci-workflows.test.mjs" },
    { "path": "docs/adr/0016-dev-first-pull-requests-and-ci-tiers.md" }
  ],
  "supersedes": []
}
-->
# 浏览器回归第 4 片反复超时，两套布局测试移到独立作业

## 背景与范围

合并 PR 133 时，运行 51949564807 第 1 次尝试的第 4 片到 35 分钟上限被取消，没有测试失败，重跑后通过。本次只调整 `slider-browser.yml` 的作业划分，不删减、不跳过测试，不改 Playwright 的单项超时，不改 `check.yml`。

## 结论与依据

用 `gh api` 只读取回 11 次运行（含重跑）的作业与步骤耗时。其中 51931001975 约 11 分钟时六个作业一起被取消，不计入。其余十次是 50518036460、51787361878、51888031340、51892982523、51905345910、51907395493、51932213971、51937273377、51949564807、51951665537。

- 第 4 片共执行 15 次，7 次到上限被取消，涉及 6 次运行，都停在最后一步 `connection-dialog-shift`。
- 最不均衡的是 `market-selector-layout`（四片平均 63、68、98、326 秒）和 `low-risk-layout`（68、140、54、323 秒）。order-entry 是 501、263、257、462 秒。`connection-dialog-shift` 四片接近，但每片都要 4–5 分钟，总量第二大。
- 只移 `connection-dialog-shift`，第 4 片在慢运行器上仍要约 30 分钟。两套一起移，约 25 分钟。

各作业耗时（分钟，含准备步骤）。改动后是推算值：四片等于每次运行的实际总时长减去移走的两步；新作业等于对应两片的步骤耗时相加，再加约 1.5 分钟准备。

| 作业 | 改动前 平均 / 最慢 | 改动后 平均 / 最慢 | 上限 |
| --- | --- | --- | --- |
| 浏览器回归 1/4 | 26.2 / 30.2 | 21.2 / 24.4 | 35 |
| 浏览器回归 2/4 | 24.2 / 28.6 | 19.1 / 22.7 | 35 |
| 浏览器回归 3/4 | 19.2 / 22.7 | 13.8 / 16.4 | 35 |
| 浏览器回归 4/4 | 约 32 / 超过 35 | 21.3 / 24.9 | 35 |
| 选币抽屉与连接弹窗 1/2 | — | 约 11.5 / 13.5 | 30 |
| 选币抽屉与连接弹窗 2/2 | — | 约 17.5 / 20 | 30 |

第 4 片改动前的平均值里，被取消的那几次缺完整的末步，所以写「约」。

没有采用增加分片数：Playwright 按用例顺序切分，换分母后慢用例落在哪一片要重新测，而且每多一片，十步的夹具服务器都要多启动一轮。代价是每次运行多两个作业，约多 3 分钟准备时间。

`Other workflows passed` 按工作流等待，不看作业名和作业数，不需要改。

## 验证与限制

- `playwright test --list` 比对：两套测试的 1/2、2/2 片与原来的 1+2、3+4 片逐条相同，每片 34 条与 112 条。只列出用例，没有在本机运行浏览器测试。
- `node --test scripts/ci-workflows.test.mjs` 通过，52 项。
- 改动后的 CI 时长尚未实测，等这个分支的 PR 跑过后补。

## 后续与替代关系

- 未处理：`account-control-stability` 2/2 片平均 19.6 分钟，最慢 23.8 分钟，上限 25 分钟，余量只有约 1 分钟。它不属于这四片，本次没有改。
