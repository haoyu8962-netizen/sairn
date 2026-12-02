<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-p43-i18n-regressions",
  "date": "2026-12-01",
  "title": "p43 七语两项 P1 回归补齐",
  "kind": "task",
  "status": "verified",
  "topics": ["i18n-runtime", "order-entry"],
  "summary": "实施 p43 七语交叉复核确认的两项 P1：已连接顶栏增加七语场景与裁切断言，账户表格进入独立的三分片 CI 工作流，下单夹具增加逐仓与真实 dynamicActivate 入口，补七语窄屏与热切换用例。新断言抓出手机 320px 俄语、土耳其语 Scale 价格输入被挤到不足 24px，已用最小样式修复；桌面高级订单页签省略与英文相同，按既有设计登记并加守卫。仅本地提交，未推送。",
  "thread": { "id": "8c2b79b1-9a6b-4bbf-821a-689e2ab961d0", "title": "协调模型修复并扩展项目语言" },
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/tests/browser/top-nav-connected.pw.ts" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" },
    { "path": "apps/terminal/tests/browser/account-tables.browser.tsx" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.fixture.tsx" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.browser.tsx" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.pw.ts" },
    { "path": "apps/terminal/tests/browser/desktop-order-entry-layout.pw.ts" },
    { "path": "apps/terminal/tests/browser/order-entry-locales.ts" },
    { "path": "apps/terminal/src/components/trade/tradebox/scale-field.tsx" },
    { "path": ".github/workflows/account-tables-browser.yml" },
    { "path": ".github/workflows/slider-browser.yml" },
    { "path": "scripts/ci-workflows.test.mjs" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/runtime-guardrails.md" }
  ],
  "supersedes": []
}
-->
# p43 七语两项 P1 回归补齐

## 背景与范围

运营方要求按定稿「p43 七语交叉复核与最终修复方案」（本地分支 `docs/p43-i18n-cross-review` 的提交 `89c25320`，尚未进入 `origin/main`）只实施其中两项 P1，基于 `origin/main` 的 `9a1b4e8e` 新建分支 `fix/p43-i18n-regressions`，只做本地提交，不推送、不开 PR、不合并。已撤回的 SEO P1 与其他 P2 不动。七语指 `ko`、`zh-TW`、`vi`、`tr`、`ru`、`pt`、`id`。本记录为同步记录。

## 结论与依据

### P1-1 已连接顶栏与有数据账户表格

- **顶栏。** `top-nav-connected.pw.ts` 在默认矩阵新增七个用例：长邮箱、可存款、配对开启，宽度 1380／1379／1151／1150／1001px。加载场景时用 `fontTextForLocale` 请求越南语、土耳其语、俄语的字体子集，并用同一文本检查字体就绪；先断言 `<html lang>` 已切到目标语。每个场景（含原有拉丁语场景和断开连接场景）都对 `header` 运行布局完整性探针，除账户标识外不允许任何文字裁切。账户标识按设计省略，登记为例外，并要求每个已连接场景恰好找到一个账户标识，防止例外选择器失效后空转。标记为异常的场景另存截图。完整矩阵模式下这七个用例不重复（全量矩阵已含七语）。
- **账户表格。** 定稿要求「在浏览器工作流增加单独并行的 job」，但 `scripts/ci-workflows.test.mjs` 与 ADR 0055 要求每个 PR 工作流只有一个 job。因此改为新增同级工作流 `.github/workflows/account-tables-browser.yml`，单一 job `account-tables`，三分片。这是对定稿的一处偏离，理由是不改 CI 契约。本机两次全套用时分别为 17.6 分钟和 5.0 分钟（同一台共享机器，负载不同，CI 真实耗时待推送后测得），而 `Terminal Browser Tests` 每片已用 13–14 分钟（运行 46261473604），限额 25 分钟，放进原工作流会超时。六个用例改为「一次逐语言对照、一次手机盈亏检查」交替排列，按用例分片后每片各一个长、一个短（`--list` 核对过三片的分配）。CI 契约新增一条断言：新工作流的路径过滤与浏览器工作流一致（各自包含自己的工作流文件），三分片矩阵、分片参数、超时不少于 25 分钟，且原浏览器工作流不重复调用该套件。
- **账户表格夹具在 `origin/main` 上本来就失败。** 替身模块缺少 `FundsActionGeoExecutionError` 导出，Vite 依赖扫描报 `No matching export` 并跳过预构建。桌面持仓表因此渲染为空，1440／1100px 用例在 `SMALL2000` 可见性上失败；390px 用例超过 10 分钟超时（基线 3 通过 3 失败，25.5 分钟，本机同时有类型检查在跑）。在替身里补上同名错误类后，扫描错误为 0，六个用例全部通过。

