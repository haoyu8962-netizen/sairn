<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-pre-release-vaults-and-320px",
  "date": "2026-12-03",
  "title": "发布前小批次修复：金库账本分页、确认后预读时限、公开 Vault 列表超时与 320px 组合页",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "hyperliquid-api", "pr-review"],
  "summary": "修复独立二轮复核确认的五项（#X-1、#P2-10、#P1-1、#P1-2、#P2-2）：账本读取不再设 500 页长并透传 signal，金库确认后的预读在点击 15 秒时中止，资金占位写入之前（含等待占位锁）Close/Back 可取消，公开 Vault 列表改为响应头 20 秒、body 空闲 20 秒、总计 5 分钟，组合页费率下拉在 320px 不再溢出。只做了单元、组件与本地浏览器夹具验证，真实网络、钱包与真机未验收。",
  "thread": null,
  "baseCommit": "a063a5cda",
  "commits": ["50286a3e", "3cf4f54e", "0500a381"],
  "sources": [
    { "path": "apps/terminal/src/components/funds-action/funds-action-ledger.ts" },
    { "path": "apps/terminal/src/components/vaults/use-vault-action-controller.ts" },
    { "path": "apps/terminal/src/components/funds-action/funds-action-marker.ts" },
    { "path": "apps/terminal/src/domain/trade/funds-action-availability.ts" },
    { "path": "packages/hl-react/src/public-stats-data.ts" },
    { "path": "apps/terminal/src/components/portfolio/portfolio-overview.tsx" },
    { "path": "apps/terminal/src/lib/tests/vault-reconciliation-paginates-ledger.test.ts" },
    { "path": "apps/terminal/src/components/vaults/__tests__/use-vault-action-controller.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/funds-action-marker.test.ts" },
    { "path": "apps/terminal/src/lib/tests/funds-action-ledger-query.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/public-stats-data.test.ts" },
    { "path": "apps/terminal/tests/browser/portfolio-overview.pw.ts" },
    { "path": "docs/leaderboard-vaults-staking-redesign-notes.md" },
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/i18n-presentation.md" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "AGENTS.md" },
    { "path": "CHANGELOG.md" }
  ],
  "supersedes": []
}
-->
# 发布前小批次修复：金库账本分页、确认后预读时限、公开 Vault 列表超时与 320px 组合页

## 背景与范围

运营方在独立二轮复核之后列出五项发布前修复，要求在独立工作树里先写失败测试、再修、做变异验证、同步文档，并只在本地提交。问题编号与描述来自运营方当日交来的问题清单；清单依据同日在本会话较早阶段完成的只读二轮复核（多代理评审，报告只在会话中交付，未存入仓库），本记录中出自该复核的读数都标为「来源任务报告」。编号沿用该清单，与 `2026-12-01-vault-discovery` 标题里的「审计 P2-10」、ADR 0053 中 2026-11-12 复核的 P1-1 无关。基线是 `origin/main` 的 `a063a5cda`（已含 #52、#53），分支 `fix/pre-release-vaults-and-320px`，工作树 `.claude/worktrees/pre-release-vaults-320px`。这是同步记录，不是事后整理；任务标识未取得，`thread` 记为 null。

本轮只修 #X-1、#P2-10、#P1-1、#P1-2、#P2-2。运营方明确本轮不修 #P2-9、#P2-1、#P2-3 至 #P2-8、#P2-11、#Q-1、#Q-2，这些仍按原复核报告处理，本记录不改变它们的结论。

动手前逐项对照了现行代码、锁定依赖（`@nktkas/hyperliquid@0.33.3`，本地补丁只改 `twapOrder`）、AGENTS.md 与专题文档，未发现与现行契约冲突的修法。#X-1 与 #P1-1 的引入提交（`7e0b66111`、`44f95f3fa`）不在任何 `cloudfront-*` 标签里，属于未发布的回归，所以 CHANGELOG 改写 Unreleased 下的原条目，只写最终行为。#P2-2 只有一部分未发布：让费率下拉框按内容取宽的 `e6bd9e97f`（#52）不在任何标签里，但 es 的页面溢出与 ru 的卡片溢出在 p43 已经存在（评审后用 p43 的写法在夹具里读到，见下文 #P2-2）。CHANGELOG 的组合页条目在 Unreleased 的 Fixed 下，只写最终行为，对两部分都成立，所以未改。最初我把 #P2-2 也写成未发布的回归，这是评审指出后改正的。#P1-2 中 Close / Back 在预读期间无效的行为在 p43 已存在，另记一条 Fixed。

