<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-20-cloudfront-release-p48",
  "date": "2026-12-20",
  "title": "CloudFront 生产发布 p48（订单簿数字缩放）",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting", "orderbook"],
  "summary": "主线 a728a177e 的订单簿 WebKit 缩放修复发布为 p48。保持 AI 交易确认链接开启、自动交易关闭。按运营方要求不推送发布标签。",
  "thread": null,
  "baseCommit": "a728a177e7ea8d1e175711770968eb3813fef4d3",
  "commits": ["733b63ae4", "b9894514f"],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-20-p47-orderbook-webkit.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/121" }
  ],
  "supersedes": []
}
-->
# CloudFront 生产发布 p48

## 背景与范围

运营方授权修复、Gemini 达成共识后推送开 PR、通过 CI 且无待处理评审后手动合并并部署。PR #121 的 b9894514f 共 15 项通过，未解决讨论 0。手动合并后主线提交 a728a177e 与该头文件树相同。仅发布交易终端。未推送标签。

## 结论与依据

主网与测试网初始元数据均匹配 p47。Node 22.15.0、pnpm 10.21.0，图表库 1163 个文件验证通过。沿用 p47 全部开关，显式授权 AI 交易确认链接开启，自动交易关闭。正式构建 gzip 总量 3,839,157 字节，余 1,719，最小分项余 253。新旧 Lambda 自包含检查通过。正式 CSS 在 WebKit 和 Chromium 下以 6.18em 复测，139、138、48、0、139px 对应 1、1、0.791082、0、1。

按手册更新函数及 Lambda（版本 6，health 204 和 geo 通过），同步 1687 次上传，壳和元数据逐字节一致，两网缓存失效请求通过。两网 styles-BhpWMVYd.css 字节均与验过的正式产物一致。

## 验证与限制

发布脚本 verify 主网 17/17、测试网 18/18。首轮生产 CSP 检查无违规和控制台错误，但桌面面板数 0，33 步中 8 步跳过。独立复核生产 BTC 桌面挂载 7 个面板。中文 /trade/xyz:ANT 在 393×852 的 Chromium 和 WebKit 都命中 p48 CSS，25 个盘口数值元素的缩放均为 1。WebKit 另等到卖盘有数字后每隔 2 秒采样，共 3 次，均有 12 个非零宽卖盘数字元素，中间价与各档缩放均为 1。未做 iPhone 真机、钱包登录、下单或资金操作。

第二轮 CSP 33 步，桌面面板 7、手机导航 3，无策略违规或控制台错误。未找到桌面 WalletConnect 和手机 Chart 控件，跳过这两步。原样 memory:check 仍受历史官网记录引用已删除的 protocol-use.mjs 阻断。

## 后续与替代关系

本地附注标签 cloudfront-2026-12-20-p48 指向 a728a177e。保留 p47 回滚产物与 p48 正式产物，发布日志留在发布工作树 .worklog/p48。
