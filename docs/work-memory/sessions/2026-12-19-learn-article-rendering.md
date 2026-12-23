<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-19-learn-article-rendering",
  "date": "2026-12-19",
  "title": "官网学习文章的渲染修正和渲染验收测试",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "按 2026-12-18 渲染审计修了学习文章和术语页的 8 处渲染问题（表格、要点加粗、16px 正文、中日韩的元信息行和标题、正文图片尺寸、标题 id 里的取数标记、RTL 逻辑属性），并在 test:dist 里加了夹具构建上的浏览器验收（Chromium 必跑，装了 WebKit 才跑 WebKit）。德语页脚在 320px 溢出，顺带修了。核验后第二轮：页脚只对德语断词，窄屏表格放得下四列并加滑动提示，中日韩和阿拉伯语、印地语的 H2 与元信息行去掉字距，要点里 ** 切开取数标记时两边一致报错，图片文件名按大小写比对、第一张不延迟加载，验收加到 5 个宽度并按计算样式查中日韩排版。2026-12-22 变基到新的 origin/main，并按页面类型选风险句：文章可写 riskSentence: spot，印十种语言新增的「价格波动、可能损失投入的全部资金」一句，不写就是原来的永续合约风险句，术语和市场页不变。同一天按十篇中文稿的试建页再改一轮版面：标题在「？」后换行，图注和结尾附注小一号且中日韩不斜体，要点和小标题的间距，窄屏第一列放得下四个字，同一小标题下的第二张表也有名字。复查后再改三处：表格的格子和相关链接各行均分，中文 H2、H3 在 WebKit 里也在标点处换行，学习中心目录页的介绍改成也讲币和买现货。",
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
    { "path": "apps/website/docs/content-format.md" },
    { "path": "apps/website/src/components/Footer.astro" },
    { "path": "apps/website/src/lib/learn/risk-sentence.ts" },
    { "path": "apps/website/src/lib/learn/title.ts" },
    { "path": "apps/website/src/components/LearnContentPage.astro" },
    { "path": "apps/website/src/components/LearnRelatedLinks.astro" },
    { "path": "apps/website/tests/learn-risk-sentence.test.mjs" },
    { "path": "apps/website/src/i18n/ui/learn/zh-hans.json" },
    { "path": "apps/website/tests/ui-dictionaries.test.mjs" }
  ],
  "supersedes": []
}
-->
# 官网学习文章的渲染修正和渲染验收测试

## 背景与范围

同步记录，由工作流脚本派给的代理执行，没有任务标识。依据是 2026-12-18 对学习文章的渲染审计（手机、桌面、草稿、对照站点几部分）。分支 `fix/learn-article-rendering`，从 `origin/main`（`aa7c44c9a`）开出，没有上游，没有推送。范围只限学习文章和术语页的渲染；页头高度、深色模式策略、字体都没改。原有的风险句文字没改，第四轮给现货文章加了另一句（见下）。

## 结论与依据

- **表格**：`markdown.ts` 的 `wrapTables()` 把每张表放进 `<div class="table-scroll" tabindex="0">`，前面有小标题时加 `role="region"` 和 `aria-labelledby`；GFM 的对齐从行内样式改成 `data-align`（内容安全策略不许行内样式）。样式在 `global.css` 的 `.learn-body` 下：内边距、行线、表头底色、顶对齐、等宽数字，每格至少 6em。法律页的表格不受影响。
- **要点**：只认 `**加粗**`。`key-points.ts` 的同一个函数给内容 schema（构建失败）和检查器（`front-matter`）用；检查器按去掉 `**` 后的字查用词。现有 245 条真实要点和研究仓库 255 条中文稿要点都符合。
- **正文和标题**：正文 16px；中日韩行高 1.75，元信息行不大写、不加字距，标题不用负字距，正文不用 `text-wrap: pretty`；H1 手机上 24px、行高 1.3，桌面 40px、行高 1.25；手机上的上下留白收小；面包屑最后一项截成一行。
- **图片**：`images.ts` 从 PNG、JPEG、WebP 文件头读尺寸，模板写 `width`、`height`、`loading="lazy"`、`decoding="async"`。文件缺失、读不出、地址不合规，构建失败；比 1:4 扁或宽不足 1344 像素，构建只警告、检查器报 `images`（检查器只有「问题」一种结论，是发布前的关口）。
- **标题 id**：文字里有取数标记的自动 id 按去掉标记后的文字算（`哪些地区不能用`），撞了照旧让构建失败。
- **RTL**：引用、列表缩进和跳转链接改用逻辑属性。
- **页脚**：验收测试发现德语页脚的「Nutzungsbedingungen」在 320px 把整页撑宽 25px（全站共用的问题，不是学习页独有）；给链接文字加了 `min-w-0 wrap-anywhere hyphens-auto`。