## 结论与依据

**#X-1（账本页长）**：`fetchFundsActionLedger` 原来传 `pageLimit: 500`，而 Mainnet 的 `userNonFundingLedgerUpdates` 一页可返回 2,000 条（来源任务报告：二轮复核用全零地址、`startTime` 0、不带 `endTime` 请求，得到一页 2,000 条、续页 1,901 条；原始输出未存入仓库，本轮没有请求交易所），超过 500 条的页被判为格式错误，窗口内超过 500 条时预读失败、核销结果未知。改法是不传 `pageLimit`，与 `use-account-ledger.ts` 一致：分页在空页或没有新条目的页结束，不靠「短页」判断，所以不依赖交易所每页给多少条。没有采用「改成 2000」：`pageLimit` 同时决定短页终止（`history-pagination.ts` 的短页分支），交易所若按文档的 500 条分页，2000 会让第一页之后的条目被漏掉（把页长改成 2000 的变异使 10 项测试失败，见「验证与限制」）。无法前进且长度不少于 500 的页仍按截断失败处理。

**#P2-10（AbortSignal）**：`LedgerInfo.userNonFundingLedgerUpdates` 增加可选的 `signal`，每次请求（含重试）都把节流后的 signal 交给 SDK，关闭对话框或取消恢复查询会中止正在进行的 HTTP 请求。核销路径 `reconcileMarker` 的参数类型未改（少参数的函数类型可赋值），运行时同样会收到 signal。

**#P1-1（公开 Vault 列表超时）**：保留 20 秒响应头时限；body 阶段改为空闲时限，每收到一段非空数据就重新计 20 秒；另设从请求开始算的 5 分钟总上限。总上限的理由：它只结束一直在缓慢滴数据的 body。二轮复核时 `/Mainnet/vaults` 的 HEAD 响应为 Content-Length 14,174,997、无 Content-Encoding（来源任务报告，原始输出未存入仓库），这样大小的 feed 在 5 分钟内平均约 0.38 Mbit/s 就能下完，按 32 MiB 字节上限约 0.9 Mbit/s；连接断开、没有数据时，20 秒空闲时限会更早结束。原来单个 20 秒时限要求未压缩传输时约 5.7 Mbit/s，且 Retry 会从头重下。不能流式读取的兜底分支（`arrayBuffer`/`text`/`json`）报告不了进度，真实浏览器总有 `response.body`，只在注释里写明。

**#P1-2（确认后预读）**：`confirm()` 在创建时刻的同一个同步路径上设 15 秒计时器（`abortAtSigningDeadline`），到点以 `ExchangeActionDeadlineError` 中止预读的 `AbortController`；`Promise.all` 和余额读取用 `untilAborted` 包住（从 `funds-action-availability.ts` 导出原有的私有函数，并让已中止的 signal 立即拒绝；它唯一的原调用方在调用前已检查 signal，行为不变）。`catch` 先按中止原因还原期限错误（`getPreflightError`），避免被 `assertVaultActionCurrent` 转成「上下文已变化」，再中止仍在进行的账本读取。只有账本读取接收预读的 signal；余额、法律状态、地区、签名者、金库详情、权益与账户模式的重读只是不再等待，会在后台完成并更新各自的缓存。资金占位写入之前，Close 与 Back 以同样方式立即结束预读；Back 保留金额并换新的动作 epoch，旧流程的收尾不会覆盖下一次确认。等待占位存储锁（Web Lock）也算在内：`acquireFundsActionMarker` 改为接收 `{ signal, onStored }`，锁请求带上预读的 signal，到点或 Close / Back 时放弃等待；锁恰在中止前授予、回调在其后运行的，回调看到 signal 已中止就不写。占位一经写入，`onStored` 在同一个同步段里关闭取消入口，之后两者照旧被忽略。这一段是 Codex 复审（VAULT-01）后改的：最初的实现在申请占位之前就关闭取消入口，另一个标签页占着锁时，到点与 Close / Back 都结束不了等待。我先试过让取消一直持续到控制器拿到申请结果为止，新写的测试显示：占位已写入、控制器尚未继续时点 Close，对话框关闭后控制器立刻把这个刚写入的占位当作结果未知的操作重新显示（`recoveredFromMarker: true`、`done / unknown`），所以改为在写入的同一步关闭取消入口。Codex 第三轮复审（VAULT-04）又指出，页面忙或在后台时 15 秒计时器可能晚跑，锁回调却可能先运行，这时 signal 还没中止，占位会在到点之后写入，再由 `mutateAsync` 之前的复核按确定失败处理并删掉。于是 `acquireFundsActionMarker` 增加 `canStore`，锁回调写入之前问一次（第四轮复审 VAULT-05 之后，挪到读完并核对已有占位、序列化与写入之前，见下文「验证与限制」）；控制器在这里和拿到申请结果时各按 `hasExchangeActionDeadlinePassed` 复核点击的时钟，已过 15 秒就像计时器到点一样中止，做法与 TWAP 终止在锁回调里的复核相同（`use-twap-cancel.ts`）。超时后的界面是回到确认步骤、显示「The checks before this request took too long. Nothing was signed or sent. Try again.」，与其他预读失败的内联报错一致。这是一处可见变化：修复前要等预读结束，到 `mutateAsync` 之前的复核才因期限失败，结果记为确定失败（done / apiError），页面弹出「Vault request failed」通知并调用 `retry()` 回到确认步骤；现在不弹通知，只在确认步骤内联报错。ADR 0053 的入口表与文末补记已同步。

