<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-vault-discovery",
  "date": "2026-12-01",
  "title": "审计 P2-10：Vault 搜索排序与公开请求时限",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "hyperliquid-api"
  ],
  "summary": "预解析 TVL 与正份额，在列表输入搜索词时复用有效数据的顺序。公开请求包含 20 秒的响应体读取时限。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": [],
  "sources": [
    {
      "path": "apps/terminal/src/components/vaults/domain/vaults.ts"
    },
    {
      "path": "docs/leaderboard-vaults-staking-redesign-notes.md"
    }
  ],
  "supersedes": []
}
-->
# 审计 P2-10：Vault 搜索排序与公开请求时限

## 背景与范围

独立工作树以 `9a1b4e8e` 起步，初始工作区干净。核对本地审计分支对 `5da0eb3c` 的观察。本次只做本地合成数据和 mock 验证，由审核人另行提交。

## 结论与依据

`components/vaults/domain/vaults.ts` 给每个未关闭的行准备 TVL 与正份额标记；`vaults-list.tsx` 让子组件持有输入和页码，通常只在已排序的行上筛选。分类可用性仍看完整列表。公共适配器允许负十进制字符串，旧排序遇到负 TVL 时按原下标平手。对 `[1, -1, 3]` 全选与只选首尾，旧结果分别是原序和 `[3, 1]`。为保留可见次序，这类列表在匹配子集上排序，每个数值仍只解析一次。

`packages/hl-react/src/public-stats-data.ts` 给公开 Vault GET 与读取响应体共用一个 20 秒时限，沿用排行榜客户端的时间设置、调用方取消透传及结束后清理的做法。首次失败给中性 Retry，刷新失败遵循已有的保留规则。专题契约见 `docs/leaderboard-vaults-staking-redesign-notes.md`。未增加手写性能 memo 或延迟搜索。

## 验证与限制

- 基线产品代码加新测试，128 行读取 TVL 1,482 次（期望 128）；连续四次搜索编辑有 3 次 TVL 比较（期望 0）；20 秒后重试按钮为 0（期望 1）。旧顺序对照通过。
- 第一次拆分只在同一组件里分别调用准备与过滤，页面用例仍记录了 4 次比较。把准备工作移到搜索状态的父组件后，计数、超时和旧顺序对照均通过。核对了仓库锁定的 React Compiler 输出，父组件只在 `props.rows` 或 `props.account` 改变时调用准备函数。传输测试还覆盖 19,999 ms 未取消、到时在响应体读取中取消、调用方更早取消与计时器清理。
- 相关用例均加在原有的 `vaults-domain.test.ts`、`vault-passive-data.test.tsx` 和 `public-stats-data.test.ts`，没有新增测试文件。检查命令可在本地 `.worklog/p2-verification-commands.txt` 复查。
- 没有连接真实接口、运行真机或验收生产。

- 完整相关分组加公开传输测试共 56 个文件，首跑 1,499 条通过、4 条超出 Vitest 默认 5 秒；原文为 `Error: Test timed out in 5000ms.`。超时的两个文件是 `i18n-reactivity-contract.test.ts` 和 `mobile-history-cards.test.tsx`。保持原超时，以单 worker 连同本任务六个文件复跑，8 个文件共 386 条全部通过。
- 微基准以 esbuild 从基线及当前源码载入实际函数，先核对输出一致，交替运行，每版预热 2 次、计时 9 次取墙钟中位数。Apple M2 Max，32 GiB，Node v22.15.0，同机有并行工作。8,000 个未关闭的合成 Vault，搜索 `a` 命中所有行。两次运行的中位数（旧 → 新，ms）：未连接首次分别为 181.51 → 18.49、288.68 → 36.99，未连接搜索为 227.82 → 4.04、445.96 → 0.74；有账户（每十行一笔正份额）首次为 149.37 → 23.43、295.02 → 18.44，搜索为 508.16 → 4.66、169.12 → 1.09。最后对域测试加强了 Big 比较对象身份断言，再跑该文件 27/27。 本地入口为 `node -e 'require("./.worklog/p2-benchmark.cjs")'`。

- 最终工作树 `pnpm typecheck` 退出 0（hl-react、ui、terminal）；8 个改动的 TS/TSX 文件 Biome 通过，`git diff --check` 通过。最终两个排序测试文件单独复跑，44/44。

## 后续与替代关系

交审核人逐行复查，未发布，无替代记录。
