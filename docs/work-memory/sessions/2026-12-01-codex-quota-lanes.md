<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-codex-quota-lanes",
  "date": "2026-12-01",
  "title": "用 Codex 剩余额度并行处理深度审计剩余条目",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "account-funding", "i18n-runtime", "hyperliquid-api", "wallet-onboarding", "order-entry"],
  "summary": "运营方 Codex 额度剩约七成、五小时后重置，Claude 编排 gpt-6.2-astra（Codex CLI 0.172.0）在各自工作树里实现，逐路审 diff、复跑检查、做变异后按修复项提交：十个分支、三十四个本地修复提交加一个合并提交，覆盖审计 P2-09 至 P2-13、P2-15 环 (b)、发送与划转的展示到提交测试，以及只读审计新发现的撤单按钮、离线 Agent 审批、TWAP 归属与锁等待、Service Worker 配额恢复、改单目录判定和 builder fee 双标签页。先用 Codex 做两轮对抗复核，运营方要求换模型后改由 Gemini 4 Neon 做两轮；每条发现由原 Codex 会话先复现再修，复现不了判为误报；Claude 驳回过一次会把用户永久挡在 builder fee 审批外的修法。十个分支合并后全量终端测试只有与改动无关的失败。没有推送，没有开 PR，没有发布 2026-12-07 周核对更正：本批经 PR #54–#65 合入 main，且均属于 p44 发布提交 767e7ac64 的历史；原文未推送、未开 PR、未发布为当时阶段。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": [],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-11-29-deep-audit-batch-1.md" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/number-format-setting.md" },
    { "path": "docs/trading-notifications.md" },
    { "path": "docs/adr/0052-service-worker-startup-asset-cache.md" },
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" }
  ],
  "supersedes": []
}
-->
# 用 Codex 剩余额度并行处理深度审计剩余条目

## 背景与范围

同步记录，2026-12-01 18:10 至 20:15 前后，没有任务标识。

- **运营方的要求**：Codex 额度还剩约 70%，约五小时后重置；把额度用在本项目收益最大的事情上，由 Claude 规划并盯着 Codex 干活，模型用 `gpt-6.2-astra`。
- **来源清单**：`DEEP_AUDIT_REPORT.md`（本地分支 `claude/deep-audit-2026-11-29`，未并入 `main`）第 3.1 节与第 4 节 Batch 2、Batch 3 中不需要运营方决定、也不需要 AWS 操作的条目，加上本次只读审计的新发现。
- **同时在进行、本次刻意避开的工作**（18:10 前后按各工作树的未提交改动和分支判断）：设计审计编排会话及其 Codex 协议审查三路的修复（`fix/a-audit-p0`、`fix/c-audit-p0`、`fix/c-audit-p1`，下单意图、现货兑换、挂单 store）、CCTP 与存款（`claude/b01-cctp-unhashed-intent-clock`、`claude/b02-b04-deposit-vault`）、i18n 截断与 p43 回归（`claude/confident-dubinsky-ed291c`、`fix/p43-i18n-regressions`）。这些工作树里正在改的文件（约 130 个）作为「不要修改」清单写进了每一路的简报。
- **范围之外**：需要运营方决定或 AWS 操作的条目（P2-02 AWS 部分、WAF、WebSocket 连接上限）、P2-05（跨链桥默认关闭）、需要先定口径的重构（P2-04 重构、P2-14、P2-19）、P2-07（要在 CI 上试跑）、充值的展示到提交测试（存款文件正被别的会话修改）。

## 做法

- 每路一个工作树与分支，基线 `origin/main` `9a1b4e8e`；依赖用 `pnpm install --frozen-lockfile --prefer-offline`，授权图表库从主检出复制（被 Git 忽略，未提交）。
- Codex 用 `codex exec -m gpt-6.2-astra`，实现类 `workspace-write`、只读审计与复核 `read-only`；强度 high，签名、TWAP、Service Worker 阻断项和第二轮复核用 ultra。续修用 `codex exec resume <session>` 接回原会话。
- 每路简报要求先写复现测试、修后还原确认变红、跑对应测试组；Codex 不提交。Claude 逐路读 diff，在沙箱外复跑 Biome、类型检查和相关测试组，自己再做至少一次变异，然后按修复项拆提交并补 CHANGELOG。
- 第二波的输入是本次只读审计（第 5.2 节剩余区域）的七条发现，每条要求先在现行代码上复现，复现不了就停下。

