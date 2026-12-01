<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-last-mark-cache",
  "date": "2026-12-01",
  "title": "P2-12 合并最后标记价缓存写入",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "market-recovery"
  ],
  "summary": "按五秒窗口写入最后标记价，支持页面隐藏时落盘、过期清理和坏快照修复。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": [],
  "sources": [
    {
      "path": "docs/adr/0047-no-local-market-stats-snapshot.md"
    }
  ],
  "supersedes": []
}
-->
# P2-12 合并最后标记价缓存写入

## 背景与范围

旧实现 last-mark-cache.ts:100–125 每次价格变化同步复制并写整表；读取只检查请求的条目。

## 结论与依据

内存即时更新，五秒到期统一写入；visibilitychange 到 hidden 或 pagehide 提前落盘。同源 storage 通知触发重新读取，落盘也核对存储并合并未写值。TTL 保持一小时，边界仍有效。有改动或坏数据时合并落盘，避免读每一帧都扫描整表。包括新币种在内统一合并写入，页内立即可读。

## 验证与限制

用未改产品代码运行调整后的用例，18 项中 9 项失败，覆盖合并、隐藏、pagehide、读写清理、跨页合并与三种损坏格式；首轮修复后 18 项通过。

旧测试中，同一时刻三次保存立即写三次，现改为十次变化在五秒后只写最后一对 mark/oracle；不变价在落盘前仍只读一次，落盘时再读一次以保护跨页更新。TTL 用例在窗口结束后检查磁盘计数，边界仍为恰好一小时有效、再过一毫秒失效。旧测试期待坏条目阻止后续保存，现覆盖坏快照后可以正常持久化。

78 个文件的相关回归首轮 1,868 项通过，i18n-reactivity-contract、mobile-history-cards、mobile-fill-filter-backfill 各一项触发默认 5 秒超时。保留超时设置，用单 worker 复跑这三个文件和四个本次改动的测试文件，7 个文件共 371 项通过（含最后标记价的 19 项与选择器接线的 24 项）。最终工作树的终端 typecheck 退出 0，8 个改动的 TS/TSX 文件通过 Biome。未跑全量终端测试。

## 后续与替代关系

交给审核人复核、提交。未连接真实接口，未做真机验收。
