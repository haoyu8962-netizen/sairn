<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-locale-rule-tests",
  "date": "2026-11-29",
  "title": "官网工作包 F：内容检查器、共用的英文规则、各语言清单的加载与变异框架、按语言的产物测试、阿拉伯语混排测试",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "工作包 F（第二波）：把 copy-contract 的英文规则原样挪到 scripts/content-rules/english.mjs 并逐条比对挪动前的版本；新增内容检查器 node apps/website/scripts/check-content.mjs（契约第 9 节的接口、退出码、rulesVersion，风险级别、结构、取数标记、写死数字、合约代码、功能词、译文对照、文字与语言、残留英文）和三份标准输出夹具；各语言禁用写法清单的加载器、格式校验、逐条正反例测试和变异框架（正式清单由 Codex 起草，本轮只有测试夹具里的最小 ja、zh-Hans 清单）；对 dist 每个页面成立的受限地区说明（§2.2 锚点）和风险句测试；只在 WEBSITE_FIXTURES=1 的一次性构建里生成的阿拉伯语混排浏览器测试，对照的一半去掉隔离组件后 7 条断言失败。本机 test、build、test:dist、test:brand 全部通过，没有跳过。第 1 轮返工（33ecc3a3）按 Codex 对 53a62b6b..3610b35b 的只读评审改了检查器、页面规则和九份清单，12 条里 11 条改、1 条（D 的复制清单）归 D。第 2 轮返工（dbaf033c，最后一轮）按 Codex 对 53a62b6b..a82dcae4 的复审改了数字检查（读可见文字、连字符、只认市场参数语境）、--against 带出英文稿的全部问题、引用式链接和问答题目的对照、CommonMark 代码块边界、页面规则的可见性和链接读法、拉丁字母词典的残留英文、和 B、C 的合并接缝；「HIP-3 市场不支持全仓」九语报 R5 交负责人。没有推送、开 PR 或合并。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["900df1c1", "b07889b1", "3b299fff", "d1b9dff6", "3610b35b", "33ecc3a3", "dbaf033c"],
  "sources": [
    { "path": "apps/website/scripts/check-content.mjs" },
    { "path": "apps/website/scripts/content-rules/README.md" },
    { "path": "apps/website/scripts/content-rules/english.mjs" },
    { "path": "apps/website/scripts/content-rules/checker.mjs" },
    { "path": "apps/website/scripts/content-rules/locale-lists.mjs" },
    { "path": "apps/website/scripts/content-rules/locales/README.md" },
    { "path": "apps/website/tests/content-rules-move.test.mjs" },
    { "path": "apps/website/tests/check-content.test.mjs" },
    { "path": "apps/website/tests/locale-rule-lists.test.mjs" },
    { "path": "apps/website/tests/built/locale-page-rules.test.mjs" },
    { "path": "apps/website/tests/built/bidi-ar.test.mjs" },
    { "path": "apps/website/tests/fixtures/check-content/README.md" },
    { "path": "apps/website/tests/built/page-rules.mjs" },
    { "path": "apps/website/tests/locale-page-checks.test.mjs" },
    { "path": "apps/website/tests/built/bidi-rules.mjs" },
    { "path": "apps/website/tests/bidi-rules.test.mjs" },
    { "path": "apps/website/tests/fixtures/content-rules/locale-list-snapshot.json" },
    { "path": "apps/website/tests/fixtures/content-rules/review-cases.json" }
  ],
  "supersedes": []
}
-->
# 官网工作包 F：各语言的规则测试与内容检查器（2026-11-29）

## 背景与范围

同步记录，2026-11-29，未取得任务标识。工作树 `.claude/worktrees/site-f-locale-rules`，分支 `feat/site-f-locale-rules`，基线是协调会话的接缝提交 `53a62b6b`（分支 `feat/site-wave2-seams`，在 B 骨架 `f06c000e` 之上）。任务来自本地研究仓库的开发文档：工作包 F，第二波和 B 第二步、C、D、E 并行。约定以那里的共用契约第 1、4、5、9、12、15 节为准；官网仓库里的落点写在 [`scripts/content-rules/README.md`](../../../apps/website/scripts/content-rules/README.md)。

