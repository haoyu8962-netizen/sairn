<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-sairn-executor-approval",
  "date": "2026-12-26",
  "title": "本机执行器在 Sairn 站内授权、核对和移除",
  "kind": "task",
  "status": "verified",
  "topics": [
    "order-entry",
    "hyperliquid-api"
  ],
  "summary": "Sairn API 钱包页增加本机执行器来源。复用现有签名和核对流程，公开执行器只交易测试币。",
  "thread": null,
  "baseCommit": "ab2cdcebbdc80d4315ee589f97bb380a322f05a8",
  "commits": ["744af238217ae9ff2778727a920ebb9c04c5991e", "f12ecc8fb5f55bafd739b482173a8fa46731a881"],
  "sources": [
    {
      "path": "docs/adr/0074-sairn-executor-approval.md"
    },
    {
      "path": "docs/adr/0070-testnet-executor.md"
    },
    {
      "path": "packages/hl-core/src/executor-pairing.ts"
    },
    {
      "path": "packages/sairn-auto/src/cli/executor-approval.ts"
    },
    {
      "path": "packages/sairn-auto/src/cli/text.ts"
    },
    {
      "path": "packages/sairn-auto/src/network-gate.ts"
    },
    {
      "path": "docs/work-memory/sessions/2026-12-26-agents-web-testnet-integration.md"
    },
    {
      "path": "apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts"
    },
    {
      "path": "apps/terminal/src/components/api-wallet/api-wallet-executor-form.tsx"
    },
    {
      "path": "apps/terminal/src/hooks/wallet/use-explicit-agent-approval.ts"
    },
    {
      "path": "apps/terminal/src/lib/tests/use-api-wallet-controller.test.tsx"
    }
  ],
  "supersedes": []
}
-->
# 本机执行器在 Sairn 站内授权、核对和移除

## 背景与范围

运营方要求授权、核对与撤权都在 Sairn 完成。旧版地址框只显示浏览器生成的地址，无法连接另一台电脑上的执行器。原网页和测试网集成 PR #131 的浏览器分片首次在任务时限处取消，连带汇总失败。重跑后 `51e2c9c4f` 共 17 项通过、未解决讨论 0，按已获授权手动合入 `ab2cdcebb`。合并提交与 PR 头文件树相同。合入后在该树的 `@sairn/auto` 运行 `vitest run --maxWorkers=2 src/tests/programs.test.ts src/tests/boundary.test.ts`，17 项通过。没有发布。

## 结论与依据

[ADR 0074](../../adr/0074-sairn-executor-approval.md) 规定本机生成、另一台设备连接。网页校验请求中的网络、时间、公钥和所选账户对应的摘要，只接受空的命名授权列表。用户逐字核对两端地址，明确签名后网页用最新名单核对有效期等字段。过期、状态不明、未命名授权、私钥保存及撤权分别处理。协议和订单路径不变，公开执行器的主网开关仍为关闭。

## 验证与限制

- Node 22.15.0、pnpm 10.21.0，在与 `ab2cdcebb` 文件树相同的 `51e2c9c4f` 的开发增量上运行共享库类型检查和测试，102 项通过。公开执行器首次 891 过，3 项因提示缺空格失败，修正后临时目录 `vitest run --maxWorkers=2 --reporter=dot` 全部 894 项通过。
- 网页专项首轮 320 过、1 项提示遗漏“可能已成功”。补齐 14 种语言后扩大范围，472 过、1 项指出手机网格缺少明确单列。补齐后 473 过。进一步检查语言、品牌、状态动效和双向排版等共 605 项通过。后续改动另核。
- 首轮生产构建总计 3,844,520 gzip 字节，超出 3,644 字节。完整提取、`lingui extract --clean` 后逐项比对 14 种语言有效译文，仅保留 API 钱包已废弃条目的清理。开发夹具从生产包排除。第二轮总量 3,836,811，API 钱包页自身仍超 77 字节。简化确认框后全开构建总量 3,837,074，页面仍超 23 字节。继续合并重复表单属性，未放宽任何预算。
- 第四次构建总量 3,837,133，页面仍超 77 字节。改用响应式 CSS 替代本页重复的宽度订阅和条件分支。第五次全开构建 `e8d877313` 总量 3,837,181、页面 19,848 gzip 字节，489 个客户端块无循环，启动和图表校验通过。该版终端全量 Vitest 共 14,973 过、1 跳过。
- 同树在本机隔离 Chrome 用真实表单、控制器和模拟签名接口跑完 3 组双网流程。另测 14 种语言、4 种宽度、5 个阶段。几何检查初次将图标伪元素的扩展点击区误计为文字溢出，分开测图标边界与文字后 4 组均过。模拟执行器输出经网页实际解析、核准、撤权与回读函数核对，测试网程序 7 项通过，未连接真实用户。
- 首轮 Claude Opus 5.6 于 2026-12-26 对公开树 `e8d877313` 与本地配套执行器静态审查，约 4 分钟，未评分。原指定实例无法登录，按运营方批准使用同机同型号实例。1 个 P1 是开关关闭时仍能打开连接。已改为受 `AGENTS_FEATURES.autoEnabled` 限制并验证关闭时仍可移除。4 条 P2 分别补设备时间提示、Sairn 测试币发送路径、先网页后命令行的部署顺序及残留旧文案。提醒用户未命名的交易连接不会随命名授权一并撤销。
- 开关修补后的网页专项 478 过。本机 Chrome 按全关、仅阶段 1、两阶段全开三个组合，双网隐藏和撤权 2 + 2 项、启用时绑定和版式 7 项均过。全开前端仅用合成钱包及模拟回执，未连接公网。

