<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-15-brand-branch-review",
  "date": "2026-12-15",
  "title": "品牌动效分支停留在本地的证据与合入前缺陷",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity"],
  "summary": "截至 12 月 15 日，品牌分支四个补丁均未进 origin/main，未查到对应推送或 PR，未取得搁置的明确原因。临时合并快照通过品牌专项验证。复现 Share Studio 旧草稿被示例覆盖、保存提示失实、邀请卡留白不足等问题，建议先修草稿再集成。",
  "thread": { "id": "0ae611ea-f999-4813-8e19-3b442efedbd9", "title": "品牌动效分支搁置原因与缺陷" },
  "baseCommit": "3dc6109e729f1ad49b6e112672d5d0c27c89fa5a",
  "commits": [],
  "sources": [
    { "path": "docs/agent-handbook.md" },
    { "path": "docs/brand-assets.md" },
    { "path": "docs/adr/0029-brand-status-motion.md" },
    { "path": "brand/LOGO-KIT.md" },
    { "path": "brand/tools/Sairn-Share-Studio-v1.3.html" },
    { "path": "brand/tools/Sairn-Motion-Library-v1.3.html" },
    { "path": "brand/loader/sairn-motion.d.ts" },
    { "path": "apps/terminal/src/components/api-wallet/api-wallet-action-modal.tsx" },
    { "path": "apps/terminal/src/components/vaults/vault-action-modal.tsx" }
  ],
  "supersedes": []
}
-->
# 品牌动效分支停留在本地的证据与合入前缺陷

## 背景与范围

运营方要求核查 `claude/x-social-avatar-background-24a392` 的 4 个提交为何停留在本地、如何继续及有哪些缺陷。这是 2026-12-15 的同步审查记录，对 12 月 8–9 日经过的描述为事后核对。共享检出的 `main` 在 `35cb02cbd`，已有其他文档与工作记忆改动。被审工作树干净，头为 `97a9ec484`。本记录单独从 `origin/main` 的 `3dc6109e7` 建立。未改被审分支或共享检出，未推送、开 PR、合并或发布。

## 结论与依据

**能确认的停点是本地提交和专项自测。** 在被审分支的 `docs/work-memory/sessions/` 下核对了后三项任务记录。以下提交和行号指被审版本，材料尚未进入主线。

| 时间（北京时间） | 提交 | 交付与证据 |
| --- | --- | --- |
| 12 月 8 日 15:14 | `c2d9abc2f` | 深浅两套 X 横幅，已有头像不变。该工作树首段会话的公开答复明确写了未推送，`brand/README.md:14` 将横幅标为待设计方确认。 |
| 12 月 8 日 19:57 | `3a0c536d8` | 修复两个离线工具，增加测试。见 `2026-12-08-brand-tools-review-fixes.md`。 |
| 12 月 9 日 15:21 | `a379dcbc2` | 结果插图 10–13 移除缩小标志。见 `2026-12-09-result-motion-redesign.md`。 |
| 12 月 9 日 16:08 | `97a9ec484` | 04–09 同样移除标志，进行中用空心环，提交中改为中性色。见 `2026-12-09-data-and-trade-motion-redesign.md`。此前记录中的这两项待办已解决。 |

后三份记录写明运营方同意具体修改和当时的本地验证，没有给出停止原因或推送授权。按工作手册第 2 节，推送与开 PR 分别需要授权。没有证据说明设计方否决、CI 失败或冲突导致停工。未取得后三次任务完整对话，不推断当事人意图。

- `git fetch origin` 后，`git rev-list --left-right --count origin/main...97a9ec484` 为 250 / 4，共同祖先 `35cb02cbd`。`git cherry -v` 四项均为 `+`。当前远端没有同名分支，无跟踪分支，按来源分支检索全部状态的 PR 无结果。GitHub 仓库事件首次查询 TLS 超时，重试取得 11 月 27 日至 12 月 15 日的 300 条，分支名和四个提交号均未命中。可见历史有限，无法证明从未以其他名字推送。
- 双方都改过的文件只有 `CHANGELOG.md` 与 `package.json`。`git merge-tree --write-tree --name-only` 预演只报告前者的 `Changed` 段冲突。用 12 月 9 日 15:57 的主线 `2a0f6a6d0` 与当时的 `a379dcbc2` 回放也有同一冲突。
- 终端运行时代码差异仅为 `brand-motion.gen.ts` 和 `status-motion.gen.css`。终端不加载两个离线工具或其 UMD 包。此次未发现对签名、下单或资金流程的改动。

## 验证与限制

**合入前优先修复草稿问题。** 下表为本次复现结果，尚未修复。

