<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-28-orderbook-heading-units",
  "date": "2026-11-28",
  "title": "订单簿与近期成交列头的单位不再被截",
  "kind": "task",
  "status": "verified",
  "topics": ["i18n-runtime"],
  "summary": "订单簿与近期成交列头在新语言下截掉单位，本任务按定稿方案修复。先到官方终端只读取证，再量出改前读数：14 种语言 × 4 种单位 × 236–302px。运营方定了三项：短写照用；近期成交列头去掉全大写；越南语登记例外。改动如下：订单簿累计列新增 Order book column 上下文；近期成交数量列复用 ORDERBOOK_LABELS.size；西语、印尼语、土耳其语、俄语、阿拉伯语使用短写；单位的隐藏断点从 239px 拆出，改为 261px（只作用于桌面列头）。新增浏览器测试和目录测试，对改前的代码全部失败，13 处变异也都被拦住。Codex 两轮评分 7 和 9.2，指出的问题都已修复。PR #33 第一次 CI 在 Linux Chromium 上截掉阿拉伯语累计列的 (USDC)（261.5–263px），运营方 2026-11-29 选择登记只在 Linux 上计入的例外。第二轮 CI 全部通过，2026-11-29 以合并提交 5da0eb3cf 合入 main。",
  "thread": null,
  "baseCommit": "af9131a7a",
  "commits": ["22a43912d", "8d8a6894a", "92e51f5f5", "5da0eb3cf"],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-11-28-static-number-placeholders.md" },
    { "path": "docs/work-memory/sessions/2026-11-26-terminal-seven-new-languages.md" },
    { "path": "docs/orderbook-layout.md" },
    { "path": "docs/recent-trades.md" },
    { "path": "docs/i18n-presentation.md" },
    { "path": "docs/adr/0046-one-size-unit-for-order-entry-and-order-book.md" }
  ],
  "supersedes": []
}
-->
# 订单簿与近期成交列头的单位不再被截

## 背景与范围

同步记录，2026-11-28，没有任务标识。任务由多语言编排会话派发，运营方的决定经编排会话转达。

- **来源**：
  - [静态数字记录](2026-11-28-static-number-placeholders.md)「后续与替代关系」中的订单簿与近期成交列头一项；
  - [七种语言记录](2026-11-26-terminal-seven-new-languages.md)「待决项」第 7 条。
- **问题**：在默认布局的 1421px 宽度下，订单簿面板只有 263px，三列等宽。四个字母的单位会被截掉，例如永续计价模式下的 `(USDC)`，或 `(HYPE)` 这样的基础币。
- **分支**：`claude/orderbook-heading-units`，从 `main` `af9131a7a` 切出（PR #30 合入后）。
- **PR #30 的合并**：2026-11-28 合入 `main`（合并提交 `af9131a7a`）。合并时 CI 里的「Build website」失败了，原因是官网行情快照已经 7.8 天没更新，超过 7 天的上限，与 PR #30 的改动无关。运营方决定直接合并。
- **范围**：
  - 包括：桌面订单簿列头（Price / Size / Total）；近期成交列头（Price / Size / Time），手机非紧凑视图也用同一组件；14 个语言目录。
  - 不包括：手机左右分栏和紧凑订单簿的列头，它们用自己的消息；账户表格布局，另行处理。

## 结论与依据

### 官方终端取证（只读）

- **方式**：在运营方已登录的 Chrome（中文界面）里只读查看，未连接钱包，未签名，未下单。另用无头 Chrome 未登录查看英文界面。
- **列头写法**：订单簿是 `价格 / 数量（HYPE） / 合计（HYPE）`，近期成交是 `价格 / 数量（HYPE） / 时间`。
  - 文字和单位是一整串：`white-space: normal`，`overflow: visible`。
  - 没有省略号，不隐藏单位；近期成交列头也不是全大写（`text-transform: none`）。