**#P2-2（320px 组合页费率下拉）**：`MetricCard` 的头部原来是不换行的一行，标签最窄只能缩到最长的单词，320 宽的卡片内容区（116px）放不下「最长词 + 8px + 下拉框」。在 `a063a5cda` 上：es 页面宽 326px，ru 选 `Фьючерсы` 时 324px，tr 与 ru 的下拉框伸出卡片 3.6–20.4px（ru 选 `Фьючерсы` 时 20.4px，其余七个选值 15.9px）。这不全是 #52 带来的：p43 的下拉框固定 `w-20`，es 的默认选值 `Perpetuos` 已让页面宽 326px，ru 的默认选值 `Фьючерсы` 已伸出卡片 15.9px；#52 按内容取宽之后，又多了 tr 的溢出、ru 选 `Фьючерсы` 时的页面溢出和 es、ru 其余选值下的溢出（读数见 `docs/layout-integrity.md`）。改法是头部加 `flex-wrap`，并用 `min-[1001px]:flex-nowrap` 让桌面宽度保持原样：手机宽度放不下时下拉框换到标签下一行，下拉框保留 `w-fit min-w-20 shrink-0`。并行实现代理最初按我给的首选写法做成「任何宽度都可换行、标签加 `min-w-0`」，它在 1100 宽让 zh-TW、ja、es、ru、ar 的下拉框也换到标签下方。这超出了本项只修手机宽度的范围（AGENTS.md：视觉修正不改请求范围以外的行为），所以我改成桌面不换行，去掉了在现有语言下不起作用的 `min-w-0`，并在夹具里加断言钉住「宽于 1000px 时头部不换行」。手机上（320、390 宽）14 种语言的下拉框都换到标签下方，卡片高 120 或 134px；读数与取舍写在 `docs/layout-integrity.md` 的「Portfolio 概览 320 宽（2026-12-03）」。

## 验证与限制

本节在提交前随实际运行结果更新；未运行的检查写明「未运行」。

