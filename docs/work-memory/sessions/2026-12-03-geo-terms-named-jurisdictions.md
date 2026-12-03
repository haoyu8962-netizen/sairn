<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-geo-terms-named-jurisdictions",
  "date": "2026-12-03",
  "title": "H-01：按条款 §2.2 拦截缅甸与乌克兰四个地区",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "pr-review"],
  "summary": "2026-12-03 深度体检 H-01 的修复，只做这一项。geo.ts 加入 MM 与 UA 的 43、40、14、09。乌克兰响应缺地区时沿用现有规则失败关闭。官网 terminal:check 对缺 MM 或缺任一乌克兰地区改为硬失败，两份清单只认一种写法。先写测试确认红灯，再实施，16 个变异全部被拦住。Codex 只读复审 7.5 分，1 项 major、4 项 minor 均已修正。IPdata 用 ISO 编号有旁证，但四个代码的实际输出、前导零与被占领区归 UA 还是 RU 均未核实，写进 ADR 0062。提交后待运营方批准推送，未发布；带 T4 的终端发布前，官网发布被阻断。",
  "thread": null,
  "baseCommit": "a063a5cdac031eb7e80973516aa85f8990a4d3ed",
  "commits": ["13ec6b9d939449920e60952b6c8a343719fcb9c3"],
  "sources": [
    {"path": "legal/terms.md"},
    {"path": "apps/terminal/src/config/geo.ts"},
    {"path": "apps/terminal/src/lib/geo/ipdata-geo.ts"},
    {"path": "apps/terminal/src/lib/tests/geo-restriction-list.test.ts"},
    {"path": "apps/terminal/src/lib/tests/geo-api.test.ts"},
    {"path": "apps/website/scripts/check-terminal-release.mjs"},
    {"path": "apps/website/tests/markets-structure.test.mjs"},
    {"path": "docs/adr/0062-terms-named-myanmar-and-ukraine-regions.md"},
    {"path": "docs/website-plan.md"},
    {"path": "deploy/website/README.md"},
    {"url": "https://docs.ipdata.co/docs/all-response-fields"},
    {"url": "https://github.com/ipdata/dotnet/blob/master/test/Unit/IPData.Tests/DataSources/TestData/IPLookupResult.json"},
    {"url": "https://ofac.treasury.gov/faqs/1009"}
  ],
  "supersedes": []
}
-->
# H-01：按条款 §2.2 拦截缅甸与乌克兰四个地区

## 背景与范围

- 同步记录，在 Claude Code 会话（T3 Code）中进行，没有取得任务标识。运营方要求修复 2026-12-03 深度体检报告的 H-01，并且只修这一项。体检报告原文不在仓库里：在主检出、各工作树与 `.worklog/` 都没有找到，问题描述取自运营方的指令。
- 问题：`legal/terms.md` §2.2(b) 点名缅甸、克里米亚、顿涅茨克与卢甘斯克。`geo.ts` 没有 `MM`，`TRADE_RESTRICTED_REGIONS` 只有 `CA: ["ON"]`。`check-terminal-release.mjs` 对 `MM` 只打印警告，不检查乌克兰地区。2026-07-21 与 2026-07-30 的上线审查（仓库根目录 `launch-review-*.md`）早已指出同一问题；[官网规划](../../website-plan.md)第 10 节 T4 拟议过修法。
- 基线：`origin/main` `a063a5cd`；最新发布标签 `cloudfront-2026-11-30-p43`（`13ec6b9d`）。开放 PR #67、#68 与本任务只在 `CHANGELOG.md` 有交集。
- 工作树 `.claude/worktrees/fix-h01-geo`，分支 `fix/geo-restricted-jurisdictions`（`--no-track`）。运营方把同一条指令发给了两个会话：这个工作树和分支是另一个会话「修复受限地区地理封锁 [baafbd]」建的，本会话执行 `git worktree add` 时报分支已存在，随后接着使用。那个会话说它发现后就停了手，只装了依赖、拉了图表库、生成了 Git 忽略的 `INDEX.md`，没有改动受版本控制的文件。它把自己的调研材料发给本会话，作为证据。

## 结论与依据

- 实施（[ADR 0062](../../adr/0062-terms-named-myanmar-and-ukraine-regions.md)）：
  - `TRADE_RESTRICTED_COUNTRIES` 加 `MM`。
  - `TRADE_RESTRICTED_REGIONS` 加 `UA: ["43", "40", "14", "09"]`。顿涅茨克与卢甘斯克整州拦截；塞瓦斯托波尔有自己的 ISO 代码，但位于克里米亚半岛，一并拦截。
  - 乌克兰响应缺地区时，`ipdata-geo.ts:36` 的现有规则让它失败关闭：`/api/geo` 回 503 `invalid_response`，推荐与质押判定回 `unavailable`。代码不用改。
  - `terminal:check` 对缺 `MM` 或缺任一乌克兰地区硬失败。两份清单只接受一种写法：唯一一处、位于行首、前面没有块注释或模板字符串，类型注解与现行写法逐字相同，元素与键严格，结尾后直接换行。CLI 入口 `checkTerminalRelease` 改为接受注入的读取函数，测试据此断言退出码。
