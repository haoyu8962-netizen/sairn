<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b14-connection-dialog-shift",
  "date": "2026-12-08",
  "title": "批 14：连接与账户配置弹窗在状态变化时的控件位移",
  "kind": "task",
  "status": "recorded",
  "topics": ["wallet-onboarding", "pairing-release"],
  "summary": "钱包抽屉在打开时决定是否提供 PWA 入口，扫码错误放进正方形相机舞台，条款与连接弹窗把新消息放在第一个控件之上；居中弹窗（视口宽度大于 1000px，与抽屉切换同一判定）在最后一个控件之下加带 inert 的等高不可见副本。钱包入口、扫码按钮、条款弹窗全部控件和连接弹窗主按钮在不滚动的采样格里零位移（Chromium 协议输入读数）。连接弹窗出错时旧位置被别的控件占据的格数（主题合并，共 49 格）：A（当前）16 格，其中旧 Stay Connected → Reset 14 格、旧主按钮 → Reset 2 格；B（去掉副本）29 格，旧 Stay Connected → Reset 6 格、旧主按钮 → Reset 23 格；C（Reset 移到主按钮下）27 格，都是旧主按钮 → Reset，其中 6 格同时有旧 Stay Connected → 主按钮。取舍交运营方。浏览器规格 connection-dialog-shift.e2e.ts 已接入 CI（slider-browser.yml）。",
  "thread": null,
  "baseCommit": "35cb02cbd8aaca44ff22d46b3b3552255a29dc3d",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/components/wallet-modal.tsx" },
    { "path": "apps/terminal/src/components/trade/components/mobile-agent-qr-scanner.tsx" },
    { "path": "apps/terminal/src/components/trade/components/establish-connection-modal.tsx" },
    { "path": "apps/terminal/src/components/trade/components/legal-acceptance-modal.tsx" },
    { "path": "apps/terminal/tests/browser/connection-dialog-shift.e2e.ts" },
    { "path": "apps/terminal/src/lib/tests/wallet-modal-pwa-entry.test.tsx" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "docs/layout-integrity.md" }
  ],
  "supersedes": []
}
-->
# 批 14：连接与账户配置弹窗在状态变化时的控件位移

## 背景与范围

同步记录。总控按 2026-12-07 UI/UX 审查（未入库，复核材料在本机 `.worklog/ui-ux-audit-2026-12-07/`，条目 A-R7、A-R11）派发本批：弹窗打开期间状态变化（安装提示到达、扫码读到无效码、建立连接出错、接受条款出错）时，不得移动用户可能正要按的控件，原位置不得换成另一个控件。范围只限四个组件的展示层，不改控件的有无、顺序、启用条件、点击处理和文案，不碰签名、授权、法律门、Agent 注册、相机与 PWA 能力判定。账户模式、杠杆、保证金模式弹窗不在本批。

## 结论与依据

