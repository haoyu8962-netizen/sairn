# Hyperliquid 协议事实（AI 交易用到的）

> 核对于：2026-12-31 · 代码基线：`ff486296c`

只收 AI 交易的设计依赖的规则。每条写明依据：

- **官方**：官方文档原文，后面的日期是最后一次打开原文的日期。
- **测试网**：在测试网真实签名观察到的，后面是日期。主网不一定相同。
- **公开数据**：从公开的查询接口读别人的订单看到的，没有自己签名下单，后面是日期。
- **推断**：从别的事实推出来的，没有直接证据。

一般的接口用法见 [SDK 核对流程](../hyperliquid-sdk-reference.md)，签名机制见[签名文档](../hyperliquid-signing.md)。

## 授权（API wallet）

| 事实 | 依据 |
| --- | --- |
| 主账户批准的 API wallet 可以代表主账户和它的任何子账户签名。没有「只限某个市场、金额或子账户」的权限 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets) 2026-12-31 |
| 一个账户有 1 个未命名、最多 3 个命名授权；每个子账户再加 2 个命名 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#approve-an-api-wallet) 2026-12-31 |
| 零成交的新账户也能批准 3 个命名和 1 个未命名 | 测试网 2026-12-23 |
| 到期时间写在名字后面（`valid_until <毫秒>`），最长 180 天 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#approve-an-api-wallet) 2026-12-31 |
| 不写到期时间时，默认 90 天 | 测试网 2026-12-23；官方没有写 |
| **到期不会马上失效。** 过了 `valid_until` 302 秒，API wallet 仍能签名；约 24 分钟后 `extraAgents` 仍列出它（观察到此为止） | 测试网 2026-12-23 |
| **撤销可靠。** 撤销确认以后没有一次请求被接受，约 6.7 秒后交易所完全不认识它 | 测试网 2026-12-23 |
| 撤销的做法：用零地址加原来的名字再批准一次 | 测试网 2026-12-23；官方没有写 |
| 撤销后 1 秒内再批准会被拒（`User has pending agent removal`），16 秒后可以。换钥匙要重试 | 测试网 2026-12-23 |
| 已经有账户的地址不能被批准成 API wallet | 测试网 2026-12-23 |
| 同名再批准会注销旧的 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets) 2026-12-31；到期后缀不同时算不算同名，没有实测（AT3） |
| **钥匙地址不能复用。** 注销、到期或主账户没钱以后，nonce 记录可能被清掉，旧签名可以重放 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets) 2026-12-31 |

**因此：** 任何地方都不能把「授权会到期」当作交易所强制的边界。执行器到点自己停签，并提醒用户去撤销。

## 钥匙能动什么钱

| 事实 | 依据 |
| --- | --- |
| API wallet 签的 `usdSend`、`spotSend`、`sendAsset`、`withdraw3`、`agentSendAsset`，主账户的钱都没有被转走，请求被拒 | 测试网 2026-12-23；**主网没有测过** |
| API wallet 能把主账户的钱存进金库（`vaultTransfer`），锁定 4 天 | 测试网 2026-12-23 |
| 能不能转进质押 | 官方列有 API wallet 版的质押动作（2026-12-31 看到目录）；没有实测 |
| 批准 builder 费必须由主钱包签名。上限永续 0.1%、现货 1%，现货买入一侧不收，每个用户最多 10 个有效批准 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/builder-codes) 2026-12-31 |

## nonce、过期和重复

| 事实 | 依据 |
| --- | --- |
| nonce 按签名者记录，各留最高的 100 个；新 nonce 要大于其中最小的、没用过，并在前 2 天到后 1 天之间 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets) 2026-12-31 |
| 每个交易进程应当用自己的 API wallet | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets) 2026-12-31 |
| L1 动作可以带 `expiresAfter`，过期会被拒；用户签名动作不支持。因过期被拒，消耗 5 倍的地址额度 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#expires-after) 2026-12-31 |
| 迟到的签名被拒时，回答的原文是什么 | 没有实测（AT20） |
| 重复的 cloid 会怎样 | 没有实测（AT6）。不能假定交易所会拒绝 |
| `orderStatus` 答 `unknownOid` 只说明这次没查到，不证明订单没有送达 | 推断；[ADR 0066](../adr/0066-local-executor-core.md) 按它设计 |

## 限频

| 事实 | 依据 |
| --- | --- |
| 每个 IP 每分钟 1,200 权重。同一网络出口的浏览器和其他程序共用 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits) 2026-12-31 |
| `exchange` 动作 1（每 40 张订单加 1）；`l2Book`、`allMids`、`clearinghouseState`、`spotClearinghouseState`、`orderStatus`、`exchangeStatus` 各 2；`userRole` 60；其他有文档的查询 20 | 同上 |
| 成交、资金费、历史订单等查询，按返回条数每 20 条另外加权重。加多少官方没有写，代码按每 20 条加 1 | 同上；数值是推断 |
| `legalCheck`、`extraAgents` 的权重官方没有写，代码按 20 算 | 推断 |
| 每个地址初始 10,000 次动作，每成交 1 USDC 加 1 次；用完后每 10 秒 1 次。撤单的上限更宽 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits) 2026-12-31 |
| 挂单达到 1,000 张时，新的只减仓单和触发单会被拒 | 同上 |

