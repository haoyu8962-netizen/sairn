<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-12-trade-safety-review",
  "date": "2026-12-12",
  "title": "交易界面复审与交互修复",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "pr-review",
    "order-entry"
  ],
  "summary": "按优先级修复误撤单风险、止盈止损重挂载和同向校验，并消除弹窗热区替换、窄屏数值重叠与费用单位问题。",
  "thread": null,
  "baseCommit": "3cea8aa2f0a0a3f55a5c43027728785cb80ec58f",
  "commits": [],
  "sources": [
    {
      "path": "docs/layout-integrity.md"
    },
    {
      "path": "docs/order-entry-surface-parity.md"
    },
    {
      "path": "docs/orderbook-layout.md"
    },
    {
      "path": "apps/terminal/tests/browser/account-control-stability.e2e.ts"
    },
    {
      "path": "apps/terminal/tests/browser/order-entry-stability.pw.ts"
    }
  ],
  "supersedes": []
}
-->
# 交易界面复审与交互修复

## 背景与范围

基于 `3cea8aa2f` 的独立工作树。优先检查撤单、触发价和校验，再检查钱包与条款、盘口、选币和汇总。所有交易动作都使用夹具。未改签名、协议或交易计算。

## 结论与依据

当前委托与页签分行，并在选中前为批量操作预留空间。对原 TWAP 与类型控件位置的模拟点击不再触发撤单。窄桌面上，表格首屏能看到的委托会减少。

只有正在编辑的收益输入框能联动更新触发价。切换布局时保留与价格一致的收益原文，数量、标记价或杠杆变化后以已有触发价为准。重选同方向不清错误，未完成或无效的草稿在失焦后仍阻止提交。双向切换后同时核对 TP、SL 的确认单与模拟提交内容。

连接和条款错误在可见区域显示，操作区保持稳定。调整盘口数字、选币列宽、窄屏摘要和账户表格，去除对已知重叠与热区替换的容忍。非 USDC 的微小估值使用本地化界限，Scale 与 TWAP 的预估费用沿用订单计价币。未核实实际收费币种。

Claude Opus 5.5 对差异与相关上下文做了两轮只读复审与一次增量核对。按首轮意见补充短视口错误可见性、订单数跨位与断连、价格不可拆分、无效收益失焦等检查。第二轮未确认会误撤单或改变交易价格的阻断问题。随后补测盘口横向缩放与中间价边界、稳定布局只挂载一套收益输入框和报价变动时下单按钮位置，条款错误改为单独挂载提醒节点。增量核对后删除重复的透明度诊断，分别检查中间价左右内边距。

## 验证与限制

终端全量 `pnpm exec vitest run --maxWorkers=8 --testTimeout=15000 --reporter=dot` 通过 14,270 项，0 失败，1 项按默认设置跳过。跳过的 WebSocket 长测用 90 秒短跑单独通过，未执行默认 30 分钟版。前一批曾出现图表资源验证超时与条款节点断言失败，单独复测两个文件 30 项通过。macOS Chromium 分批通过 229 项定向浏览器测试，按标题去重。包括选币 6、账户控件 41、账户表格 6、连接与条款等 145、盘口 8、下单与摘要 23 项。终端类型检查、Biome、翻译提取、工作记忆与 CI 工作流契约检查通过。

只在 macOS Chromium 使用本地交易替身，未操作真实钱包或提交实盘订单。未验证 Linux 字体、真机和辅助技术播报。盘口最低 9px 的字高和样本内至少 0.74 的横向缩放不能保证任意长值可读。

## PR #90 的 CI 复查

[PR #90](https://github.com/haoyu8962-netizen/sairn/pull/90) 以 #88 的 `0a49e1d29` 为基线。合入上游两个提交后保留 Linux 读数的历史记录，修复涉及的三份规格不再允许数字重叠或错误状态替换操作热区。

- `660a85349` 的 [Linux 浏览器测试](https://github.com/haoyu8962-netizen/sairn/actions/runs/48966259505/job/150606609531) 在 282px 下测到价格和数量重叠 0.2px。在 Linux Chromium 容器复现，继续检查到 268px 的数量和累计值重叠 0.66px。对桌面各列的适配字号留出半像素，保留 9px 下限。测试运行器和 Vite 在 macOS，Chromium 在 Linux 容器，三组长数字用例全部通过。
- [开启手机配对的生产构建](https://github.com/haoyu8962-netizen/sairn/actions/runs/48966259415/job/150606609484) 的交易启动资源为 1,700,140 gzip 字节，超限 336。合并 Scale 和 TWAP 摘要行的重复展示逻辑，在已有的数字格式化上下文计算费用，未更改预算。开发机上开启配对的中间构建已通过，最终以新提交的 CI 为准。
- 定向复测了 332 项单测、20 项下单摘要浏览器测试、5 项 macOS 盘口测试和类型检查。推送前只读复核了展示逻辑和字号取整处理。

[网站作业](https://github.com/haoyu8962-netizen/sairn/actions/runs/48966259503/job/150606609803) 的品牌与源码测试通过，用时 13 分 50 秒。网站构建完成后，产物测试触及 15 分钟的作业上限，运行被取消。单独把该作业时限调整为 25 分钟，保持触发条件、权限、测试命令及断言不变。`node --test scripts/*.test.mjs` 通过 104 项。

## 后续与替代关系

补充 2026-12-08 的 UI 集成记录，不改动既往读数。Linux CI 和真机字体需另行核对。
