<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-31-remaining-company-icons",
  "date": "2026-12-31",
  "title": "剩余 11 家公司的标识规则与图标",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "hyperliquid-api"],
  "summary": "逐家读了剩下 11 家公司公开的标识规则：10 家要求事先书面许可，继续显示代码圆标；Smartbird 没有找到规则，加了官网图标。基金 io:UVXY 补了基金样式的圆标。没有图标文件的市场从 136 个降到 134 个。",
  "thread": null,
  "baseCommit": "1f6b2b679",
  "commits": [],
  "sources": [
    { "path": "docs/market-icons.md" },
    { "path": "apps/terminal/src/config/market-icons.ts" },
    { "path": "apps/terminal/src/lib/tests/market-icons.test.tsx" }
  ],
  "supersedes": []
}
-->
# 剩余 11 家公司的标识规则与图标

## 背景与范围

承接 [补真实图标与代码圆标](2026-12-30-market-ticker-disc.md)。那次留下 13 个 HIP-3 市场没有图标，其中 11 个对应公司的标识规则没有读过。运营方 2026-12-31 决定：「剩下的公司图标要继续补。」做法是先逐家读规则，允许的才加。

## 结论与依据

- **只加了 Smartbird（`xyz:BIRD`）。** 官网 smartbird.ai 没有条款、品牌或媒体页，只有「All Rights Reserved」。它是原 Allbirds 改名后的公司：官网页脚写 Smartbird, Inc.，投资者菜单指向 ir.smartbird.ai。图标取自官网，白色飞鸟，形状和颜色不变，放在官网自己的底色 `#121212` 上，1.1 KB。
- **10 家不加**：IonQ、Cipher Digital、eBay、小米、SHEIN、SoFi、洛克希德·马丁、AppLovin、埃森哲、波音。公开规则都要求事先书面许可，原文和链接在 [market-icons.md](../../market-icons.md) 的表里。它们继续显示代码圆标。
- **AppLovin 是最接近可以加的一家**：品牌页公开提供标识下载和用法，但没有说谁可以用，页脚指向的条款第 7 节要求事先书面同意，所以按规则不加。
- **埃森哲、SoFi 的规则是网站内容的通用条款**，不是专门的标识规则，但都涵盖图片；SoFi 还点名标识。
- **基金 `io:UVXY`** 画成和其他基金一样的深蓝底琥珀字圆标。生成脚本画出的 NVDL 与仓库文件坐标一致。
- 图源没有新增这些公司的文件，官方测试网的图标主机也没有。

## 验证与限制

- 规则由四个代理分头读，再由另外四个代理独立重读并尝试推翻，11 个结论都没有改变。
- eBay 用户协议、SoFi 和 AppLovin 的条款只读到存档副本（2026-12-04 至 2026-12-29），因为实时页面拒绝访问或要求验证码，没有绕过。
- Smartbird 的投资者网站拒绝访问，不能排除那里有规则。
- 2026-12-31 重新请求了 220 个在售 HIP-3 市场的图源文件，没有任何图标文件的剩 11 个：上面 10 家和 Variational。现货部分沿用当天凌晨的 123 个，没有重查。
- 没有看过线上页面，没有真机验收。

## 后续与替代关系

- 补齐剩下 10 家只有三条路：图源自己加上文件（会自动显示）、公司书面许可、运营方放宽规则。
- 取代 2026-12-30 记录里「剩下 11 个公司类市场等运营方决定」一条；其余结论不变。