- 钱包抽屉（A-R7）：`MobileWalletChooser` 本来按打开状态重新挂载，在挂载时记下「打开时能否提供 PWA」（`couldOfferPwaAtOpen`），入口显示条件为它与当前能力同时成立。打开期间到达的提示这次不插入，下次打开才显示；打开时已提供、之后提示失效（`appinstalled` 或提示已被用掉）的入口直接消失，不留死按钮——消失时其余入口下移 64px，由安装事件引起，记为读数。`providers/pwa-install.tsx` 未改。
- 扫码（A-R7）：错误提示与相机预览放进同一个 `aspect-square` 的弹性列（`data-slot="qr-scanner-stage"`），预览 `min-h-0 flex-1` 让出高度，常态几何与基线相同（审查的常态读数复现一致）；`role="alert"` 保留。代码里扫码组件只有钱包抽屉一个调用点（任务书说有两个，`grep` 只找到 `wallet-modal.tsx`）。
- 条款弹窗（A-R11）：错误移到两个确认项之上（`mb-2`）。手机抽屉底部固定，只有标题上移；居中弹窗在两侧各长一半，所以在内容末尾加一段同文本、同类名、`invisible`、`aria-hidden`、`max-[1000px]:hidden` 的副本（`-mt-2.5` 抵掉 18px 间距里多出的 10px），桌面出错态比以前高出同样的高度。
- 连接弹窗（A-R11）：说明与错误移到 Stay Connected 之上；Reset 仍在 Stay Connected 与主按钮之间（顺序不变）。桌面在页脚末尾加与新增内容（说明、错误、Reset 加间距）等高的不可见副本，主按钮不动、原中心仍是它。Stay Connected 仍随 Reset 移动 48px（基线抽屉 80，居中 40），关闭按钮在居中弹窗移动 96px（ar 80），比基线（约 40）更大——这两项无法在不改顺序、不让常态变高的前提下同时消除，**停在此项（部分）**，交运营方：A 现状（主按钮不动）；B 去掉桌面副本（主按钮 +40、Stay Connected −40、关闭 −40，与基线相同）；C 改变 Reset 的位置（改顺序，需要运营方同意）。
- 条款页脚状态行：390×844 俄文进入「提交中」时多折一行，抽屉里全部控件上移 19.19px（基线就如此），只记读数，未改。
- 达到最大高度后开始滚动的格（条款 320×568、667×375、568×320，连接 568×320，随语言而定）：新增内容必须挤动某处，只记读数。

## 验证与限制

见 `docs/layout-integrity.md`「连接与账户配置弹窗的状态变化（2026-12-08）」的测法、采样与读数表。浏览器规格在修后代码上两次完整运行全部通过（206 个用例，加入两条常态读数与 Stay Connected 上限后 208 个）；同一规格在 origin/main 的四个组件上 198 个用例里 180 个失败（那次运行的浅色格因夹具主题设置有误而无效，已改为经全局设置 store 设主题后重跑修后代码）。输入路径为 Playwright 协议输入加脚本派发事件，macOS 上的无头 Chromium；没有测 WebKit、Firefox 和真机；规格不接 CI，因为 CI 按文件名列出浏览器规格、新增入口要改 `.github/workflows/slider-browser.yml` 与 `apps/terminal/package.json`，均在本批边界之外。其余本机结果（基线 `35cb02cbd`，本工作区，2026-12-08）：全量终端 Vitest 13,916 通过、1 跳过，唯一失败 `vite-development-cache` 为沙盒 `listen EPERM`，沙盒外单独重跑通过；`pnpm typecheck`、`pnpm check`、`pnpm i18n:extract`（无目录变化）、`pnpm memory:check`、`pnpm memory:test`、`git diff --check` 通过；两种 `VITE_MOBILE_PAIRING_ENABLED` 构建、`build:lambda`、`check-lambda`、`test:cloudfront`、`verify-chart-build`、`test:brand`、`ci-workflows`、`perf:startup` 通过。同一工作区里把四个组件换回 origin/main 的关闭配对构建，总量少 534 gzip 字节、手机运行时少 485、桌面运行时少 498（桌面运行时余量 505，见最终报告）。浏览器变异 14 条（含一条对照）与单元变异全部被杀；第一轮里 8 条因 `-g` 模式写错（用了 `›`）报「No tests found」而被误记为被杀，已改模式重跑并确认真实失败。

## 后续与替代关系

- 运营方决定：连接弹窗 Stay Connected 与关闭按钮的位移（方案 A/B/C）；条款页脚状态行折行；滚动态是否接受。
- 接入 CI：在 `slider-browser.yml` 加一步 `pnpm --dir apps/terminal exec playwright test --config tests/browser/connection-dialog-shift.playwright.config.ts --fully-parallel --shard=${{ matrix.shard }}/2`，`package.json` 加 `test:browser:connection-dialog-shift`，并同步 `scripts/ci-workflows.test.mjs`。
- 未覆盖：语言热切换中、`missingReasonMessage` 单独出现或消失、出错—重试成功—再出错的往返、其它弹窗。

## 第二轮（2026-12-08，复审后追加）

复审（gpt-6.2-sol 第一轮，不通过）指出并经本轮复现与修正：