## 结论与依据

### 分支与提交

| 分支 | 提交 | 内容 |
| --- | --- | --- |
| `claude/quota-perf-selector-markcache` | `5a835af8` | P2-11 代币选择器按目录、注解与语言缓存搜索索引（600 市场 60 帧的本机微基准：550 ms → 1.7 ms） |
| | `8ef26dd0` | P2-12 最后标记价缓存五秒合并写入、页面隐藏时落盘、过期清理、坏数据自愈 |
| | `9831b46a` | ⌘K 命令菜单同样按目录缓存索引，保留自己的搜索配置 |
| | `09d75101` | ADR 0047 记下缓存跨标签页读写之间没有互斥的已知限制 |
| | `bdc59f45` | 按 Gemini：`useTokenSelector` 因 `useReactTable` 不被 React Compiler 编译（Claude 用仓库的编译器与 Lingui 宏实测确认），把搜索放回带依赖的 `useMemo`；缓存的 `storage` 事件先核对 `storageArea`；补注解失效、分类求交、TTL 与跨页删除测试 |
| `claude/quota-perf-vaults-leaderboard` | `44f95f3f` | P2-10 Vault 列表预排序、搜索只过滤（有未知 TVL 时保留逐次排序以保证顺序不变）；公共 Vault 请求 20 秒超时 |
| | `aa4bbda4` | P2-13 排行榜排序键每行解析一次 |
| | `0b91df7d` | 按复核意见修正这两条 CHANGELOG 的措辞 |
| `claude/quota-funds-display-submit` | `0fb65df0` | 发送与划转弹窗的展示到提交渲染级测试（真实弹窗、真实 `useExchange`、比较 SDK 序列化后的 action）；没有发现不一致 |
| | `1a25cfd1` | 按 Gemini：卸载时恢复数字格式设置（原清理没有重置 store）；补尾随零、激活费显示、三种账户模式与划转的余额下降、账户与币种切换用例 |
| `claude/quota-locale-contract-elements` | `70148e65` | P2-09 小数输入契约按 JSX 元素判定并解析同文件处理函数 |
| | `19678e42` | 按复核意见补上带类型注解的 props 常量与 `as const` 的解析 |
| | `faebdf42` | 按 Gemini：展开属性按每个分支判定，处理器复用同文件初始化器并检查对象方法体（Gemini 给的四个直接示例实测不成立，同方向另四个反例成立） |
| | `b0a3c9f7` | 按 Gemini 第二次复核：跳过可空的 `inputMode` 成员（`faebdf42` 引入的误报回归），展开别名保留类型与解构信息 |
| `claude/quota-orders-tab-cancel-edit` | `20fae239` | 审计 01：另一笔撤单在途时禁用桌面 `Cancel selected` |
| | `aeb03494` | 审计 07：目录加载中或失败时禁用桌面改单入口 |
| | `e36674ea` | 按复核意见，桌面与手机都按「目录能否判定目标市场」决定是否允许改单（覆盖暂停与部分目录） |
| | `afe3ca69` | 按 Gemini：所选委托都已在撤单中时 `Cancel selected` 禁用、不擦除错误横幅；已打开的行内编辑器在目录不能判定目标市场时禁用确认 |
| `claude/quota-sw-quota-reconcile` | `f3c00e10` | 审计 05：写壳配额清理后补取启动资源再登记清单 |
| | `a5c2962b` | 按复核意见，重试写壳也失败、空清单写失败后重启两条路径也能补齐 |
| | `bb2c2951` | 按 Gemini：并发首次接管比较首次收到的壳与缓存壳的启动资源集合，相同则不预取；ADR 0052 标注被取代的旧说明 |
| `claude/quota-agent-offline-click` | `929ff0b9` | 审计 02：点击时记录离线，Agent 注册、交易授权、API wallet 新增授权、Link mobile device 离线点击直接失败 |
| | `02e08ecd` | API wallet 撤销同样处理（作者自报、第二轮复核确认会在重连后签名） |
| | `f234aef9` | 按 Gemini：builder fee 审批的离线起点（直接调用 `approve()`，或两步授权在 Agent 返回时离线）不签名 |
| `claude/quota-twap-reconciliation` | `7e861b55` | 审计 03：TWAP 按交易所返回的 ID 精确对账，归属证据存独立键 |
| | `3e2c6a91` | 审计 04：等资产锁时保留两分钟期限、可取消、可被其他标签页接管 |
| | `2ebfd009` | 按第二轮复核续修 TWAP 七条：按 ID 取最新历史事件；没有 ID 的提交超过两分钟或已未确认后不再按参数认领；主记录与证据分别写入；兼容备份防止旧页擦掉 ID；删除主记录读回验证后才结算；到期写失败时保留本页时间并退避补写 |
| | `a6ee4d8a` | 按 Gemini：被拒的 ID 不污染另一提交；读故障后可用同一终态快照重试；发起页中断观察即撤销按参数认领资格，接管测试改为两个真实宿主；失败后清理未绑定证据；已删除主记录不被写回；同秒 `activated` 与 `waitingForTrigger` 归并 |
| | `1d629969` | 按 Gemini 第二次复核：首帧快照遇读故障时安排严格重读并合并本页内存收据；故障期间见过的 ID 也参与歧义判断（复现时发现原实现会在两个候选缩成一个后报成功）；`resolve` 只在精确 ID 的独立归属可读且属于本提交时才结算 |
| `claude/quota-import-cycles` | `3ef7f719` | P2-15 环 (b) 拆除；环检查扩展到 `packages/hl-react`、`packages/ui`，并断言包不导入应用 |
| | `407f99d1` | 按 Gemini：从 `apps/*/package.json` 读取应用包名，识别 `@sairn/terminal` 等工作区包名导入 |
| `claude/quota-builder-fee-tabs` | `d1818ae6` | 审计 06：按网络、owner、builder 用 Web Lock 协调 builder fee 审批，锁内读 `maxBuilderFee`，已满足就不签；不支持 Web Locks 的浏览器上失败关闭，与资金动作一致 |
| | `ffe70192` | 按 Gemini 并经 Claude 驳回第一版：待定审批记录与发起页存活绑定（每次尝试持有以随机 ID 命名的 Web Lock，其他页用 `ifAvailable` 探测，发起页关闭后可回收）；第一版的记录没有存活检查，关页后会永久阻止审批，未提交；锁内读到足额时同步本页查询缓存；结果未知时在存活锁内复读额度最多 10 秒后清理 |
| | `7c4905b8` | 合并 `claude/quota-agent-offline-click`，在签名文件里解决与 `f234aef9` 的冲突（mutation 同时保留 `networkMode: "always"`、`retry: false` 与离线检查；离线网络错误与审批进行中错误都包成授权不完整）；合并后钱包签名整组加四个相关文件 80 个文件 1,503 条通过。因此本分支的 PR 必须在 `agent-offline-click` 之后合并 |
| | `285deafe` | 按 Gemini 第二次复核：写入待定记录前检查签名期限，写入后若已过期就在释放主锁前撤回；尝试锁与主锁超时分别归类；`approveBuilderFee` 的未确认回执映射到已有的「请求未确认」文案；补主锁等待期限的测试 |