## 第二轮：核验后的修正

两份核验（渲染前后对照、代码评审）没有 blocker。对照报告的 major 是购买页的截图被压成细条：原因在稿件的图片（945×46、1790×88 的行情条，528、282 像素宽的下单面板），模板按设计让构建警告、检查器报 `images`，官网代码不改，要在研究仓库重截。其余 minor 按下面处理：

- **页脚**：`wrap-anywhere hyphens-auto` 只对 `:lang(de)` 生效。改之前 280px 宽时英文的「Hyperliquid」被从词中间折开；现在只有德语的长复合词可以断。
- **表格**：屏宽不到 640px 时每格至少 5em（第三轮从 400px 改成 640px：400px 时 400–414px 宽的表格又会横向滚动，复核发现）、内边距收小，375px 宽时四列放得下（`how-to-buy-sol` 的对比表四列 75–110px，不再横向滚动）；放不下时容器用纯样式的边缘阴影提示还有内容（`background-attachment: local` 的遮罩加 `scroll` 的阴影）。同一个小标题下的第二张表不再做 `region`，避免两个区域同名。对齐 `---:` 按书写方向（`end`），写进 content-format。
- **字距**：中日韩、阿拉伯语、印地语的标题和正文 H2 不用负字距，元信息行 12px、不大写、不加字距（原来只改了中日韩的 H1 和元信息行）。
- **要点**：`**` 切开取数标记（`{{value:**brand.name**}}`）时 `keyPointProblems()` 报问题。原来构建读原文报 malformed、检查器读去掉 `**` 的字放过，两边判定不一致。
- **图片**：正文栏宽度按实际内容框 624px 算警告里的显示高度；宽度门槛保持 1344px，和研究仓库写稿规则一致。文件名逐级用 `readdirSync` 精确比对大小写（macOS 不分大小写，线上存储分）。第一张图片不加 `loading="lazy"`。
- **标题 id**：`tokenFreeId()` 的注释改正：它把连续空格合成一个 `-` 并去掉两端，和 github-slugger 不同。
- **验收**：宽度加到 320、375、768、1280（第三轮又加了 412）；中日韩页面按计算样式查正文不用 `pretty`、行高不小于 1.7 倍字号、元信息行不转大写不加字距、标题和 H2 不加字距，CI 只有 Chromium 也能守住 WebKit 那处问题；`fixture-c-guide` 的四列表 375px 起不得横向滚动。三处变异核对（去掉中日韩的普通换行、去掉窄屏表格规则、H2 恢复负字距）验收都失败。
- **没改的**：CI 仍只装 Chromium（仓库现行约定是 WebKit 在本地跑，见 `docs/brand-assets.md`；要改 `website-build.yml` 由负责人定；2026-12-22 单独提了一个提交，见下）。检查器命令行的 `--public-dir` 参数和研究仓库流水线的要点判定统一，都牵涉共用契约第 9 节和研究仓库，这次没动。

## 第四轮：按页面类型选风险句（2026-12-22）

先把分支变基到 `origin/main`（多了三个只动终端的提交，`CHANGELOG.md` 的 Fixed 一节有冲突，两边的条目都保留）。

负责人的质量标准（研究仓库 Q13）：币和现货的页面（「SOL 是什么」「怎么买 BTC」「USDT 和 USDC」）讲价格波动和可能损失投入的钱，只有永续合约的页面才提杠杆。原来每篇文章都印 `risk.sentence`（「永续合约使用杠杆；你可能损失全部保证金。」）。

