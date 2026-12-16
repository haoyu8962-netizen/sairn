// Integration round 3, independent gate (feat/site-wave2-integration at 3984082c, 2026-11-30). The round's list
// (handoff of the research repository, 第二波交接日志 §8) names the known limitations that this round writes down
// instead of fixing, "in the checker's and the developer docs". Every one of them was in scripts/content-rules/README.md
// (已知局限) or docs/publication-interface.md (§9) except work package D's three market-page rules (R5's fee-factor
// exemption before digit normalisation, R5's `.5×` and multiples inside data-fee-factor, R10's localised hard-coded
// dates), which only the work-memory task record held. This test failed on a copy of 3984082c for those three and
// pins every entry of the list to its document.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The text of the section that starts at `heading` (a whole heading line) and runs to the next heading of its level. */
function section(file, heading) {
	const text = readFileSync(resolve(WEBSITE_ROOT, file), "utf8");
	const start = text.split("\n").findIndex((line) => line === heading);
	assert.notEqual(start, -1, `${file} has no heading ${heading}`);
	const level = heading.match(/^#+/)[0];
	const lines = text.split("\n").slice(start + 1);
	const end = lines.findIndex((line) => line.startsWith(`${level} `));
	return (end === -1 ? lines : lines.slice(0, end)).join("\n");
}

const CHECKER = section("scripts/content-rules/README.md", "## 已知局限");
const INTERFACE = section("docs/publication-interface.md", "## 9 已知局限（集成分支第 3 轮返工，2026-11-30）");

test("every known limitation of round 3's list is written in the checker's README or the publication interface", () => {
	const checker = {
		"style tricks such as position: fixed": "position: fixed",
		"half-width katakana voiced marks": "ﾚﾊﾞﾚｯｼﾞ",
		"full-width contract codes": "ｘｙｚ：Ｑ",
		"the template id scanner's upper-case ID spread": '{...{ ID: "x" }}',
		"&#123;&#1234; refused": "&#123;&#1234;",
		"malformed anchors": "{#bad{nest}",
		"headings in block quotes": "> ### Detail {#detail}",
		"a lone CR's line numbers": "单独的 CR",
		"numbers spelt out": "eight hours",
		"undefined reference links": "[Reference][missing]",
		"esmEntry()'s export conditions": "esmEntry()",
		"/terms/#%ZZ throws": "/terms/#%ZZ",
		// Work package D's three, missing before this gate.
		"R5's fee-factor exemption before digit normalisation": "×٠.١",
		"R5's .5× and multiples inside data-fee-factor": "Leverage: .5×.",
		"R10's localised hard-coded dates": "２０２８-１０-０２",
	};
	const missing = Object.entries(checker).filter(([, needle]) => !CHECKER.includes(needle)).map(([name]) => name);
	assert.deepEqual(missing, [], "scripts/content-rules/README.md, 已知局限");
	const publication = {
		"build-steps rewriting a registered page": "build-steps/",
		"the plan's signal race": "plan-build-*",
		"--out into dist/": "--out dist/plan.json",
		"the fixture inventory's top level only": "fixtures: [null, {}, 17]",
	};
	const missingInterface = Object.entries(publication).filter(([, needle]) => !INTERFACE.includes(needle)).map(([name]) => name);
	assert.deepEqual(missingInterface, [], "docs/publication-interface.md §9");
});