### 只读审计（第 5.2 节剩余区域）

七条：01 桌面 `Cancel selected` 静默丢弃点击（P1）、02 离线点击 Agent 注册重连后仍可审批（P1）、03 后来的同参数 TWAP 让旧的未知请求显示成功（P1）、04 TWAP 等锁时两分钟期限失效（P1）、05 Service Worker 配额清理后入口被登记为已缓存（P1）、06 两个标签页可各签一次 builder fee（P2）、07 桌面改单在目录加载中误报元数据变化（P2）。没有 P0。01、02、03、04、05、07 都在现行代码上先复现再修。

### 两轮独立复核

- **第一轮**（high，审前九个提交）：一条阻断（Service Worker 两条配额失败路径），三条应修（改单目录暂停状态、契约漏报与误报、标记价缓存跨标签页交错）、两条文档建议。前三条交回原会话续修并已提交；缓存交错只发生在同一同步任务的 `getItem` 与 `setItem` 之间，改动前也存在，只影响首帧前的展示回退，记为已知限制。
- **第二轮**（ultra，审 TWAP 两个提交和离线 Agent 提交）：四条阻断、四条应修。API wallet 撤销已修（`02e08ecd`）。TWAP 七条中，第 5 条（获锁时短暂读不到主记录导致对账任务停止重试）是 `3e2c6a91` 引入的回归；第 3 条（同一 ID 的历史同时含 `terminated` 和更早的 `activated` 时报成已开始）、第 7 条（删除主记录抛错时可重复结算）、第 8 条（存储写满时 React 最大更新深度）基线就有；第 1、2、6 条是新旧版本标签页混用或存储写失败时的归属问题。七条由原 TWAP 会话续修（`2ebfd009`）。
- **换模型复核**：运营方 20:20 前后要求修复与审查不能用同一个模型，改由 Gemini 4 Neon（`agy --model gemini-4-neon-xhigh --sandbox --mode plan`，Antigravity CLI 1.5.20）做对抗复核；已启动的第三轮 Codex 复核随即停止，没有采用它的任何结果。非交互模式下 `agy` 的工具安全监测会拦下带参数的 git 命令（`unallowed_subcommand_flag`），`permissions.allow` 白名单绕不过，又不使用 `--dangerously-skip-permissions`，所以 Gemini 只读文件：每个提交的 diff 导出到工作树里未跟踪的 `.review-gemini/` 目录，源码是改动后的工作树。四个会话：G1 签名、Service Worker、委托七个提交；G2 性能、测试、契约、导入环九个提交；G3 TWAP 三个提交（附第二轮 Codex 复核原文，逐条核对是否修好）；G4 builder fee。Gemini 不能自己运行实验，所以它报的每一条都要由 Claude 在本地复现后才采信。
- **Gemini 第一轮结果**：G1、G2、G4 共报十四条应修或建议，G3 确认 TWAP 没有阻断级问题并报三条应修；其余提交未发现问题。每条交回原 Codex 会话，要求先写复现测试，复现不了判为误报。成立的修复见上表各分支「按 Gemini」的提交。确认的误报：小数契约第 9 条的四个直接示例（两版检查器实测八次都正确报出）。Claude 自己核实的一条：`useTokenSelector` 不被 React Compiler 编译（`Use of incompatible library`），这是第一波实现和 Claude 第一次审核都漏掉的性能回归。
- **Gemini 第二轮**（G5 审七个续修，G6a 审 TWAP 续修，G6b 审 builder fee 重做）：G5 六个提交未发现问题，小数契约两条（其一是 `faebdf42` 引入的误报回归）已修（`b0a3c9f7`）；G6a、G6b 都确认没有阻断级问题，核心不变量（不重复签名、不永久阻止、不误报 TWAP 成功或重复结算）成立，各报两到三条存储故障或测试覆盖的边界问题。
- **Claude 驳回的一次修法**：builder fee 第一版续修把待定审批记录写在 localStorage 且不检查发起页是否存活，发起页在钱包弹窗期间关闭就会让该 owner、builder 的审批永久被阻止；测试全绿、作者也在文档里写了这个后果。没有提交，按「记录与发起页存活绑定」重做（`ffe70192`）。