### P1-2 下单表单七语窄屏、逐仓与热切换

- **夹具。** `mobile-trade-all-orders` 的替身状态增加 `marginMode`：URL 参数 `margin=isolated` 设定初值，`switchMarginMode` 写回状态。夹具在 `window.__orderEntryFixture` 上暴露三个方法：`activate`（调用真实的 `dynamicActivate`，再按 `fontTextForLocale` 等待字体）、`setMarginMode`，以及 `labels`（用组件同一组消息描述符从当前目录取预期译文）。这个入口不加任何 DOM 控件，夹具原有布局不变。原有英中用例保持不变。
- **手机。** 375px 七语、320px 的 `ru/pt/tr/vi`，各在逐仓下切遍八种订单类型。每种类型都运行原有几何与命中区检查（`expectMobileGeometry`），再运行参数化后的 `expectHeaderHitTargets`。订单类型标签按布局判定：被省略时必须占满可用宽度、`title` 为全名，未省略时必须完整显示，并检查实际绘制的字迹覆盖。下拉箭头补了命中测试；保证金标签与杠杆标签不得被裁切。
- **桌面。** 七语各在 1001px 和 1400px 下切遍八种订单类型。逐项检查面板不溢出、网格几何不变、逐仓控件可见且 `title` 为译文、选中的高级类型出现在触发器可访问名称中，并对面板头部运行布局完整性探针。
- **热切换。** 手机在 375px 填写限价草稿（价格 `101.5`、数量 `1.25`）并切到逐仓，桌面在 1400px 填写 TWAP 高级设置草稿（`1.5`／`110`／`120`）。随后切遍七语，再切回英文。每次切换后断言：原输入节点仍挂载，值仍是原字符串；订单类型保持；高级设置仍勾选；目标语标签和可访问名称正确；捕获器里没有任何提交。

### 新断言暴露的界面问题

- **手机 320px Scale 价格输入（已修复）。** 俄语「Начальная цена／Конечная цена」和土耳其语「Başlangıç fiyatı」把输入框挤到 24px 以下（截图里只剩「0.」）。原因是 `ScaleField` 行内布局中，标签按自身宽度收缩，而输入容器 `min-w-0 flex-1` 的基准为 0，所有缺口都由输入框承担。修复：输入容器改为 `min-w-12`，标签沿用原有的 `truncate` 省略，并加 `title` 显示全名（与范围变体一致）。已写入 `CHANGELOG.md`。
- **桌面高级订单页签的省略（未改，按既有设计登记）。** 新断言在 vi/tr/ru/pt/id 下报出页签标签被截断：1001px 时「Stop Market」等，1400px 时「Take Profit Market」等。用同一测试临时跑英文：1001px 时英文「Stop Market」同样是 80px 文字放在 74px 页签里，1400px 时英文「Take Profit Market」同样被截断；法语、印地语在 1001px 也一样。可见这是桌面三等分页签的现有设计，不是七语缺陷，改它是跨语言的设计变更，超出本轮范围。测试把这两个标签节点登记为例外，同时加守卫：可见文字必须等于目录译文，被省略时必须占满整个页签宽度，触发器可访问名称必须含全名。页头其余文字必须完整。
- **范围外观察（未处理）。** 同一临时探针显示：西班牙语 1001px 时「Apalancamiento」被裁切（73px 文字放在 70px 盒内）；阿拉伯语在该测试的菜单点击处超时，原因未调查。

## 验证与限制

本机 macOS，Chrome 通道（顶栏、账户表格配置）与 Playwright 自带 Chromium（下单配置使用 `CI=1`），Node 24.15.0，2026-12-01。最终 SHA 以提交后 Git 记录为准。

