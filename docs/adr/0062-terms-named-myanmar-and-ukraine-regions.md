# ADR 0062：按条款 §2.2 拦截缅甸与乌克兰四个地区

- 状态：已在工作树实施（2026-12-03，分支 `fix/geo-restricted-jurisdictions`，基于 `main` `a063a5cd`），未合入、未发布。
- 关联：`apps/terminal/src/config/geo.ts`、`apps/terminal/src/lib/geo/ipdata-geo.ts`、`apps/website/scripts/check-terminal-release.mjs`；[条款](../../legal/terms.md) §2.2(b)；[官网规划](../website-plan.md)第 10 节 T4；[ADR 0042](0042-japan-allowed-trading-region.md)（同一份清单的上一次改动）；[任务记录](../work-memory/sessions/2026-12-03-geo-terms-named-jurisdictions.md)。

## 背景与约束

- 条款 §2.2(b) 点名克里米亚、古巴、伊朗、朝鲜、叙利亚、缅甸、顿涅茨克与卢甘斯克。`geo.ts` 的注释要求与条款同步，但 `TRADE_RESTRICTED_COUNTRIES` 没有 `MM`，`TRADE_RESTRICTED_REGIONS` 只有 `CA: ["ON"]`。2026-07-21 与 2026-07-30 的上线审查（仓库根目录 `launch-review-*.md`）和 2026-12-03 深度体检的 H-01 都指出了这一点：条款声称拦截，实现没有拦截。
- 官网的 `terminal:check` 对 `MM` 只打印警告，不检查乌克兰地区，所以官网可以在终端与条款不一致时发布。
- 约束：不改法律文本；沿用现有机制，即 IPdata 按客户端 IP 给出国家与 ISO 3166-2 地区，命中清单就只能浏览；不新增地区数据来源（[ADR 0006](0006-startup-preloads-and-edge-caching.md) 第 9 条不做边缘初判）。

## 决策

1. `MM` 加进 `TRADE_RESTRICTED_COUNTRIES`。
2. 乌克兰按 ISO 3166-2:UA 加进 `TRADE_RESTRICTED_REGIONS`：`UA: ["43", "40", "14", "09"]`，依次是克里米亚自治共和国、塞瓦斯托波尔、顿涅茨克州、卢甘斯克州。写法与 `CA: ["ON"]` 一样，只写连字符后面的部分。代码保持字符串，`"09"` 的前导零不能丢。塞瓦斯托波尔有自己的 ISO 代码，但位于条款所说的克里米亚半岛，所以一起拦截。
3. 顿涅茨克州与卢甘斯克州整州拦截。条款写的是地名，IP 定位分不出占领区与政府控制区的界线，整州拦截偏严。
4. 乌克兰响应缺 `region_code` 时失败关闭。`ipdata-geo.ts` 原有的规则（国家在地区清单里而响应没有地区时返回 `null`）随之覆盖乌克兰，代码不用改：`/api/geo` 回 503 `invalid_response`，界面显示「Unable to verify regional availability」，下单、建立交易连接与资金操作都被拦截，浏览不受影响。推荐与质押的地区判定同样返回 `unavailable`。
5. `terminal:check` 原来对缺 `MM` 只打印警告、不检查乌克兰地区，现在两项都是硬失败（退出码 1，不发布官网）。它对两份清单只接受一种写法：文件里只有一处 `export const 名称`，位于行首，前面没有块注释或模板字符串；类型注解与现行写法逐字相同（`readonly string[]`、`Readonly<Record<string, readonly string[]>>`）；`[...]` 或 `{...}` 里的元素是带引号的大写代码，键不带引号且不重复，没有注释、展开或其他内容；`];` 或 `};` 之后直接换行。读不懂就报「could not read」，不做猜测。CLI 入口 `checkTerminalRelease` 接受注入的 `build-meta.json` 读取与 Git 读取，测试据此断言退出码。

## IPdata 编码的核验边界

2026-12-03 用三路网页调研加一路对抗复核核对（没有调用 IPdata 接口，也没有使用密钥）：