授权范围：只在本机提交，不推送、不开 PR、不合并、不发布；不改契约第 15 节归别的工作包的文件（B 的公共接口、`src/i18n/**`、`src/pages/**`、`Ltr.astro`、`site.test.mjs` 都没动）；不加依赖、不加 `package.json` 命令、不改锁文件。交付物 2 的禁用写法清单内容由 Codex 起草，本任务不写清单内容，只做加载、校验、测试和变异框架。

## 结论与依据

四个提交，文件都在 `apps/website/` 下：

1. `900df1c1` 把 `tests/copy-contract.test.mjs` 里的规则定义（16 条已撤回的主张、18 条 R2/R3/R5/R9/R12、延迟、HIP-3 与全仓同句、R10 的两个 dex 模式、R11 的品牌字面量模式）原样挪到 `scripts/content-rules/english.mjs`，测试改为从它读，断言不变。`tests/content-rules-move.test.mjs` 读挪动前的原文件（夹具 `tests/fixtures/content-rules/copy-contract.53a62b6b.txt`，Git blob `6bb27928…` 和 `53a62b6b` 里的文件相同，测试钉着），逐条比对条数、顺序、正则源码、标志和理由。
2. `b07889b1` 内容检查器：命令行 `scripts/check-content.mjs` 照契约第 9 节；逻辑在 `scripts/content-rules/checker.mjs`。各语言清单的加载器 `locale-lists.mjs`（缺文件、JSON 错、多出或缺少字段、规则代号不对、正则编译不过、带 `g`/`y`、正例不中、反例命中都报错，检查器退出 2）；正式清单的目录 `scripts/content-rules/locales/` 现在只有说明。功能词表 `feature-terms.json` 每条写了在官网或终端源码里的出处；简繁字表 `han-variants.json` 376 对。`tests/check-content.test.mjs` 覆盖接口、退出码、标准输出夹具、风险级别、`rulesVersion`、结构、取数标记、数字、合约代码、功能词、译文对照、文字和词典；`tests/locale-rule-lists.test.mjs` 覆盖清单格式、逐条正反例、按页面语言套用和变异。
3. `3b299fff` 按语言的产物测试：`tests/built/page-rules.mjs` 是纯函数，`tests/built/locale-page-rules.test.mjs` 对 `dist/` 每个页面（含法律页、`/blog/`、404）断言受限地区说明是页脚里的 `<p data-restricted-notice>`、链到条款里以「2.2」开头的标题的锚点、用本语言写；带终端链接的 `[data-cta-group]` 有本语言的风险句（取 `common/<文件名>.json` 的 `risk.sentence`）；普通构建里没有任何带 `fixture` 的文件或内容。`tests/locale-page-checks.test.mjs` 用英语、日语、阿拉伯语夹具页证明删句、改链接到 §2.3、移出 `<p>` 或页脚、留英文时对应语言的规则失败。
4. `d1b9dff6` 阿拉伯语混排：`tests/fixtures/bidi/ar-mixed.astro` 用 `@/components/Ltr.astro`，由 `tests/fixtures/bidi/build.mjs` 在 `WEBSITE_FIXTURES=1` 下注入一次性构建（`/ar/fixtures/bidi/`），不在 `src/pages/` 里。`tests/built/bidi-ar.test.mjs` 在 Chromium 里量每个字符的位置：用 `Ltr` 的一半全部通过；不用它的对照一半实测 7 条失败（标题和表格里的日期倒序、行内和表格里的资金费率负号跑到另一端、金额和单位对调、公式倒序）。

取舍（照最保守的做法）：

- 正式清单缺失时，非英语文件一律退出 2，不退回只用英文规则。所以在协调会话放进正式清单之前，检查器查不了任何非英语稿件和词典。
- ~~`--against` 时译文的 `translatedFrom` 不等于英文稿的 `revision` 报问题~~（第 1 轮返工改为照契约 4.2：变旧的译文不比锚点和标记，只有 `translatedFrom` 大于英文稿的 `revision` 才报）。
- `claims` 里的编号必须在 `src/config/feature-claims.ts` 里；它现在是空的，所以任何引用功能主张的稿件现在都过不了。
- front matter 读不出来的稿件按高风险判；`ui` 类型的风险固定为 `normal`、`no-facts`。
- ~~写死数字只在核查表里关键事实的 `anchors` 点名的小节放行~~（第 1 轮返工改为只放行登记过的假设算例本身的数字）；问答的回答里任何数字都报，包括 `24/7`。
- 文字和残留英文的门槛（假名占比 10%、本文字占非拉丁字母 80%、拉丁字母不超过 40%、英语虚词不超过 5%）是本任务定的，计入 `rulesVersion`，需要母语验收时再校。