- **字段**：文章的 front matter 可选 `riskSentence: perpetuals | spot`，省略等于 `perpetuals`，就是原来的行为。取值、默认值和对应的词典键集中在 `src/lib/learn/risk-sentence.ts`，内容 schema（`z.enum`，别的值构建失败；术语是 strictObject，写了也失败）、`view.ts`（`riskSentenceKey(document.data)`）、提供者 `pages.ts`、检查器都读它。它只选印哪一句，不是风险级别，content-format 第 2.2 节写明了。
- **同一篇的各语言选同一句**：`pages.ts` 在各语言文件选的不同（省略算 `perpetuals`）时让构建失败，和 `sourceLocale` 一样按页面判；理由是一篇讲币的文章不能英文页讲价格波动、译文页讲杠杆。检查器带 `--against` 对照译文时报 `translation`，和 `sourceLocale` 同一处、在变旧译文的提前返回之前，所以变旧的译文也比（评审指出：原先放在 `dataAsOf` 旁边，只比当前译文，英文稿升版改成 `spot` 后，没改的旧译文让构建失败、检查器却不报）。这一条是这次自己加的，任务只要求 schema、视图和检查器。
- **检查器**：`riskSentence` 只加进文章的字段表（`LEARN_KEYS`），术语写了照旧报未知字段；别的值报 `front-matter`。未知字段的提示改成「dates and the risk level are not front matter」。`risk-sentence.ts` 加进 `C_SOURCES`，算进 `rulesVersion`。
- **译文**：十份 `common` 词典加 `risk.spotSentence`。英文「Crypto prices are volatile; you can lose all of the money you put in.」，简体「加密资产价格波动大；你可能损失投入的全部资金。」，繁体同义；日语沿用原句两句的写法；韩语照原句用「-며,」连成一句（「암호화폐 가격은 변동성이 크며, 투입한 자금 전부를 잃을 수 있습니다.」）；法语分号前照文件现有写法用普通空格；阿拉伯语用 `؛`。对过官网文案规则第 9 节：不写 invest（R2），不写杠杆倍数（R5），没有收益承诺（R12）；检查器 `--type ui` 跑十份词典没有问题，词典句子检查（`SENTENCE_KEYS`，加了 `risk.spotSentence`）每种语言都过。检查器里没有固定风险句的白名单。这些译文和其余九种语言的 `common` 一样是临时的，没经过母语核对。
- **测试**：新单元测试 `tests/learn-risk-sentence.test.mjs`（取值和键、schema 收两种值和省略、拒绝别的值和术语上的字段、各语言不同时构建失败（变旧的译文也算）、检查器的 `front-matter` 和 `translation`（当前和变旧的译文都比）、十份词典的现货句不含本语言的杠杆和保证金字样）。夹具 `fixture-c-guide` 的四种语言（en、de、ja、zh-hans）写了 `riskSentence: spot`；`learn-fixture-build.test.mjs` 查每篇文章和术语印对的那一句、不印另一句，单列一条查这四页印现货句、`fixture-c-other`、`fixture-c-critical-change` 和术语印永续合约句；另加两份弄坏的夹具：`riskSentence: margin` 和德语文件漏写，都必须构建失败。

## 第五轮：十篇中文稿试建页上看到的版面问题（2026-12-22）

研究仓库的十篇简体中文稿转成官网格式后试建，三份逐页检查（手机 375、桌面 1280，Chromium 和 WebKit）提的问题里，属于文章模板的在这里改，属于稿子、图表和转换脚本的在研究仓库改。

- **标题换行**：`text-wrap-style: balance` 会从汉语词中间断开（「有什 | 么区别」）。`src/lib/learn/title.ts` 的 `titleParts()` 把「问句？短尾巴」（尾巴不超过 10 个字）分成两段 `inline-block`，放不下一行时在「？」后面换行；尾巴更长的标题不分，分了手机上要三行。中文 H2、H3 用 `word-break: keep-all` 在标点和空格处换行，只对支持 `auto-phrase` 的浏览器生效：WebKit 的 `keep-all` 只在空格处断，全角标点后面不断，实测比单用 `balance` 更差，所以 WebKit 照旧，偶尔还会从词中间断（第六轮用 `<wbr>` 给 H2、H3 补上了）。
- **图注和附注**：图片下面紧跟的整段 `*……*`、正文最后一段 `*……*` 印成 14px 浅色；中日韩不用斜体（字体没有斜体字形，浏览器硬拉斜）。
- **间距**：要点标题和列表之间原来是 0（列表在 `<section>` 里，`.prose-body > * + *` 管不到）；列表项之间、H3 上下重新给了间距。「相关内容」标题的负字距也在中日韩、阿拉伯语、印地语去掉。
- **表格**：窄屏第一列至少 5.5em，四个汉字的项目名在 WebKit 里也不折行；同一小标题下的第二张表原来能用键盘聚焦却没有名字，改成 `role="group"` 加同一个 `aria-labelledby`（`group` 不是地标，不会出现两个同名区域）。深色主题的表头底色改用 `--bg-raised`，原来比页面还黑。
- **没改的**：面包屑最后一项截成一行是第一轮定的；深色主题下白底图表看得清，不动；对比文章的表格在手机上仍不在第一屏，要改模板里「要点」和正文的先后，由负责人定；空的左上角表头 `<th></th>` 没有处理。
- **验收**：`fixture-c-guide` 的简体中文文件加了图注、结尾附注和「问句？短尾巴」的标题；渲染验收加查标题分段、要点间距、图注和附注的字号、中日韩没有斜体、窄屏第一列宽度、「相关内容」标题的字距。

## 第六轮：复查后的三处（2026-12-22）

第五轮改完重新试建，又逐页看了一遍，属于模板的三条在这里改。下面的数字是在十篇试建页（25 张表）上注入同样的样式量的，320、360、375、1280 像素，Chromium 和 WebKit。

