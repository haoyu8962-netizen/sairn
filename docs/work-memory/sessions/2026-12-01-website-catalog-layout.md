<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-website-catalog-layout",
  "date": "2026-12-01",
  "title": "官网一级目录、学习卡片与文章来源链接",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "一级内容目录直接显示栏目标题，深层页面保留返回路径。学习卡片按语言读取已生成的条目。中文样稿提供可用键盘访问的费用来源链接。",
  "thread": { "id": "7b7b9f0f-e647-4e8d-adfc-5ac8f9925427", "title": "项目规划进度" },
  "baseCommit": "515b54d9",
  "commits": [],
  "sources": [
    { "path": "apps/website/src/components/LearnCatalogPage.astro" },
    { "path": "apps/website/src/components/MarketDirectory.astro" },
    { "path": "apps/website/docs/content-format.md" },
    { "path": "apps/website/tests/built/learn-fixture-build.test.mjs" },
    { "path": "apps/website/tests/market-pages-build.test.mjs" }
  ],
  "supersedes": []
}
-->
# 一级内容目录与资料链接

## 背景与范围

负责人在简体中文学习目录标出相邻的主导航和面包屑。两行都只显示首页与学习，无法帮助读者定位更深一层的内容。币安学院的主题列表、文章内链接和有序课程用于对照不同页面的用途。

## 结论与依据

学习、术语与市场总览直接从栏目标题开始。文章、词条和多级市场页面保留可见路径。学习目录展示当前语言的文章数和卡片，每张有标题、摘要和已知的实际发布日期。术语用词名和释义成行排列。目录中的可点击条目与结构化数据对应。作者在相关事实旁用 Markdown 引用资料，中文费用样稿链接官方英文费率表。

## 验证与限制

本地样稿构建通过。65 项学习模板、内容、词典、索引与文案源码测试通过。核验 12 个目录及详情样稿，另用单次市场目录构建测试核对分类列表。浏览器中英文目录的 4 张卡片在 390 像素单列、1280 像素双列，中文单篇独占一行。320 像素的阿语市场总览维持从右到左方向，页面宽度等于视口宽度。用 Tab 聚焦中文费率表链接后按 Enter 打开官方 Fees 页面。另核验了 23 个目录、文章和术语样稿的自指 canonical、站点地图及 71 个语言链接及其回指。

另有 36 项市场目录与结构测试通过。本地服务返回的中文来源名称旁已注明英文。上述检查使用本机静态产物、浏览器和测试数据。本轮未跑全仓测试、未发布，样稿的语言覆盖不代表正式首发验收。

## 后续与替代关系

两篇真实首发稿和译文仍按试产计划验收。主题页、专题导读、用户可选排序和首页精选见相邻 Sairn GEO 仓库的《Sairn 官网学习中心实施规划》。图文素材、主题与专题的语言版本待有实际内容后接入。
