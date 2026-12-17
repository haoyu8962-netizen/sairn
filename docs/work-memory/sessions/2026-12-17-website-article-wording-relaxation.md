<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-17-website-article-wording-relaxation",
  "date": "2026-12-17",
  "title": "官网文章放宽七条内容规则",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方决定：学习中心文章和术语里，市值、主网上线、收益承诺、买股票、你的私钥五种写法按句子判断；写明日期和来源的文章可以手写数字，手续费率仍从配置取；原稿可以不是英语。站点文案、词典和市场问答照旧从严。",
  "thread": null,
  "baseCommit": "35009f493",
  "commits": [],
  "sources": [
    { "path": "apps/website/scripts/content-rules/article-wording.mjs" },
    { "path": "apps/website/scripts/content-rules/dated-numbers.mjs" },
    { "path": "apps/website/scripts/content-rules/checker.mjs" },
    { "path": "apps/website/src/lib/learn/pages.ts" },
    { "path": "apps/website/src/lib/publication/registry.ts" },
    { "path": "apps/website/tests/article-wording.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网文章放宽七条内容规则

## 背景与范围

同步记录，未取得任务标识。运营方 2026-12-17 看过规则清单后决定：「7 条都按建议放宽，改完一起推送开 PR」。授权只到推送和开 PR，不含合并和发布。

## 结论与依据

- 五种写法（R2 买股票、R3 市值、R9 你的私钥、R12 主网上线和收益承诺）只对 `learn`、`glossary` 放宽，判断写在 `article-wording.mjs`；原有英文规则和九份语言清单的模式没有改。判断不了的照拦。
- 文章新增可选字段 `dataAsOf`：正文写明这一天并链到站外来源，就可以手写数字；手续费率仍只能写取数标记。
- 文章和术语新增可选字段 `sourceLocale`：原稿可以是中文，英文成为译文之一。市场问答仍以英语为原稿；`english-unavailable` 代号沿用旧名。
- 没有放宽：杠杆倍数、延迟数字、收益率、免 KYC、VPN、官方比较、第三方品牌、开源、品牌用标记，以及格式检查。

## 验证与限制

- `pnpm --filter @sairn/website test`：642 项全过；`astro build` 成功；`test:dist`：179 项全过。
- 临时放入一篇没有英文稿的中文文章和它的有效期表、台账记录，构建生成了 `/zh-hans/learn/what-is-sol/`，canonical、hreflang、站点地图正确；验证后已撤掉。
- 两轮独立评审的例句都写进了 `article-wording.test.mjs`。措辞判断靠线索词，仍会有漏拦和误拦，发布前的人工核稿不变。
- 没有合并和发布。`rulesVersion` 改变，流水线已有的核验记录要重做。

## 后续与替代关系

- 现货费率还没有取数标记，写了现货费率的文章要等它。
- 流水线和发布脚本在另一个仓库，仍假定英文是原稿，发布中文原创之前要改。
- 承接 [官网内容检查器不再拦产品词](2026-12-17-website-drop-product-word-rule.md)。