- **1000px（blocker）**：副本用 `max-[1000px]:hidden`（编译为宽度小于 1000px 才隐藏），而抽屉判定 `(max-width: 1000px)` 含 1000，恰好 1000px 时副本留在抽屉里，连接弹窗主按钮上移 80px、旧 Stay Connected 中心点到主按钮。改为副本只在 `!isMobile`（同一判定）时渲染，并加 `inert`。修后 999 / 1000 / 1001px 的读数见 `docs/layout-integrity.md`。
- **旧位置被别的控件占据（major）**：Reset 必须夹在 Stay Connected 与主按钮之间，按当前做法（A）Reset 会落在旧 Stay Connected 上。没有改顺序；新增 `REPLACEMENTS` 逐格登记（A 16 格），并用临时改动量了 B（去掉副本）29 格、C（去掉副本并把 Reset 放到主按钮下方）27 格，交运营方。
- **字体时序**：第一轮那次 7.9px 的不明失败是字体晚到；规格现在读位置前先加载字体并等 `document.fonts.ready`，另有一条人为延迟字体的回归用例。
- **共用配置误收新规格**：改名为 `connection-dialog-shift.e2e.ts`，共用配置 `--list` 恢复为 16 个文件 206 项；夹具页搬回 `tests/browser/connection-dialog-shift.html`，共用 `vite.config.ts` 的依赖扫描排除它；`slider-browser.yml` 末尾加一步、`package.json` 加 `test:browser:connection-dialog-shift`（总控授权）。
- 副本可藏可聚焦控件、扫码缩放方式、iOS 分支三处没被钉住：补了子树无可聚焦元素与 Tab 序列断言、`object-fit: cover` 断言、真实抽屉的 iOS 用例。

第一轮记录里没有写的未运行项（补记）：`pnpm audit` 未运行（依赖未变）；`apps/terminal/tests/browser/csp-coverage.mjs` 未运行（本批不改 CSP 与入口页）；配对关闭时这套浏览器规格未运行（规格按开启写，配置把开关固定为开启，因为 Link Desktop Wallet 与扫码只在开启时存在）。第二轮各门的命令与结果见本轮最终报告。

第二轮门禁读数（本工作区）：全量终端 Vitest 13,918 通过、1 跳过（沙盒外）；`pnpm check`、`pnpm typecheck`、`git diff --check`、`node --test scripts/*.test.mjs`（95/95，沙盒外）、`build:lambda`、`check-lambda`、`test:cloudfront`（125）、`verify-chart-build`、`test:brand`、`perf:startup` 通过。关闭配对构建总量 3,752,420 gzip（余 6,023），桌面运行时余 468、手机运行时余 1,392、api-wallet 余 210；开启配对构建总量 3,755,433（余 3,010），桌面运行时余 519、api-wallet 余 316。浏览器规格修后连跑两轮均 219/219；第二轮变异与回退总检全部被拦下，其中去掉 `inert` 只被单元测试的属性断言拦下（副本里没有控件时它在浏览器里没有可观察的差别）。

## 第三轮（2026-12-08，第二轮复审后追加）

文件头的 `summary` 已更新为现状（规格已接入 CI、A/B/C 格数）；本节以上的历史段落不改写，其中「尚未接入 CI」「连接弹窗的出错格共 55 个」「B 居中弹窗每一格都是 Reset 落在旧主按钮上」三处以本节为准。

- **丢失的旧保护（B1）**：第二轮重写规格时丢了 Stay Connected 的 48.5px 位移上限。已原样加回 `expectStayConnectedBound`（函数体与注释与 `5a97dc6fd` 的第 257–262 行相同；唯一的适配是读数改为按键查找，`reading(readings, "")` 改为 `reading(readings, "checkbox0")`，注释里写明），调用点放在 `establishErrorCase` 里主按钮的 `expectStill` 之后，覆盖旧的两个调用点（主矩阵与全语言补样）并多覆盖 999 / 1000 / 1001px。同时补回旧规格第 425 行条款「带文字的控件至少 4 个」（新规格原有的「至少 8 个控件」保留）。
- **旧断言 → 新规格行号**（`5a97dc6fd` 的 `connection-dialog-shift.pw.ts` 共 38 处 `expect(`，逐条核对；新行号为本轮提交的 `connection-dialog-shift.e2e.ts`）：