- `node --test scripts/ci-workflows.test.mjs`：23/23 通过。变异验证：把新工作流的分片参数改成 `/2` 后，1 项失败。
- `pnpm --filter @sairn/terminal typecheck`：通过，耗时 30 秒。新工作树需先用主检出已校验的副本安装图表库（`node scripts/fetch-chart-library.mjs --from …`），否则会报 `@/types/charting_library` 缺失。
- Vitest：引用 Scale 组件的 11 个测试文件，加上 `design-token-ratchet`、`scale-conversion-price`、`modal-surface-contract`，共 14 个文件、469 个用例全部通过。
- 顶栏：`playwright test --config tests/browser/top-nav-connected.playwright.config.ts`，20 通过（4.7 分钟）。七语 35 个场景字体均就绪，除账户标识外无裁切；俄语 1380px 间距 23.6px，是七语中最小的。变异：给导航项加 `max-w-16 truncate` 后七个七语用例全部失败，撤回后恢复。
- 账户表格：`playwright test --config tests/browser/account-tables.playwright.config.ts`，6 通过（17.6 分钟，0 失败，0 跳过）。变异：把持仓操作列从 232px 缩到 150px，1440px 用例失败（vi、id、en、ja 的列测量与单元格溢出），撤回后恢复。
- 下单：`CI=1 playwright test --config tests/browser/mobile-trade-all-orders.playwright.config.ts`，67 通过（4.9 分钟，0 失败，0 跳过，依赖扫描错误 0；清空 `.vite-mobile-trade-all-orders` 后冷启动）。端口 4183 当时被另一工作树的夹具服务器占用，本机用一份只改端口的临时配置运行，未提交。变异一：俄语「Isolated」译文改为「Изолированная」后，手机 375／320px、桌面 1001px 和桌面热切换共 4 个用例失败。变异二：表单以 locale 为 key 重挂载后，手机与桌面热切换都在第一次切换（ko）时报 `mounted: false`。手机这一项第一次变异写法无效：React Compiler 按稳定的 `i18n` 对象缓存了 key。加 `"use no memo"` 后才真正生效。所有变异均已撤回。
- 未做：Linux（`ubuntu-24.04`）上的首跑与 CJK 系统字体读数，以及 CI 分片的真实耗时，都要等推送后由 CI 给出；本轮按要求不推送。未运行全量构建或全量测试。Biome 配置忽略 `tests/browser/**`，这些文件只经过类型检查。

## 对抗评审

第 1 轮（Codex CLI `gpt-6.2-sol`，`-s read-only`，推理强度 `low`，评审 `9a1b4e8e..9d92ec2c`）：材料隔离，只提供定稿与提交范围。结论 `FAIL`，5 项 P1、1 项 P2。逐条对照代码后的处理如下：

1. 顶栏的「配对开启、可存款」只由 URL 设定，没有断言控件真的处于该状态。**成立，已修。** 夹具从目录读取「Link mobile device」和「Deposit」译文；每个已连接场景断言：配对按钮随开关出现且可用；可存款时存款按钮可用，可访问名称为目录译文，紧凑宽度以上可见文字也是该译文。
2. 允许的省略没有证明是省略号，换成 `text-overflow: clip` 也能通过。**成立，已修。** 手机订单类型标签和桌面高级页签在被截断时，必须计算出 `text-overflow: ellipsis`。
3. 1400px 的七语矩阵没有展开 TWAP 高级设置；热切换只用英文名定位草稿字段。**成立，已修。** 桌面矩阵在 TWAP 下用目录译文勾选「高级设置」，断言触发价、最高价按目录译文可见，面板不溢出、几何不变。热切换每次都用目标语的可访问名称重新定位价格、数量、触发价、最高价和「高级设置」，并要求定位到的就是切换前持有的同一个节点。
4. 逐仓切换绕过了产品的确认路径。**不采纳。** 定稿明确要求「让测试以状态切换 cross／isolated」；保证金对话框的确认路径由 `margin-mode-modal.test.tsx` 等单元测试覆盖，不属于本轮 P1。
5. 热切换没有核对提交收到的值。**部分采纳。** 定稿允许向夹具捕获器提交一次。手机热切换回到英文后提交一次，断言捕获到的是 `orderType: "limit"`、`limitPriceInput: "101.5"`、`sizeValue: 1.25`。
6. Scale 的 48px 下限只被间接覆盖（P2）。**已修。** 手机七语矩阵在 Scale 下断言起始价、结束价输入框不小于 48px。

