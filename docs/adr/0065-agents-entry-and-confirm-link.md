# ADR 0065：「AI 交易」入口、确认链接与共享包 `@sairn/hl-core`

- 状态：部分实施（2026-12-17）。共享包 `@sairn/hl-core` 已在工作树实施（阶段 1 任务 1-1），未合入、未发布；`/agents` 入口、`/agents/order` 确认页和强制确认框由后续任务实现，并放在默认关闭的功能开关后面。
- 关联：[ADR 0055](0055-single-main-branch-and-release-tags.md)（`main` 上的提交随下一个发布标签上线，所以新功能必须默认关闭）；[ADR 0056](0056-no-external-requests-from-automation.md)（测试不访问外网）；[ADR 0045](0045-l1-action-expiry.md)、[ADR 0053](0053-exchange-action-start-deadline.md)（确认后的提交走现有时限）；[确认面契约](../confirmation-surfaces.md)；[现货市场名称](../spot-market-names.md)。规划与进度不在仓库里，记在 Sairn for Agents 的开发文档中。

## 背景

用户希望让自己的 AI 助手（Claude、ChatGPT 等）查询行情和账户，并起草订单；运营方决定先交付「逐笔确认」：AI 只生成草稿，每一笔都由用户在 Sairn 的现有交易页里确认并签名，Sairn 不保存任何私钥，也不建数据库或收件箱。

草稿要从 AI 所在的进程到达用户的浏览器。AI 一侧的工具（远程地址、本机工具）和网页一侧必须对同一份草稿得出同一个结论：市场是哪一个、数量怎样取整、价格是否在最小变动单位上、是否低于最小金额、链接是否被抄错。这些规则原先散在终端的 `domain/trade/orders.ts`、`config/trade.ts`、`lib/trade/numbers.ts`、`config/spot-token-display-names.ts` 和 `@sairn/hl-react` 的 `asset-id.ts` 里，其中一部分依赖 React 包或终端的路径别名，工具无法直接复用。

## 目标与约束

- 草稿进入网页只有一条路，且不新增执行路径：签名、地区、条款、费用批准、订单追踪和时限都沿用现有流程。
- 链接里不放任何秘密；浏览器不把草稿发给服务器；网页不信任链接，自己重新检查。
- 工具和网页共用同一份协议规则，规则只定义一次；这份代码不依赖 React、DOM、Lingui 或 Hyperliquid SDK，能在 Node 和浏览器里同样运行。
- 迁移是纯搬家：终端行为、数值和既有测试断言不变，调用方直接改导入，不留转发文件。
- 新代码不进入现有启动路径，不增加首屏下载体积。

## 决策

1. **入口。** 功能名「AI 交易」，路由 `/agents`（桌面在 More 菜单，手机在左上角菜单），由 `VITE_AGENTS_ENABLED` 控制，只认字符串 `"true"`，默认关闭。
2. **确认链接。** 草稿以 `https://<域名>/agents/order#v=1&net=…&act=order&…&c=<校验码>` 的形式交给用户。参数只放在片段（`#` 之后）里，浏览器不会把它发给服务器；订单参数从不从查询字符串（`?…`）读取。网站通用的语言参数 `?lang=` 在 `/agents/order` 上照常生效（只改界面语言，与其他页面一致），随后与其余查询参数和片段一起从地址栏擦除。规则：
   - 市场名不含空白、分隔符（`: / ? # & = % +`），也不含任何控制、格式（双向控制、零宽等不可见字符）或未分配字符（Unicode `\p{C}`）；编码端能写出的链接，解码后一定得到同一份草稿（按种子生成的性质测试）。
   - 参数固定为 `v net act acct mkt a side type tif ro sz ntl px tp sl exp id c`，按这个顺序写出；未知或重复参数、坏的百分号转义、非规范转义、解码后含 `&`、`=` 或控制字符的值都按结构错误拒绝；`+` 是字面量。
   - 片段最长 1,000 字符；有效期 600 秒，容许 30 秒时钟误差。
   - 校验码是除 `c` 外的参数按名称排序、解码后的 `name=value` 以 `&` 连接，取 UTF-8 SHA-256 的前 8 位小写十六进制。**校验码只防 AI 复述时抄错，不防伪造**：任何人都能算出正确的校验码，安全完全依赖网页自己的检查和用户的确认。
   - 解码的检查顺序固定为长度 → 结构 → 校验码 → 版本、动作与网络 → 各值 → 时间，每一步对应一个错误码（`empty`、`too-long`、`malformed`、`checksum`、`unsupported`、`invalid`、`expired`、`not-yet-valid`）。缺少 `c` 是结构错误（`malformed`，链接被截断最常见的样子）；`v`、`act`、`net` 存在但不受支持是 `unsupported`；缺少必填参数（`v net act mkt a side type exp id`，限价单的 `px` 与 `tif`，以及 `sz`、`ntl` 两个都缺）是 `invalid`，在校验码之后判断。
   - 小数必须是规范的正十进制字符串；编码端负责归一，解码端严格。编码端在展开小数之前先限制原始长度（64 字符）和数量级（10 的 ±40 次方以内），超出就抛 `RangeError`，所以 `1e100000000` 这样的输入不会耗尽内存；`1e-7` 这样的普通指数仍会归一。
   - 草稿编号 `id` 也是第一次提交时开仓单的 cloid：`0x5341`（ASCII `SA`）+ 来源字节（`01` 确认链接、`02` 自动、`03` 策略）+ `00` + 12 字节随机数。编号公开、可仿造，只用来显示来源，不用来判断权限或额度。