- IPdata 官方字段说明：`region_code` 是「The ISO 3166-2 code for the region.」，`country_code` 是 ISO 3166-1 alpha-2（<https://docs.ipdata.co/docs/all-response-fields>）。文档里的响应样例一律只写后缀：`NY`（<https://docs.ipdata.co/docs/geolocation>）、`WA`（<https://docs.ipdata.co/docs/bulk-lookup>）、`ENG`（<https://ipdata.co/geolocation>）。带前缀的 `US-CA` 只出现在 geofeed 的输入格式里，不是接口响应。
- 唯一一份乌克兰样例在 IPdata 官方 .NET 客户端的测试数据里：利沃夫的 IP，`"region_code": "46"`，`"country_code": "UA"`（<https://github.com/ipdata/dotnet/blob/master/test/Unit/IPData.Tests/DataSources/TestData/IPLookupResult.json>）。`46` 是 ISO 编号（UA-46）。旧 FIPS/GeoNames 编号里利沃夫是 `15`，所以这份样例说明 IPdata 用的是 ISO 编号，不是 FIPS。这是 2020 年的测试数据，不是文档。
- ISO 3166-2:UA 的四个代码 UA-43、UA-40、UA-14、UA-09，由 Wikipedia「ISO 3166-2:UA」、Debian iso-codes 与 Unicode CLDR 交叉确认。ISO 在线浏览平台返回 403，没有读到原文。
- 旧 FIPS 编号与 ISO 编号冲突：FIPS 的 `09` 是赫梅利尼茨基州，`14` 是卢甘斯克州，`11` 是克里米亚，`20` 是塞瓦斯托波尔，`05` 是顿涅茨克州。如果某天返回的是 FIPS 编号，这份清单会误拦赫梅利尼茨基州并漏掉其余地区。没有证据表明 IPdata 用 FIPS。

同日另一个会话（同一 H-01 指令的并行会话，停手后把材料交给本会话）独立调研，补充了下列证据。本会话只核对了它记录的 URL 与原文引用，没有重新抓取：

- 第二份 ISO 编号旁证：一条 2022-07-22 的 GitHub 评论贴出的 IPdata 应答里，华沙是 `"region": "Mazowieckie"`、`"region_code": "14"`（<https://github.com/mishakorzik/IpHack/issues/9#issuecomment-1192945255>）。ISO 是 PL-14，GeoNames 是 PL.78。
- IPdata 的免费记录（ipdata.co/free 说它与付费接口是「the same data behind the same fields」，但不给 `region_code`）里，顿涅茨克占领当局的运营商 `185.114.136.60` 只有国家 `UA`，坐标落在国家中心点（<https://ipdata.free/185.114.136.60>）。如果付费接口对它也没有地区，按本决策它得到 503「无法核实」，不是「受限」。卢甘斯克的运营商 `193.228.162.3`（<https://ipdata.free/193.228.162.3>）与顿涅茨克网段 `178.158.189.86`（<https://ipdata.free/178.158.189.86>）都被标成 `RU`，不受这条规则约束。这些都是机房与基础设施地址，代表不了家庭宽带与手机网络。
- `api.ipdata.co` 的 `api-key=test` 返回 HTTP 401，公开渠道拿不到当前付费接口对乌克兰地址的完整应答。

没有核实的事项：

- IPdata 对这四个地区实际返回什么，没有 IPdata 页面或样例写明；`"09"` 还是 `"9"` 也没有任何带前导零的样例可以对照。各官方客户端都把 `region_code` 定为字符串类型，JSON 解析不会丢掉前导零。
- IPdata 把克里米亚、塞瓦斯托波尔和顿涅茨克、卢甘斯克被占领区的网络标成 `UA` 还是 `RU`，没有公开说明。IPdata 的制裁地区目录要求人工验证，没有读到。
- 乌克兰 IP 缺 `region_code` 的比例不知道。IPdata 的文档与样例表明，任播地址、只定位到国家的地址和部分移动网络会返回 `null`。

## IP 区域定位的误差