测试里出现的日语、简体中文、阿拉伯语句子（夹具译文、夹具风险句和受限地区说明、混排页）都是测试文字，不是官网译文；本任务没有写任何界面词典（三个命名空间分属 B、C、D）。

## 验证与限制

在工作树里执行，2026-11-29：

- `pnpm --filter @sairn/website test`：tests 207，pass 207，fail 0，skipped 0。
- `pnpm --filter @sairn/website build`：成功，7 个页面。
- `pnpm --filter @sairn/website test:dist`：tests 103，pass 103，fail 0，skipped 0（含 `bidi-ar.test.mjs` 自己的夹具构建和浏览器测试）。
- `pnpm test:brand`：Brand check passed；终端 vitest 8 个文件 64 条通过；网站 tests 207 通过；brand-cross-app tests 7 通过，均无跳过。
- 检查器命令（仓库根目录）：三份标准输出夹具的命令退出 0，`ok: true`，风险分别为 `normal/no-facts`、`high/facts`、`normal/no-facts`；同一高风险稿不带 `--facts` 为 `normal/no-facts`；三个命名空间的 `en.json` 以 `--type ui` 检查退出 0；`normal/ja.md` 因缺正式日语清单退出 2。当时的 `rulesVersion` 是 `352d006f788d1b24e8c9b478e58deb92f2bc9d4f3563ebc092750f642bf012e1`。
- `pnpm memory:test`：tests 12，pass 12，fail 0，skipped 0。
- `pnpm memory:check`：失败，退出码 1，`ENOENT: no such file or directory, realpath '…/apps/terminal/public/charting_library/charting_library.js'`。这是新工作树没有图表库文件的已知问题（图表库在私有仓库，要跑 `pnpm chart:fetch`），和本记录无关，没有为它改任何文件；本记录的元数据用 `scripts/work-memory.mjs` 的 `parseRecord` 单独解析通过。

限制：

- 产物测试现在只有英语页面可测；非英语页面的部分（按语言的风险句、受限地区说明的本语言文字）写成对 `dist/` 每个页面成立，B 第二步、C、D 合并后自动覆盖。页面语言按路径取，不读 `<html lang>`。
- 混排页的断言量的是字符的排列，不是最终样式；隔离组件的最终样式留到合并之后。
- 合约代码只查带 dex 前缀的写法（`xyz:TSM`），主 dex 的代码（`BTC`）和普通词分不开，不查。
- 本地化的功能词只有日语、简体、繁体、韩语（取终端词典里同一界面标签的译文）；其余语言靠英文词。
- 代码评审（Codex 只读评审）没有做。

## 后续与替代关系

- 协调会话把 Codex 起草、Claude 核对的九份正式清单放进 `apps/website/scripts/content-rules/locales/`。`tests/locale-rule-lists.test.mjs` 会立即要求每份覆盖七个规则代号、每条正反例成立、每条植入干净稿后被查出；`src/i18n/ui/` 出现某种语言的词典时那种语言必须有清单。
- 交给工作包 G：现有英文规则会误伤的写法清单在 `scripts/content-rules/README.md` 末尾（`fork`、`market cap`、`max leverage`、`APR`、`your keys`、同句的 HIP-3 与 cross margin 等），以及功能词在 E 填好功能主张登记表之前过不了 R14。
- 交给工作包 C：取数标记的风险分类现在靠编号前缀 `fee.`、`margin.`；登记模块要保持能被普通 `node` 导入（检查器直接导入 `src/lib/values/registry.ts`）。front matter 里以 `{` 开头的值要加引号，`docs/content-format.md` 宜写明。
- 交给工作包 E：功能主张登记表为空期间，带 `claims` 的稿件都报 R14；发布脚本只认 `riskBasis` 为 `facts` 的结果（问答认 `no-facts`）。
- 需要评审：推送之前按约定由 Codex 只读评审这四个提交。