- **窄宽度**：在页面里临时把列头行设成 180px 和 140px，列头折成两行，行高从 16.5px 变成 33px。量完已还原。
- **默认宽度**：无头 Chrome 在 1100、1280、1421、1600、1920px 宽时，面板行宽依次为 217、256、243、276、336px。列宽始终是 `1fr 2fr 2fr`；`Size (HYPE)` 宽 67.5px，`Total (HYPE)` 宽 71.6px，都放得下。
- **一次误点**：取证中误点了「全仓」按钮，打开了保证金模式弹窗。随即用 × 关闭，没有确认；之后核对，保证金模式仍是全仓。

### 改动前读数

- **测量方法**：
  - 用本工作树的夹具 `orderbook-layout.html`，无头 Chrome，字体 Inter Variable 12px 已加载。
  - 余量 = 列宽 − 文字与单位所需的宽度，负数即被截。
  - 测量脚本是临时的，放在会话草稿目录，不入库。
- **夹具改动**：为了测量，夹具加了 `locale`、`pairName`、`sizeMode`、`bookView` 四个选项。行情桩里的 `useSelectedMarketInfo` 改用 `useSyncExternalStore`，以便切换交易对名。这两处改动随本任务入库，供新测试使用。
- **263px 时**（三列各 79.67px）：
  - 订单簿数量列：
    - 被截的有 es（`(USDC)` −10.3、`(HYPE)` −8.2）、id（−6.1、−4.0）、ru（−9.1、−7.0）；
    - tr 和 vi 只在配 `(USDC)` 时被截，分别差 0.8 和 1.0px。
  - 订单簿累计列：tr 差 6.7 和 4.6px，ar 差 2.3 和 0.2px。
  - 近期成交数量列：
    - 列头原为全大写加 `tracking-wider`，同样宽度下比订单簿列头宽 15–30%；
    - 用的是全站共用的 `Size`；
    - `(BTC)` 下被截的有 vi −25.3、id −12.0、es −13.4、pt −22.9、fr −0.1、tr −5.9、ru −9.2。
  - 价格列和时间列：14 种语言都放得下。
- **240px 时**：英文也被截，订单簿累计列 `(USDC)` 差 0.5px，近期成交 `(HYPE)` 差 2.4px。所以按方案，单位的隐藏断点要从 239px 那条规则里拆出来。
- **282px 时**：价格列最小余量是 es 的 15.7px，价格列不用改。
- **8 个字母的币名**（`FARTCOIN`）：三档宽度都由单位自己截断，文字完整。

### 运营方的三项决定（2026-11-28）

1. **短写照用**：
   - 数量列：id「Ukr.」、es「Tam.」、tr「Mik.」、ru「Разм.」；
   - 累计列：tr「Top.」、ar「إجمالي」；
   - 其余语言沿用现有译文。
   - 这些短写都没有经过母语审校。各候选的实测宽度见下表。
2. **近期成交列头去掉全大写**：与本终端订单簿列头、官方成交列头一致；手机非紧凑成交列头一起改。紧凑模式用的是同一个表头元素，也跟着改了，只是应用里目前打不开。保留全大写的话，fr 和 ru 还得再写更短的形式，vi 连 `(BTC)` 也放不下。
3. **越南语登记显式例外**：「Lượng」没有更短的写法，`SL` 会被读成止损，`KL` 留给成交量。
   - 运营方没有选另一种做法：把断点提到能放下它的宽度。
   - 编排会话提问时，按当时的估计写的是 263–265px。改后实测，单位显示时被截的宽度一直到 266px，见下文。

**候选短写的宽度**（px，在 263px 量；括号里是全大写时的宽度）：

