<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-19-learn-article-rendering",
  "date": "2026-12-19",
  "title": "官网学习文章的渲染修正和渲染验收测试",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "按 2026-12-18 渲染审计修了学习文章和术语页的 8 处渲染问题（表格、要点加粗、16px 正文、中日韩的元信息行和标题、正文图片尺寸、标题 id 里的取数标记、RTL 逻辑属性），并在 test:dist 里加了夹具构建上的浏览器验收（Chromium 必跑，装了 WebKit 才跑 WebKit）。德语页脚在 320px 溢出，顺带修了。风险句的十种语言译文没动。",
  "thread": null,
  "baseCommit": "aa7c44c9a",
  "commits": [],
  "sources": [
    { "path": "apps/website/src/lib/learn/key-points.ts" },
    { "path": "apps/website/src/lib/learn/images.ts" },
    { "path": "apps/website/src/lib/learn/markdown.ts" },
    { "path": "apps/website/src/styles/global.css" },
    { "path": "apps/website/tests/learn-rendering.test.mjs" },
    { "path": "apps/website/tests/built/learn-fixture-build.test.mjs" },
    { "path": "apps/website/docs/content-format.md" }
  ],
  "supersedes": []
}
-->
# 官网学习文章的渲染修正和渲染验收测试

## 背景与范围

同步记录，由工作流脚本派给的代理执行，没有任务标识。依据是 2026-12-18 对学习文章的渲染审计（手机、桌面、草稿、对照站点几部分）。分支 `fix/learn-article-rendering`，从 `origin/main`（`aa7c44c9a`）开出，没有上游，没有推送。范围只限学习文章和术语页的渲染；页头高度、深色模式策略、风险句文字、字体都没改。

## 结论与依据

- **表格**：`markdown.ts` 的 `wrapTables()` 把每张表放进 `<div class="table-scroll" tabindex="0">`，前面有小标题时加 `role="region"` 和 `aria-labelledby`；GFM 的对齐从行内样式改成 `data-align`（内容安全策略不许行内样式）。样式在 `global.css` 的 `.learn-body` 下：内边距、行线、表头底色、顶对齐、等宽数字，每格至少 6em。法律页的表格不受影响。
- **要点**：只认 `**加粗**`。`key-points.ts` 的同一个函数给内容 schema（构建失败）和检查器（`front-matter`）用；检查器按去掉 `**` 后的字查用词。现有 245 条真实要点和研究仓库 255 条中文稿要点都符合。
- **正文和标题**：正文 16px；中日韩行高 1.75，元信息行不大写、不加字距，标题不用负字距，正文不用 `text-wrap: pretty`；H1 手机上 24px、行高 1.3，桌面 40px、行高 1.25；手机上的上下留白收小；面包屑最后一项截成一行。
- **图片**：`images.ts` 从 PNG、JPEG、WebP 文件头读尺寸，模板写 `width`、`height`、`loading="lazy"`、`decoding="async"`。文件缺失、读不出、地址不合规，构建失败；比 1:4 扁或宽不足 1344 像素，构建只警告、检查器报 `images`（检查器只有「问题」一种结论，是发布前的关口）。
- **标题 id**：文字里有取数标记的自动 id 按去掉标记后的文字算（`哪些地区不能用`），撞了照旧让构建失败。
- **RTL**：引用、列表缩进和跳转链接改用逻辑属性。
- **页脚**：验收测试发现德语页脚的「Nutzungsbedingungen」在 320px 把整页撑宽 25px（全站共用的问题，不是学习页独有）；给链接文字加了 `min-w-0 wrap-anywhere hyphens-auto`。

## 验证与限制

- 新单元测试 `apps/website/tests/learn-rendering.test.mjs`；`learn-fixture-build.test.mjs` 加了一份缺图片必须构建失败的夹具，以及渲染验收：C 的每篇文章和术语，320、375 像素，Chromium 和（本机有时）WebKit，查整页不横向溢出、表格在滚动容器里且有内边距、没有字面的 `**`、正文不小于 16px、图片带宽高且高于 40px、标题 id 不含 `value`；简体中文 `fixture-c-guide` 上另查四列表、加粗要点、图片和带标记的 H3 确实在页面上。去掉 `wrapTables()` 时验收在两个浏览器里都失败（变异核对）。
- 命令和结果见提交说明和代理的最终报告。CI 只装 Chromium，WebKit 那一遍在 CI 里跳过。

## 后续与替代关系

- 风险句要十种语言的定稿译文，这次没动。
- 不支持 SVG、AVIF、GIF 正文图片；不处理 JPEG 的 EXIF 旋转；检查器只在官网的 `public/` 下找图片，命令行没有改目录的参数。
- 夹具图片不复制进夹具构建，验收测试自己提供。
- 研究仓库流水线对要点格式的检查不在本仓库，要另改。