## 第 1 轮返工（2026-11-29）

Codex 对固定范围 `53a62b6b..3610b35b` 做了只读的对抗评审（12 条：阻断 3、重要 7、次要 2），协调会话定了处理方式，规则是最多两轮。本轮一个提交 `33ecc3a3`，只动 `apps/website/` 下本工作包的文件（契约第 15 节）；新测试逐条在评审范围的代码上跑过，26 条失败（下面每条写了测试名），在本轮代码上全部通过。

逐条结论：

1. **成立（阻断）**：C 的 `LearnTradeBlock.astro` 把 `data-cta-group` 放在 `<section>` 本身，旧的「`closest`／`findAll` 找组」两头都跳过它。改为按「包住链接的组」判断（`closest` 从链接往上找，`<section>` 本身就是组也算）。测试：`a group on the <section> itself covers the links inside it`。
2. **成立（阻断）**：拒绝路径改用不可能被登记的 `test.unregistered.token`；接受路径用 `checkFiles({ valueIds })` 注入，不依赖骨架登记表为空，另对真实登记表里的每个编号逐个断言通过。把 C 分支的 `registry.ts`（连同它读的文件）放进临时副本里跑，检查器的两份测试 38 条全过。测试：`value tokens must be registered and closed…`、`Q&A answers write no numbers…`。
3. **归 D**：D 的变异测试复制清单缺 `scripts/content-rules/english.mjs`，D 的返工处理。本工作包不改，只保证 `tests/copy-contract.test.mjs` 和 `scripts/content-rules/english.mjs` 的相对位置不再变（README 第 1 条写明）。
4. **成立**：数字按规范形比较（保留正负号，小数点和千分位记作分隔符），`10.5`／`105`、`-10`／`10` 都报；链接只剥译文自己那种语言的目录，法律页必须原样链到英文路径；链接提取补上引用式定义、单引号和不带引号的 `href`、尖括号链接和裸网址；变旧的译文照契约 4.2 不比锚点、标记和逐节对应，但禁词、文字、结构、数字照查，`translatedFrom` 大于英文稿的 `revision` 才报。测试：`a translation that drops a token, changes a number…`（12 个变体加变旧、超前两种）。
5. **成立**：Setext 的 H1、H2 和缩进最多三个空格的 ATX 标题都按标题认，四个空格是代码；小节标题也查数字；新增时长和张数两类市场参数（十种语言的单位词）；没闭合的 `{{` 报 `values`；**只有登记过的假设算例的数字能写死**：`critical`、写了 `condition`、`anchors` 点名这一节的事实，只放行它 `condition` 和 `value` 里的数字，不再整节放行。测试：`structure: …`、`hard-coded rates, amounts and market parameters…`、`value tokens must be registered and closed…`。
6. **成立**：禁词和其他文字检查一律跑在读者看到的文字上：问答解析后的 `q`、`a`，词典解析后的每个值，稿件解析后的 front matter 值和去掉 Markdown 标记的正文（原文那一份照旧也扫，同一处只报一次）。合约代码改用检查器自己的写法（单字符代码、带数字的前缀、以数字开头的代码如 `para:2Y`），和 copy-contract 共用的 R10 写法不变（测试钉着它的源码）。测试：`the wording rules read parsed JSON and YAML strings…`、`contract codes with a one-letter code…`。
7. **成立**：功能词改在去掉标记的正文上找（`stop **market** orders`）；`signin.email` 补上 log in／sign in with your email、email login。测试：`a draft or Q&A file that names a product feature…`。
8. **成立**：命令行每个选项按列表读，给两次或给空值（`--against=`、`--against ""`、空的文件路径）退出 2、标准输出为空；模块接口同样拒绝空值；英文对照稿自己的解析问题（如 `nativeReviewed: maybe`）报在每份译文上；`rulesVersion` 补上 HIP-3 同句规则的理由、残留英文用的虚词表、合约代码和数字的写法、法律页路径，`CHECKER_LOGIC_VERSION` 改为 2。测试：`usage and internal errors exit 2…`、`the module refuses the same usage errors…`、`problems of the English draft itself…`、`rulesVersion changes when…`。
9. **成立，有一处按实情调整**：
   - 受限说明的文字必须是这种语言 common 词典里的那句。**协调会话写的是「等于 `restricted.notice`」，照字面做不到**：B 第二步的页脚渲染的是 `restricted.footer`（`{termsLink}` 填 `restricted.termsLink`），`restricted.notice` 是另一句短的（例如日语页脚是「米国および利用規約に記載の…」，`restricted.notice` 是「米国およびその他の…」），现在的骨架英文页脚也是 `restricted.notice` 去掉句号再接「listed in the Terms of Use.」。所以有 `restricted.footer` 时要求整句相等、链接文字相等；只有骨架的 `restricted.notice` 时要求以它开头。用 B 分支的十份词典模拟页脚渲染，十种语言都通过。
   - 链接必须是站内的（带协议或 `//主机` 的算失败）；看不见的说明和风险句（`hidden`、`aria-hidden="true"`、`sr-only`、行内 `display:none`）不算；终端链接必须在显示风险句的组里，组外算失败；市场页必须是 `<main>` 上的页级一组；每种语言 common 词典的 `risk.sentence`、`restricted.notice`、`restricted.footer` 单独做文字检查（`restricted.termsLink` 是名称，日语「利用規約」全是汉字，不查）。
   - **现有英文首页的一处沿用**：首页首屏的两个 pre-IPO 市场按钮（`io:OAI`、`io:ANTH`）在首屏的组旁边、不在组里（`Hero.astro`，不归本工作包），照「组外算失败」首页会挂。`site.test.mjs` 对首页一直用「所在 `<section>` 含有组」的规则，所以只对 `index.html` 保留这条，并收紧为那个组本身要有终端链接和看得见的风险句，评审的「留一个空组」照样失败。记为待负责人决定。
   - 测试：`a risk sentence a reader cannot see does not count`、`an empty group next to a loose link does not cover it`、`a market page without its <main> group…`、`deleting the notice, linking it … off the site…`、`a notice that is not the dictionary's sentence fails…`、`the skeleton's English footer opens with restricted.notice`、`every common dictionary's risk sentence and notice…`。