3. **草稿市场名单。** 主 DEX 的全部未下架 USDC 永续，加现货 BTC、ETH、SOL、HYPE 对 USDC。现货按网络用交易对编号写死（主网 `@142`、`@151`、`@156`、`@107`；测试网 `@1054`、`@1137`、`@1165`、`@1035`），不按显示名判断，防止同名代币。计价币同样按协议的代币编号判断：只有编号 0 是 USDC。永续的计价币取 `meta` 的 `collateralToken`（SDK 的类型里它总在）；缺失、未知或其他编号的永续仍列在市场目录里供查询，但计价币如实显示（缺失为 `unknown`，未知编号为 `token-<编号>`，另一个叫 USDC 的代币为 `USDC-<编号>`），不进名单。现货名单里的交易对也要求计价代币编号为 0。解码不依赖市场列表；`mkt` 与 `a` 的真实对应和名单检查由调用方用市场目录另查（`matchDraftMarket`）。
4. **共享包边界。** 新增私有工作区包 `@sairn/hl-core`（`packages/hl-core`），依赖只有 `big.js@7.0.1` 与 `@noble/hashes@1.8.0`，`exports` 按文件导出，没有 index 桶文件，包内相对导入写 `.ts` 扩展名，以便 Node 直接运行源码。包内文件：
   - 从终端和 `hl-react` 搬来：`asset-id.ts`、`decimal.ts`（`Numeric`、`toBig`）、`trading-rules.ts`（协议常量）、`rounding.ts`（下单取整）、`spot-token-display-names.ts`（现货显示名对照表与 `getSpotTokenDisplayNames`）。
   - 新增：`market-ids.ts`（`perp:BTC` / `spot:BTC/USDC` 形式的市场编号、市场目录、名称解析；`BTC` 这类同时指永续和现货的名字返回“有歧义”）、`cloid.ts`、`order-link.ts`、`draft-check.ts`（只返回机器码和需要的数值，不含文案）。
   - 留在终端：带文案的部分、`formatPriceForInput`、`createClientOrderId`、`market-route.ts`。终端的 `lib/trade/numbers.ts` 从 `@sairn/hl-core/decimal` 重新导出 `Numeric` 与 `toBig`，因为它有一百多处引用，这是改动最小且实现只有一份的做法。
5. **草稿限价偏离上限。** 限价朝吃亏方向（买得更贵、卖得更便宜）偏离 mark 或 mid 任一个超过上限就不填表：现货卖回 USDC 与只减仓 3%，其余 1%。常量放在 `trading-rules.ts`，检查放在 `draft-check.ts`。
6. **草稿检查与下单表单一致。** `draft-check.ts` 的结论不能比表单宽松，也不另立规则：
   - 最小金额没有例外：表单对只减仓单也一律要求最小金额，草稿相同；更小的仓位用 Sairn 的平仓按钮。
   - 止盈止损的方向用表单的参考价：限价单用限价，市价单用 mid、没有 mid 时用 mark，先按最小变动单位取整再比较（与 `getOrderPrice` 和 `getTpSlPriceErrors` 相同，终端侧有对照测试）。金额单折算数量仍用表单的换算价（限价单用限价，市价单用 mark）。
   - 市场的数量小数位不符合协议（`isValidSizeDecimalsForAsset`）时返回 `market-precision-invalid`，不再给出依赖这个精度的结论（数量精度、最小变动单位、最小金额、偏离上限、止盈止损方向）。
   - 草稿里的数量、金额、价格和参考价都经共享包的有界小数读取（`readBoundedDecimal`，与编码端同样的长度和数量级上限），AI 传来的超大指数或超长数字串在展开之前就被当成无效值。

