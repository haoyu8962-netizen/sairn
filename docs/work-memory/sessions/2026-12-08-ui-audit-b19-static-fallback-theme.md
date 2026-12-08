<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b19-static-fallback-theme",
  "date": "2026-12-08",
  "title": "UI 审查批 19：404 页与启动失败页跟随应用主题",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting", "brand-identity"],
  "summary": "审查条目 D-R7：public/404.html 与启动失败页（renderBootstrapErrorPage 与壳的看门狗脚本）在浅色主题下仍是暗底。两页改为跟随应用的主题规则（持久化 light 才浅色，否则深色，不看系统偏好），浅色取值与 styles.css 的浅色令牌、brand.json 相同，深色保持原值；404.html 原样内联 THEME_BOOTSTRAP_SCRIPT，CSP 哈希与壳的相同。jsdom 契约测试与 Chromium 浏览器规格（101 例）覆盖；浏览器规格尚无 CI 入口，需要运营方批准在 slider-browser.yml 加一行。WebKit、Firefox、装机 PWA 启动画面、线上 CloudFront 404 响应未测。",
  "thread": null,
  "baseCommit": "35cb02cbd8aaca44ff22d46b3b3552255a29dc3d",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/public/404.html" },
    { "path": "apps/terminal/src/lib/bootstrap-error-page.ts" },
    { "path": "apps/terminal/src/lib/theme-color.ts" },
    { "path": "apps/terminal/src/lib/tests/static-fallback-theme.test.ts" },
    { "path": "apps/terminal/tests/browser/static-fallback-theme.pw.ts" },
    { "path": "apps/terminal/tests/browser/static-fallback-theme.fixture.ts" },
    { "path": ".claude/rules/startup-rendering.md" },
    { "path": "scripts/collect-inline-script-hashes.mjs" },
    { "path": "deploy/cloudfront/distribution-config.mjs" }
  ],
  "supersedes": []
}
-->
# UI 审查批 19：404 页与启动失败页跟随应用主题

## 背景与范围

同步记录。来源是 2026-12-07 终端 UI/UX 审查的条目 D-R7（复核「部分成立」，Minor）：直接载入 `public/404.html` 时，系统深色、系统浅色、持久化 light 三种情况都是底色 `#0F1A1F`、正文 `#D2DAD7`；真实 `renderBootstrapErrorPage` 在 `html.light` 下底色 `#0F1A1F`、正文 `#FFFFFF`。本批只改这两个页面的配色，不动启动门、主题引导、Service Worker、壳缓存、CSP 策略、`manifest.json`、部署配置。基线 `35cb02cbd`（等于当时的 `origin/main`）。

## 事实核对

- `404.html` 是手写的静态文件，不是 `brand:sync` 或其他脚本的产物（`scripts/brand.mjs` 的同步清单只有图标与 lockup）。构建原样复制到 `.output/public`；线上由 CloudFront 自定义错误响应（`distribution-config.mjs`，404 → `/404.html`，`ErrorCachingMinTTL` 60）提供，用户请求不存在的文件路径时看到它。Nitro（`pnpm serve`）对文件形态的缺失路径返回纯文本 `Not Found`，`serve-spa-static.mjs` 也不用它；Service Worker 不缓存、不回退到它。
- 脚本与 CSP：`scripts/collect-inline-script-hashes.mjs` 的 `listPrerenderedPages` 把 `404.html` 列入，构建与发布时它的内联脚本哈希会自动并入边缘策略的 CURRENT 集合；`edge-config.json` 的 `cspScriptHashes` 是 `enforce`。本批让 404 页内联的脚本与壳的主题引导逐字相同，所以哈希集合不新增条目（构建读数见下）。`style-src` 本就含 `'unsafe-inline'`，内联 `<style>` 与启动失败页的 `style` 属性不受影响。`deploy.mjs verify` 只核对壳与 `<route>/index.html` 的线上哈希，不核对 `404.html`。CloudFront 是否对自定义错误响应执行 viewer-response 函数（即 404 响应有没有 CSP 头）本批没有在线上核实；两种情况下脚本都能运行（无头时不受限，有头时哈希已在集合里）。
- 应用的主题规则（`lib/theme-color.ts` 的 `THEME_BOOTSTRAP_SCRIPT`）：`global-settings-v2` 存的 `state.theme` 恰为 `"light"` 才是浅色，其余（无值、别的值、JSON 损坏、存储抛错）一律深色；不看 `prefers-color-scheme`。审查报告把「系统浅色仍是暗页」列为现象，但按应用规则那是正确结果，本批不让兜底页自定一套跟随系统的规则。
- 启动失败页：客户端入口失败时由 `renderBootstrapErrorPage` 渲染，入口模块根本没运行时由壳 `<head>` 里的看门狗脚本渲染（同一套文案与样式）。两者都在主题引导之后运行，`<html>` 上已有 `light` / `dark` 类；样式写在 `style` 属性里，因为应用样式表此时可能没加载。看门狗脚本把样式字符串内联进自身，所以改样式会改变壳的一段内联脚本哈希，由构建自动收集。