| 语言 | 列 | 现在 | 候选 |
|---|---|---|---|
| id | 数量 | Ukuran 41.0 | Ukr. 22.8（30.6）；Jml. 23.7（30.3） |
| es | 数量 | Tamaño 45.1 | Tam. 27.6（31.7）；Cant. 30.0（39.7） |
| tr | 数量 | Miktar 35.6 | Mik. 23.8（28.0）；Mikt. 27.7（35.9） |
| tr | 累计 | Toplam 41.5 | Top. 24.8；Topl. 27.7 |
| ru | 数量 | Размер 43.9 | Разм. 33.0（39.8）；Кол-во 41.2 |
| ar | 累计 | الإجمالي 37.1 | إجمالي 30.8；المجموع 31.5；مجموع 28.7 |

### 实现

- **消息**：
  - `config/orderbook-labels.ts` 的 `total` 改为 `msg({ message: "Total", context: "Order book column" })`。
  - `trades-panel.tsx` 的数量列头改用 `t(ORDERBOOK_LABELS.size)`，同时去掉列头的 `uppercase tracking-wider`。
- **目录**：
  - `pnpm i18n:extract` 为每个目录新增一条带上下文的 `Total`。
  - 不改短的 12 种语言，照抄各自共用的 `Total`；tr 写「Top.」，ar 写「إجمالي」。
  - 数量列条目改了 es、id、tr、ru 四种；pt「Tam.」和 vi「Lượng」是原来就有的短写。
  - 共用的 `Size`、`Total` 不变，下单表单、悬停提示、余额表仍显示完整的词。
- **断点**（`styles.css`）：
  - 原来的 `@container orderbook-panel (max-width: 14.9375rem)` 同时隐藏单位和标签页文字，现在拆成两条：
    - `max-width: 16.3125rem`：在 ≤261px 隐藏 `.orderbook-grid .orderbook-asset-heading`（桌面订单簿列头）和 `.trades-asset-heading`；
    - `max-width: 14.9375rem`：在 ≤239px 隐藏 `.orderbook-asset-heading` 和 `.orderbook-tab-label`，与原来相同。手机紧凑簿的列头也用 `.orderbook-asset-heading`，所以它仍按这一档隐藏。
  - 第一版取的是 `max-width: 16.25rem`（≤260px），而且没有限定选择器。Codex 第一轮审查后改成现在的写法，原因见「Codex 只读审查与修订」。
  - 取法：改后从 236 到 302px 逐个像素实测，除越南语那一格外，14 种语言从 261px 起都放得下；按方案应取 261 − 1 = 260。但面板宽度可以是小数，260.1–260.3px 时俄语累计列 `(USDC)` 仍差 0.02–0.09px，所以断点取 261px，仍在方案定的 262px 上限之内。
- **改后读数**（越南语那一格除外）：
  - 261px：最小余量 0.22px，是俄语累计列 `Всего (USDC)`（断点取 261px 后，这一宽度隐藏单位，大于 261px 的宽度余量不小于它）；
  - 262px：最小余量 0.55px；
  - 263px：最小余量 0.88px；
  - 282px：价格列最小余量 15.66px，是西班牙语「Precio」。
  - 越南语订单簿数量列配 `(USDC)` 时，261–266px 差 1.7–0.02px，263px 差 1.02px，267px 起放得下；断点取 261px 后，单位显示的宽度里被截的是大于 261px 到 266px。
  - 近期成交和订单簿现在使用同一组宽度。

### 测试

- **`tests/browser/orderbook-layout.pw.ts`**：新增「order book and trade headings」，每种语言一个用例，共 14 个。
  - **宽度**：240、261、261.5、262、263、282px。
  - **单位**：`(BTC)`、`(USDC)`、`(HYPE)`、`(FARTCOIN)`；近期成交恒为基础资产，所以不测 `(USDC)`。
  - **核对方法**：
    - 订单簿和近期成交都量，逐格比较文字和单位的实际渲染宽度与自然宽度；
    - 再用 `findLayoutIntegrityIssues` 跑一遍，容差为默认的 1px；
    - 先断言 Inter Variable 已加载。
  - **预期**：
    - ≤261px：单位隐藏，文字完整；
    - 大于 261px：四个字母以内的单位完整；
    - 每一格都先断言哪些列有单位节点（订单簿第 2、3 列，近期成交第 2 列），防止漏渲染的单位被当作「没有单位」跳过；
    - 8 个字母的单位可以被截，但文字必须完整。
  - **例外清单**：`CUT_UNIT_EXCEPTIONS` 只有越南语这一条，在测到的宽度里出现 3 次（261.5、262、263px）。实测结果必须与清单完全一致：多截一格，或者例外不再出现，测试都会失败。
