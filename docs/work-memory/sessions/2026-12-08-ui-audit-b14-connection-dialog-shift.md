<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b14-connection-dialog-shift",
  "date": "2026-12-08",
  "title": "批 14：连接与账户配置弹窗在状态变化时的控件位移",
  "kind": "task",
  "status": "recorded",
  "topics": ["wallet-onboarding", "pairing-release"],
  "summary": "钱包抽屉在打开时决定是否提供 PWA 入口，扫码错误放进正方形相机舞台，条款与连接弹窗把新消息放在第一个控件之上、居中弹窗在最后一个控件之下加等高的不可见副本；钱包入口、扫码按钮、条款弹窗全部控件和连接弹窗主按钮在不滚动的采样格里零位移（Chromium 协议输入读数）。连接弹窗的 Stay Connected（48px）与关闭按钮（80–112px）仍会移动、达到最大高度后的滚动态和条款页脚状态行折行不保证，留待运营方决定。浏览器规格有自己的配置，尚未接入 CI。",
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
