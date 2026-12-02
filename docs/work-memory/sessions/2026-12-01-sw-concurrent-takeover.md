<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-sw-concurrent-takeover",
  "date": "2026-12-01",
  "title": "主动清缓存的补取代价与首次接管的并发导航",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "复现并修复首次接管同资源壳并发时的额外下载，补测主动清缓存后不可缓存资源的重复请求。真实浏览器探针受沙箱回环端口限制。",
  "thread": null,
  "baseCommit": "a5c2962bca37b0161da1bc3c6036ed286521ce8c",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/public/sw.js" },
    { "path": "apps/terminal/src/lib/tests/sw-asset-cache.test.ts" },
    { "path": "apps/terminal/tests/browser/sw-release-switch-probe.mjs" },
    { "path": "docs/adr/0052-service-worker-startup-asset-cache.md" }
  ],
  "supersedes": []
}
-->
# 主动清缓存的补取代价与首次接管的并发导航

## 背景与范围

运营方提供了 Gemini 4 Neon 对提交 `a5c2962b` 的第 4、5 条只读发现。当前工作区以该提交为基线，未取得可核对的会话 ID。

## 结论与依据

- 第 4 条成立。启动失败页只清资源缓存，壳仍可用于回退。清缓存后能够存入的入口首次对账即补回。mock 源站持续给 vendor 返回 `no-cache` 时，两次导航后入口仅请求一次、vendor 请求两次，两次清单均为 `[]`。保留此取舍，ADR 决策 6.3 与较早更正现已指向续正第 3 条，列出双布局、语言目录与失败项重试的带宽代价。
- 第 5 条成立。在首次对账打开资源缓存前以闸门暂停，完成第二次写壳。基线对相同启动资源也发送预取。修复只在首次登记遇到其他写壳时对比首次壳副本与所读缓存壳的启动资源集合。相同则只登记，不同则补取。测试分别核对两次冷导航都收到 B、以及第二次 SWR 导航仍返回 B 却已缓存 C 的结果。后者断网后能取出 C 壳与 C 入口正文。
- 没有判为误报的条目。主动清理资源后的运行时代码和浏览器探针断言沿用基线。新增测试都在 Startup rendering 分组已有的文件中。

## 验证与限制

Node v24.15.0、Vitest v4.0.16。验证针对元数据所示提交上的未提交工作区。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/sw-asset-cache.test.ts -t 'overlapping first visits|uncacheable vendor after manual' --reporter=dot
```

| 还原或变异 | 失败 | 恢复后 |
| --- | --- | --- |
| 保留最终测试，仅将 sw.js 临时换回 HEAD | 同资源并发 1 条失败，另外 2 条通过 | 3 条通过 |
| 省去资源集合比较，直接允许首次登记 | B→C 的 C 入口请求数为零，1 条失败 | B→C 通过 |
| 已存在空清单时提前结束对账 | 手动清缓存用例第二次导航没有重试 vendor，1 条失败 | 手动清缓存用例通过 |

各次断言原文如下。

```text
AssertionError: expected [ '/assets/index-B.js' ] to deeply equal []
AssertionError: expected +0 to be 1 // Object.is equality
AssertionError: expected 1 to be 2 // Object.is equality
```

收紧同壳用例时，第一次尝试没有挂起首个网络响应，第二个导航实际命中了缓存，夹具报 `AssertionError: expected false to be true // Object.is equality`。最终夹具分别控制两份网络响应，验证两个冷导航均未命中；随后重新还原产品代码得到了上表首行结果。

| 命令 | 结果 |
| --- | --- |
| `pnpm exec biome check apps/terminal/src/lib/tests/sw-asset-cache.test.ts` | `Checked 1 file in 130ms. No fixes applied.` |
| `pnpm --filter @sairn/terminal typecheck` | `tsc --noEmit --pretty false`，退出码 0 |
| 下列 Startup rendering 整组命令 | `Test Files  25 passed (25)`，`Tests  481 passed (481)` |
| `node --check apps/terminal/public/sw.js` | 退出码 0 |
| `node apps/terminal/tests/browser/sw-release-switch-probe.mjs chromium,webkit` | 基线和修复后均退出 1，浏览器启动前本地监听失败 |
| `git diff --check` | 退出码 0 |

```sh
awk '/^# Startup rendering /{g=1} g && !NF {exit} g && $1 ~ /^src\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run
```

探针错误为 `Error: listen EPERM: operation not permitted 127.0.0.1`。Chromium 和 WebKit 均未执行断言。本次单测使用内存网络和 Cache API 替身，没有访问真实接口。整组的 bootstrap-entry-watchdog 用例仍打印空 href 警告并通过。未做真机或发布验收。

## 后续与替代关系

浏览器探针的真实双引擎结果仍待取得。ADR 已在原说明处标注替代关系，保留历史修复和验证记录。