- **手机紧凑簿**：同一文件新增一个用例，紧凑簿在 261、250、240px 仍显示列头单位，239px 才隐藏。
- **浏览器 CI**：`orderbook-layout.pw.ts` 原来不在浏览器 CI 里（新增用例之前就是这样），现在加进 `.github/workflows/slider-browser.yml` 共用配置那一步，`scripts/ci-workflows.test.mjs` 仍然通过。
- **`src/lib/tests/orderbook-catalogs.test.ts`**：
  - `Size` 的列短写改为新值；
  - 新增 `Total` 一组：每个目录里共用与带上下文两条，带上下文那条只被 `orderbook-labels.ts` 引用，共用那条仍被悬停提示引用，两条各自解析；
  - 共用的 `Size` 不再被 `trades-panel.tsx` 引用。
- **`src/lib/tests/trades-panel.test.tsx`**：渲染近期成交，数量列头必须显示带上下文的消息，而不是共用的 `Size`。
- **AGENTS.md**：「Order book」回归清单加入 `orderbook-catalogs.test.ts`。

### 文档

- **`docs/orderbook-layout.md`**：写入列头消息、短写、单位规则与断点、越南语例外、改前改后读数、测试方法；面板宽度档改为 ≤261、≤239、≤179px 三档，并写明手机紧凑簿的单位仍按 ≤239px。
- **`docs/i18n-presentation.md`**：在列头上下文一条里补上 `Total`、新短写、近期成交复用，并注明这些短写没有经过母语审校。
- **`docs/recent-trades.md`**：写明列头不再全大写、数量列复用订单簿消息、单位 ≤261px 隐藏，并补上浏览器测试命令。
- **`CHANGELOG.md`**：Fixed 写列头单位修复与越南语例外，Changed 写近期成交列头不再全大写。
- **七种语言记录**：在「待决项」第 7 条末尾追加「已处理」，指向本记录。

## 验证与限制

### 测试先失败

- **做法**：把 `trades-panel.tsx`、`orderbook-labels.ts`、`styles.css` 和 14 个目录临时换回 `af9131a7a` 的版本，测试与夹具保持改后的版本。
- **结果**：
  - 浏览器测试 14 个列头用例全部失败。首个失败是 240px 时单位仍然显示，id 和 es 已经被截。
  - 目录测试 113 项里 25 项失败。
- 换回改后的版本后，以上测试全部通过。

### 变异检查

第一版（断点 260px）上做的检查。每次只改一处，跑对应语言的列头用例，然后恢复：

| 编号 | 改动 | 结果 |
|---|---|---|
| M1 | 断点改为 16.3125rem（≤261px 隐藏） | en 在 261px 失败 |
| M2 | 断点改为 16.1875rem（≤259px 隐藏） | en 在 260px 失败 |
| M3 | ru 数量列改回 Размер | 浏览器 ru 失败，目录测试 2 项失败 |
| M4 | tr 累计列改回 Toplam | 浏览器 tr 失败，目录测试 2 项失败 |
| M5 | 近期成交列头恢复全大写 | fr 失败 |
| M6 | 近期成交改回共用的 `Size` | 浏览器 es 失败，`trades-panel.test.tsx` 1 项失败 |
| M7 | 删去越南语例外的宽度 | vi 失败 |
| M8 | vi 数量列写成 SL，例外不再出现 | vi 失败 |
| M9 | `total` 去掉上下文 | 浏览器 ar 失败，目录测试 2 项失败 |

