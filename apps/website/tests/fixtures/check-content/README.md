# 内容检查器的夹具

`scripts/check-content.mjs`（共用契约第 9 节）的测试夹具，工作包 E 和本地研究仓库的流水线测试用同一组。

| 夹具 | 命令（在仓库根目录执行） | 标准输出 |
|---|---|---|
| 普通稿 | `node apps/website/scripts/check-content.mjs --type learn apps/website/tests/fixtures/check-content/normal/en.md` | `normal.expected.json` |
| 带 `--facts` 的高风险稿 | `node apps/website/scripts/check-content.mjs --type learn --facts apps/website/tests/fixtures/check-content/high-risk/facts.json apps/website/tests/fixtures/check-content/high-risk/en.md` | `high-risk.expected.json` |
| 没有表的问答 | `node apps/website/scripts/check-content.mjs --type market-qa apps/website/tests/fixtures/check-content/qa/en.json` | `qa.expected.json` |

- 三条命令的退出码都是 0。
- 标准输出里的 `rulesVersion` 在夹具里写成占位符 `<rulesVersion>`：它是规则定义的指纹，任何一条规则（含各语言的禁用写法清单）变了它就变，所以夹具不钉具体的值。比较时把实际输出的 `rulesVersion` 换成占位符，或只核对它是 64 位小写十六进制。其余字段逐字相同，`tests/check-content.test.mjs` 钉着。
- `file` 是命令行上传入的路径原样。
- `high-risk/en.md` 的 front matter 里没有任何高风险规则，判为高风险只因为核查表里有关键事实；不带 `--facts` 时它是 `normal`、`no-facts`。
- `normal/ja.md`、`normal/zh-hans.md` 是 `normal/en.md` 的夹具译文。单元测试配合 `tests/fixtures/content-rules/locales/` 下的夹具清单用它们；正式清单 2026-11-29 起在 `scripts/content-rules/locales/`，直接用命令检查它们（带或不带 `--against normal/en.md`）退出 0。
- 第三轮（2026-11-29）起检查器先用 Astro 的 Markdown 处理器渲染正文再检查（`scripts/content-rules/README.md`），三份标准输出不变，`rulesVersion` 变了。