10. **成立**：评审列的 18 句（九种语言各两句）逐句加进对应条目的正例并改式命中，三处误伤（`교차 비교`、`क्रॉस चेक`、`全倉庫`）加进反例并修正；每处改动在条目的 `why` 末尾写了「第 1 轮返工」。R12 的「同句有禁止词就放行全称」例外九种语言都删掉了，全称、代理绕过和缩写一样到处拦，原先作为反例的引条款句改成正例，反例换成不点名工具的写法。条目编号和规则钉在 `tests/fixtures/content-rules/locale-list-snapshot.json`（附每条一个例句），评审的例句和正常写法钉在 `review-cases.json`，两份都在清单之外：本机把 `de-r2-01` 整条删掉试过，3 条测试失败，恢复后通过。测试：`every real list keeps exactly its pinned entry ids and rules`、`every pinned example … is found by its pinned entry`、`the review's violating sentences are found…`、`no list exempts a sentence because it carries a prohibition word`。
11. **成立（次要）**：断言挪到 `tests/built/bidi-rules.mjs`；表头不是三列、一个数值或列表项也没量到都算失败。`tests/bidi-rules.test.mjs` 不开浏览器、用手造的测量值证明（评审范围的逻辑对空表头返回零条失败）。合并后在集成分支跑阿拉伯语浏览器断言，留给集成。
12. **成立（次要）**：普通构建的夹具检查除了名字和 `fixture` 一词，还找混排页独有的标记（`data-fixture-page`、`data-ltr-case`、它的阿拉伯语标题）；测试核对这些标记都在 `ar-mixed.astro` 里、`src/` 下没有，并证明换到 `/ar/bidi/`、去掉 `data-fixture-page` 也会被找到。测试：`the ordinary build's fixture check finds the bidi page wherever it lands`。