## 结论与依据

- `404.html`：在 `<head>` 内联 `THEME_BOOTSTRAP_SCRIPT` 原文（唯一一段脚本），并加两条规则 `html.light body { background: #ffffff; color: #000626e5; }`、`html.light a { color: #176b64; }`。深色规则一字未改；脚本被禁用或被拦下时没有类，退化为原来的深色页。
- 启动失败页：按 `<html>` 的 `light` 类选调色板（`getBootstrapErrorTheme`，无类即深色，与 `getDocumentThemeColor` 同一判断）；深色调色板保留原值，浅色取 `--bg-base`（`PWA_LIGHT_THEME_COLOR`）、`--text-strong`、`--text-weak`、按钮用中性的 `--action`（`BRAND_ACTION_COLORS.light`）与 `--on-action`。浅色按钮没有用品牌 `--signal`：`config/brand.ts` 没导出 signal 与 onAction，本批文件边界不含它；而且应用规定实心主按钮用中性 action。`--on-action` 浅色值等于 `PWA_LIGHT_THEME_COLOR`（`#FFFFFF`），测试同时钉住它与 `brand.json colors.light.onAction` 相等。看门狗脚本内联两套样式，按同一个类判断选择。
- 重载按钮的焦点轮廓：基线是浏览器默认 `outline-style: auto`。量了按钮外 4px 环带内像素对页面底色的最高对比度：深色 17.68:1，浅色 5.98:1（Chromium，390px，客户端与看门狗相同）。可见，不改动。
- `manifest.json` 的单值 `theme_color` / `background_color`（`#0F1A1F`）：PWA 清单只能写一个值（媒体查询版本的 `theme_color` 尚非标准），且值来自 `brand.json` 的 `pwa`，不在本批。生产首帧闪屏：补测在开发路由没有复现暗底，装机启动画面与旧缓存壳 + CSP 失配的复合故障未触发，本批未做探针，不改。

## 验证与限制

见文末「质量门读数」。输入路径：jsdom（契约测试，含对真实主题引导脚本的执行）；Chromium 的 Playwright 协议模拟（`colorScheme`、`javaScriptEnabled: false`、`forcedColors: "active"`、`addInitScript` 预置存储或让 `Storage.prototype.getItem` 抛错），读计算样式与截图像素。两页都用系统字体，不等待网络字体（仍等待 `document.fonts.ready`）。没有测 WebKit、Firefox、真机、装机 PWA，也没有请求线上 CloudFront 的 404 响应。

浏览器规格 `tests/browser/static-fallback-theme.pw.ts` 能被共用配置收集，但 CI 的 `slider-browser.yml` 按文件名列出规格，`.github/workflows/` 不在本批边界内：现在只有本地命令会跑它。另外该工作流的 `paths` 不含 `apps/terminal/public/**`，只改 `404.html` 的 PR 不会触发浏览器回归。

## 后续与替代关系

- 待运营方决定：在 `.github/workflows/slider-browser.yml` 的「Run orderbook CLS, layout, drawer, orderbook interaction and dashboard page regressions」步骤加一行 `tests/browser/static-fallback-theme.pw.ts`，并在 `paths` 加 `apps/terminal/public/404.html`（或 `apps/terminal/public/**`）；需要时在 `apps/terminal/package.json` 加 `test:browser:static-fallback-theme` 脚本。
- 未覆盖：装机 PWA 的系统启动画面、`manifest.json` 单值颜色、首帧闪屏、新 `404.html` 到达边缘缓存前（最长约 60 秒错误缓存）用户仍会看到旧页、WebKit / Firefox。
- `deploy.mjs verify` 不核对 `404.html` 的线上哈希；404 页脚本与主题引导不一致只由契约测试拦下。
- 深色调色板里 `#D2DAD7`、`#1FA67D`（404）与 `#AAB4B9`（启动失败页描述）不是令牌值，为保证深色与基线一致而保留，已在契约测试里登记。

## 质量门读数（2026-12-08，工作区基于 35cb02cbd，提交前）