- #X-1 / #P2-10：`vault-reconciliation-paginates-ledger.test.ts` 重写，假交易所按含边界的 `startTime` 游标、按页长截取（500 与 2,000 两种都跑），不再用 `.slice(0, 500)` 掩盖页长。修复前 13 项失败、6 项通过；修复后 19/19。控制器测试新增首页 601 与 2,000 条时预读与核销都成功两项。变异：恢复 `pageLimit: 500`（14 项失败）、改成 2000（10 项失败）、不透传 signal（9 项失败），均已还原。
- #P1-2：控制器测试新增 9 项，改写原有 2 项（两条 16 秒用例改为断言回到确认步骤）。修复前的红灯是 7 项失败、91 项通过：改写的 2 项，加上新增的两种 429、Close、Back、其他检查失败时中止账本这 5 项。另外 4 项（法律状态或余额的重读永不返回两种、占位写入拖过期限、开始申请占位后不可取消）是修复后为区分变异补的，没有在修复前的代码上跑过。修复后控制器文件 102/102。九个变异都被抓到并已还原：去掉计时器 7 项失败，其余八个各 1 项失败（清单在 ADR 0053 的 2026-12-03 补记）。以上是 Codex 第二轮复审之前的读数；其中「占位写入拖过期限」「开始申请占位后不可取消」两项在复审后由下文的用例取代，第八个变异（占位申请期间仍可取消）随之作废，其余八个在最终代码上的重跑见下文。
- #P1-1：由并行实现代理完成，我逐行复核了源码与测试。测试用真实 `fetchPublicVaults` 与脚本驱动的 `ReadableStream`、假计时器，证明的是计时逻辑，不是真实网络。修复前 4 项失败、17 项通过，修复后 21/21；六个变异（回到单一总计时器、chunk 不重置、无响应头时限、无总上限、`finally` 不清任一计时器、空 chunk 也重置）均被抓到并已还原。评审指出（P1-1-T1）所有替身都在第 0 秒给出响应头，删掉响应头到达时的重新计时（`fetch` 之后的 `onProgress?.()`）或把总上限改为从响应头起算，测试都不会失败。补了三条响应头 15 秒才到达的用例：body 再过 15 秒到达时成功；body 停滞时在 35,000ms（不是 20,000ms）超时；每 10 秒 1 字节时在 300,000ms（不是 315,000ms）超时。现行代码 24/24；删掉那次重新计时，三条都失败；总上限从响应头起算，只有最后一条失败；源码按字节还原。
- #P2-2：`portfolio-overview.pw.ts` 加 320×640 视口与几何断言。组件未改时（最初两条断言：页面不横向滚动、头部子元素不出卡片）只有 320 宽失败，共 33 条（es 16、tr 8、ru 9），1440、1100、390 宽零发现。重叠断言是并行代理的变异暴露漏检后补的，「宽于 1000px 时头部不换行」是我改写法时加的。现行写法全套 4 项通过（4.7 分钟）。我跑的两个变异：只去掉 `flex-wrap`（只跑 320 宽）报出与红灯完全相同的 33 条；只去掉 `min-[1001px]:flex-nowrap`（只跑 1100 宽）报出 40 条，正是 zh-TW、ja、es、ru、ar 各 8 个选值；之后组件按字节还原。代理在最初写法上做的三次变异见 `docs/layout-integrity.md`。评审指出（P2-2-geometry-border-box）包含断言按卡片边框盒判断，子元素伸进 12px 内边距不会报，于是改按卡片内容区（边框盒减去计算出的边框与内边距）判断：现行写法全套 4 项通过、零发现（5.7 分钟）；头部还原为 `a063a5cda` 只跑 320 宽报出 81 条（多出的是 en、vi、id、pt、fr、ar 的下拉框伸进内边距 5.2–12.3px）；费率卡片还原为 p43 的写法只跑 320 宽报出 23 条（es 默认选值页面宽 326px、ru 默认选值伸出卡片 15.9px 等，见 `docs/layout-integrity.md`）；每次之后组件按字节还原。这些都是 macOS 上 Playwright 驱动 Chrome 的脚本读数，点击和选值由脚本注入，不是人在设备上看；Linux、iOS Safari、Android 未核对。夹具的 `portfolio-overview.pw.ts` 不在 Biome 的 `files.includes` 内，按 `--stdin-file-path` 套用 `src` 规则检查：lint 无问题，格式差异只有两行，都是基线原有的行。
- 工作树缺少授权图表库，`pnpm --filter @sairn/terminal typecheck` 原本会因此失败。用 `pnpm chart:fetch --from <主检出的 apps/terminal/public/charting_library>` 按清单校验装入（目录被 Git 忽略，未修改主检出），之后 `pnpm typecheck` 退出 0。
- 首次跑金库相关 25 个文件时，`status-motion-surface-contract.test.ts` 在机器负载约 35 时超出 5 秒默认时限；单独复跑 17/17 通过，用时 1.7 秒，与本次改动无关。
- 第一次全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`（14:44 开始，#P2-2 改为桌面不换行之前的树；没有单元测试钉住这两个类名）：837 个文件中 835 个通过、1 个失败、1 个跳过；13,389 项中 13,387 项通过、1 项失败、1 项跳过，用时 503 秒。失败的是 `chart-build-assets.test.ts` 的「pins the repository TradingView source tree to its reviewed digest manifest」，原因是机器负载约 30 时超过 5 秒默认时限；单独复跑 17/17 通过，该用例 527ms，与本次改动无关。
- `pnpm typecheck`（#P2-2 并行代理交回后）与 `pnpm --filter @sairn/terminal typecheck`（改为桌面不换行、夹具加断言之后）都退出 0。
- 本会话的 Claude 评审工作流（10 个代理，每个领域一名评审者、一名质疑者）没有 P0–P2。质疑者确认的 P3 与 nit 都已处理：P1-1-T1 与 P2-2-geometry-border-box 见上两条；控制器注释、专题文档、ADR 0053 与本记录把「中止预读发起的所有读取」改为「中止账本读取、不再等待其他读取」（P1-2-doc-read-cancel、F2）；`AGENTS.md` 与 `docs/i18n-presentation.md` 的套件宽度补上 320px；#P2-2 的发布归属按 p43 读数改正（F1）；两个读数标明来源、编号与旧记录撞号的说明、变异写法改成具体描述（F3）；CHANGELOG 的慢网说法补上五分钟条件（F4）；期限结果由通知改为内联报错写明是可见变化（F5）。一条被质疑者驳回（F6：1100 宽 zh-TW 读数自洽），未处理。一条未定（X1-ledger-page-weight），见「后续与替代关系」。
- Codex 第二轮复审（`codex exec -m gpt-6.2-sol -s read-only`，低推理强度，三路并行只读：A 路行为证伪 7/10，B 路规范与记录 8.5/10，C 路遗漏与变异 9/10；报告只在会话中交付，未存入仓库）。A 路：VAULT-01（P1，等待资金占位存储锁时，到点与 Close / Back 都结束不了等待，锁迟到授予时先写占位再删除）、VAULT-02（P2）、VAULT-03（P3）。B 路：记录-01（P2，CHANGELOG、专题文档与 ADR 0053 把占位申请期间也写成可以取消，与 VAULT-01 同源）、记录-02（P3，本记录写的溢出范围漏了 ru 选 `Фьючерсы` 时的 20.4px）、记录-03（P3，`funds-action-ledger.ts` 注释里的 2,000 条没有来源）、记录-04（nit，样式指南 Dashboard 段没有指向费率卡片规则的入口）。C 路：现有测试钉不住的五个变异 M1–M5（均为 P3），以及「满页截在同毫秒事件组中间、下一页取齐」这条成功路径没有覆盖。我对照代码逐条核实：VAULT-01 与记录-01 由同一处改动修复（见上文 #P1-2），记录-02 至记录-04 按所指改正，M1–M5 与同毫秒缺口各补了测试并做了变异（见下面三条）；VAULT-02 与 VAULT-03 属实，但都是基线已有的写法，本轮不改，见「后续与替代关系」。
- VAULT-01 的验证：控制器测试新增 9 项、删去被取代的 2 项（当时文件 109 项），`funds-action-marker.test.ts` 新增 3 项（当时 51 项），用例清单见 ADR 0053 文末。占位锁替身按浏览器 Web Locks 的行为在授予前响应 signal（授予前中止即以其原因拒绝）；另有替身让锁在中止之后才运行回调，用来钉住回调里的中止检查。先红：把占位模块退回 `a063a5cda`、控制器退回「申请占位之前就关闭取消入口」，最终的两份测试 7 项失败、153 项通过，失败的是控制器的等锁时到点、等锁时 Close、等锁时 Back、锁在到点时授予四项，与占位模块的三项新用例。其余新用例在那份代码上也通过：写入之后不可取消、到点删除已写入的占位、第二次确认可取消这几项钉住的行为当时已经成立，「锁在 Close 时授予」一项在那里因别的原因成立（不带 signal 时替身直接抛错，占位没有写入），它们各由下面的变异钉住；签名阶段 Close / Back 不生效一项是回归防护，下面的变异都不针对它。以下读数都在第三轮修改之前的代码上：两份共 160/160；八个变异各自让对应测试失败：控制器不传 signal 4 项、在等锁之前就关闭取消入口 3 项、锁回调不查 signal 3 项、锁请求不带 signal 5 项、控制器不传 `onStored` 1 项、占位模块不调用 `onStored` 2 项、`catch` 无条件清掉取消入口 1 项、`catch` 不删除已写入的占位 2 项；每次之后两份源码按字节还原（`shasum -c` 核对）。复审前的其余八个变异在同一份代码上重跑，控制器文件 109 项中：去掉计时器 9 项失败（其中「锁在到点时授予」一项因替身一直等不到中止而超时），`Promise.all` 不包 `untilAborted` 1 项，余额读取不包 1 项，Close 仍忽略预读 4 项，Back 仍忽略预读 3 项，`catch` 不中止 1 项，不还原期限错误 3 项，Back 不换 epoch 3 项；之后源码按字节还原。
- 第二轮 C 路的 M1–M3 与同毫秒缺口：`vault-reconciliation-paginates-ledger.test.ts` 的页数上限用例改为断言恰好 20 次请求，新增「首个满页截在同毫秒事件组中间、下一页取齐、该毫秒每个身份恰好一次」，500 与 2,000 两种页长都跑，文件 21/21；变异：上限改为 21 页 2 项失败，去重键去掉 hash 2 项失败（同毫秒新用例的两种页长），游标改为不含边界（`nextCursor + 1`）8 项失败。M2 用新文件 `funds-action-ledger-query.test.tsx`：真实 QueryClient、`useFundsActionLedger`、SDK 的 `InfoClient` 与 `HttpTransport`，只替换全局 `fetch`，首个请求回 429（`Retry-After: 1`），1 秒后的第二个请求挂起时 `cancelQueries`，断言该请求的 signal 已中止、再推进 180 秒没有第三个请求，1/1；变异：queryFn 换成无关的 signal、SDK 调用不带 signal、重试时换成无关的 signal，各 1 项失败。M3 在 `public-stats-data.test.ts` 新增「调用方在请求之前以自定义对象中止，请求以同一个对象拒绝，计时器归零」，文件 25/25；变异：已中止的调用方改走 `controller.abort()`、不检查已中止的调用方，各 1 项失败。M4 是上一条「`catch` 无条件清掉取消入口」的变异。每次之后源码按字节还原。
- 第二轮 C 路的 M5：`portfolio-overview.pw.ts` 用 `aria-haspopup="listbox"` 认出费率下拉框，断言头部换行时它在标题下方，同一行时在标题的行尾一侧（从左到右的语言在右，阿拉伯语在左）。现行写法全套 4 项通过、零发现（5.4 分钟）。变异：手机宽度改成 `flex-wrap-reverse`，只跑 320 宽报出 112 条「下拉框在标题上方」（14 种语言各 8 个选值）；改成 `flex-row-reverse`，只跑 1440 宽报出 112 条「下拉框在标题之前」；之后组件按字节还原。与上面的读数一样，这是 macOS 上 Playwright 驱动 Chrome 的脚本读数。
- 第二轮之后的检查（第三轮修改之前的代码）：Biome 对 11 个改动的 TypeScript 文件无问题；`portfolio-overview.pw.ts` 按 `--stdin-file-path` 套用 `src` 规则，lint 无问题，我新写的一行格式不合，已按 Biome 改正，剩下两处是基线原有的行；`git diff --check` 通过；`pnpm typecheck` 退出 0；与改动相关的 45 个 Vitest 文件 1455/1455 通过（42 秒）；`pnpm memory:check` 通过，`pnpm memory:test` 12/12。
- Codex 第三轮复审（同一命令，单路只读，只看第二轮之后的修改；8/10，报告同样只在会话中交付）：VAULT-04（P2，见上文 #P1-2）；TEST-01（P3，`onStored` 的测试只验证它早于申请结果返回，没钉住它与写入在同一个同步段，在两者之间插一个 `await Promise.resolve()` 两份测试都不会失败）；记录-05（P3，CHANGELOG 写成确认后的检查期间 Close / Back 都立即生效，而占位写入之后、申请返回之前两者被忽略；样式指南写成手机上下拉框移到标题下方，实际只在放不下时换行）。三项我都核实成立并已处理：VAULT-04 见上文，TEST-01 补了同步断言，记录-05 改为「到保存待确认记录、即签名前的最后一步为止」与「放不下时」。它确认 VAULT-02、VAULT-03 仍属实。复审期间工作树未变（前后指纹一致）。
- VAULT-04 与 TEST-01 的验证（以下读数都在第四轮修改之前的代码上）：控制器测试新增 2 项（当时 111 项）：锁在第 1 秒内已请求，墙钟拨到第 15 秒、计时器未跑时授予，从未写入占位、未提交、显示期限文案；占位写入之后墙钟才拨过 15 秒、计时器未跑，占位被删除、显示期限文案、未提交。`funds-action-marker.test.ts` 新增 2 项（当时 53 项）：`onStored` 在锁回调第一次让出之前已调用；`canStore` 只在锁授予之后询问，拒绝时不写占位、不调用 `onStored`。墙钟用 `vi.setSystemTime` 拨动，只改时间、不触发计时器，模拟计时器晚跑；这不是浏览器后台节流的实测。先红：去掉三处修改（控制器不传 `canStore`、拿到申请结果时不复核、锁回调不问 `canStore`）后 3 项失败、161 项通过；同步断言那项在修改前也通过，因为实现本来就是同步的，由下面的变异钉住。当时两份共 164/164。十三个变异各自让对应测试失败：控制器不传 signal 5 项、在等锁之前就关闭取消入口 3 项、锁回调不查 signal 1 项（控制器的 `canStore` 也查中止，所以只剩占位模块自己的用例）、锁请求不带 signal 6 项、控制器不传 `onStored` 1 项、占位模块不调用 `onStored` 4 项、`catch` 无条件清掉取消入口 1 项、`catch` 不删除已写入的占位 3 项、控制器不传 `canStore` 1 项、占位模块不问 `canStore` 2 项、拿到申请结果时不复核 1 项、写入与 `onStored` 之间插一个微任务 1 项、在请求锁之前就问 `canStore` 2 项。复审前的预读一组在最终代码上重跑，控制器文件 111 项中：去掉计时器 6 项（时钟复核接住了写入占位那一刻的到点，剩下的是账本 429、重读永不返回与等锁三类，其中一项因替身等不到中止而超时）、`Promise.all` 不包 `untilAborted` 1 项、余额读取不包 1 项、Close 仍忽略预读 4 项、Back 仍忽略预读 3 项、`catch` 不中止 1 项、不还原期限错误 5 项、Back 不换 epoch 3 项。每次之后两份源码按字节还原（`shasum -c` 核对）。
- Codex 第四轮复审（同一命令，单路只读，只看第三轮之后的修改；8.5/10，报告只在会话中交付）：VAULT-05（P2）：`canStore` 在锁回调开头、读取已有占位之前询问，锁在第 14.999 秒授予时它可以通过，随后同一同步段里的读取、解析、冲突检查与序列化期间到点，占位仍会写入，再由拿到申请结果时的复核删除；专题文档写的「right before the marker is written」比实际检查位置更强。我对照 `funds-action-marker.ts` 核实成立。处理：把 `canStore` 挪到读完并核对已有占位之后、写入新列表之前；之后只剩组装新列表、序列化与 `localStorage.setItem`，这一段里到点的仍由拿到申请结果时的复核接住（删除占位、报同一条文案）。专题文档、ADR 0053 与本记录的措辞同步改为「读完已有占位、写入之前」。它确认 VAULT-04、TEST-01、记录-05 已处理，正常确认、墙钟前后跳、离线点击与 Back 后的新确认不受影响。复审期间工作树未变（前后指纹一致）。
- VAULT-05 的验证：控制器测试新增 1 项（现为 112 项）：锁在第 14.999 秒授予，锁回调读取已有占位时 `getItem` 替身用 `vi.setSystemTime` 把墙钟拨 1 毫秒到第 15 秒，从未写入占位、未提交、回到确认步骤并显示期限文案；`funds-action-marker.test.ts` 新增 1 项（现为 54 项）：按 `invocationCallOrder` 比较，`canStore` 晚于读取占位、早于写入。先红：修改前这两项失败（控制器一项收到一次占位写入；占位模块一项 `canStore` 的调用序号 5 早于读取的 6），其余 164 项通过；修改后两份共 166/166。十四个占位锁变异在最终代码上各自让对应测试失败（其中三个变异与「去掉第三轮三处修改」一组按新的检查位置改写了匹配文本）：控制器不传 signal 5 项、在等锁之前就关闭取消入口 3 项、锁回调不查 signal 1 项、锁请求不带 signal 6 项、控制器不传 `onStored` 1 项、占位模块不调用 `onStored` 4 项、`catch` 无条件清掉取消入口 1 项、`catch` 不删除已写入的占位 3 项、控制器不传 `canStore` 2 项、占位模块不问 `canStore` 4 项、拿到申请结果时不复核 1 项、写入与 `onStored` 之间插一个微任务 1 项、在请求锁之前就问 `canStore` 4 项、新变异在读取已有占位之前就问 `canStore` 2 项（正是两项新测试）；去掉第三轮三处修改 5 项。复审前的预读一组在最终代码上重跑，控制器文件 112 项中：去掉计时器 6 项、`Promise.all` 不包 `untilAborted` 1 项、余额读取不包 1 项、Close 仍忽略预读 4 项、Back 仍忽略预读 3 项、`catch` 不中止 1 项、不还原期限错误 6 项、Back 不换 epoch 3 项。每次之后源码按字节还原（脚本比对字节，运行前后 `md5` 一致）。组装新列表、序列化与 `setItem` 这段剩余窗口没有单独的测试。
- Codex 第五轮复审（同一命令，单路只读，只看第四轮之后的修改；9.5/10，报告只在会话中交付）：VAULT-05 的代码修复成立，运行时发现无；四条拒绝路径（signal 已中止、存储损坏、冲突占位、`canStore` 拒绝）都不写入、不调用 `emitMarkers` 或 `onStored`，质押调用方不受影响；新测试的 `getItem` 替身只命中锁回调里那一次读取。文档两条：DOC-01（P3，ADR 0053 入口表把拿到占位之后的到点一律写成确定失败，漏了拿到申请结果时的复核：那时到点会删除占位并回到确认步骤显示期限文案）；DOC-02（nit，「只剩序列化与写入」漏了 `canStore` 之后组装新列表的 `filter` 与展开）。两条我都核实成立，只改措辞：入口表分开写这两种情形；剩余窗口在专题文档、ADR 与本记录里写成「组装新列表、序列化与写入」。代码未改，组装这一段同样由拿到申请结果时的复核接住，没有单独的测试。这两处措辞修改没有再送 Codex 复审。复审期间工作树未变（前后指纹一致）。
- 最终检查（第五轮措辞修改之后的树；代码与测试自第四轮修复后未再改）：第二次全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`：838 个文件中 836 个通过、1 个失败、1 个跳过；13,412 项中 13,410 项通过、1 项失败、1 项跳过，用时 776 秒。失败的是 `subscription-limit-release.test.ts` 的「drops the error entry recorded for a key over the tracked-key limit when that key is released」，超出 5 秒默认时限；单独复跑 4 次都是 2/2 通过，该用例约 1.2 秒。它只导入 `@sairn/hl-react/store` 与 `internal/websocket/reliability`，本轮在 hl-react 里只改了 `public-stats-data.ts`，它只经入口与 `usePublicStatsData` 引用，所以判断为负载下的超时，与本次改动无关。`pnpm typecheck` 退出 0；Biome 对改动的 TypeScript 文件无问题；`git diff --check` 通过；`memory:check` 通过，`memory:test` 12/12。全量之后只给 CHANGELOG 的一行重新折行（文字未改）。
- 真实网络、真实钱包、交易所与真机均未验收。