- 每轮之后用 en 和 ar 跑基线，都通过。
- **一次作废的结果**：第一轮恢复用的是 `tar xf`，保留了旧的修改时间，Vite 开发服务器没有察觉 CSS 已恢复。M2 之后的结果因此作废，改用 `tar xmf` 恢复后，M2–M9 重跑一遍。上表是重跑的结果。

### Codex 只读审查与修订（2026-11-28）

- **审查方式**：`codex exec -m gpt-6.2-sol -s read-only`，推理强度 medium，约 7.7 万 token，只做静态审查，没有复跑测试。审查对象是第一版的未提交改动。
- **评分**：7/10，两项 P2、三项 P3。逐条核对后全部成立，修法如下。
  1. **P2 手机紧凑簿也丢了单位**：紧凑簿的列头在同一个 `orderbook-panel` 容器里，也用 `.orderbook-asset-heading`（`mobile-book-chrome-view.tsx`）。第一版的 260px 规则会让它在 240–260px 宽时不再显示单位，而本任务明确不改紧凑簿。修法：新规则只选 `.orderbook-grid .orderbook-asset-heading` 和 `.trades-asset-heading`，紧凑簿仍按原来的 ≤239px 隐藏。新增紧凑簿用例；去掉选择器限定的变异 M10 会让它失败。
  2. **P2 浏览器 CI 不跑这个文件**：`slider-browser.yml` 逐个列出测试文件，原来就没有 `orderbook-layout.pw.ts`。修法：把它加进共用配置那一步。CI 用的是 Linux 上的 Chromium，那里的读数还没看过，要等推送后的第一次 CI 才知道。
  3. **P3 漏渲染单位节点也能通过**：原来的断言里，没有单位节点的列会被当作「无单位」跳过。修法：每一格先断言单位节点在哪几列。把累计列的单位类名改掉的变异 M12 会让它失败。
  4. **P3 260 到 261px 之间的小数宽度**：实测 260.1–260.3px 时，俄语累计列 `(USDC)` 的单位比自然宽度窄 0.09–0.02px，260.4px 起放得下。修法：断点改为 16.3125rem（≤261px），测试加上 261.5px，越南语例外的宽度改为 261.5、262、263px。断点改回 260px 的变异 M11 会让 en 在 261px 失败。
  5. **P3 检查结果是「待补」**：已在下面补齐。
- **修订后的浏览器套件**：20 个用例全部通过（14 种语言的列头、紧凑簿、原有 5 个），用时 53.7 秒。修订后的变异：

| 编号 | 改动 | 结果 |
|---|---|---|
| M10 | 新规则不限定选择器 | 紧凑簿用例在 261px 失败 |
| M11 | 断点改回 16.25rem（≤260px） | en 在 261px 失败 |
| M12 | 累计列单位改用别的类名 | ru 在 240px 失败（单位节点断言） |
| M13 | 累计列单位改为空文本（第二轮后加的断言） | ru 在 240px 失败 |

  基线（ru 列头与紧凑簿两个用例）都通过。

### Codex 第二轮（2026-11-28）

- 同样的命令，只审第一轮之后的修订，约 7.2 万 token。评分 9.2/10，没有 P0–P2。
- 三项 P3 都成立，已修：
  - 七种语言记录里追加的那句还写着 260px，改为桌面 ≤261px、紧凑簿 ≤239px；
  - CHANGELOG 首句限定为四个字母以内的单位，越南语例外写成「大于 261px、到 266px 为止」，旧行为写成「239px 及以下」；`docs/orderbook-layout.md` 里的例外范围同样改为大于 261px；
  - 浏览器测试在每个应有单位的列直接断言单位文字是 `(${unit})`。把累计列单位改成空文本的变异 M13 会让 ru 在 240px 失败。
- 修订后浏览器套件 20 个用例全部通过（与构建同时运行，用时 1.5 分钟）。

### Gemini 4 Neon 终审（2026-11-28）

