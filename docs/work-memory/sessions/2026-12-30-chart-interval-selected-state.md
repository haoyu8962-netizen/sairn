<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-30-chart-interval-selected-state",
  "date": "2026-12-30",
  "title": "TradingView 图表的周期按钮看不出选中项",
  "kind": "task",
  "status": "verified",
  "topics": [
    "brand-identity"
  ],
  "summary": "ADR 0060 把图表强调色改成中性后，图表库只用文字颜色表示的选中态（周期、收藏的图表类型、当前画线工具、收藏画线条）几乎看不出来，文档里说的加粗规则从未命中元素。两份样式表改为给选中项画现有的 15% 选中底色，附契约测试与真实图表探针。只在 Chromium 上核对，未在 Safari、Firefox 与真机上看过，未发布。",
  "thread": null,
  "baseCommit": "9fa3f5d338c7cfc1cc3dfb2ebc28e2ce5a93e1a1",
  "commits": ["1ade6265266bdf5abb83275ca2ad5afcb605b2a4", "7bb0ca055dfe628aee49c557e4a69c46b29b8e09"],
  "sources": [
    {
      "path": "apps/terminal/public/tradingview-theme-light.css"
    },
    {
      "path": "apps/terminal/public/tradingview-theme-dark.css"
    },
    {
      "path": "apps/terminal/src/lib/tests/chart-theme-colors.test.ts"
    },
    {
      "path": "apps/terminal/src/lib/tests/tradingview-theme-accent-contract.test.ts"
    },
    {
      "path": "apps/terminal/tests/browser/chart-selected-state-probe.mjs"
    },
    {
      "path": "docs/adr/0060-terminal-visual-batch-2.md"
    },
    {
      "path": "docs/runtime-guardrails.md"
    }
  ],
  "supersedes": []
}
-->
# TradingView 图表的周期按钮看不出选中项

## 背景与范围

