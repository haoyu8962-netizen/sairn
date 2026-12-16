# 各语言的禁用写法清单

工作包 F 交付物 2。每种非英语语言一个文件，文件名是语言代号：`zh-Hans.json`、`zh-Hant.json`、`ja.json`、`es.json`、`fr.json`、`hi.json`、`ar.json`、`ko.json`、`de.json`。清单由 Codex 起草，Claude 对照官网规划第 9 节的规则原文逐条核对后放进这个目录（2026-11-29，九种语言各 29 条）；核对时改过的条目在 `why` 里写了「Claude 核对：…」，拿不准的写了「拿不准：…」，汇总见上一级的 `README.md`。测试用的最小清单在 `tests/fixtures/content-rules/locales/`。

```json
{ "locale": "ja", "source": "谁起草、对照了什么、哪天",
  "entries": [ { "id": "ja.r5.max-leverage", "rule": "R5", "pattern": "最大レバレッジ", "flags": "u",
                 "positive": ["应命中的例子"], "negative": ["不应命中的例子"], "why": "为什么" } ] }
```

- `rule` 取 `R2`、`R3`、`R5`、`R9`、`R12`、`withdrawn`（已撤回的产品主张）、`latency`（延迟数字）。
- `pattern` 是 JavaScript 正则的源码，`flags` 只能用 `i`、`m`、`s`、`u`、`v`，不能用 `g`、`y`、`d`。不靠空格分词的语言（中文、日语、韩语）不要用 `\b`；有词形变化的语言（阿拉伯语、印地语、西班牙语、法语、德语）把变化形式写进模式。
- `positive`、`negative` 各至少一条。加载时逐条核对：缺文件、格式错、多出或缺少字段、正则编译不过、正例不命中、反例命中，检查器都以退出码 2 停下（`scripts/content-rules/locale-lists.mjs`）。
- 正式清单要覆盖上面七个规则代号中的每一个；`src/i18n/ui/` 里出现某种语言的词典时，这种语言必须有清单（`tests/locale-rule-lists.test.mjs`）。
- 清单的内容计入 `rulesVersion`：改动任何一条，旧的核验记录不再作数。
- **条目编号和规则钉在清单之外**（第 1 轮返工）：`tests/fixtures/content-rules/locale-list-snapshot.json` 记着每份清单每一条的 `id`、`rule` 和一个违规例句，测试要求清单的条目和它逐条相同，并把例句独立地植入干净稿、要求由那一条查出；`tests/fixtures/content-rules/review-cases.json` 是第 1 轮评审的违规例句和不该命中的正常写法。删掉、改号或改规则都会失败，要改就同时改这两个文件。
- 不再有「同句有禁止词就放行」的例外（R12 的 VPN 全称和代理绕过，2026-11-29 定），测试会查出这种写法。
- 这个目录在 `src/` 之外，现有的源码测试不扫描它，所以清单里可以写禁用的词。
