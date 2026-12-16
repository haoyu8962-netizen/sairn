<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-market-selector-search-touch",
  "date": "2026-12-16",
  "title": "选币器搜索范围、收藏顺序与手机触摸误操作",
  "kind": "task",
  "status": "verified",
  "topics": ["market-recovery", "pr-review"],
  "summary": "选币器搜索改为找全部市场并按匹配程度分组，每次打开清空搜索词，打开期间收藏不重排；手机排序按钮加高到 32px，全屏抽屉不再被下拉关闭。真机未验证。",
  "thread": null,
  "baseCommit": "4664b5897",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/chart/use-token-selector.ts" },
    { "path": "apps/terminal/src/components/trade/chart/token-selector-content.tsx" },
    { "path": "apps/terminal/src/components/trade/chart/token-selector-popup.tsx" },
    { "path": "apps/terminal/src/lib/search/market-selector.ts" },
    { "path": "apps/terminal/src/lib/tests/token-selector-wiring.test.tsx" },
    { "path": "apps/terminal/tests/browser/market-selector-layout.e2e.ts" },
    { "path": "docs/mobile-data-presentation.md" },
    { "path": "docs/layout-integrity.md" }
  ],
  "supersedes": []
}
-->
# 选币器搜索范围、收藏顺序与手机触摸误操作

## 背景与范围

运营方要求评审手机的 `TokenSelectorPopup`，随后要求修评审列出的第 1 到 6 项。任务标识未取得。评审读数来自 2026-12-16 本地开发服务器，无头 Chromium 触屏模拟（390×844 为主）。

- 从 BTC 打开时停在 Perp，搜 `nvda`、`gold` 为空，HIP-3 的市场找不到。
- 点关闭后再打开仍是上次的搜索词。清空逻辑在 `useTokenSelector` 返回的 `setOpen` 里，弹窗没有使用它。
- 搜索结果按成交量排序并置顶收藏，`sol` 的 `SOXL` 排在 `SOL/USDC` 前。
- 四个排序按钮各高 16px，上下相接。
- 收藏 DOGE 后该行立即上移，原位置变成 STRK 的星标。
- 列表在顶部时快速下拉 160px 关闭抽屉，慢拉时整页跟随手指。

## 结论与依据

- 有搜索词时范围为全部市场，页签显示 `All`。搜索中点分类只缩小这次搜索，清空后回到原来浏览的分类。搜索时不需要永续注释，分类加载中也能搜。
- `getMarketMatchTier` 按匹配程度分四组，组内保留当前列排序，所以排序按钮在搜索中仍有效。没有直接用搜索分数排序：搜 `usdc` 时，现货的报价币分数高于永续名称的后缀匹配，BTC 永续会排到所有现货之后。
- 搜索词和收藏置顶名单都在打开的那次渲染里重置。放在关闭时重置会让列表在退场动画中闪回全量。收藏分类里取消收藏仍立即移除该行，保留现有的焦点交接。
- 排序按钮改为各 32px，列头高 65px，列表少 16px。没有合并成一个排序入口，避免多一步操作。
- 抽屉节点加 `data-base-ui-swipe-ignore`，与交易滑杆相同的 Base UI 1.3.0 标记。`body` 已有 `overscroll-behavior-y: contain`，没有另加触摸限制。

搜索、清空和收藏顺序由桌面与手机共用，桌面同时改变。

## 验证与限制

工作区为基线 `4664b5897` 加本次改动，Node 24.15.0，pnpm 10.21.0，macOS。CI 用 Node 22.15.0。

- `pnpm --filter @sairn/terminal typecheck` 与改动文件的 `biome check` 通过。
- 终端全量 Vitest 在命令沙箱内 14,276 项通过、3 项失败（`chart-build-assets`、`mobile-agent-sync-modal`、`vite-development-cache` 各一项）。这三个文件在沙箱外单独重跑 52 项全部通过。
- `CI=1 pnpm --dir apps/terminal test:browser:market-selector-layout` 68 项通过。
- 新测试放到旧代码上：7 个浏览器用例与 5 个单测用例全部失败。
- 真实页面复测：手机与桌面各搜 7 个词，重新打开后搜索词为空且回到 Perp，收藏后顺序不变、下次打开置顶。手机三种下拉抽屉不动不关，列表仍可滚动，点行可切换市场。没有页面错误。
- 包体：不含 `.env.local` 的临时克隆里，改动后的 `pnpm build` 通过；`trade startup` 1,699,760 字节，`token-selector-popup` 16,415 字节（基线 16,260）。同一环境的基线构建反而以 +10,005 字节超出 `trade startup` 的 10,000 字节上限，差异在构建波动内，说明这项预算只剩几十字节余量。

触摸与鼠标都是协议注入，只测了 Chromium。没有在 iPhone 或 Android 真机、WebKit 和 Firefox 上验证。

## 后续与替代关系

评审中其余事项未改：窗口失焦关闭弹窗、输入时列表短暂空白、换排序不回到顶部、选中分类可能在屏幕外、键盘高亮与当前市场同底色、按压反馈、320px 名称截断（原有的待运营方事项）、深色图标、Perp 与 Crypto 默认内容相同、空收藏提示、读屏无法区分同名市场、搜索框自动更正。

首屏启动包预算余量需要单独处理。