修复后，以下 5 个变异各自单独施加、跑完即撤回，均使对应用例失败：去掉配对按钮；存款按钮恒为禁用；桌面页签改为 `[text-overflow:clip]`；「Advanced Settings」改为未翻译字面量；Scale 下限改为 `min-w-8`。修复后重跑：顶栏 20 通过（2.7 分钟，端口 4195 被另一工作树占用，改用只换端口的临时配置），下单 67 通过（4.1 分钟），类型检查通过。

第 2 轮（同一模型与强度，评审修复提交 `9d92ec2c..aa52b5a3`，附第 1 轮发现与处理，要求逐条证伪）：`FAIL`。第 3、4、6 项确认关闭，第 4 项的不采纳理由被认可。新提出和未关闭的问题如下，全部采纳：

1. 桌面高级页签的豁免可被 `clip-path` 绕过。已修：被检查的标签及其后代必须 `clip-path: none` 且可见。手机的设计省略同样要求 `clip-path: none`。
2. 唯一一次提交放在切回英文之后，目标语下才出错的提交路径测不到。已修：在俄语下用切换前持有的同一个提交按钮节点提交一次，断言捕获值；其余每次切换都断言捕获记录不增加。
3. 账户标识的省略例外可以掩盖硬裁切。已修：账户标识必须 `text-overflow: ellipsis`，自身及子节点均无 `clip-path`。
4. 默认矩阵没有「已连接、配对关闭」的用例。已修：新增英文地址会话、可存款、配对关闭的用例，覆盖默认六个宽度。

以下 4 个变异各自单独施加、跑完即撤回，均使对应用例失败：桌面页签加 `[clip-path:inset(0_50%_0_0)]`；账户标识改为 `[text-overflow:clip]`；配对入口忽略开关；俄语下提交时把价格改成 `101,5`。修复后重跑：顶栏 21 通过（3.7 分钟），下单 67 通过（5.9 分钟），类型检查通过。

第 3 轮（确认轮，评审 `aa52b5a3..bd12b806`）：`VERDICT: PASS`，第 2 轮四项全部确认关闭，未发现剩余或新增的 P0/P1。两轮自动返工未超过上限，未触发熔断。

调整测试顺序之后，账户表格全套重跑：6 通过（5.0 分钟，0 失败，0 跳过，依赖扫描错误 0）。

## 后续与替代关系

- 推送后核对 `Account Table Browser Tests` 三片和 `Terminal Browser Tests` 两片在 Linux 上的耗时与结果，只对确有设计依据的 CJK 字体差异登记精确例外。
  - 2026-12-02 补记：账户表格工作流在 PR #66 上首次运行，`Terminal Browser Tests` 也第一次跑到本记录的改动。`Terminal Browser Tests` 两片通过；账户表格第 3 片通过，第 1、2 片因只在 Linux 上出现的读数失败。这些读数是英文、西班牙文与阿拉伯文，不是 CJK，也没有设计依据（是否加宽尚未决定）；同一提交在本机 macOS 上复跑通过。运营方当天决定把它们按平台精确登记，所以上面「只对确有设计依据的 CJK 字体差异登记精确例外」这条对这几条读数不再适用。读数与登记方式见 `docs/layout-integrity.md`「Linux 读数」，过程见 [本地 main 合并记录](2026-12-02-origin-main-twap-merge.md)。
- 桌面高级订单页签的省略（含英文）需要设计决定，例如缩小字号、允许两行或改变三等分。之后取消本轮登记的例外。
- 西班牙语「Apalancamiento」裁切和阿拉伯语菜单超时都不在本轮范围内，留待单独排查。
- 本记录实施了定稿的两项 P1；定稿本身仍在本地分支 `docs/p43-i18n-cross-review` 上。