- **表格的格子和相关链接各行均分**：`text-wrap-style: balance`。最后一行只剩一个字的格子，375 像素从 43 个（WebKit 57 个）降到 0 个（2 个），1280 像素从 32 个（30 个）降到 0。列宽都不变，没有表变宽。变高的只有一处：Chromium 在 320 像素（另试的宽度里还有 440）把 `solana-vs-ethereum` 一个带全角括号的格子多排一行，高 24 像素；试过 `text-spacing-trim`，变高的表更多，没用。代价是有的格子改从词中间断（「链上现 | 货市场」）。Chromium 只均分六行以内的格子，夹具里十行的长格子照旧。
- **中文 H2、H3 在 WebKit 里也在标点处换行**：WebKit 的 `keep-all` 只在空格和 `<wbr>` 处断，`title.ts` 的 `withHeadingBreaks()` 在标题中间的「？！，。：；、」后面放 `<wbr>`，`keep-all` 不再只给支持 `auto-phrase` 的浏览器。十篇里 WebKit 在 320 像素改了 6 个标题、360 像素 2 个、375 像素 1 个，没有一个变高；Chromium 和 1280 像素一个都没变。它在 `view.ts` 里最后一步做，`transformHtml()`、检查器读的 `applyAnchors()`、`id` 和结构化数据都不受影响。H1 不用：复查时试过，`what-is-usdc` 的标题会变成三行。
- **学习中心目录页的介绍**：原来只说永续合约、HIP-3 市场和终端，要上线的文章讲的是币、买现货、稳定币和对比。十份 `learn` 词典的 `catalog.learn.description`（也是页面描述）改成两边都讲，检查器 `--type ui` 没有问题。九种译文和这份词典的其余译文一样是临时的，没经过母语核对。
- **目录页卡片的标题**：和文章 H1 用同一个 `titleParts()` 断行，标题和箭头的间距从 `gap-4` 收到 `gap-1`，不然 375 和 768 像素还会从「什么」中间断开。320、360 像素仍有几个标题断在词中间。
- **测试**：`learn-rendering.test.mjs` 查 `<wbr>` 加在哪、去掉后和原文一字不差；渲染验收加查格子和相关链接用 `balance`，夹具里「标记价格是什么？它和成交价为什么不一样？」两问各占一行（去掉那条样式后两个浏览器都断成「它和 | 成交价」）；`ui-dictionaries.test.mjs` 查目录页介绍十种语言都写到 SOL、HYPE、USDC 和 Hyperliquid，且不超过 160 个字符。

## 验证与限制

- 新单元测试 `apps/website/tests/learn-rendering.test.mjs`；`learn-fixture-build.test.mjs` 加了一份缺图片必须构建失败的夹具，以及渲染验收：C 的每篇文章和术语，320、375 像素，Chromium 和（本机有时）WebKit，查整页不横向溢出、表格在滚动容器里且有内边距、没有字面的 `**`、正文不小于 16px、图片带宽高且高于 40px、标题 id 不含 `value`；简体中文 `fixture-c-guide` 上另查四列表、加粗要点、图片和带标记的 H3 确实在页面上。去掉 `wrapTables()` 时验收在两个浏览器里都失败（变异核对）。
- 命令和结果见提交说明和代理的最终报告。
- **CI 加装 WebKit（2026-12-22，单独一个提交，由负责人决定留或去）**：`website-build.yml` 的安装步骤改成 `playwright install --with-deps chromium webkit`，渲染验收的 WebKit 那一遍在 CI 里也跑；任务超时从 25 分钟放到 30 分钟（本机 WebKit 那一遍 48 秒，CI 还要多装一个浏览器，原来的余量不够把握）。本机 Playwright 1.59.1 用的 `webkit-2272` 已装好，`test:dist` 里 WebKit 那一遍实际跑了、通过，没有跳过。终端的 `slider-browser.yml` 在 `origin/main` 上已经这样装（同一个 ubuntu-24.04 镜像、同一个 Playwright 1.59.1）。去掉这个提交就回到 CI 只装 Chromium、WebKit 那一遍跳过。

## 后续与替代关系

- `risk.spotSentence` 的九种译文是临时的，和其余 `common` 译文一起等母语核对。研究仓库的共用契约和流水线（写稿、翻译提示词）还不认识 `riskSentence`，要另改：讲币和现货的稿子写 `spot`，十种语言的文件写同一个值。
- 不支持 SVG、AVIF、GIF 正文图片；不处理 JPEG 的 EXIF 旋转；检查器只在官网的 `public/` 下找图片，命令行没有改目录的参数。
- 夹具图片不复制进夹具构建，验收测试自己提供。
- 研究仓库流水线对要点格式的检查不在本仓库，要另改。