- 红灯：两处修复都回退到基线时，新契约测试 36 例中 32 例失败（其余 4 例是基线本就满足的深色一致与看门狗一致）。
- 单元 / 契约：`static-fallback-theme.test.ts` 36 例通过；`AGENTS.md` Startup rendering 整组加 `csp-report-lambda`、`security-policy-docs`、`legal-policy-contract`、`public-origins`、`pwa-manifest`、`design-token-ratchet`：32 个文件 548 例通过。全量终端 Vitest（`--maxWorkers=4`）首跑 860 个文件中 2 个失败：`mobile-agent-sync-modal`（机器负载下 5 秒超时）与 `vite-development-cache`（沙盒内 `listen EPERM`）；两者在沙盒外单独重跑 35 例全部通过；未在空闲时重跑全量。`pnpm test:brand` 首跑在沙盒内浏览器启动被拒、第二次 `status-motion-surface-contract` 负载超时，沙盒外第三次全部通过（终端 64 例、网站 106 例、跨应用 7 例）；`pnpm brand:check` 通过；`node --test scripts/*.test.mjs` 95 例通过（沙盒外）；`pnpm memory:check`、`pnpm memory:test`（12 例）通过。
- 属性 / 表驱动：存储（light / dark / 无 / 未知值 / JSON 损坏 / 存储抛错）× 系统（light / dark）的 12 种组合，404 页脚本与真实 `THEME_BOOTSTRAP_SCRIPT` 的结论逐一相同，启动失败页按真实引导写下的主题取色；系统偏好对结论无影响。
- 静态门：`pnpm typecheck` 首跑报浏览器规格里一个未用参数（TS6133），修正后终端 `tsc --noEmit` 通过（tsc 5.7.2）；`pnpm check`（Biome，1948 个文件）通过；`pnpm i18n:extract` 后 `.po` 无变化。
- 浏览器（Chromium，`CI=1`，清空 `.vite-browser` 后，共用 Vite 夹具配置换端口的临时副本，未提交）：新规格 101 例通过，连同 `referral-code-card`、`drawer-interactions` 共 145 例通过，无 `Failed to run dependency scan` / `No matching export`。共用配置加 `--list`：17 个文件 307 例，新增的恰为本规格 101 例。
- 变异（每条注入后核对 diff，还原后与修复版逐字节比较一致；数字为契约 / 浏览器变红例数）：对照（404 深色底改 `#000000`）3 / 9；回退 404 修复 17 / 10；回退启动失败页 15 / 4；只在「持久化 light + 系统深色」回退，404 3 / 1、启动失败页 3 / 1（看门狗未变异，浏览器只有客户端那例红，契约的看门狗一致测试红）；「无持久化 + 系统浅色」改为跟系统，404 1 / 1、启动失败页 24 / 1；浅色底 `#fefefe`，404 3 / 2、启动失败页 2 / 4；浅色正文或描述改 `#999999`，404 4 / 2、启动失败页 3 / 4；存储键写成 `global-settings-v1` 3 / 2；404 脚本默认改 light 11 / 4；404 脚本加一个空格（行为不变）1 / 0（预期：只有逐字一致的契约测试能发现，构建会自动收集新哈希）；看门狗不看主题 1 / 2；按钮 `outline:none` 1 / 4；深色按钮 `#86E5D4` 3 / 2；404 深色链接 `#1fa67e` 2 / 1。没有存活的变异。
- 构建（无 `.env.local`，同一工作树先后两次）：`VITE_MOBILE_PAIRING_ENABLED=false` 总量 3,752,129（余量 6,314）、启动闭包 1,695,441（4,363）、手机运行时 124,181（1,946）、桌面运行时 213,179（984）、`trade-terminal-page` 131,861（1,011）、`api-wallet` 19,758（209）、`vaults-page` 31,610（273）、`token-selector-popup` 16,221（500）；`true` 总量 3,755,056（3,387）、启动闭包 1,696,483（3,321）、手机 124,197（1,930）、桌面 213,090（1,073）、`trade-terminal-page` 131,846（1,026）、`api-wallet` 19,652（315）、`vaults-page` 31,610（273）。均未触发报警线；没有基线构建做差值。`404.html` 与壳内看门狗脚本不在资产预算统计内，`renderBootstrapErrorPage` 在客户端入口里、计入启动闭包。`perf:startup`：client-root 静态闭包 39 个 chunk / 1,318,802 gzip。
- CSP：两次构建的 `inline-script-hashes.json` 都是 2 个页面 4 个不同哈希，`404.html` 的唯一哈希就是壳里主题引导的哈希。本地探针把构建出的 `404.html` 放在只含本次哈希、没有 `'unsafe-inline'` 的 `script-src` 下加载：无违规，持久化 light 时得到 `light` 类与白底；去掉哈希的对照出现 `script-src-elem inline` 违规并退回深色。`build:lambda` + `deploy.mjs check-lambda` 通过，两个 Lambda 入口 `node --check` 通过，`pnpm test:cloudfront` 125 例通过，`verify-chart-build` 通过。`csp-coverage.mjs` 未运行：它只针对已发布的 CloudFront 源，本批不访问线上，以上本地探针代替。没有新增 `unsafe-inline`、来源或放宽的指令；读存储只比较 `theme === "light"`，没有 `innerHTML` 拼接。
