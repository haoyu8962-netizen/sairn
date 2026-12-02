<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-selector-index",
  "date": "2026-12-01",
  "title": "P2-11 市场选择器复用搜索索引",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "market-recovery"
  ],
  "summary": "按市场目录、注解与界面语言复用搜索索引，命中项关联当前行情行。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": [],
  "sources": [
    {
      "path": "docs/spot-market-names.md"
    }
  ],
  "supersedes": []
}
-->
# P2-11 市场选择器复用搜索索引

## 背景与范围

旧实现 use-token-selector.ts:304–307 订阅过滤后的实时行数组，价格帧会重新构造整个索引。

## 结论与依据

目录的 all 数组由静态元数据生成，顺序与实时报价行一致。WeakMap 按该数组缓存当前注解和语言的索引。查询命中仍与当前分类、收藏里的实时行相交，使用现有排序。没有添加手写 useMemo 或调整帧的新鲜度。

## 验证与限制

修复前修正夹具后，token-selector-wiring 仅新增用例失败（构造 5 次，期望 1 次）；修复后 24 项通过。最初把 Provider 放在探针内，另有一项 HIP-3 夹具失败，把 Provider 移到渲染入口后该项在未修复产品时通过。

微基准在 Apple M2 Max、Darwin arm64、Node v22.15.0 上运行。构造 600 条模拟永续市场目录行，预先生成 60 帧只改 markPx 的数组，模拟 All 分类。旧路径每帧用基线字段配置调用 createSearcher，新路径以同一个 catalog 调用 getMarketSelectorSearcher 60 次。每轮使用新目录，计入首次构造；预热一轮后测五轮。旧路径总耗时 753.46、272.25、458.57、550.10、965.62 ms，新路径 15.23、1.28、1.45、1.70、19.88 ms。中位数分别为 550.10 和 1.70 ms。测量时本机另有检查运行；只测索引路径，不含渲染或网络。

78 个文件的相关回归首轮 1,868 项通过，i18n-reactivity-contract、mobile-history-cards、mobile-fill-filter-backfill 各一项触发默认 5 秒超时。保留超时设置，用单 worker 复跑这三个文件和四个本次改动的测试文件，7 个文件共 371 项通过（含最后标记价的 19 项与选择器接线的 24 项）。最终工作树的终端 typecheck 退出 0，8 个改动的 TS/TSX 文件通过 Biome。未跑全量终端测试。

## 后续与替代关系

交给审核人复核、提交。未连接真实接口，未做真机验收。

### 跨模型复核补记（基线 09d75101b）

第 1 条成立。用终端安装的 Babel、Lingui 宏和 React Compiler 编译源码，`useTokenSelector` 报 `Use of incompatible library`，`CommandMenu` 有 `CompileSuccess` 和 50 个缓存槽。原记录的微基准只测索引构造，不能据此判断查询结果是否复用。排序和保留查询关窗后的行情帧各多搜一次。现以查询词和搜索器为依赖显式记忆命中数组，维持下游过滤数组的引用。测试探针把受控开关作为 prop 传入，核对关闭状态和保留的词，同时观察搜索调用与过滤数组的引用变化。

第 2 条为测试缺口。同一目录下注解延迟到达，用两次独立查询覆盖显示名和关键词；移除注解身份比较时，两条断言都失败。范围用例先在 All 中命中 AAPL，切到 Crypto 时排除它，同一范围仍能命中 BTC。

撤掉查询记忆后，排序和关闭态行情帧两例均因多搜一次变红。以全市场实时行求交的变异让 Crypto 下出现 xyz:AAPL，也打破关闭态的行引用。还原后选择器 29/29 通过。最初测试探针直接读取可变夹具的开关，关闭态断言失真；改为传入 prop 并验证实际关闭后，重新完成撤销修复、复红和恢复。最终沿用上轮的 78 文件清单，1,882 项全部通过；终端 typecheck 与四个 TS/TSX 文件的 Biome 通过。