## 备选方案

- **草稿存在服务器上，链接只带编号**：要建数据库、鉴权和清理，还要保管草稿内容；链接自带参数即可满足逐笔确认，放弃。
- **参数放在查询字符串里**：查询字符串会进入 CloudFront 和函数日志，也会出现在 `Referer` 里；片段不离开浏览器，放弃查询字符串。
- **用签名代替校验码**：签名密钥要么放在 AI 一侧（等于公开），要么由服务器签发（又回到有状态服务）；草稿的安全本来就靠网页检查和用户确认，校验码只需要发现抄错。
- **规则留在终端、工具里另写一份**：两份实现迟早不一致，网页会接受工具拒绝的草稿或反之；放弃。
- **把规则放进 `@sairn/hl-react`**：它依赖 React 和 SDK，工具与守护进程不能引用；放弃。
- **共享包提供 index 桶文件**：一处导入会把确认链接和哈希库带进终端的启动路径；按文件导出更容易证明体积不变。
- **按显示名判断草稿现货**：第三方可以发行同名代币（例如显示为 `BTC-900` 的 `BTC`）；按交易对编号写死。

## 后果与边界

- 终端今天只从 `@sairn/hl-core` 引用 `asset-id`、`decimal`、`rounding`、`spot-token-display-names` 和 `trading-rules`；`order-link`、`market-ids`、`cloid`、`draft-check` 与 `@noble/hashes` 不在终端源码的任何静态导入里，首屏体积不因本包而增加。后续页面引用它们时另行核对体积预算（运营方 2026-12-17 批准的预算上调只适用于阶段 1 的任务 1-2 和 1-4）。
- `@sairn/hl-react` 不再导出 `parseAssetId`、`calculateAssetId` 等资产编号函数，`@/lib/hyperliquid` 也不再转发它们；调用方改为从 `@sairn/hl-core/asset-id` 导入。
- 现货显示名对照表的位置变了，[现货市场名称](../spot-market-names.md)和 `scripts/spot-meta-snapshot.mjs` 已跟着更新；ADR 0048 与历史记录里的旧路径保持原样。
- 测试网 HYPE `@1035` 不在仓库的 `spotMeta` 快照里，阶段 1 的名单按规划写入，真实对应要在测试网上核对。
- 片段被复制到别处（聊天记录、截图）时，草稿内容会随之泄露；草稿不含秘密，这是接受的代价。

## 证据

- 代码：`packages/hl-core/src/`（`asset-id.ts`、`decimal.ts`、`trading-rules.ts`、`rounding.ts`、`spot-token-display-names.ts`、`market-ids.ts`、`cloid.ts`、`order-link.ts`、`draft-check.ts`）。
- 测试：`packages/hl-core/src/tests/`（已知校验码 `7c836997`、每个错误码与每个缺失参数、检查顺序、归一、超大指数快速失败、按种子生成的任意单字符改动都被发现、能编码的市场名都能原样解码；市场目录、计价代币编号与名单；草稿编号；草稿检查；用 TypeScript 语法树检查各种导入的包边界），`apps/terminal/src/lib/tests/draft-check-tpsl-parity.test.ts`（同一组输入下草稿检查与表单的止盈止损方向结论一致），`apps/terminal/src/lib/tests/spot-token-display-names-contract.test.ts`（名单对照快照），`decimal-display-contract.test.ts` 与 `module-import-cycle-contract.test.ts` 的扫描范围加入 `packages/hl-core/src`。
- CI：`terminal-tests.yml` 在第一分片运行 `pnpm --filter @sairn/hl-core test`；`static-checks.yml` 的路径包含 `packages/hl-core/**/*.ts`，根 `pnpm typecheck` 包含本包；`website-build.yml` 的路径包含官网经终端间接用到的 `packages/hl-core/src/decimal.ts`；`scripts/ci-workflows.test.mjs` 固定以上结构。
- 本次执行结果见任务交付报告；本 ADR 不代表已合入或已发布。
