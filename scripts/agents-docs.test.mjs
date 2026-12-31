import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkAgentsDocs } from "./agents-docs.mjs";

const NOW = new Date("2027-01-10T00:00:00Z");
const HEADER = "> 核对于：2027-01-01 · 线上版本：`cloudfront-2027-01-01-p9`\n";
const README = `# Status\n\n${HEADER}\n[facts](facts.md#第一节-规则) [adr](../adr/0001-a.md) ADR 0001 \`apps/a.ts\` \`docs/agents/\`\n`;

function check(t, changes = {}, now = NOW) {
	const root = mkdtempSync(join(tmpdir(), "agents-docs-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const files = {
		"apps/a.ts": "",
		"docs/adr/0001-a.md": "# A\n",
		"docs/agents/README.md": README,
		"docs/agents/facts.md": "# Facts\n\n> 核对于：2027-01-01\n\n## 第一节 规则\n",
		"docs/work-memory/sessions/2026-12-01-cloudfront-release-p8.md": "",
		"docs/work-memory/sessions/2027-01-01-cloudfront-release-p9.md": "",
		...changes,
	};
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return checkAgentsDocs(root, now);
}

test("accepts consistent pages", (t) => {
	assert.deepEqual(check(t), { errors: [], warnings: [] });
});

const failures = [
	["a missing linked file", README.replace("0001-a.md", "0001-b.md"), /missing file: \.\.\/adr\/0001-b\.md/],
	["a missing heading", README.replace("#第一节-规则", "#第二节"), /missing heading: facts\.md#第二节/],
	["a missing code path", README.replace("apps/a.ts", "apps/b.ts"), /missing path: apps\/b\.ts/],
	["an unknown ADR number", README.replace("ADR 0001", "ADR 0002"), /missing ADR 0002/],
	["a link out of the repository", README.replace("../adr/0001-a.md", "../../../x.md"), /leaves the repository/],
	["no check date", README.replace("核对于", "写于"), /needs a "> 核对于/],
	["an impossible check date", README.replace("2027-01-01 ·", "2027-13-01 ·"), /needs a "> 核对于/],
	["an outdated live release", README.replace("p9", "p8"), /says p8 is live, the newest release record is p9/],
	["no live release", README.replace("线上版本", "版本"), /needs "线上版本/],
	["a status page that is too long", README + "\n".repeat(150) + "end\n", /the limit is 150/],
];

for (const [name, readme, expected] of failures) {
	test(`rejects ${name}`, (t) => {
		const { errors } = check(t, { "docs/agents/README.md": readme });
		assert.equal(errors.length, 1, errors.join("\n"));
		assert.match(errors[0], expected);
	});
}

test("compares release numbers as numbers", (t) => {
	const { errors } = check(t, { "docs/work-memory/sessions/2027-01-05-cloudfront-release-p10.md": "" });
	assert.match(errors.join("\n"), /newest release record is p10/);
});

test("accepts an older live release only when it names the release it was rolled back from", (t) => {
	const rolledBack = (from) => README.replace("p9`", `p8\`（从 p${from} 回滚）`);
	assert.deepEqual(check(t, { "docs/agents/README.md": rolledBack(9) }).errors, []);
	assert.equal(check(t, { "docs/agents/README.md": rolledBack(7) }).errors.length, 1);
});

test("only warns when the last check is old", (t) => {
	const { errors, warnings } = check(t, {}, new Date("2027-02-15T00:00:00Z"));
	assert.deepEqual(errors, []);
	assert.equal(warnings.length, 2);
});