- **方式**：`agy --model gemini-4-neon-xhigh --sandbox --mode plan`，只读，命令限白名单。材料：除语言目录外的差异、语言目录差异、本记录、两轮 Codex 原文，另可读工作树源码。
- **评分**：9.2/10，没有必修项。
- **五条建议，核对后都成立，已修**：
  1. `setBrowserMarketPairName` 用对象展开复制行情数据，会把 `midPriceReceivedAt` 的 getter 固定成一个时间戳；共用夹具的长用例跑过 10 秒后，紧凑簿中间价会被当作过期。改为用 `createSelectedMarket(pairName)` 重新生成，getter 保留。
  2. 浏览器测试的 `labelComplete` 在标签为空时也是真。改为同时要求标签非空。另外，长符号那一格补上断言：单位不应被隐藏。
  3. 三处文档把 2026-11-28 新增的短写数成了五个。实际是六个，分布在五种语言（es、id、ru 各一，tr 两个，ar 一个），已改正。
  4. `docs/recent-trades.md` 里原来的「低于 240px」「低于 200px」改为「不超过 239px」「不超过 199px」，与容器查询一致。
  5. 共用夹具和行情桩改过以后，同一配置下的其他浏览器用例没有记录复跑结果。已补跑，见下。
- 以上修订是在终审之后做的，没有再送 Gemini 复审。

### PR #33 第一次 CI：Linux 上的阿拉伯语（2026-11-28/29）

- **经过**：PR #33 头提交 `8d8a6894a`（合入 `main` `6bf37b8cc` 之后）的第一轮 CI，8 项里 7 项通过，「Build website」也过了。「Terminal browser regressions (1/2)」失败，51 个用例里只有 1 个没过：`ar order book and trade headings keep their labels and short units whole`。失败断言是例外清单不一致：实测比清单多出 `book 2 USDC 261.5`、`book 2 USDC 262`、`book 2 USDC 263`，也就是阿拉伯语订单簿累计列「إجمالي (USDC)」在这三个宽度被截。其余 13 种语言（越南语的三格例外也一样）在 Linux 上的结果和本机一致。CI 没有上传测试产物，这一轮也没有打印差多少像素。
- **原因**：两种网页字体（Inter、IBM Plex）都没有阿拉伯字形，阿拉伯文由系统的回退字体绘制。本机 macOS Chrome 在测试的各宽度都放得下，CI 的 Linux Chromium（`playwright install --with-deps chromium`，ubuntu-24.04）用的回退字体更宽。具体是哪种字体没有核对。上面「限制」里写的 Linux CI 风险，就是在这里应验的。
- **运营方的决定（2026-11-29）**：登记一个只在 Linux 上计入的例外。另一个方案是把累计列换成更短的「مجموع」，没有选：它同样没有经过母语审校，在 Linux 上能不能放下要再跑一轮 CI 才知道。
- **改法**（只改测试和文档，界面不变）：
  - `CUT_UNIT_EXCEPTIONS` 的条目可以带 `platforms`。阿拉伯语这一条是 `book`、第 2 列、`USDC`、`[261.5, 262, 263]`、`platforms: ["linux"]`。只有浏览器所在系统（`process.platform`）在 `platforms` 里时，这一条才计入预期；在 macOS 上，同一格必须完整。
  - 被截的每一格都打印系统名和差多少像素，差值取单位的自然宽度与实际宽度之差、左右越出单元格的距离，三者中最大的一个。这样下一次 CI 的日志里就有 Linux 的读数。本机打印越南语三格分别差 1.52、1.36、1.02 px，与上面的改前读数一致。
  - 越南语条目的理由注明读数来自 macOS Chrome，并写明 Linux 上截的是同样三格。
  - `docs/orderbook-layout.md` 和 `CHANGELOG.md` 写进第二个例外。