- 动手前的核验：工作流 `wf_e281f06c-3c1`，三路网页调研加一路对抗复核，共 4 个代理，没有调用 IPdata 接口，也没有使用密钥。
  - IPdata 文档把 `region_code` 定义为「The ISO 3166-2 code for the region.」，样例一律只写后缀。官方 .NET 客户端的乌克兰样例是利沃夫 `"46"`：这是 ISO 编号；FIPS/GeoNames 编号会是 15。
  - ISO 3166-2:UA 的四个代码由 Wikipedia、Debian iso-codes 与 CLDR 交叉确认；ISO 官网返回 403，没有读到原文。
  - 没有找到与 T4 冲突的权威证据，按指令实施，没有停下汇报。
  - 未核实：IPdata 实际输出这四个代码，以及 `"09"` 是否保留前导零；被占领区的网络被标成 UA 还是 RU；缺地区的比例。详见 ADR 0062「IPdata 编码的核验边界」。
- 另一会话的补充证据：本会话只核对了它记录的 URL 与原文引用，没有重新抓取。完整材料在那个会话本机草稿目录里的 `ipdata-ukraine-region-code-research.json`，不在仓库中。
  - 一份 IPdata 应答里，波兰马佐夫舍省是 `"region_code": "14"`（ISO PL-14；GeoNames 为 PL.78），又一份 ISO 编号的旁证。
  - IPdata 免费记录里，顿涅茨克占领当局的运营商 `185.114.136.60` 只有国家 `UA`，没有地区。
  - 同一来源里，卢甘斯克运营商 `193.228.162.3` 与顿涅茨克网段 `178.158.189.86` 被标成 `RU`。
  - 这些已经写进 ADR。
- 未采用的方案（理由见 ADR 0062「备选方案」）：
  - 整国拦截乌克兰。
  - 只拦占领区。
  - 拦截 `RU`。
  - 把 `"9"` 当作卢甘斯克，或加一道遇到单位数代码就醒目失败的保护：超出 T4 给定的清单，列为后续事项。
  - 乌克兰缺地区时放行。
  - `terminal:check` 继续只打印警告。
- Codex 只读复审，一轮：codex-cli 0.173.0，`gpt-6.2-sol`，`-s read-only`，`approval_policy="never"`，`model_reasoning_effort="low"`。评分 7.5/10，复审期间工作树没有被修改。各条发现逐条对照代码核实，全部成立并已修正：
  - major：`declarationBody` 用 `^export const` 加 `m` 标志匹配，块注释里的诱饵清单会被当成真实声明，类型注解里夹注释也会被接受。已改为上面所说的唯一写法，并补了诱饵、类型、无类型注解、行尾注释、缩进与 CRLF 的测试。
  - minor：测试只覆盖了辅助函数，没有覆盖 CLI 的接线与退出码。已加依赖注入，并补测试。
  - minor：`MM`、`UA-30` 与开发覆盖值只测了 GET。已补推荐判定的 POST。
  - minor：文档措辞有几处偏绝对，已修正。条款没有单列塞瓦斯托波尔，CHANGELOG 与注释改用「克里米亚（含塞瓦斯托波尔）」。「RU 不出现这些代码」改为「按国家键匹配，RU 永远不命中 UA 清单」。「每次刷新都会再查 IPdata」改为说明预算可能先拒绝。
  - minor：T4 状态写成「MM 和 UA 都由警告改为硬失败」，实际上原来没有检查 UA，已改正。ADR 链接到本记录时，本记录尚未写成，提交时一并补上。

## 验证与限制

工作区：基线 `a063a5cd` 上未提交的改动；结果对应提交前的最终工作区。Node 为本机 v24.15.0，不是仓库钉的 22.15.0；TypeScript 5.7.2。