| 旧行 | 旧断言 | 新行 | 说明 |
| --- | --- | --- | --- |
| 180 | 对话框可见 | 257 | 同 |
| 199、206 | 夹具就绪；主题、表面色、方向、语言 | 280、287 | 同 |
| 222 | 跟踪到的控件数 > 0 | 355 | 同 |
| 248 | 滚动格只查仍挂载 | 387 | 同（先查挂载再按 relaxed 返回） |
| 251–254 | 挂载、位移 ≤ 0.5、在视口内、九点命中 | 387–391 | 同 |
| 262 | Stay Connected ≤ 48.5px | 401（调用点 537） | **第二轮丢失，本轮加回** |
| 267 | 主按钮旧中心仍是它 | 540 | 同（比较的仍是文案） |
| 281、286 | 扫码视图有 video；扫描中有取景框 | 407、410 | 同 |
| 316、318、320、323 | 钱包 4 个控件、仍 4 个、关闭、重开 5 个 | 447、449、451、454 | 同 |
| 331、359 | 扫码提示可见 | 433 | 合并到 `emitInvalidQr` |
| 341、342、343 | 预览在提示之上、取景框在提示之上、提示无截断 | 473、474、475 | 同；另加 472 `object-fit: cover` |
| 385、389 | 条款两个复选框、第一个已勾选 | 511、515 | 同；另加 516 第二个已勾选 |
| 412、427 | 出错提示可见 | 501、506 | 合并到 `triggerEstablishError` / `triggerLegalError` |
| 413 | 出错后控件数 = 之前 + 1 | 570 | 同 |
| 425 | 条款带文字控件 ≥ 4 | 550 | **第二轮改成了 ≥ 8 个控件，本轮把旧断言加回**（≥ 8 保留在 549） |
| 428 | 条款提示无截断 | 552 | 同 |
| 475、477 | 页脚提交中 busy；读数 ≥ 4 | 769、771 | 同；读数下限改为 ≥ 8 |
| 486、492、493 | 失效前 5 个、一个卸载、之后 4 个 | 780、786、787 | 同 |
| 507、509、510 | 安装失败提示可见、Install app 卸载、Back 仍在 | 803、805、806 | 同 |
| 531 | 常态入口 top 与审查读数相同 | 860 | 同 |

- **文档（C1）**：`.claude/rules/style-ui-guide.md` 与 `docs/layout-integrity.md` 按实际断言重写了读取时刻（逐帧只读矩形；视口、九点、旧位置换成谁只在收尾读一次）、比对粒度（`REPLACEMENTS` 按身份对去重比对，不逐点、不比点数）和只有读数的场景。
- **A/B/C（C2）**：更正为 49 格（主题合并，口径见 `docs/layout-integrity.md`）；B 拆为旧 Stay Connected → Reset 6 格 + 旧主按钮 → Reset 23 格；补记 C 的 6 格旧 Stay Connected → 主按钮及后果（主按钮会发起注册，Reset 只进入可取消的确认）。本人第二轮的 B、C 读数按复审第 7 节核对，身份对与格数一致，只是第二轮文档把它们写漏、写窄。
- **顺手补的检查**：两张登记表的键必须是规格真实采样的格（复审变异 45）；浏览器里断言两个副本节点带 `inert`（变异 28 / 29）。