验证（工作树，2026-11-29，Node 24.15.0）：

- `pnpm --filter @sairn/website test`：tests 227，pass 227，fail 0，skipped 0。
- `pnpm --filter @sairn/website build`：成功，7 个页面。
- `pnpm --filter @sairn/website test:dist`：tests 103，pass 103，fail 0，skipped 0（含阿拉伯语混排的夹具构建和 Chromium 测试）。
- `pnpm test:brand`：Brand check passed；终端 vitest 8 个文件 64 条通过；网站 tests 227 通过；brand-cross-app tests 7 通过，均无跳过。
- 检查器命令（仓库根目录）：三份标准输出夹具退出 0，风险分别为 `normal/no-facts`、`high/facts`、`normal/no-facts`；同一高风险稿不带 `--facts` 为 `normal/no-facts`；`normal/ja.md`、`normal/zh-hans.md` 对照 `normal/en.md` 退出 0；三个命名空间的 `en.json` 以 `--type ui` 退出 0；B、C、D 分支的 30 份词典以 `--type ui` 退出 0；重复的 `--against` 和 `--against=` 退出 2、标准输出为空。现在的 `rulesVersion` 以 `16bb8f528056` 开头。
- 新测试在评审范围的代码上（临时副本，只换回 `3610b35b` 的检查器、页面规则和清单）：57 条里 26 条失败。

待负责人决定：

- 首页首屏的 pre-IPO 市场按钮挪进首屏的组，还是保留首页这一处「同一 `<section>` 含有组」的规则（见第 9 条）。
- 有效期表没有 `condition` 和 `value`，所以只带有效期表检查时，假设算例的数字照报。发布脚本（E）如果只拿有效期表跑检查器，带算例的文章过不了；要么发布时也给完整核查表，要么有效期表加一个只放数字的字段（改契约 4.4），需要协调会话定。
- 新增的时长和张数检查会拦「24 hours」「every 8 hours」这类常见说法，已写进 README 交给 G 的误伤清单。

## 第 2 轮返工（2026-11-29，最后一轮）

Codex 对固定范围 `53a62b6b..a82dcae4`（重点 `3610b35b..a82dcae4`）做了只读复审：上一轮 12 条里 1、2、7 已关，其余部分关；新列阻断 2、重要 4、次要 2、合并接缝 3。协调会话定了处理方式，这是第二轮也是最后一轮。前一次返工在 14:04 因额度中断、没有提交，本轮在它留在工作树里的改动（检查器、日语清单和 8 个测试文件）上接着做，逐条核对后补了几处，一个提交 `dbaf033c`，只动 `apps/website/` 下本工作包的文件。

逐条结论（「测试」写的是修正前会失败的那条）：