- **本机核对**（macOS，Chrome）：`orderbook-layout.pw.ts` 20 个用例全部通过，只打印了越南语三格。两处变异都让阿拉伯语用例失败，失败时预期是那三格、实测一格不截：M14 把 `platforms` 改成 `["darwin"]`；M15 去掉计入预期时的平台过滤。还原后与改前的文件逐字节相同。
- **第二轮 CI**（头提交 `92e51f5f5`）：8 项全部通过。被截格子的读数来自「Terminal browser regressions (1/2)」的日志（运行 46163604309），都在 Linux 上：
  - 阿拉伯语订单簿累计列 `إجمالي (USDC)`：261.5、262、263 px 分别差 0.86、0.67、0.36 px；
  - 越南语订单簿数量列 `Lượng (USDC)`：同样三个宽度分别差 0.83、0.67、0.33 px，比本机 macOS Chrome 的 1.52、1.36、1.02 px 少。
- **还不知道的**：Windows 没有测过，阿拉伯文在那里也由系统字体绘制。

### 合并（2026-11-29）

- 2026-11-29 00:33（UTC+8，即 UTC 2026-11-28 16:33），PR #33 以合并提交 `5da0eb3cf` 合入 `main`，用的是 merge commit，并用 `--match-head-commit 92e51f5f5` 锁定头提交。运营方的批准（「推送并开 PR，通过就合并」）由编排会话转达；阿拉伯语的修法由运营方在本会话里选定。
- 合并前逐项核对：8 项 CI 全部通过（含「Build website」）；没有审查意见，也没有评论（含行内评论）；`main` 仍是 `6bf37b8cc`，PR 头提交领先它 3 个、落后 0 个；没有开启自动合并，也没有开 Auto-fix。
- 分支上的提交依次为：`22a43912d`（修复）、`8d8a6894a`（合入 `main` `6bf37b8cc`，即 PR #31 的官网快照刷新）、`92e51f5f5`（阿拉伯语 Linux 例外）。
- 合并时 PR #32（账户表格）仍未合并。

### 检查结果

以下都在本工作树、基于 `af9131a7a` 的未提交改动上运行，最后一次代码改动之后的结果：

- `pnpm --dir apps/terminal exec playwright test --config tests/browser/playwright.config.ts`：Gemini 建议修完之后跑的，共用这个配置的 13 个文件、186 个用例全部通过，用时 7.8 分钟。其中 `orderbook-layout.pw.ts` 20 个，其余是共用夹具或行情桩的用例，例如 `orderbook-hover`、`mobile-orderbook-cls`、`orderbook-level-pulse`、`drawer-interactions`、`vaults-list`、`referral-code-card`。本机 Chrome，夹具服务器 127.0.0.1:4179。
- 目录、近期成交和热切换：`orderbook-catalogs.test.ts`、`trades-panel.test.tsx`、`i18n-hot-switch.test.tsx`，以及会读 `styles.css` 的 `responsive-panel-layout.test.ts`、`mobile-book-header-contract.test.ts`、`mobile-orderbook-mode.test.tsx`、`orderbook-panel-safety.test.tsx`、`design-token-ratchet.test.ts`：8 个文件 192 项通过。
- AGENTS.md 的 Order book、Recent trades、Runtime translation 三组，加上 `responsive-panel-layout`、`design-token-ratchet`、`rtl-financial-ui-contract`：41 个文件 1,125 项。第一次跑有 1 项失败：`i18n-hot-switch.test.tsx` 的合成中文目录里没有新的上下文条目，订单簿的累计列还显示英文。补上两条上下文条目后通过，条目的值与正式中文目录一致。
- `pnpm --filter @sairn/terminal test`（全量，断点改为 261px 之前）：820 个文件，12,680 项通过，1 项跳过，1 项失败。失败的是 `vite-development-cache.test.ts`，原因是沙盒不许监听端口（`listen EPERM 127.0.0.1:5173`）；在沙盒外单独重跑通过。之后的改动只涉及 `styles.css`、浏览器测试、CI 工作流和文档，会读 `styles.css` 的测试已在改动后重跑。
- `pnpm --filter @sairn/terminal typecheck`：通过。第一次有 2 个错误，是夹具里没用到的变量，已删除。
- `pnpm exec biome check`：改动的 4 个 `src` 文件通过。浏览器测试不在 Biome 的 `includes` 范围里，已用 `biome format --stdin-file-path` 按同一规则格式化。
- `node --test scripts/ci-workflows.test.mjs`：20 项通过。
- `pnpm memory:check`、`pnpm memory:test`（12 项）：通过。`memory:index` 需要被 Git 忽略的图表库（ADR 0054），这个工作树原来没有，从主检出被忽略的目录复制了一份，不入库。
- `git diff --check`：通过。
- **包体预算**：CI 式构建，Node 22.15.0；`SAIRN_BUILD_SHA` 为 `af9131a7a` 的完整提交号，`SAIRN_RELEASE_ID=ci-local-orderbook-headings`，`NITRO_PRESET=node-server`；没有 `apps/terminal/.env.local`。两种配对设置都通过全部预算：

