<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-mobile-order-header-spacing",
  "date": "2026-12-16",
  "title": "移动下单首行的保证金与杠杆箭头间距（#97）",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "390px 起保证金箭头与杠杆文字框相接，长订单名也可能紧贴保证金。重分配按钮内边距，保留订单名可用宽度，并防止相邻按钮盖住键盘焦点框。",
  "thread": { "id": "0ae611ea-f999-4813-8e19-3b442efedbd9", "title": "品牌动效分支搁置原因与缺陷" },
  "baseCommit": "c80de31453744b6fbaa67364af9261bfa8ca1bff",
  "commits": [],
  "sources": [
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/97" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-trade-header-view.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/trade-header.tsx" },
    { "path": "apps/terminal/src/lib/tests/trade-header-mobile-actions.test.tsx" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.pw.ts" },
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "CHANGELOG.md" },
    { "path": "docs/work-memory/sessions/2026-12-01-locale-truncation-followups.md" }
  ],
  "supersedes": []
}
-->
# 移动下单首行的保证金与杠杆箭头间距（#97）

## 背景与范围

运营方标注 BTC 交易页的 Cross 与 20x。基线 `c80de3145` 上实测 320、360、375、389、390、393、430、647px，前四个宽度的保证金箭头到杠杆文字框为 4px，后四个为 0px。箭头中心命中正确，未观察到按钮重叠。复查逐仓的长订单名时，390px 下西班牙语、俄语和阿拉伯语也有订单类型箭头紧贴保证金的情况。新建 #97，在独立工作树修改。

## 结论与依据

原样式在 390px 把列间距从 4px 降到 0，同时把各标签内部间距从 4px 增到 12px。直接增加两道列间距会挤占订单类型，尤其影响 320px 下的长译文。改用可点击的按钮内边距。两个设置按钮除文字外合计仍占 42px / 58px，订单类型在较宽视口把原有 12px 拆为箭头前后各 6px。现货单独保留旧间距。未增加运行时尺寸读取、监听器、依赖或交易逻辑。

## 验证与限制

### 第一轮送审版

基线加六个已跟踪文件的补丁，`git diff --no-ext-diff | git hash-object --stdin` 为 `3361810a87b9b67fe7d3f319c74cefcee2d2c442`。任务记录单独更新，不计入差异哈希。

- 2026-12-16，Node 22.15.0、pnpm 10.21.0，基线加回归断言后，320、393px 控件独立性与阿拉伯语断点用例均失败。首版去掉列间距后，浏览器把列间距读成 `normal`，原测试的行宽计算得到 NaN。改为显式零列距。原单测固定了旧间距，更新为检查双按钮和切回现货的样式。上述三项复测通过，六个相关 Vitest 文件 295 项通过。
- 独立 Chromium 夹具对照 55 组常用状态和 48 组长订单名，订单类型按钮和文字框宽度均未变。长订单名中第一处间距小于 4px 的组合由 6 组降为 0 组。未在真机上测量误触率，没有使用真实资金或发起真实交易。
- 同一基线加本次补丁，`pnpm typecheck` 通过，`pnpm exec biome check --max-diagnostics=8` 检查 1,975 个文件通过。订单录入清单和引用交易头部的测试合并去重后，用 `pnpm --dir apps/terminal exec vitest run --maxWorkers=2` 运行 58 个文件，1,191 项通过。官网要求更高的 Node 版本，本次未改动官网，也未运行官网套件。
- `CI=1 pnpm --dir apps/terminal exec playwright test --config tests/browser/mobile-trade-all-orders.playwright.config.ts --workers=1` 182 项通过，含手机和桌面下单、布局稳定性与只减仓。
- `CI=1 pnpm --dir apps/terminal test:browser:order-type-locales` 5 项通过。覆盖 14 种语言，手机 320、375、390px 全仓与逐仓的 8 种订单类型，以及桌面 1100、1440px。
- 临时副本逐次改变间距、左右方向、文字可用宽度或点击范围，7 种造成几何变化的改动均被断言拦下。另一次只删订单类型末端内边距，所选阿拉伯语样本的实测间距没有变化，几何断言没有触发。
- 本地夹具模拟 20x，Chromium 147、WebKit 26.4、Firefox 140 各测 16 组宽度与方向组合，在 320、390、647px 合计模拟点按 54 次。点保证金箭头和顺阅读方向超出它 2px 的位置均打开保证金弹窗，点杠杆箭头打开杠杆滑杆。
- Chromium 在 389、390、647px 的深浅主题下另核对 36 次键盘焦点切换。用现货模拟数据和建设者市场夹具，英、中、阿三种语言共 36 组布局和 6 次打开订单类型菜单通过。账户加载、恢复、过期和再次恢复的 64 组检查中，最窄按钮宽约 25.83px，箭头中心都命中各自按钮。
- 辅助脚本首次运行遇到本地请求中断、WebKit 文本换行及编译后模拟数据匹配失败，修正脚本复查通过。脱敏读数和截图留在本地 `.worklog/mobile-order-header-97/`，不入库。