1. **阻断 1，成立**（和重要 6 的后一半一起改）：数字检查原先扫原始行，`**8** hours`、`10 **contracts**` 拆开了单位，时长和张数的写法也不接受连字符。改为按小节拼出读者看到的文字（去掉 Markdown 标记、HTML 标签和注释、不可见的格式字符），逐句查；数字和单位之间可以是空格、连字符或短横；时长和张数只在句子或所在小节的标题讲市场参数时算（十种语言的语境词，`MARKET_CONTEXT`，计入 `rulesVersion`），费率和金额照旧一律算。评审的两句在修正前退出 0，现在分别报 `8 hours`、`10 contracts` 和 `24-hour`。测试：`market numbers are read as the reader sees them and joined by a hyphen (round 2, blocking 1)`（另含零宽空格、软连字符、HTML 注释、短横、小节标题语境、缩进代码块不算正文）。
2. **阻断 2，成立**：带 `--against` 时先把英文稿当作独立稿件完整跑一遍，它的每一条问题都以 `translation` 报在每份译文上，信息里写「the English draft … has a problem of its own (R12, line 28)」，译文因此不通过、退出 1。为此原来那条译文对照测试的英文稿注入了它用到的取数编号（它本身要先过）。测试：`with --against, the English draft's own rule problems are reported on the translation (round 2, blocking 2)`。
3. **重要 3，成立**：引用式链接按「标签 → 目标」解析（标签不分大小写、空白合并，先出现的定义生效），比的是用到定义的链接，不是定义本身；`[文字][标签]` 的标签没有定义时另报 `structure`。问答的 `q` 和 `a` 分别比数字和链接，信息里写明 question 或 answer。评审的两组输入修正前都通过。测试：`reference links resolve label to target; Q&A questions keep their numbers and links (round 2, important 3)`。
4. **重要 4，成立**：`href` 先照浏览器的规则去掉首尾的空白和控制字符、中间的制表符和换行，再判断站内站外；没有 `open` 的 `<details>` 里只有 `<summary>` 算看得见，另把没有 `open` 的 `<dialog>` 算作看不见（评审没列，同一类）；西语、法语、德语词典的风险句和受限说明除了文字系统、不等于英文同一键之外，还要过残留英文的门槛，页脚里的说明也一样。B 第二步分支的九份 common 词典本机过一遍都通过。测试：`an href with surrounding spaces is read as the browser reads it`、`text inside a closed <details> is not shown…`、`a Spanish, French or German dictionary sentence that is English in other words fails`（均带 round 2, important 4）。
5. **重要 5，成立**：代码块按 CommonMark 分（`classifyBlocks`）：缩进四列（不接在段落后面，列表项里按内容列算）、最多缩进三列的围栏、只有同种字符且不短于开头的围栏才关闭、引用块里的围栏随引用块结束。正文里原始 HTML 的 `<h1>`…`<h6>`（代码片段里的不算）和引用块里的标题报 `structure`；合约代码在读者看到的文字上也查，`xyz:**Q**`、`dex2:**ZZZ**` 都报。测试：`code blocks end where CommonMark ends them; raw HTML and quoted headings and split contract codes are found (round 2, important 5)`。
6. **重要 6，部分成立**：后一半（阅读时长、内容计数被当成市场参数）成立，和第 1 条一起改，十种语言各一组正例和反例：`durations and sizes count only as market parameters, in all ten languages (round 2, important 6)`。其中「本文比较 10 份合约」在 `a82dcae4` 上本来就不报（`份合约` 不是张数的单位词），评审这一句复现不了，测试照样钉住它不报；「2 分钟读完」修正前报 `2 分`。前一半（「HIP-3 市场不支持全仓」九语都报 R5）是现有英文同句规则带来的，照协调会话的决定不放宽，交负责人（见下）。
7. **次要 7，成立**：数字字符引用超出范围（`&#99999999;`）、零或代理区时读成 U+FFFD，不再抛 `RangeError`，整批照常输出逐文件 JSON。测试：`an out-of-range character reference reads as U+FFFD instead of ending the run (round 2, minor 7)`。
8. **次要 8，成立**：混排页的表头只量 `table > thead > tr > th`。测试从内存里提供去掉 `<thead>` 标签、保留 `<tr><th>` 的同一页，要求列检查失败：`a table whose header row lost its <thead> fails the column check (round 2, item 8)`。在 `a82dcae4` 的副本里把查询换回 `table th` 跑过，这一条失败、其余三条通过。
9. **合并接缝 9，成立**：混排页的属性改成它自己的 `data-bidi-fixture`，普通构建的夹具检查不再认通用的 `data-fixture-page`（B 的夹具模板用它）。另把评审轮里加的「按混排值找」改成五个值同时出现才算（单独的 `-0.0125%` 在 D 的市场页上完全可能出现，原写法合并后会误报）。R6 的市场页改按 `<main>` 上 D 的标记认（`data-market-page`、`data-market-directory`、`data-market-listing`），不按路径，B 放在 `markets/` 下的占位页按普通页面查（它的组里有风险句，能通过）。普通构建里 `markets/` 下的每页都要带这三个之一，或 D 的部署方对比页、迁移说明页的 `data-deployer-comparison`、`data-migration-notice`（在 D 分支的模板里核对过），否则失败。测试：`market pages are found by work package D's marker on <main>, not by their path (round 2, merge seam 9)`、`the bidi fixture's markers are its own…`。**合并时要做的**：在集成分支上用 `WEBSITE_FIXTURES=1` 的 65 页构建跑一次 `test:dist`；本工作包的工作树里做不了这一步。
10. **合并接缝 10**：D 的测试问题，本工作包不改。
11. **合并接缝 11，成立**：取数标记照 C 的 `markdown.ts`（`/\{\{value:([a-z0-9.-]+)\}\}/`）：不许空格、编号只用小写字母、数字、`.`、`-`，`{{ value:brand.name }}` 报 malformed。核查表读每条关键事实的 `numbers`（契约 4.4，规范形式的十进制字符串，写成 `"1,000"` 退出 2），只在它锚定的小节放行；稿件里的数字按稿件语言读成规范形式再比（德语 `0,045 %`）。完整核查表的 `condition`、`value` 仍然读，两者取并集。测试：`value tokens are written exactly as work package C reads them`、`a validity table's numbers allow a worked example's numbers…`（均带 round 2, merge seam 11）。
12. **上一轮第 10 条的新输入**：日语「本人確認の手続きは必要ありません」补进 `ja-r12-01`（`の?手続き`），正例和 `review-cases.json` 同步加上，另加一个反例「口座開設には本人確認の手続きが必要です」；条目编号和规则不变，`locale-list-snapshot.json` 不用改。