后续事项（本轮登记，不做）：
- 变异 49：`REPLACEMENTS` 不比对每个身份对命中了几个点（九点里少取一个角点仍通过）。
- 变异 35：产品里若改用 `window.innerWidth > 1000` 这类整数宽度判定，浏览器缩放到非整数 CSS 宽度时与媒体查询不一致，规格没有分数宽度的格。
- 变异 50：副本里的空 `div` 若加 React `onClick` 不会被发现（React 事件不生成 `[onclick]` 属性，`inert` 挡住了实际交互）。
- 变异 44：删掉 CI 里这一步，`scripts/ci-workflows.test.mjs` 仍通过；该文件不在本批改动范围，合并集成时统一处理。
- **基线已有、本批不处理、交运营方**：条款弹窗的抽屉在接受失败后进入滚动态时，旧 Decline 的位置可能落着已启用的 Confirm in wallet。复审读数：320×568 en 的 `(59.2, 454.12)` 在基线与当前都命中 Confirm、接受替身各调用 1 次；320×568 ru、667×375 en / ar / ru、568×320 ar 同样；568×320 en / ru 由基线的 3/6 个点降到当前的 0。这属于「达到最大高度后的滚动状态」，在本批不保证清单里。

第三轮门禁读数（本工作区，提交 `37be5ea57` 之上）：`pnpm check`、`pnpm typecheck`、`git diff --check`、`pnpm memory:check`、`pnpm memory:test` 通过；五个相关单元测试文件 68/68；`node --test scripts/*.test.mjs` 95/95（沙盒外）；共用配置 `--list` 206 项 / 16 个文件；独立配置按 CI 两片 `--list` 各 110 项。浏览器规格 `CI=1 --fully-parallel --workers=2` 第一轮 218 通过、2 失败（`[data-fixture-ready]` 的 5 秒就绪断言在高负载下超时），`--last-failed` 单独复跑 2/2；第二轮 220/220。变异 34 在第二轮规格上为绿，加回上限后为红（`Received: 49`）。复审变异按其脚本重放：00–03、05–13、15–31、33、34 变红；32（副本里加带 React `onClick` 的 span）只被单元测试拦下；35 未变红（已登记）。规格侧 36–38、39（按复审的较宽用例集）、40–42、45 变红；43（字体延迟 500ms，等待在位）与 49 未变红（43 是预期的正常通过，49 已登记）。全量 Vitest、构建、Lambda / CSP、`pnpm audit` 本轮未运行：本轮没有改动产品文件与依赖。

## 第四轮（2026-12-08，第三轮终验后追加）

以上段落不改写，以下更正以本节为准。

- **迁移表更正**：第三轮迁移表里「412、427 → 501、506，合并到 `triggerEstablishError` / `triggerLegalError`」写成了等价，实际是变弱：旧规格在变化测量**结束之后**断言告警仍可见，新规格只在刚触发时断言一次（复审变异 53：告警出现 300ms 后变成 `visibility:hidden`，第三轮规格 2/2 通过）。本轮把收尾断言原样加回：建立连接在 `establishErrorCase` 第 564 行、条款在 `legalErrorCase` 第 580 行（触发时的那一次保留在第 513、518 行）。按本轮提交的行号，迁移表这两行应为「412 → 513 + 564」「427 → 518 + 580」。其余 36 处复审已确认保持或加强。变异 53 在第三轮规格上 2/2 绿，本轮 2 条红。
- **登记表自检的采样来源**：第三轮的自检用矩阵常量加另写的视口数组拼出「采样集合」，与真正注册的用例不同源（复审变异 51：只取消注册 390×844 的 PWA 失效用例、保留登记键，仍通过）。本轮所有测量变化的用例都经 `sampledTest(cells, title, body)` 注册，它在注册时把该用例测量的格记入 `sampledCells`，自检读同一个集合；取消注册一个用例就会让它留下的登记键失败（变异 51 由绿变红）。仍不同源的地方：每个 `sampledTest` 调用里写的格（场景名、视口、语言）是手写的，与用例体内实际打开的视口和语言由同一段代码的变量提供，但没有在运行时互相核对；被 `-g` 过滤掉或运行时跳过的已注册用例仍算采样。
- **副本属性检查扩到每一格**：`inert` 与子树检查原先只在 1440×900 深色英文的 Tab 用例里（复审变异 52：只在浅色主题去掉建立连接副本的 `inert`，2/2 通过）。本轮在连接与条款「出错」的每一格收尾时检查：副本数为宽于 1000px 时 1、否则 0；有副本时带 `inert`、子树无可聚焦或可点击元素（变异 52 由绿变红）。
- **文档更正**：任务记录文件头 `summary` 与 `docs/layout-integrity.md` 的「不保证」一句把 A/B/C 的总数与命中方向写混了，已分开：A 16 = 旧 Stay Connected → Reset 14 + 旧主按钮 → Reset 2；B 29 = 6 + 23；C 27 都是旧主按钮 → Reset，其中 6 格同时有旧 Stay Connected → 主按钮。第二轮正文「旧位置被别的控件占据」一条里「按当前做法（A）Reset 会落在旧 Stay Connected 上 … A 16 格」同样以此为准。第三轮正文「文档（C1）」一条说三个场景「只有读数」，实际各有附带断言（PWA 失效：失效前 5 个控件、一个卸载、之后 4 个；安装失败：错误提示可见、Install app 卸载、Back 仍在；条款提交中：接受按钮 busy、至少跟踪 8 个控件），规则与测法已按此改写。

