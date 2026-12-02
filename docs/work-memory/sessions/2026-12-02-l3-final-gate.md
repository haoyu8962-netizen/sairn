<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-02-l3-final-gate",
  "date": "2026-12-02",
  "title": "推送前 L3 全量门禁：scale 夹具修复与打包预算超限",
  "kind": "task",
  "status": "recorded",
  "topics": ["pairing-release", "order-entry", "pr-review"],
  "summary": "推送前 L3 门禁。第一轮全量单测失败，原因是 5dd6ae43c 之后 scale 测试夹具过期，已只改夹具修复（498403d1c）。第二轮 typecheck、工作记忆检查、CI 契约测试与四段全量单测通过（terminal 段按手册用 --maxWorkers=4 重跑，存量 websocket-soak 跳过经运营方豁免）。CI 等价生产构建的打包预算检查未通过：同设置成对构建 origin/main 9a1b4e8e1 通过，本地 62 个提交使客户端总量 +8,946、移动端运行时启动 +1,516、vaults-page +446 gzip 字节，HEAD 分别超出 385、397、83 字节，trade-terminal-page 只剩 2 字节。等运营方裁定上调基线还是削减体积；配对开构建与主检出构建未跑，未推送。",
  "thread": null,
  "baseCommit": "4f2dbab1e592dcfd1d33d8cf85369a6aa8af29ce",
  "commits": [
    "643805b20a607594999e30177290b8482880160e",
    "498403d1c286b1461f59916451b87b52eb91b53a",
    "5dd6ae43c4b5485116f05acdc0eabe968a3e1e0a",
    "7e0b66111",
    "d46e8b1ff"
  ],
  "sources": [
    { "path": "apps/terminal/src/lib/tests/order-slider-sdk-contract.test.tsx" },
    { "path": "apps/terminal/src/domain/trade/orders.ts" },
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "docs/agent-handbook.md" },
    { "path": ".github/workflows/production-build.yml" },
    { "path": "scripts/check-client-bundle-budget.mjs" },
    { "path": "docs/terminal-performance-baseline.md" }
  ],
  "supersedes": []
}
-->
# 推送前 L3 全量门禁：scale 夹具修复与打包预算超限

## 背景与范围

同步记录。Claude Code 会话，任务标识未核对，所以 `thread` 为 null。A、B、C 三路协议审计修复与 p43 七语回归合入本地 `main`（`4f2dbab1e`，领先 `origin/main` 60 个提交）之后，运营方要求在推送前于主检出跑一次 L3 全量门禁：typecheck、`memory:check` 与 `memory:test`、全量单测、CI 静态契约测试（`scripts/ci-workflows.test.mjs`）、生产构建。全程只在本地操作，不推送、不开 PR，不调用真实交易、链上或钱包接口。

开始前先把主检出里三份未跟踪的记录（`2026-11-30-weekly-memory-review.md` 与两份 `hyperliquid-*-cross-review.md`）单独提交为 `643805b20`。提交前按常见凭证、地址与邮箱模式扫过一遍，命中的只有 `quote_token`、`token` 这类普通词，没有凭证、地址或邮箱；`memory:check` 通过。

## 结论与依据

- **第一轮（`643805b20`）在全量单测失败。** typecheck 0 错误，`memory:check` 通过，`memory:test` 12 条全过，`ci-workflows` 23 条全过。全量单测中 `order-slider-sdk-contract.test.tsx` 的 12 条 scale 用例失败（三个市场 × 买卖 × base/quote），报错在 `expect(sdk.signTypedData).toHaveBeenCalledOnce()`，实际 0 次。另有 `websocket-soak.test.ts` 1 条跳过，这条跳过在本批改动之前就存在。`pnpm test` 在 terminal 段中断，website 与 `brand-cross-app` 没有跑到，构建也没跑。按运营方规则停下汇报。
- **根因是 `5dd6ae43c` 之后测试夹具过期，不是代码回归。** 在临时的分离工作树里核对：父提交 `22bfedb40` 上该文件 94 条全过；`5dd6ae43c` 上同样 12 条失败。两者的锁文件、`package.json`、补丁和 `packages/` 与 `main` 一致，所以依赖直接软链主检出的 `node_modules`。原因是离线安装缺一个 store 包（`@clack/prompts` 1.3.0），这样做也避免了联网下载。机制是：`5dd6ae43c` 让 `createScaleOrderLevelPlan` 在起止价不在最小变动单位上时返回 `off-tick-price`，`buildOrderPlan` 带错返回，`use-order-submit` 在签名之前就标记失败。夹具按 `price × 0.9 / × 1.1` 算出的起止价（BTC `72110.7` / `88135.3`、xyz:SMSN `1241.01` / `1516.79`、@0 `0.11111103` / `0.13580237`）都不在刻度上。拒绝不在刻度上的端点是 `docs/order-entry-surface-parity.md` 写明的产品行为（A-02），所以改的是夹具，不是代码。
- **夹具修复（`498403d1c`）只改这个测试文件的 scale 起止价。** 每个市场写死在刻度上的价格，仍是市场价约 ±10%：BTC `72110` / `88135`，xyz:SMSN `1241` / `1516.8`，@0 `0.11111` / `0.13579`。@0 的终点取 `0.13579` 而不是 `0.1358`，是为了让中间两档（`0.11934`、`0.12756`）仍需按刻度取整，保住这个文件对现货档位取整的覆盖。断言未改动（33 个 `expect`、94 条用例），没有 `.skip`。单跑 94 条全过，verbose 列出 12 条 scale 用例全部执行并通过。
- **对抗复核。** 提交前用工作流起了三个只读代理，分别从刻度合法性、测试完整性、根因三个角度尝试反驳，三个都判 PASS。次要意见两条：一条是 @0 的取整覆盖，已采纳 `0.13579`；另一条是 scale × quote 用例从不传 `quoteAmountLimit`，所以这个契约测试不经过提交前的报价预算复核。这条是改动之前就有的缺口，预算复核本身由 `scale-order-submission-bounds.test.tsx` 覆盖，留作后续。复核方还指出，同一提交新增的区间检查在旧端点下也会挡住其中 8 条（xyz:SMSN 与 @0），只是被 `off-tick-price` 提前返回遮住了；新端点两道检查都通过。
- **运营方裁定**：存量跳过的 `websocket-soak.test.ts` 豁免。

