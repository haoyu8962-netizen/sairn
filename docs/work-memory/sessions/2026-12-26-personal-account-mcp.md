<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-personal-account-mcp",
  "date": "2026-12-26",
  "title": "本人账户绑定、多客户端起草与逐笔交易",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "hyperliquid-api"],
  "summary": "Sairn API 钱包页提供短时账户码，个人执行器支持本人现有账户、现货和永续，通用 MCP 区分本机逐笔操作和私有起草。",
  "thread": null,
  "baseCommit": "c4e5e9c710945474201b285b050331b3d8b675e1",
  "commits": ["68200d6eaafa5d60febee932ac1d3f977991c122"],
  "sources": [
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/src/personal/service.ts"},
    {"path":"packages/sairn-auto/src/hyperliquid/personal-venue.ts"},
    {"path":"packages/sairn-auto/src/mcp/personal-server.ts"},
    {"path":"packages/hl-core/src/executor-pairing.ts"}
  ],
  "supersedes": []
}
-->
# 本人账户绑定、多客户端起草与逐笔交易

## 背景与范围

运营方要求通过 Sairn 的 API 钱包连接自己已经使用的主网账户，支持 Claude、ChatGPT 等多种客户端。未归档包含账户信息的原始对话。依据仓库外 Sairn for Agents 第 32 节与本次本人账户、逐笔授权的要求，新增显式个人入口，保留旧测试网执行器和公网只读与起草地址。未改动一次性试用版。

## 结论与依据

[ADR 0075](../../adr/0075-personal-account-mcp.md) 区分本机请求提交、本人确认和私有草稿。站内手动复制短时账户码，回到同一网络的 Sairn 审核原有连接请求。现货资金与永续方向容量分开核对。普通现有账户的实际风险包含其他资产，本机限额无法限制持钥者。

## 验证与限制

开发记录。首轮执行器类型检查发现 Node fetch 类型不接收 cache，已改为请求头。边界检查发现一处签名 SDK 类型越过适配层，已改由适配层推导类型。使用临时目录与合成数据，不读取运营方密钥。客户端登录、真实签名、成交、止损触发、撤权和发布未验收。

首个本地提交 `68200d6ea` 的 Opus 5.6 只读复核为 8.0/10，未通过。复现整仓止损识别、仓位已平后误报、按金额开空误拒、其他具名授权阻断退出、明确拒绝误记未明、回读均价丢失以及文档未说明现货卖出单笔限额。运营方选择保留首次绑定限制，绑定后可查单、减仓和撤单。修复中新增前台 socket 测试还复现首次交易后第二个预览被限流。调整首笔权重余量并验证仍能平仓。首轮全库脚本报告译文位置变化，按提取工具产物修正。开空重验用例初次先被价格带拦截，给定独立限价后验证了金额检查。修订中 4 个个人交易测试文件共 73 项通过，待绑定最终提交及复核结果。

## 后续与替代关系

不取代旧测试网执行器或 [站内授权](../../adr/0074-sairn-executor-approval.md)。客户端能否公开列名按实机验收记录判定。
