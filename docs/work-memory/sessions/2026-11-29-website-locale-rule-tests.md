<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-website-locale-rule-tests",
  "date": "2026-11-29",
  "title": "官网工作包 F：内容检查器、共用的英文规则、各语言清单的加载与变异框架、按语言的产物测试、阿拉伯语混排测试",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "工作包 F（第二波）：把 copy-contract 的英文规则原样挪到 scripts/content-rules/english.mjs 并逐条比对挪动前的版本；新增内容检查器 node apps/website/scripts/check-content.mjs（契约第 9 节的接口、退出码、rulesVersion，风险级别、结构、取数标记、写死数字、合约代码、功能词、译文对照、文字与语言、残留英文）和三份标准输出夹具；各语言禁用写法清单的加载器、格式校验、逐条正反例测试和变异框架（正式清单由 Codex 起草，本轮只有测试夹具里的最小 ja、zh-Hans 清单）；对 dist 每个页面成立的受限地区说明（§2.2 锚点）和风险句测试；只在 WEBSITE_FIXTURES=1 的一次性构建里生成的阿拉伯语混排浏览器测试，对照的一半去掉隔离组件后 7 条断言失败。本机 test、build、test:dist、test:brand 全部通过，没有跳过。没有推送、开 PR 或评审。",
  "thread": null,
  "baseCommit": "53a62b6b",
  "commits": ["900df1c1", "b07889b1", "3b299fff", "d1b9dff6"],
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
    { "path": "apps/website/tests/fixtures/check-content/README.md" }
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
- `--against` 时译文的 `translatedFrom` 不等于英文稿的 `revision` 报问题（契约里「变旧期间不比较」说的是构建测试）。
- `claims` 里的编号必须在 `src/config/feature-claims.ts` 里；它现在是空的，所以任何引用功能主张的稿件现在都过不了。
- front matter 读不出来的稿件按高风险判；`ui` 类型的风险固定为 `normal`、`no-facts`。
- 写死数字只在核查表里关键事实的 `anchors` 点名的小节放行；问答的回答里任何数字都报，包括 `24/7`。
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