第四轮门禁读数（本工作区，提交 `313699d73` 之上）：`pnpm check`、`pnpm typecheck`、`git diff --check`、`pnpm memory:check`、`pnpm memory:test` 通过；五个相关单元测试文件 68/68；共用配置 `--list` 206 项 / 16 个文件；独立配置按 CI 两片 `--list` 各 110 项。浏览器规格 `CI=1 --fully-parallel --workers=2` 第一轮 219 通过、1 失败（568×320 浅色 ar 的钱包用例，`[data-fixture-ready]` 5 秒就绪断言在高负载下超时），`--last-failed` 单独复跑 1/1；第二轮 220/220。变异：53、52、51 在第三轮规格上为绿、本轮为红；34 的 1440 en、1100×800 ar、1001×700 ko、仅浅色、0.6px 为红，0.4px 为绿；00、08、15、16、20–29、36–42、45、45b、54 为红；39 按较宽用例集为红；43（延迟 1500ms 且去掉字体等待）为绿，这一延迟下整个测量期间都还在用回退字体、读数不跳，这条变异本身不构成位移。全量 Vitest、构建、Lambda / CSP、`pnpm audit` 本轮未运行：没有改动产品文件与依赖。

## 第五轮（2026-12-08，第四轮终验后追加，只改注释与文档）

以上段落不改写，以下更正以本节为准。

- **登记表自检的保证（更正第四轮「登记表自检的采样来源」一条）**：第四轮写的「取消注册一个用例就会让它留下的登记键失败」比实现强。实际保证是：登记表里的每个键至少有一个已注册用例**声明**测量它——自检读的是各 `sampledTest` 调用里手写的格。复审的两个反例都通过：只取消 1100×800 深色阿语的建立连接注册（浅色用例仍声明同一个键，键不含主题）；让 PWA 用例多声明一个从未打开的 1440×901 建立连接格并保留对应键。扫码 14 语言补样（320×568）与延迟字体用例（1001×700）的视口在声明与用例体里是两份独立的字面量。限制：键按主题合并；声明与用例体实际打开的视口和语言没有运行时比对；被 `-g` 过滤或运行时跳过的已注册用例仍算在内。规格注释、样式指南与 `docs/layout-integrity.md` 已按此改写。
- **副本断点**：第四轮写的「宽于 1000px」「弹窗居中（宽于 1000px）」指的是视口宽度，实际条件为 `page.viewportSize().width > 1000`（1001×701 时条款弹窗自身宽 480px，仍有 1 个副本）；子树检查是副本后代对选择器的匹配。已统一改为「视口宽度大于 1000px」。
- **提交中的 busy（更正第四轮「文档更正」一条）**：规格只断言弹窗内恰有一个 `aria-busy="true"` 的元素，不核对它是接受按钮（复审把属性移到页脚状态行仍通过）。第四轮写的「接受按钮 busy」按此更正。

第五轮门禁：`pnpm check`、`git diff --check`、`pnpm memory:check` 通过；其余（单元测试、浏览器规格、`pnpm typecheck`、全量 Vitest、构建、Lambda / CSP、`pnpm audit`）未运行：只改注释与文档。