| 项目 | 配对关 | 配对开 | 上限 |
|---|---|---|---|
| `trade-terminal-page` | 131,462（余 162） | 131,446（余 178） | 131,624 |
| 静态启动 | 1,686,250（余 1,391） | 1,687,321（余 320） | 1,687,641 |
| 手机运行时增量 | +8,851（余 1,149） | +8,857（余 1,143） | +10,000 |
| 桌面运行时增量 | +6,687（余 3,313） | +6,609（余 3,391） | +10,000 |
| 总量增量 | +6,235（余 3,765） | +9,097（余 903） | +10,000 |

  - 构建身份没有固定构建时间，也没有在 `main` 上做同身份的成对构建，所以这些数字说明不了本改动自己占了多少字节。配对开时静态启动只剩 320 字节，之后的 PR 要留意。
  - 第一次在沙盒里构建时，预渲染的预览服务器起不来，构建失败，与改动无关；之后两次都在沙盒外构建。

### 限制

- **测量范围**：读数来自本机夹具和无头 Chrome，测试也只跑 Chrome。没有在真实交易页面、其他浏览器或真机上看过。
- **测量误差**：261px 时最小余量只有 0.22px。读数靠 Range 测量，渲染引擎或字体版本一变，结论可能跟着变，所以由浏览器测试守住。
- **短写**：没有经过母语审校。
- **浏览器 CI**：在 Linux Chromium 上，除阿拉伯语累计列配 `(USDC)` 的三格外，结果与本机一致，余量最小的俄语累计列也通过了。阿拉伯语这三格差 0.36–0.86 px，已登记为只在 Linux 上计入的例外。阿拉伯文由系统字体绘制，Windows 上是否被截不知道。
- **近期成交的紧凑模式**：在应用里到不了，唯一的紧凑视图固定显示订单簿；而且紧凑模式不在 `orderbook-panel` 容器里，单位不会隐藏。夹具实测 164px 下，只有越南语 `Lượng (HYPE)` 差 0.17px，180px 起都放得下。没有为它写测试。

## 后续与替代关系

- 本记录处理的是七种语言记录「待决项」第 7 条，以及静态数字记录「后续」里的订单簿列头一项。
- **待办**：
  - 本任务新增的六个短写（五种语言）请母语使用者审校，改动时按上文方法重新量；
  - 账户表格布局一项仍待另行处理，见静态数字记录「后续」；
  - 近期成交紧凑模式在越南语下差 0.17px，以后如果启用紧凑成交视图，需要处理。
  - 阿拉伯语累计列在 Linux 上被截：要么为阿拉伯文带一套网页字体（涉及启动字体门槛 ADR 0059 和包体预算），要么换一个经过母语审校、更短的词；Windows 上的情况也要量；
  - 配对开时静态启动只剩 320 字节。
- **推送、开 PR、合并**：都已完成，见上文「合并」。
