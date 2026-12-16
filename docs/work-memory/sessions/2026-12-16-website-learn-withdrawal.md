<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-website-learn-withdrawal",
  "date": "2026-12-16",
  "title": "官网撤下首批 20 篇学习文章",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "static-hosting"
  ],
  "summary": "运营方判定 2026-12-12 上线的首批 20 篇学习文章（58 页）转述协议文档、读者学不到东西，决定整批撤下重做。台账给 58 条记录写 withdrawn，学习中心首页和简繁中文首页随之不再生成，线上共删除 63 个 HTML。",
  "thread": null,
  "baseCommit": "4b0b2d40e83d418a8d78bf567740cb09d3ea3aec",
  "commits": [],
  "sources": [
    {
      "path": "deploy/website/README.md"
    },
    {
      "path": "apps/website/src/data/publish-ledger.json"
    },
    {
      "path": "apps/website/src/data/release-state.json"
    }
  ],
  "supersedes": []
}
-->
# 官网撤下首批 20 篇学习文章

## 背景与范围

首批学习文章在 2026-12-12 上线（发布编号 `20261212T065900Z`，PR #89）。运营方 2026-12-16 看过强平价格一篇后决定整批推倒重做，原话是「这种文章是错误的 这不属于SEO文章 请你移除掉这些相关的文章 全部推倒」，并对下线的各步骤（推送、开 PR、上传并删除线上旧页、合并）回复「全部下线」。

本次发布编号 `20261216T130012Z`。改动只有市场快照、发布台账、发布状态和本记录，没有改页面代码。

## 结论与依据

- 台账 `publish-ledger.json` 给 20 篇的 58 条记录加 `withdrawn`，不删记录。稿件和有效期表按台账的配对规则留在仓库里，但不生成页面。
- 没有可生成的子页之后，学习中心首页和简体、繁体中文首页也不再生成，导航和页脚里的 Learn 与语言入口随之消失。
- 保留的页面：首页、`/terms/`、`/privacy/`、`/risk/`、`/support/`、不收录的 `/blog/` 和 `404.html`。
- 上传照 [发布手册](../../../deploy/website/README.md)：先备份，再按资源、其余非 HTML、HTML 的顺序上传，最后只对 HTML 做带 `--delete` 的同步。删除之前用 `--dryrun` 核对清单正好是下面的 63 个文件。

### 删除清单

- 58 个文章页：`learn/<slug>/index.html`，以及 `zh-hans/`、`zh-hant/` 下的同名页。`what-is-hyperliquid` 只有英文。slug 是：`commodity-perpetuals`、`cross-vs-isolated-margin`、`crypto-derivatives`、`decentralized-exchanges-and-self-custody`、`funding-rate`、`index-perpetuals`、`leverage`、`liquidation`、`liquidation-price`、`mark-price-and-oracle-price`、`order-types`、`perpetual-vs-dated-futures`、`pre-ipo-perpetuals`、`stock-perpetuals`、`stock-prices-when-markets-are-closed`、`tokenized-stocks-vs-stock-perpetuals`、`what-are-hip-3-markets`、`what-are-perpetual-futures`、`what-is-a-perp-dex`、`what-is-hyperliquid`。
- 3 个学习中心首页：`learn/index.html`、`zh-hans/learn/index.html`、`zh-hant/learn/index.html`。
- 2 个中文首页：`zh-hans/index.html`、`zh-hant/index.html`。

## 验证与限制

本记录随发布提交写成，写的时候还没有上传。上传和发布后核对的结果写在 PR 的评论里。

## 后续与替代关系

重写的文章沿用原来的网址时，去掉对应记录的 `withdrawn`，首发日期不变，`revision` 加 1。