### 独立验收和复核

按运营方要求由 Claude Opus 5.5（xhigh）做第一轮对抗验收，结论为 PASS，无阻断项。审查方报告在 Chrome 上对照原版和送审版，每版 14 种语言 × 2 种保证金模式 × 8 种订单类型 × 11 个宽度共 2,464 组，订单按钮宽度、文字框宽度和行数均未变化。审查副本缺少图表库，未能完成类型检查。审查方建议直接完成以下三项，复测即可。

- 最初只验证了焦点能否切换。改为比较按钮外侧 4px 区域的截图后，375px 英文用例发现焦点框靠近下一按钮的竖边 35 行全部被遮住。窄屏为此次取消列距所引入，390px 起基线已存在。仅在键盘聚焦时加 `focus-visible:z-1`。英文、阿拉伯语各测 375、393px、两种主题和两个按钮，共 16 组，均从 0/35 行恢复到 35/35 行可见。将像素回归用例纳入下单套件。
- 390px 的阿拉伯语逐仓下，去掉订单类型末端内边距后，订单类型箭头到保证金文字框实测仍有 12px。全仓标签更宽，同一变动会把距离缩到约 8.41px，触发浏览器断言。将断点用例换成全仓，逐仓继续由其他用例覆盖。
- 更新日志和规范明确了修复范围。间距按文字框和 SVG 边界计算，折成两行的订单名末字仍可能离箭头较远。为避免给下单栏增加运行时测量，保留这一既有折行行为。

### 验收建议落实后的复测

相对送审版，产品代码仅增加 `focus-visible:z-1`。另修改下单套件中的焦点框和阿拉伯语断点用例及相关文档。

- 最初的跨浏览器复测中，单按 Shift 再聚焦在 WebKit 和 Firefox 下没有触发 `:focus-visible`，且 Firefox 的触屏模拟环境使用鼠标点击时订单菜单有时打开后马上关闭。前两次跨浏览器运行分别通过 6/12 和 10/12 项。改用 Tab 并明确断言 `:focus-visible`，移动端菜单用 `tap()` 点按。
- 用 `git archive` 提取原版测试夹具，补齐共用包和品牌元数据后，对照 Firefox 140 的触摸、鼠标与 Enter。将鼠标按住 125ms 时，仅在 `hasTouch: true` 的模拟环境中，两版都缺少鼠标的 `pointerdown` 事件，菜单先开后关。两版的触摸点按、普通鼠标环境与 Enter 均能打开 8 个菜单项。未证实真实设备存在这一现象，未修改菜单事件处理。
- 两个新用例的最终版本在 Chromium、WebKit、Firefox 各运行两次，12/12 通过。临时移除焦点层级或末端内边距，两个用例分别以 0/35 行和 8.40625px 失败。
- 复跑上述 Vitest 清单通过 58 个文件共 1,191 项。下单套件以 `--workers=2` 运行通过 183 项，多语言套件通过 5 项。这一轮执行两个新增用例时仍使用 Shift 和鼠标。此后仅调整两项测试的输入方式及焦点断言，产品代码保持不变。最终差异哈希为 `fe8cc3a1b35126ae77656e339c7e89787ff4053e`，`pnpm typecheck`、`pnpm exec biome check --max-diagnostics=8` 和 `git diff --check` 通过。
- 修改测试输入方式后，从仓库 `mobile-trade-all-orders.pw.ts` 单独复跑键盘焦点、阿拉伯语断点和三个宽度的完整表单及首行控件用例，8/8 通过。下单套件参数为 `--workers=1 --grep 'keeps the keyboard focus outline|keeps the mobile header carets|keeps compact header controls independent|renders all real mobile order forms'`。

## 后续与替代关系

补充 12 月 1 日的多语言防截断约束。远端提交、PR、合并和发布属于后续操作。