- **第二轮全量单测（`498403d1c`）：第一次被负载拖垮，按手册重跑后全绿。** 第一次照原样跑 `pnpm test`，terminal 段 29 条失败，全部在 `mobile-agent-sync-modal.test.tsx`：第一条用例 5000 ms 超时，其余连锁报“Button not found: Approve mobile trading key”（19 条）等，共 12995 条通过、1 条跳过，耗时 227 秒，website 与 `brand-cross-app` 没有跑到。当时 12 核机器的 1 分钟负载均值约 21，主要来自不是本任务启动的 `fseventsd`、`git` 与 `du`。该文件单独连跑两次都是 29/29（4.6 秒、3.6 秒）；手册第 6 节也把它列为高负载下的偶发超时文件。随后按手册把 `pnpm test` 的四段拆开各跑一遍，terminal 段用 `vitest run --maxWorkers=4`，测试集合与 `pnpm test` 相同：
  - `og:check`：通过，两张 OG 图逐像素一致，2 秒。
  - terminal：831 个文件通过、1 个跳过；13024 条通过、0 条失败、1 条跳过（`websocket-soak`，已豁免），257 秒。开始时负载均值一度到 70。
  - website：102/102，0 跳过，2 秒。
  - `brand-cross-app`：7/7，0 跳过，不到 1 秒。
- **生产构建：CI 等价构建的打包预算检查未通过，按运营方规则停下。** 为了让结论能预测推送后的 CI，没有在主检出构建（主检出有 `apps/terminal/.env.local`，手册说它会让产物多约 530 字节，而 CI 没有它）。改为在仓库外的临时分离工作树里，按 `.github/workflows/production-build.yml` 的步骤构建：Node 22.15.0，图表库从主检出拷入，`pnpm install --frozen-lockfile --prefer-offline --ignore-scripts`（全局 store 缺的包从 npm 源补下），CI 式元数据（40 位 `SAIRN_BUILD_SHA`、`SAIRN_RELEASE_ID=ci-00000000000-1`、不固定构建时间、`NODE_ENV=production`、`NITRO_PRESET=node-server`），先跑 `VITE_MOBILE_PAIRING_ENABLED=false`。
  - Lambda 包（`build:lambda`、`check-lambda`、两个入口 `node --check`）通过。
  - `vite build` 与预渲染完成，468 个客户端分块无循环引用；随后 `scripts/check-client-bundle-budget.mjs` 报三项超限：客户端总量 +10385（允许 +10000），移动端运行时启动 +10397（允许 +10000），`vaults-page` +3083（允许 +3000）。
  - 没有跑到的：这一轮的 `perf:startup`、懒加载图与图表资产核对，配对开的整轮，以及主检出的 `pnpm build`。