### 审核中自己发现并处理的问题

- 第三波刷新「不要修改」清单时把本次自己的分支也算进去，导致 ⌘K 那一路把本分支的 `docs/spot-market-names.md` 当成禁改文件而停下；改用只含其他会话文件的清单重跑。
- 拆 TWAP 03 与 04 两个提交时，zsh 不对未加引号的变量分词，备份没有生效，随后 `git checkout-index` 覆盖了工作区里 04 的改动。用 Codex 保存在 `.worklog/twap-wave-two/04.patch` 的补丁恢复，恢复后对 `origin/main` 的统计与 Codex 报告逐项一致（10 个文件，+835/−168）。
- `module-import-cycle-contract` 的 `globSync` 用了数组形式的 `exclude`，在本机实际使用的 Node 22.13.0 下抛 `TypeError`（CI 用 22.15.0 不受影响）；提交前改成函数形式，22.13 与 22.15 都通过。
- 提交 `02e08ecd` 时把提交写在测试命令之后的同一条命令里，`mobile-agent-sync-modal.test.tsx` 当时 30 条失败；查明是负载导致超时（单独与无负载重跑 30/30、六个文件 113/113 通过），提交本身没有问题，但这次是先提交后核实。

## 验证与限制

全部在本机 macOS 上运行，日期 2026-12-01。机器负载很高（`uptime` 负载均值 47 至 59，其他项目的 Codex 进程同时在跑），所以单条测试的 5 秒超时会在全树扫描类契约上偶发。