- 第二轮 Claude Opus 5.6 静态复审 `92962189b` 的公开树及配套命令行，约 2 分钟，9/10 通过。首轮列出的五个问题全部解决。再次提醒共用构建、发布提示和未命名授权的处置。写明两网一同开放、须运营方另行同意，修订发布工具及风险提示。第三轮仅核对这部分增量，约半分钟，9.5/10 通过。最后按其建议澄清“若怀疑有陌生授权”就先停用、核清后再启动，增加提示断言，未对文案微调单独再委托。
- 复审版同一网页产物来源，在无个人构建配置的独立工作树按 CI 参数分别 `pnpm --filter @sairn/terminal build`、`perf:startup`、`node deploy/verify-chart-build.mjs`。阶段 1、2a 和手机配对全开时总计 3,837,212、API 钱包 19,850 gzip 字节，无循环 489 块。全关时总计 3,831,358、API 钱包 19,420，无循环 488 块。桌面和手机启动均通过。未更改预算或增加配对请求、轮询与后端。
- `CHECK_BASE=ab2cdcebbdc80d4315ee589f97bb380a322f05a8 CHECK_REQUIRE_CHART_LIBRARY=1 CHECK_JOBS=3 bash scripts/check.sh` 在修正开关后通过，分支没有专门的 acceptance 文件，相关步骤跳过。修改发布提示后重新跑 `node --test deploy/cloudfront/deploy.test.mjs deploy/cloudfront/deploy-cli.test.mjs` 99 过。追加授权提示后一处换行未通过，格式化后 `pnpm check` 检查 2,189 个文件通过。
- 最后功能树 `55e301c14` 在 Node 22.15.0 运行共享库和公开执行器的类型检查、Biome 以及包内 Vitest，102 和 894 项通过。Node 24.15.0 本地执行器请求经真实网页校验函数联测，测试网 7 项通过。真实授权、签名和主网执行器均未纳入公开测试。本机初始联测使用模拟账户与交易所，无法验证新账户收到测试币或激活费用的实际扣取。
- `55e301c14` 终端执行 `pnpm --filter @sairn/terminal exec vitest run --maxWorkers=4 --reporter=dot`，897 文件通过，14,975 项通过，1 项默认不运行的 WebSocket 长稳测试跳过。两份任务记录的 `pnpm memory:check` 与 `pnpm memory:test` 通过。
- 用隔离浏览器从全关构建加载实际页面时，两个网络都停在通用错误页。捕获到 Privy 缺少应用配置的初始化失败，常规 CI 构建不含个人构建配置。相同浏览器加载 p48 的本机主网站点文件成功。需另用带站点配置的构建验证，不把 CI 包直接用于上线。

### 发布余量与最终回归

- 提交 `744af2382` 的仓库检查及两个离线站点页面通过。带站点配置、两网开关均打开的演练构建中，API 钱包为 19,852 gzip 字节，距 19,967 上限只有 115 字节，未达到手册第 8 节 200 字节的发布余量。一版改写进度和详情行的临时方案反增至 20,055，构建拒绝，已舍弃。没有调整阈值。
- `f12ecc8fb` 只把弹窗的三段互斥内容改成在原位置调用的纯展示函数，保留原有 `Trans` 订阅和业务判断。终端全量 Vitest 897 个文件、14,975 项通过，1 项默认长时间测试跳过。重新抽取译文无差异。独立 Chrome 夹具使用模拟账户和委托授权信息，三种开关组合共 11 项通过，含 14 种语言、四种宽度和五种弹窗阶段。未用真实账户。
- Node 22.15.0 下以该提交分别运行 CI 全开和全关的构建，产物无静态导入循环（489 和 488 块），`perf:startup` 与图表核验均过。全开总计 3,836,720，API 钱包 19,198 gzip 字节。全关总计 3,831,193，API 钱包 18,780。
- 独立目录用站点配置和两网开关构建同一份源码（构建身份为 `744af2382` 加本机演练标记，工作树内容核对等于 `f12ecc8fb`）。总计 3,837,275，API 钱包 19,194 gzip 字节。总量余量 3,601，其他预算最小余量 251。Lambda 独立入口、启动、图表、五项发布确认和发布命令演练均通过。浏览器用本地文件分别按主网、测试网域名渲染，阻断外部请求，未连接钱包时可见入口且禁用。正式发布仍需基于合并提交重新预检。
- `CHECK_BASE=ab2cdcebbdc80d4315ee589f97bb380a322f05a8 CHECK_REQUIRE_CHART_LIBRARY=1 CHECK_JOBS=2 bash scripts/check.sh` 通过 16 步，耗时 184 秒。本分支没有独立 acceptance 文件，脚本跳过此项。未修改预算、验收文件或检查脚本。
- Opus 5.6 对 `f12ecc8fb` 增量做第四轮静态复核，9.5/10，无 P0 至 P2。补充本段最终版本证据。另两项低优先级限制保留在验收范围内。API 钱包只显示命名授权，空列表不能证明不存在其他签名权限。所有者无法确认账户既往授权时应停止。若返回同名零地址，网页仍按存在处理，可能无法确认移除。尚无真实接口返回此类记录的证据，继续保留逐项核对，不能把不确定结果判为成功。

## 后续与替代关系

两网线上构建元数据仍是 p48，阶段 1 开，阶段 2a 关。运营方同意审核通过后推送此公开分支、开一个 PR、检查通过后手动合入。本次两网入口、终端发布和核验后推送一个标签分别获准，须在合入和生产预检通过后实施。真实设备授权、启动执行器、下单、成交和撤权不能用本地模拟或合入证明。