| 影响 | 证据与复现 |
| --- | --- |
| 旧草稿被覆盖，回归 | 用 Node 22.15.0 和 jsdom 在模拟存储中执行新旧 Share Studio 的启动脚本。旧版 `35cb02cbd` 保存一张自定义标题、关闭示例标记、填写来源与日期、价格 3、序列 [1, 2] 的 token 卡，校验通过。新版 `1003` 增加末点校验，`3127–3133` 把整张卡替换为默认值，首次渲染 `3476` 调用 `3165` 写回原 v2 键。无需点击，标题和输入均被示例覆盖。 |
| 保存提示失实 | 在新版清空价格，再改标题。界面得到新标题，存储保留旧标题，仍显示「草稿已保存在此浏览器」。见 `3154–3179`。现有工具测试绕过页面启动，未覆盖恢复与保存。 |
| 邀请卡标志留白不足 | 调用 `layoutCard`，标题「下载」、副标题「邀请」、有效二维码链接。竖版和故事版前景标志左距均为 72 px，高分别为 300、380 px，按 `brand/LOGO-KIT.md:25` 至少要 75、95 px。`2231` 和 `2790–2791` 使用贴边 viewBox 和固定左距，均未报排版问题。 |
| 离线复盘精度，存量 | `tradeMetrics` 第 938 行起仍用浮点。做多、开仓 100、平仓 100.005、数量 1、费用及资金费 0，算出 0.0049999999999954525，显示 $0.00。十进制半分按当前显示规则应为 +$0.01。 |
| 导出接口，存量 | 在仓库模块环境中，`sairn-motion.d.ts:35–45` 声明具名导出，但 Node 原生导入的命名空间和 `createRequire` 的返回值都没有 `renderMotion`。副作用导入后的 `globalThis.SairnMotion` 可用，见 ADR 0029。另在 `sairn-motion.js:312–318`，改一次 `motionTokens().duration["loop-fast"]` 为 333 后，再读取提交中时长也变成 333，SVG 仍为 1400 ms。 |
| 文档偏差 | `brand/README.md:15` 仍称 SVG 几何不变，实际 60 份插图更改了几何。`.claude/rules/design-tokens.md:109–111` 仍称状态插图带标志、套件提交中用成功色。`CHANGELOG.md:98–103` 把同尺寸画布居中扩展为消除布局跳动。API 钱包第 246、324 行与金库第 294、313 行仍分别传 64、48 px，徽章外径为 42、31.5 px。 |

- 分支头 `97a9ec484` 的 `pnpm test:brand` 通过，终端 65、官网 106、跨应用及工具 15 项。`node --test scripts/*.test.mjs` 95/95。两套 1500×500 PNG 均与 `rsvg-convert` 重渲染的字节一致。`git diff --check 35cb02cbd..97a9ec484` 通过。
- 临时目录导出合并预演树 `49dc6609a`，仅移除冲突标记，保留两侧日志。使用 Node 22.15.0、pnpm 10.21.0 离线冻结安装。通过 `pnpm brand:check`、品牌终端 8 文件 65 项、跨应用及工具 15 项、`node scripts/brand-export-motion.mjs --check`（163 + 24 文件）、`pnpm --dir apps/terminal test:browser:brand-surfaces`（Chromium 深浅主题 2/2，查看两张夹具截图）。首次终端类型检查报 `TS2307: Cannot find module '@/types/charting_library'` 及关联的 TS7006，记录工作树首次索引也报缺少图表库。两处均以 `pnpm chart:fetch --from` 从本机已有副本按清单安装，重跑 `pnpm --filter @sairn/terminal typecheck` 与索引通过。
- 合并快照未跑官网全套（官网声明 Node ≥22.23.4）、全量终端测试、生产构建或 CI。jsdom 使用模拟画布与 SVG 边界，仅用于存储和生成属性。未做 X 上传、真实钱包、真机或完整弹窗切换验收。

## 后续与替代关系

1. 保留原提交。继续时在独立集成分支合入最新主线及该分支的历史，保留两边日志。先保护原稿，把恢复、保存与导出校验分开，明确哪些编辑未保存。加旧版载入、错误输入、切模板和刷新回归。
2. 校正邀请卡留白和文档。离线复盘使用十进制计算，明确导出包支持的模块入口，给参数快照做隔离测试。X 横幅可单独确认，不用它阻塞终端状态图形。
3. 在实际整合后的提交重跑品牌、全量终端与相关浏览器套件，核对 API 钱包、金库的进行中到结果切换，再按手册分别取得推送与 PR 授权。此次记录不替代此前设计决定。

### 2026-12-17 补记

本记录此前只在本地分支，2026-12-17 随文档 PR 入库，原文未改。被审分支已由 PR #96（`c80de3145`）合入 `main`，正文「尚未进入主线」「均未进 origin/main」只代表 12 月 15 日。

- **已修复**：前两项草稿缺陷即 Issue #94，见[草稿恢复记录](2026-12-15-share-studio-draft-recovery.md)与[集成记录](2026-12-16-brand-main-integration.md)。
- **仍未修复**，在 `main@35009f493` 上用 Node 22.15.0 重新核对：
  - 邀请卡标志：竖版高 300 px、故事版高 380 px，左距都是 72 px，低于安全空间规则要求的 75、95 px，`issues` 为空。
  - `tradeMetrics` 仍用浮点计算。
  - `sairn-motion.js` 经 `import()` 和 `createRequire` 都取不到类型声明里的具名导出，副作用导入后的 `globalThis.SairnMotion` 可用。
  - 改写 `motionTokens().duration["loop-fast"]` 为 333 后，再读取的提交中时长也是 333，SVG 仍为 1400 ms。
  - 「文档偏差」一行全部没有变化：`brand/README.md` 的「SVG 几何不变」、`.claude/rules/design-tokens.md` 关于插图带标志和套件提交中用成功色的说法、`CHANGELOG.md` 的消除布局跳动，以及 API 钱包与金库弹窗的 64、48 px 传值。
- 这些条目限于离线工具、动效库导出包、文档和徽章尺寸，没有单独开 Issue。是否修复由运营方决定。