- **逐路**：每个提交前 Claude 都在沙箱外复跑了该路的 Biome、`pnpm --filter @sairn/terminal typecheck`（改到 `packages/` 时用 `pnpm typecheck`）和相关测试组，并至少做一次变异（把修复还原或改错一处，确认新测试变红，再恢复）。各路的具体命令、计数和 Codex 自己的红绿记录在各分支自带的任务记录（`docs/work-memory/sessions/2026-12-01-*.md`）里。
- **组合树**：九个分支依次真实合并到一个游离工作树（合并提交 `bc3dedcb`，只用于本地验证），除 `CHANGELOG.md` 之外没有冲突。在它上面：`pnpm typecheck` 0 个错误；Biome 检查 56 个改动的 TypeScript 文件无问题；`node --check apps/terminal/public/sw.js` 通过；`pnpm memory:check` 通过；`git diff --check` 干净；全量终端 Vitest 829 个文件中 12,856 条通过、1 条跳过、3 条失败。3 条失败都与本次改动无关：`chart-build-assets.test.ts` 的 2 条在纯 `origin/main` 工作树上同样失败（另 1 条摘要清单用例两边都失败），是本机复制的授权图表库与仓库登记的摘要不一致；`status-motion-surface-contract.test.ts` 1 条是负载下超时，放宽时限后两棵树都通过。
- **组合树第二次**（20:40 前后，十个分支全部合并，合并提交 `c5f65266`，同样只用于本地验证）：`pnpm typecheck` 0 个错误；Biome 检查 62 个改动的 TypeScript 文件无问题（旧版本夹具目录 `apps/terminal/tests/fixtures/` 被根配置过滤，作者另用同规则检查过）；全量终端 Vitest 830 个文件中 12,895 条通过、1 条跳过、3 条失败。两条仍是上面的 `chart-build-assets`；第三条是 `mobile-agent-sync-modal.test.tsx` 的「两秒按住后显示二维码、六十秒后关闭」，报「期望调用 1 次，实际 0 次」，运行时负载均值 94。离线 Agent 分支改过这个组件，所以单独复核：该用例在组合树和纯基线上各单独跑两次都通过，组合树上手机配对相关的三个文件完整跑两次都是 66 条通过，判定为负载下的时序失败。
- **组合树最终一次**（22:36，十个分支的最终提交全部合并，合并提交 `505695fd`，只用于本地验证）：`pnpm typecheck` 0 个错误；Biome 检查 69 个改动的 TypeScript 文件无问题；全量终端 Vitest 830 个文件中 13,032 条通过、1 条跳过、2 条失败，就是上面在纯基线上同样失败的两条 `chart-build-assets`。在这之前的 22:26 那次运行另有 `status-motion-surface-contract.test.ts` 1 条负载超时，单独重跑 0.9 秒、17 条通过。
- **CHANGELOG**：每个分支都在 `### Changed` 或 `### Fixed` 开头插入条目，所以这些分支依次合并时，后合并的每一个都会在 `CHANGELOG.md` 上冲突一次，需要两边都保留。
- **没有验证的**：没有真实浏览器多标签页、真机、真实钱包或真实 Hyperliquid 接口的验收；没有生产构建与预渲染（沙箱不允许监听本地端口，导入环那一路只在构建产物上单独跑了 chunk 环与包体预算两项检查，交易页静态启动余量 9,025 字节）；没有推送，CI 没有跑过。

### 推送、合并与重定基线（2026-12-02 补记）

上面各段写于推送之前，保留原样；这里记之后发生的事。

