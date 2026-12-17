<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-17-website-drop-product-word-rule",
  "date": "2026-12-17",
  "title": "官网内容检查器不再拦产品词",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方决定移除内容检查器按词表拦「质押」「止损」等产品词的规则（R14 的自动部分）。词表、协议用法例外和它们的测试删除；claims 编号仍须登记，发布前按 build-meta.json 人工核对不变。",
  "thread": null,
  "baseCommit": "35009f493",
  "commits": [],
  "sources": [
    { "path": "apps/website/scripts/content-rules/checker.mjs" },
    { "path": "apps/website/scripts/content-rules/README.md" },
    { "path": "apps/website/tests/check-content.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网内容检查器不再拦产品词

## 背景与范围

同步记录，未取得任务标识。运营方 2026-12-17 原话：「检查规则 拦「存款」「买入」「质押」这类词 非常不合理 请移除掉」。

## 结论与依据

- 原规则：稿件、术语、问答用到 `feature-terms.json` 里的词而 `claims` 为空，就报 `R14`。功能主张登记表一直是空的，所以用到这些词的稿子一律过不了。
- 用 10 篇中文样稿实测，`R14` 在 6 篇里各报一次，都是「质押」。简体中文词表里没有「存款」「买入」两个词；英文的 deposit、withdraw、stake 在表里。
- 删除 `feature-terms.json`、`protocol-use.mjs`（给协议用法逐句放行的例外）和 `check-content-r14-protocol.test.mjs`。
- 保留：`claims` 里写了编号就必须已登记；官网规划 R14 要求的发布前人工核对；R2、R3、R5、R9、R11、R12 等规则不变。

## 验证与限制

`pnpm --filter @sairn/website test`：631 项全过。没有运行 `astro build` 和 `test:dist`，没有推送和发布。`rulesVersion` 随规则源文件改变，流水线里已有的核验记录要重做。

## 后续与替代关系

其余规则是否放宽由运营方另定。