运营方截图反馈：图表顶部选中 4 小时或天之后，看不出选中的是哪一个。要求先核实是不是真问题，是的话建 GitHub Issue、修复，并用 gpt-6.3（轻度）做对抗审查和验收。Issue 是 [#145](https://github.com/haoyu8962-netizen/sairn/issues/145)。本记录与任务同步写成。

影响面只有两份 TradingView 样式表。没有改动图表创建、数据、交易或签名代码。

## 结论与依据

**是真问题，线上也有。** 在基线上用无头 Chromium 打开真实图表读取计算样式：选中的周期没有底色，字重与其他按钮同为 400，只有文字颜色不同；浅色是 `rgb(21, 23, 30)` 对 `rgb(0, 9, 51)`，肉眼分不出。悬停的按钮有 6% 底色，反而更像选中。p51 线上的两份样式表与 `main` 哈希一致。

**原因。** 图表库对这类按钮只用 `--tv-color-toolbar-button-text-active` 这个文字颜色表示选中。ADR 0060（2026-11-29，p43 发布）把它从蓝紫改成中性色，并写明靠 `[data-ht-active="true"]` 加粗和半透明底来区分。库从不输出 `data-ht-active`，也不读取 `--tv-color-toolbar-button-background-active`，所以两样都没有出现过。ADR 已加更正。

**同一原因的其他位置。** 按这个颜色变量枚举库的全部样式，正在使用的还有收藏的图表类型图标、左侧当前画线工具、收藏画线条，一并修复。下拉菜单选中项和磁铁、锁定等开关本来就有底色，没有改。底部日期范围栏和保存布局按钮在本终端已关闭。

**方案。** 在库自己的悬停底板上画 `--tv-color-toolbar-toggle-button-background-active`（`--action` 的 15%，与磁铁、锁定开关相同），悬停时用它的 `-hover` 值（20%）。没有新的颜色、脚本、监听器或依赖。死规则 `[data-ht-active="true"]` 删除。

**没有采用的做法**：
- 恢复蓝紫强调色：推翻运营方在 ADR 0060 里的决定。
- 选中项加粗：要用 `!important` 压过样式表已有的 400 字重规则，还会改变按钮宽度，切换周期时旁边的按钮会移动。
- 实心反色块：对比最强，但与图表里其他选中态不一致。
- 用脚本给按钮打标记：样式表已经够用，没有必要。

## 验证与限制

基线见元数据，结果来自本分支工作树，2026-12-30，macOS，Playwright 自带 Chromium。

- 真实图表探针 `chart-selected-state-probe.mjs`：修复后的开发服务器 29/29 通过；修复前的服务器只有 6/29 通过，通过的 6 项是「切换周期不移动按钮」。覆盖桌面深色、浅色与手机浅色（390px）。输入由 Playwright 协议注入；每个控件只读截图里底板上的一个像素，与预期合成色比较，不检查整块底板的形状。把底板改成 `opacity: 0` 或 `transform: scale(0)` 时，各有 10 项失败。
- 临时脚本另看过：菜单里选的 `1W`、阿拉伯语、键盘焦点环，以及 1100px 深色、390px 深色、320px 阿拉伯语的截图；用页头按钮在运行中切换浅色、深色再切回，以及图表全屏，读的是计算样式，选中底色都正确。
- 契约测试两个文件 38 项通过。四项变异（恢复旧样式表、选中底色降到与悬停相同、选择器写错属性、图表库新增同类控件）都会失败。库覆盖用例只在「使用该文字颜色的选择器集合」变化时失败，新控件若复用已有选择器就不会被发现。
- 终端类型检查通过；完整终端测试 901 个文件、15118 项通过（另有 1 个文件跳过）；生产构建通过，构建产物里的两份样式表与源文件一致。
- 选中底色与画布的对比在浅色约 1.37:1，低于 3:1；它与图表其他选中态一致。顶部按钮另有 `aria-checked`，左侧工具另有 `aria-pressed`；收藏画线条由库输出，没有任何 ARIA 选中状态，本次没有改。
- 没有在 Safari、Firefox 和真机上看过。
- 合入 `main` 前的重跑（`797352b24`，已含 `main` 的 `5107a6252`）：终端全量 Vitest 15141 通过、1 跳过。`scripts/check.sh` 只有一步失败：`packages/sairn-auto` 的 `processes.test.ts` 在固定的 60–213 毫秒后强杀进程，两个工作树同时跑检查时来不及下满 10 单。本分支没有改那个包；空闲时这个文件连跑三遍、四个包的测试再完整跑一遍都通过。随后 `main` 又合入市场图标（`39a22d1c7`），没有冲突；更新后的结果以 PR 上的 CI 为准。真实图表探针没有在合并后重跑，两份样式表没有变化。

## 对抗审查

由 gpt-6.3-astra（low）只读审查，第一轮针对提交 `1ade62652`，第二轮针对 `7bb0ca055`。

- 第一轮：8/10，「修改后接收」，样式修复本身没有发现问题。三条意见核实后都成立，已处理：探针原来只读计算样式，底板透明时会误报通过，改为读截图像素；收藏画线条没有核对选中的是哪个工具，已补名称；文档对契约测试的检测能力和 ARIA 状态写得过头，已收窄。
- 第二轮：9/10，「接收」，三条旧意见确认解决。审查者自己运行了契约测试（38/38）、修复后的探针（29/29）与修复前的探针（6/29）。新提一条不阻塞的 P3：悬停在选中周期上时，探针只核对选中项，不核对其他周期。已改为同时核对全部周期；让其他周期只在这时错误上色的变异会使桌面的悬停检查失败。这处改动在第二轮之后，没有再送审。

## 后续与替代关系

- 图表库升级后重跑探针，见 `docs/runtime-guardrails.md` §4。探针需要运行中的服务器和行情网络，不在 CI 里。
- 本记录不替代整份旧记录；它更正了 ADR 0060「后果与边界」里关于选中周期的一句。