- **推送与 PR**：运营方确认后，十个分支推送并各开一个 PR，[#54](https://github.com/haoyu8962-netizen/sairn/pull/54) 到 [#63](https://github.com/haoyu8962-netizen/sairn/pull/63)，并为这十个 PR 开启 Auto-fix（自动合并保持关闭）。十个 PR 的 CI 全部通过（#62 只改测试，按规则不触发浏览器回归，只有 5 项）。
- **合并前发现的包体问题**：每个 PR 单独构建都在预算内，但十个合在一起的开启配对构建（固定身份、Node 22.15.0）读客户端总量 +10,272，超出 10,000 的允许增量 272 字节；关闭配对 +7,688，其余各项都通过。各 PR 的 CI 读数里，只改测试的 #62、#59 为 +4,347、+4,577，说明 `main` 自身已用掉约 4,350。运营方在「合并后单独重定基线」和「只合并不超预算的部分」之间选了前者。
- **合并**：用合并提交，顺序为 #54、#55（已含 #54，没有冲突），然后 #56 到 #63；后面每个都先把 `origin/main` 合并进分支，只在 `CHANGELOG.md` 上有冲突，按两边都保留解决，推送后立即合并，没有等这次推送触发的 CI 重跑。依据是：原分支 CI 全绿，十个分支合在一起的组合树全量测试、类型检查和 Biome 都已通过，冲突只涉及 `CHANGELOG.md`。合并后的 `main` 是 `08e473b2`；它与测试过的组合树相比，除 `CHANGELOG.md` 外没有任何差异，十三条新条目各出现一次、没有冲突标记。
- **重定基线**（分支 `claude/quota-bundle-rebaseline`，[#64](https://github.com/haoyu8962-netizen/sairn/pull/64)）：按 `docs/terminal-performance-baseline.md` 的复现规程，在两个干净的游离工作树里依次构建 `9a1b4e8e` 与 `08e473b2`，Node 22.15.0、pnpm 10.21.0、无 `.env.local`、同一固定身份，关闭配对再开启配对，每次后跑 `perf:startup`。客户端总量的配对增量为关闭 +5,701、开启 +5,681；只把总量基线按开启配对的实测增量上调到 3,720,683，允许增量不变，`08e473b2` 开启配对剩 5,431（与合并前相同）。其余各项都通过、不改；`token-selector-popup` 与 `vaults-page` 变小。新基线下对 `08e473b2` 开启配对的实际构建产物运行预算检查读 +4,569 并通过；`node --test scripts/check-client-bundle-budget.test.mjs scripts/ci-workflows.test.mjs` 41 条通过。#64 的 CI 四项通过（只改脚本与文档，按工作流路径只触发两种配对状态的生产构建和两片终端测试），其中开启配对的构建读总量 3,725,483（新基线下 +4,800，比本地固定身份构建多 231，属构建身份差异）；运营方同意 CI 通过后合并，#64 以合并提交并入，`main` 到 `8f8e1a56`。
- **没有发布**：线上仍是 `cloudfront-2026-11-30-p43`。

## 后续与替代关系

- **复核状态**：所有分支的最终提交里，`1d629969`（TWAP 最后一轮）和 `285deafe`（builder fee 最后一轮）、`b0a3c9f7`（小数契约最后一轮）是按 Gemini 第二轮复核修的，修完只经过 Claude 复跑与变异，没有再经过独立复核；其余产品提交都至少经过一轮 Gemini 复核。如果合并前想再加一道，优先复核这三个。
- **合并顺序**：`claude/quota-builder-fee-tabs` 已合并 `claude/quota-agent-offline-click`（`7c4905b8`），它的 PR 要在后者之后合并；其余分支彼此独立，只在 `CHANGELOG.md` 上需要依次解冲突。
- **行为取舍需要运营方知情**：TWAP 没有返回 ID 的提交只允许发起页在两分钟内、持续服务同一账户与网络时按参数认领，其余情况只接受精确 ID，宁可停在未确认；接管页只能确认已保存 ID 的 TWAP。不支持 Web Locks 的浏览器无法完成 builder fee 审批；某个标签页的 builder fee 审批仍开着时，其他标签页提示审批进行中而不再弹出钱包，关闭那个标签页后可继续。
- 仍未做：充值的展示到提交测试（存款文件被别的会话占用）；TWAP 终止路径先等预留释放再检查销毁的边界（作者与复核都指出，没有复现用户可见后果）；P2-07、P2-14、P2-19、WebSocket 连接上限等需要决定的条目。

### 2026-12-07 周整理补记

PR #54–#65 的合并提交均已在 `origin/main@577d2ad3e` 与 p44 发布提交 `767e7ac64` 的历史中；本次逐项用 Git 祖先关系核对。原文「没有推送，没有开 PR，没有发布」不再代表当前阶段。来源中的测试失败、复核限制与未覆盖范围保留，不能因后续合入而改写为当时全绿。

本次只核对 Git、GitHub 与发布版本标记，没有重跑该任务的业务测试。查询时间、证据与限制见[本周记录](2026-12-07-weekly-memory-review.md)。本次自动任务没有推送、合并或发布。