- **成对测量：超出完全来自本地提交。** 用完全相同的设置（同一个 `SAIRN_BUILD_SHA` 字符串与发布号）构建推送基线 `origin/main` `9a1b4e8e1`，预算检查通过。逐项对比（配对关，gzip 字节，括号内为相对脚本基线的增量）：

  | 预算项 | 基线 + 允许增量 | `origin/main` | HEAD `498403d1c` | 本地提交增量 |
  |---|---|---|---|---|
  | 客户端总量 | 3715002 + 10000 | 3716441（+1439） | 3725387（+10385，超 385） | +8946 |
  | 移动端运行时启动 | 112722 + 10000 | 121603（+8881） | 123119（+10397，超 397） | +1516 |
  | `vaults-page` | 28276 + 3000 | 30913（+2637） | 31359（+3083，超 83） | +446 |
  | `trade-terminal-page` | 127938 + 4000 | 131544（+3606） | 131936（+3998，余 2） | +392 |
  | 桌面端运行时启动 | 202683 + 10000 | 209442（+6759） | 211089（+8406） | +1647 |
  | 交易页静态启动 | 1686176 + 10000 | 1686102（-74） | 1689598（+3422） | +3496 |

- **增量来源（去掉内容哈希后逐块比较，净 +8946 = 增 10712、减 1766）。**
  - 文案目录 `messages` 合计 +1987：新增与改动的提示文字分布在 14 种语言的目录里；每位用户启动时最多加载其中一份。
  - 历史分页：新分块 `history-walk-pacer` +1890，移除的 `history-pagination` -1328，净 +562（`61428b319`、`d46e8b1ff`）。
  - 新分块 `funds-action-ledger` +1025（`7e0b66111`、`d46e8b1ff`）。它进入了移动端与桌面端的启动集合，是移动端启动集合从 15 个资产变成 16 个、超线的主因。同一集合里另有 `use-privy-fiat-funding-store` 所在分块 +221、`app-toaster` +157、`funds-action-reconciliation` +106（`a7e931c94`、`c1c0dbce4`、`d46e8b1ff`）。
  - 其余较大的：`use-account-abstraction-control` 所在分块 +577，`client-root` +555，`use-cctp-deposit-tracking` +495，`vaults-page` +446（vaults 的 5 个修复提交），`vendor-tanstack-router`（含 `hl-react`）+434，`trade-terminal-page` +392，`use-history-csv-export` -352。
  - 分块是按入口模块命名的共享块，同一块里还有其他模块，所以这里只给到分块和改动过其源文件的提交，没有拆到单个函数。
- **对 CI 的判断（推断）。** 两项超出超过 100 字节，按手册，本地读数在这个幅度上能预测 CI，所以推送后 Production Builds 的配对关作业大概率失败；`vaults-page` 只超 83 字节、`trade-terminal-page` 只余 2 字节，都落在本地读数预测不了 CI 的 100 字节区间内。配对开没有测量；按脚本注释里的历史记录，配对开的读数通常不小于配对关。

## 验证与限制

- 版本：第一轮在 `643805b20`；夹具修复与第二轮在 `498403d1c`（工作区干净）；成对基线是 `origin/main` `9a1b4e8e1`。命令与日志都在本机 scratchpad，没有归档到 `.worklog/`。
- 根因核对用的临时工作树软链了主检出的 `node_modules`；构建用的两个临时工作树各自安装了依赖。三个临时工作树用完都已移除。
- 夹具修复的对抗复核是静态阅读加 `node` 算术，三个代理都没有运行测试；测试结论以本节的实际运行为准。
- 第二轮全量单测的干净证据用的是 `--maxWorkers=4`，与 `pnpm test` 只差并发数；第一次原样运行的失败如上保留。
- 未运行：浏览器套件、真实交易与钱包流程、配对开的 CI 等价构建、`perf:startup`、懒加载图、图表资产核对、主检出 `pnpm build`、网站构建。网站构建的 CI 路径过滤不覆盖这 62 个提交改到的文件，`pnpm test` 里的网站测试已通过。
- 本机 Node 默认是 24.15.0，构建都显式用 nvm 的 22.15.0，与 CI 一致；测试段用的是 24.15.0。

## 后续与替代关系

- **待运营方裁定：打包预算。** 方案一是按仓库惯例上调基线：在同一构建身份下补测配对开的成对读数，取较大的增量写进 `scripts/check-client-bundle-budget.mjs` 的注释与 `docs/terminal-performance-baseline.md`，涉及总量、移动端运行时启动和 `vaults-page`，`trade-terminal-page` 也宜一起评估。方案二是削减体积，例如让 `funds-action-ledger` 不进启动集合；但光这一项不足以让总量回到线内，而且属于发布前的行为相关改动。裁定之后重跑构建的剩余步骤（配对开整轮、`perf:startup`、懒加载图、图表资产核对、主检出 `pnpm build`），再等推送指令。
- 推送、开 PR 与发布等运营方指示。正式发布按手册在发布工作树重新构建，本记录的本地构建只作推送前的预判。
- `order-slider-sdk-contract.test.tsx` 的 scale × quote 用例可补传 `quoteAmountLimit`，让这个契约测试经过报价预算复核（见上文第二条次要意见）。
- 全量单测在机器高负载时仍会触发手册第 6 节列出的偶发超时；需要干净证据时按手册用 `--maxWorkers=4` 重跑。
