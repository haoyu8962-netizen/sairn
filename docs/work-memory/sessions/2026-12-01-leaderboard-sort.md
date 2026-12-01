<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-leaderboard-sort",
  "date": "2026-12-01",
  "title": "审计 P2-13：排行榜快照首次排序",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "hyperliquid-api"
  ],
  "summary": "排序索引未命中时，为合资格原始行准备当前列的 Big 键。快照只留排序后的 Uint32Array。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": [],
  "sources": [
    {
      "path": "apps/terminal/src/lib/leaderboard/leaderboard-server.ts"
    },
    {
      "path": "docs/leaderboard-vaults-staking-redesign-notes.md"
    }
  ],
  "supersedes": []
}
-->
# 审计 P2-13：排行榜快照首次排序

## 背景与范围

独立工作树以 `9a1b4e8e` 起步，初始工作区干净。核对本地审计分支对 `5da0eb3c` 的观察。本次只做本地合成数据和 mock 验证，由审核人另行提交。

## 结论与依据

`leaderboard-server.ts` 在索引未命中时按原始下标准备 Big 排序键，比较方向仍只作用于数值，并列地址仍按原顺序规则比较。只有已验证的十进制字符串能进入排序，缺失的数值在规范化时使整个冷快照失败。单次排序的键数组是局部变量；快照最多缓存 26 份 Uint32Array，沿用原来的请求分页与响应头。

## 验证与限制

- `leaderboard-server.test.ts` 经真实 handler 与 mock 上游调用，记录 Big.cmp 的实参和接收者。128 条合资格行在旧实现产生 1,524 个比较键对象（计数用例失败），预解析后为 128。对照用例按旧比较器核对正负、精度边界、跨页并列和两个方向；缺失数值仍返回 503。
- Big.js 7 自身的 cmp 会复制传入的 Big。这里数的是业务排序传给 cmp 的对象，与库内部的分配及资格过滤的开销分开。没有替换库的数值比较实现，也没有为测试导出生产函数。
- 相关用例加在现有测试文件，检查命令可在本地 `.worklog/p2-verification-commands.txt` 复查。没有调用真实 Lambda 或验证生产。

- 完整相关分组加公开传输测试共 56 个文件，首跑 1,499 条通过、4 条超出 Vitest 默认 5 秒；原文为 `Error: Test timed out in 5000ms.`。超时的两个文件是 `i18n-reactivity-contract.test.ts` 和 `mobile-history-cards.test.tsx`。保持原超时，以单 worker 连同本任务六个文件复跑，8 个文件共 386 条全部通过。
- 微基准以 esbuild 从基线及当前源码载入实际函数，先核对输出一致，交替运行，每版预热 2 次、计时 9 次取墙钟中位数。Apple M2 Max，32 GiB，Node v22.15.0，同机有并行工作。30,000 条合法合成行，按月 PnL 降序，不含上游解析和资格筛选。每次清空排序索引再测。两次运行的中位数分别为 443.74 → 225.13 ms 和 2,790.53 → 278.01 ms。机器负载很高，不能外推 Lambda 冷启动。 本地入口为 `node -e 'require("./.worklog/p2-benchmark.cjs")'`。

- 最终工作树 `pnpm typecheck` 退出 0（hl-react、ui、terminal）；8 个改动的 TS/TSX 文件 Biome 通过，`git diff --check` 通过。最终两个排序测试文件单独复跑，44/44。

## 后续与替代关系

交审核人逐行复查，未发布，无替代记录。