| 检查 | 结果 |
| --- | --- |
| 红灯：实施前跑新测试 | 终端 4 项失败（`geo-restriction-list` 2 项、`geo-api` 2 项）；官网套件因缺导出 `jurisdictionProblems` 无法加载 |
| `geo-restriction-list`、`geo-api` | 实施后 17 项通过；复审修正后 17 项通过（POST 断言合并在原有用例里） |
| 官网 `pnpm --filter @sairn/website test` | 实施后 104 项通过；复审修正后 106 项通过 |
| `pnpm --filter @sairn/terminal typecheck` | 实施后与复审修正后各跑一次，都通过 |
| `node --test scripts/*.test.mjs` | 实施后与复审修正后都是 95 项通过 |
| 根目录 `tests/` | `node --test tests/` 在 Node 24 下把目录当成文件，报 `Cannot find module`，与本改动无关；改用 `node --test tests/*.test.mjs`，7 项通过 |
| `pnpm memory:check`、`pnpm memory:test`、`git diff --check` | 通过（memory:test 12 项），本记录的相对链接都能解析 |
| Biome | 3 个终端文件通过。官网的 `.mjs` 不在 `biome.json` 的 `includes`（`**/src/**/*`）里，没有被检查 |
| 终端全量 Vitest 第一轮（复审前） | 837 个文件、13,364 项，1 项失败：`chart-build-assets` 的 TradingView 摘要用例在机器负载下超过 5 秒，单独重跑 17/17 通过；全程 773 秒 |
| 终端全量 Vitest 第二轮（复审修正后） | `pnpm --filter @sairn/terminal test --maxWorkers=4`：836 个文件通过、1 个跳过，13,363 项通过、1 项跳过，0 项失败；全程 441 秒 |
| 第二轮之后的唯一改动 | 提交前审阅暂存区时，发现 `geo.ts` 注释里一行文字重复、超长，只改了这段注释；随后重跑 6 个地区相关测试文件（`geo-restriction-list`、`geo-api`、`development-geo`、`referral-action-geo`、`use-geo-restriction`、`geo-prefetch`）35 项与官网 106 项，全部通过；全量没有再跑 |
| `NODE_USE_ENV_PROXY=1 pnpm --filter @sairn/website terminal:check` 对线上 | 复审前后的脚本各跑一次：线上是 p43 `13ec6b9d`，都报 5 项（`MM` 与四个 UA 代码），退出码 1；严格解析器读得出 p43 的 `geo.ts` |
| 最终版解析器读历史发布 | `cloudfront-2026-11-12-p41`、`-p42`、`-p43` 与 `HEAD` 都读得出，各报 5 项；工作区的 `geo.ts` 报 0 项 |

变异（逐个改源码，跑 4 个地区相关的终端测试文件与官网套件，每次都用备份还原，还原后 `git diff --stat` 不变）：

| 变异 | 终端 | 官网 |
| --- | --- | --- |
| M0 空变异 | 25/25 通过 | 106/106 通过 |
| M1 删 `MM` / M2 删 UA 条目 / M3 `"09"`→`"9"` / M4 删 `"43"` | 各 4 项失败 | 各 2 项失败 |
| M5 不再要求 `MM` / M6 不再要求 UA / M7 不再要求 `"40"` | 通过（不涉及） | 各 2 项失败 |
| M8 列表解析遇到读不懂的内容就截断 / M9 允许重复键 | 通过（不涉及） | 各 1 项失败 |
| M10 删 `ipdata-geo.ts` 的缺地区失败关闭 | 3 项失败 | 通过（不涉及） |
| M11 恢复旧的多行正则声明匹配 / M11b 允许声明前有块注释 / M11c 接受任意类型注解 | 通过（不涉及） | 各 1 项失败 |
| M12 CLI 不调用 `jurisdictionProblems` / M13 有问题时退出码为 0 | 通过（不涉及） | 各 1 项失败 |
| M14 推荐生产判定放行 `MM` / M15 推荐开发判定放行 `UA` | 各 1 项失败 | 通过（不涉及） |

未做与限制：

- 没有用克里米亚、塞瓦斯托波尔、顿涅茨克、卢甘斯克的真实 IP 查询付费 IPdata；agent 不读取、不使用密钥。也没有在发布后做真实访问验收。
- 被 IPdata 标成 `RU` 的被占领区网络不受这条规则约束。乌克兰缺地区的访客看到「无法核实」；其中「temporarily」一词对他们不准确，沿用了加拿大的现行文案，没有改。
- `terminal:check` 只硬性检查 `MM` 与四个乌克兰代码，没有检查条款点名的其余国家与安大略省。那些已经由终端单元测试钉住，扩大检查不在 H-01 范围内。
- 没有运行浏览器套件与生产构建：改动不涉及界面与打包，CI 的 `Production Builds` 会构建。

## 后续与替代关系

- 推送、开 PR、合并与发布都要运营方逐项批准，不开 auto-merge。带 T4 的终端发布之前，`terminal:check` 会让官网发布失败；所以先发布终端，再发布官网。
- 发布后，由运营方用 IPdata 的网页查询工具，或持有密钥在服务端核对这几个地址返回的 `country_code` 与 `region_code`：辛菲罗波尔 `185.186.235.13`、塞瓦斯托波尔 `78.30.254.13`、顿涅茨克 `185.114.136.60`、卢甘斯克 `193.228.162.3`。如果看到 `"9"`、带前缀的代码或 FIPS 编号，就改清单，或者加保护。
- 待运营方决定：是否给单位数或带前缀的乌克兰地区代码加一道醒目的失败保护；是否拦截被标成 `RU` 的被占领区网络（条款没有点名俄罗斯）；乌克兰缺地区时的文案。
- 本记录不替代其他记录。下一次先查 ADR 0062 与 `apps/terminal/src/config/geo.ts`。