修正前会失败的证据：把 `a82dcae4` 的 `apps/website`（连同构建要读的 `brand/`、`legal/`、`apps/terminal/src`，只读复制）放进会话的临时目录，换上本轮的测试文件，页面规则里给新导出的名字补上等于「没有这项检查」的空实现：三个单元测试文件 66 条里 15 条失败，正好是本轮新增或改过的 15 条（8 条检查器、5 条页面规则、评审例句、取数标记的旧测试）；评审原文里的每个输入另用脚本逐个跑过，修正前全部复现（`本文比较 10 份合约` 除外，见第 6 条），修正后全部按预期报或不报。

验证（工作树，2026-11-29，Node 24.15.0）：

- `pnpm --filter @sairn/website test`：tests 240，pass 240，fail 0，skipped 0。
- `pnpm --filter @sairn/website build`：成功，7 个页面。
- `pnpm --filter @sairn/website test:dist`：tests 104，pass 104，fail 0，skipped 0（含阿拉伯语混排的夹具构建和 Chromium 测试）。
- `pnpm test:brand`：Brand check passed；终端 vitest 8 个文件 64 条通过；网站 tests 240 通过；brand-cross-app tests 7 通过，均无跳过。
- 检查器命令（仓库根目录）：三份标准输出夹具退出 0，和 `*.expected.json` 逐字相同（`rulesVersion` 换成占位符后），风险分别为 `normal/no-facts`、`high/facts`、`normal/no-facts`；同一高风险稿不带 `--facts` 为 `normal/no-facts`；`normal/ja.md`、`normal/zh-hans.md` 对照 `normal/en.md` 退出 0；三个命名空间的 `en.json` 以 `--type ui` 退出 0；B 第二步、C、D 分支的 36 份词典以 `--type ui` 退出 0；重复的 `--against` 和 `--against=` 退出 2、标准输出为空。现在的 `rulesVersion` 以 `474a8bf5baea` 开头。

待负责人决定：

- 「HIP-3 市场不支持全仓」这类解释句在九种语言里都报 R5：来自现有英文规则（HIP-3 或 deployer 与 cross margin 同句），按协调会话的决定不放宽。要放行就得改英文规则本身（`scripts/content-rules/english.mjs`，挪自 `copy-contract.test.mjs`），各语言清单的同句条目跟着改。
- 上一轮留下的两件仍待定：首页首屏 pre-IPO 按钮在组外（`index.html` 的沿用规则）；有效期表的 `numbers` 已照契约 4.4 读，驱动脚本（G4）和 C 的 `facts` 集合定义是否已带上这个字段，合并时核对。

限制：

- 市场参数的语境只看本句和所在小节的标题。把语境放在上一句、小节标题又不讲参数的写法（「Funding is paid between traders. It happens after 8 hours.」）查不出来；反过来，讲参数的小节里的阅读时长会报。写进了 README，交给 G 的误伤清单也改了。
- 合并接缝 9 的 65 页夹具构建、C 的登记模块和 D 的市场页标记只在各自分支的源码上核对过，集成分支上要再跑一次 `test:dist`。
