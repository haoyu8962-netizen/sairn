<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-website-reading-navigation",
  "date": "2026-12-01",
  "title": "官网阅读页的首页、栏目和文末返回入口",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "jurisdiction-marketing",
    "i18n-runtime"
  ],
  "summary": "手机和桌面在页头显示本语言首页及已生成的栏目。文章和术语页提供明确的目录返回入口，语言首页的正文引导读者浏览栏目。",
  "thread": { "id": "7b7b9f0f-e647-4e8d-adfc-5ac8f9925427", "title": "项目规划进度" },
  "baseCommit": "7164f52f",
  "commits": [],
  "sources": [
    {
      "path": "apps/website/src/components/Nav.astro"
    },
    {
      "path": "apps/website/src/components/LearnReadingFooter.astro"
    },
    {
      "path": "apps/website/src/pages/[locale]/index.astro"
    },
    {
      "path": "apps/website/tests/built/integration-site.test.mjs"
    }
  ],
  "supersedes": []
}
-->
# 官网阅读导航

## 背景与范围

负责人对照币安的阅读页后，希望在学习文章里能一眼找到首页与栏目。改动位于官网第二波本地集成分支。

## 结论与依据

页头保留一个次要的终端入口。主导航用文字列出本语言首页与已生成的栏目，详情页标出当前栏目，手机上栏目占独立一行。英文产品首页另有页内链接。非英语首页在正文列出栏目。学习和术语详情保留风险说明及原有锚点，读完可以返回同语言目录。窄屏阿拉伯语市场目录让宽表在自身容器内滚动，左右浏览表格时主导航保持在视口内。

## 验证与限制

使用带样稿的 Astro 构建，在 320、390、647、1024 和 1440 像素宽的 Chromium 视口检查了中英文文章、英文首页和阿拉伯语首页。文字首页和终端入口均在视口内。手机与桌面用普通链接完成从中文文章回到目录再回到首页的操作。

普通构建和本地样稿构建通过。产品按钮和触控反馈的 10 项测试在最终样式上通过。产物测试共 177 项，首轮通过 175 项，另外两项在按钮尺寸、按压背景和手机导航断言调整后复测通过。品牌素材、分享图、终端品牌相关的 64 项测试和跨应用的 7 项检查通过。此轮使用本地 Chromium 模拟手机屏幕与触控。

源码测试中的两个首发模拟曾因临时副本无法加载根目录的 Playwright 而失败。复制测试所需依赖后，两种首发场景复测通过。市场配置组合验收分开运行以限制本机负载。工作记录检查使用主检出中已有的图表库文件，校验及 12 项工具测试通过。

## 后续与替代关系

首发稿上线后仍要按实际生成的栏目和译文进行试产验收。