## 订单、止损和撤单

| 事实 | 依据 |
| --- | --- |
| 单笔最少 10 美元 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#place-an-order)的错误示例 2026-12-31 |
| 止盈止损按标记价触发，市价的滑点容忍 10% | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/take-profit-and-stop-loss-orders-tp-sl) 2026-12-31 |
| **随单止损不一定会挂上。** 只有父单全部成交，或部分成交后因保证金不足被撤，子单才会挂出。用户撤掉部分成交的父单，子单一起撤 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/take-profit-and-stop-loss-orders-tp-sl) 2026-12-31 |
| 立即成交单只成交一部分时，子止损怎样 | 没有实测（AT10）。按「不会挂出」设计，开仓后必须读回 |
| 带 `f: true` 的撤单不能撤触发单；不用时要省略，写 `f: false` 会被拒 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#cancel-order-s) 2026-12-31 |
| 一批 `f: true` 撤单里混有触发单时，逐张处理 | 测试网 2026-12-23 |
| 只有带 `f: true` 的撤单在交易池里优先 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#cancel-order-s) 2026-12-31。旧规划写的「只适用于标准账户」已经不对 |
| 撤销授权以后，它挂的限价单和触发单都还在；新的授权能撤掉它们 | 测试网 2026-12-23 |
| `scheduleCancel` 至少提前 5 秒，每个 UTC 日最多触发 10 次 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#schedule-cancel-dead-mans-switch) 2026-12-31 |

## 账户模式

| 事实 | 依据 |
| --- | --- |
| Standard（手动）模式下，永续和现货余额分开，各 DEX 也分开 | [官方](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/account-abstraction-modes) 2026-12-31 |
| 统一账户和组合保证金每天最多 50,000 次动作，Standard 没有这个限制 | 同上 |
| 统一账户下，余额看现货状态；各永续 DEX 的用户状态「没有意义」 | 同上 |
| 协议里的 `disabled` 就是 Standard | 推断，等 AT25 |

## 成交和现货市场

| 事实 | 依据 |
| --- | --- |
| **IOC 只成交一部分时，订单状态是 `filled`，剩余量 `sz` 大于 0。** 成交量等于 `origSz` 减 `sz`。完全没有成交是 `iocCancelRejected` | 公开数据 2026-12-31，两个网络的现货和主网永续；逐笔对过成交量的只有 8 笔现货 |
| 普通挂单（`Gtc`）也有带剩余量的 `filled`，不能据此认定它已经结束。触发单没有见到样本 | 公开数据 2026-12-31，主网 |
| 现货 IOC 的查单回报带 `tif: "Ioc"`、`orderType: "Limit"`、`triggerCondition: "N/A"`、`triggerPx: "0.0"`、空的 `children` | 公开数据 2026-12-31，约 2,800 条历史订单没有例外 |
| 查无此单时，回答只有 `{"status":"unknownOid"}` 一个字段 | 公开数据 2026-12-31，两个网络各查一次 |
| 主动买入的手续费从买到的币里扣，卖出从 USDC 扣；公开成交带订单编号 | 测试网公开数据 2026-12-24；执行器自己的成交没有验证 |
| 现货白名单按网络写死交易对编号，不按名字判断。主网：BTC 142、ETH 151、SOL 156、HYPE 107；测试网：1054、1137、1165、1035 | `packages/hl-core/src/order-link.ts` |
| 测试网现货的买卖价差很大，买入保护价经常挡住成交 | 测试网 2026-12-24 和 2026-12-26 读数 |

## 还没有实测的

编号沿用原规划。执行器按最坏情况写，结果出来后再放宽。

| 批次 | 编号和内容 |
| --- | --- |
| 第二批，永续之前 | AT2 名字的字符和长度；AT5 仓位级止损的行为；**AT6 重复 cloid**；AT10 子止损在四种成交情况下的状态；AT16 查询比成交晚多久；**AT20 迟到签名**；AT23 能不能同时挂两张止损；AT24 平仓后剩下的止损多久被撤 |
| 第三批 | AT8 低于 10 美元的仓位；AT15 统一账户下哪些字段可用；AT19 现货的价格保护；AT25 `disabled` 是不是 Standard |
| 附加项 | 用真实的 B 重复「钥匙能不能转走钱」的检查。第二次运行中断，没有做成 |
| 其余 | AT3 同名替换；AT7 `legalCheck` 和 IP；AT9 过期授权占不占名额；AT11 盈亏和手续费的口径；AT13 改触发单；AT14 现货触发单；AT17 各钱包怎样显示授权；AT18 地址被别人抢先批准；AT21 `extraAgents` 的名字格式 |

AT1、AT4 的转出部分、AT12、AT22 的逐张处理已在 2026-12-23 观察到。实测工具只在本地分支 `feat/agents-testnet-probe`，没有合入。真实签名的实测每次都要运营方许可，不进 CI（[ADR 0056](../adr/0056-no-external-requests-from-automation.md)）。