## 后续与替代关系

- 局部替代：`2026-12-01-vault-discovery` 记录的「公开请求包含 20 秒的响应体读取时限」已改为上面的三段时限，该记录其余结论不变。`2026-12-01-c-audit-p0-p1-fixes` 中 C-02 的「沿包含式游标每页 500 条翻页」也不再成立：现在不设页长，见上文 #X-1；该条其余内容（去重、不发 `endTime`、最多 20 页、截断或坏页失败、经历史节流器）不变。
- 核销路径 `reconcileMarker` 的账本读取仍用一个不会中止的 signal，卸载后最多跑完六次核销尝试；不在本轮范围。
- 账本页的限流权重：`fetchFundsActionLedger` 每页按基础 Info 权重 20 计入历史节流器。官方限流页按返回条数计权的名单里写的是 `nonUserFundingUpdates`，是否就是 `userNonFundingLedgerUpdates` 未确认，这正是本轮明确不修、待运营方决定的 #Q-1。#X-1 让金库路径从「首页超过 500 条即失败」变成最多 20 页、每页可达 2,000 条的读取，若该端点确按条数计权，少计的权重随之变大；处理 #Q-1 时应同时覆盖 `requestPacedBaseWeightPage` 的三个调用方（`funds-action-ledger.ts`、`use-account-ledger.ts`、`use-account-ledger-csv.ts`）。
- #P2-2 的夹具只测 1440、1100、390、320 宽，1001–1099px 没有实测，断点漂移到这一段不会被发现；391–1000px 的手机与平板宽度也没有实测，那里头部是否换行、下拉框是否在行尾没有读数。
- VAULT-02（Codex 第二轮 A 路，P2，未改）：占位写入之后、控制器继续之前到点时，`catch` 删除占位并提示重试；若这次删除又失败（`removeFundsActionMarkerSafely` 返回 false，例如存储不可写），残留的占位会挡住下一次确认并由恢复入口显示，界面却仍提示重试。改动之后锁在期限后授予已不再写占位，只剩「刚写入就到点、删除又失败」这一窄情形；`resolveMutationFailure` 同样不看删除结果，是同一既有写法。恢复入口的两步清除可以手动清掉。
- VAULT-03（同上，P3，未改）：`packages/hl-react/src/public-stats-data.ts:340` 以 `cause === signal.reason` 识别调用方取消，调用方以 `NaN` 中止时比较为假，取消会被报成 `invalid_json`。这一行在基线 `a063a5cda` 已存在（当时第 329 行）。
- 本轮明确不修的条目保持原状，见「背景与范围」。