- 这些地区的 IP 定位只是尽力而为的信号，不能证明位置。2014 年后不少克里米亚网段、2022 年后部分顿涅茨克与卢甘斯克网段在 RIPE 改登记为 RU，并经俄罗斯运营商转接（<https://www.kentik.com/blog/the-russification-of-ukrainian-ip-registration/>）。同一个地址，不同服务商给出的国家并不一致（<https://www.threatstop.com/blog/block-crimea-and-russian-ips>）。
- 地区规则按 IPdata 报告的国家匹配（`TRADE_RESTRICTED_REGIONS[国家]`）：被标成 `RU` 的地址不会去查乌克兰的清单，无论它带什么地区代码，所以这样的访客不会被这条规则拦住。ISO 3166-2:RU 也没有这些地区的代码。条款没有点名俄罗斯，本决策不拦截 `RU`。
- 地区精度低于国家精度：IPdata 公布的国家准确率是 99.8%，地区准确率是 80.4–99.36%，因国家而异，没有乌克兰的单独数字（<https://ipdata.co/geolocation>）。
- 整州拦截超出制裁范围。OFAC 的 E.O. 14065 只覆盖所谓的 DNR/LNR 地区，不是整个顿涅茨克州与卢甘斯克州（<https://ofac.treasury.gov/faqs/1009>）。
- VPN、代理与 Tor 本来就按受限处理（`ipdata-geo.ts` 的 `proxy`），但没被识别出来的代理可以绕过任何 IP 定位。条款 §2.3 禁止规避，这份清单不替代条款。

## 备选方案

| 方案 | 结论 |
| --- | --- |
| 拦截整个乌克兰 | 不采用：条款只点名四个地区，整国拦截会挡住大量不受限的用户 |
| 只拦截占领区 | 做不到：ISO 3166-2 没有占领区的代码，IP 定位也分不出这条界线 |
| 同时拦截 `RU`，堵住被标成俄罗斯的网段 | 不采用：条款没有点名俄罗斯，这是另一项法律决定，不在 H-01 范围内 |
| 把 `"9"` 也当作卢甘斯克 | 不采用：没有证据表明 IPdata 会去掉前导零。按 T4 写 ISO 原样代码，未核实的事项写进本节，并列为发布后的核对项 |
| 乌克兰缺地区时放行 | 不采用：这与「数据缺失或无效一律失败关闭」的现行契约相矛盾（`docs/trading-onboarding.md`、`docs/cctp-deposits.md`） |
| `terminal:check` 继续只警告 | 不采用：官网说受限地区以条款为准，线上终端没有拦截条款点名的地区时，官网不应该发布 |

## 后果与风险

- 位于缅甸，或被 IPdata 定位到这四个乌克兰地区的访客，只能浏览，不能交易。
- 乌克兰其他地区的访客，只要 IPdata 没有返回地区，就看到「无法核实」并被拦截。文案里的「temporarily」对这类访客并不准确，因为下次查询多半还是没有地区。这与加拿大缺地区时的现行行为相同，本决策不改文案。无效的响应不写入服务端缓存，之后的查询会再请求 IPdata；按网络与全局的上游预算可能在请求之前就拒绝它（`budget_exhausted`），结果同样是失败关闭。
- 在带有本改动的终端发布之前，`terminal:check` 对线上终端失败（2026-12-03 对 p43 `13ec6b9d` 实测报 5 项），官网发布被阻断。先发布终端，再发布官网。
- 回滚：从两份清单删去这几项，同步 `geo-restriction-list.test.ts` 与 `terminal:check` 的要求后发布。

## 验证

- 单元测试：`geo-restriction-list.test.ts` 钉住两份完整清单，并逐项断言 `MM`、四个乌克兰地区受限、其他乌克兰地区不受限。`geo-api.test.ts` 用 IPdata 响应覆盖生产路径：缅甸受限，四个地区受限且推荐判定为 `blocked`，`UA-30` 放行，乌克兰缺地区或 `region_code` 为 `null` 时回 503 `invalid_response`，推荐判定为 `unavailable`。它还覆盖开发覆盖值 `MM` 与 `UA-43` 等。官网 `markets-structure.test.mjs` 断言当前 `geo.ts` 满足条款，旧写法报出 5 项，任缺一个地区或代码写成 `"9"` 都会失败，不规范的清单写法、块注释或模板字符串里的诱饵声明读成「不可读」，并通过注入的读取函数从 CLI 入口断言退出码 0 与 1。
- 变异与实际执行结果见[任务记录](../work-memory/sessions/2026-12-03-geo-terms-named-jurisdictions.md)。
- 未做：用克里米亚、塞瓦斯托波尔、顿涅茨克或卢甘斯克的真实 IP 查询 IPdata，核对它返回的 `country_code` 与 `region_code`；发布后的真实访问验收。前者需要运营方在 IPdata 的网页查询工具里完成，因为 agent 不读取、不使用 IPdata 密钥。
