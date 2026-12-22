import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { relatedTests } from "./related-tests.mjs";

function fixture(t, files) {
	const root = mkdtempSync(join(tmpdir(), "related-tests-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return root;
}

const FILES = {
	"packages/ui/package.json": '{ "name": "@sairn/ui" }',
	"packages/ui/src/button.tsx": "export const Button = 1;",
	"apps/terminal/src/lib/price.ts": "export const price = 1;",
	"apps/terminal/src/components/row.tsx": 'import { price } from "@/lib/price";\nexport const Row = price;',
	"apps/terminal/src/components/form.tsx": 'import { Button } from "@sairn/ui";\nconst Lazy = () => import("./row");',
	"apps/terminal/src/lib/tests/price.test.ts": 'import { price } from "../price";',
	"apps/terminal/src/lib/tests/row.test.tsx": 'const { Row } = await vi.importActual<typeof import("x")>("@/components/row");',
	"apps/terminal/src/lib/tests/form.test.tsx": 'import "@/components/form";',
	"apps/terminal/src/lib/tests/source.test.ts": 'read("components/row.tsx");',
	"apps/terminal/src/lib/tests/other.test.ts": "export {};",
};

test("selects tests through relative, alias, dynamic and package imports, nearest first", (t) => {
	const root = fixture(t, FILES);
	assert.deepEqual(relatedTests(root, ["apps/terminal/src/lib/price.ts"]), [
		"src/lib/tests/price.test.ts",
		"src/lib/tests/row.test.tsx",
		"src/lib/tests/form.test.tsx",
	]);
	assert.deepEqual(relatedTests(root, ["packages/ui/src/button.tsx"]), ["src/lib/tests/form.test.tsx"]);
	assert.deepEqual(relatedTests(root, ["apps/terminal/src/lib/tests/other.test.ts"]), ["src/lib/tests/other.test.ts"]);
	assert.deepEqual(relatedTests(root, ["docs/README.md"]), []);
});

test("selects tests that name a changed file as text, and tests that still reach a deleted one", (t) => {
	const root = fixture(t, FILES);
	assert.equal(relatedTests(root, ["apps/terminal/src/components/row.tsx"]).includes("src/lib/tests/source.test.ts"), true);
	rmSync(join(root, "apps/terminal/src/components/row.tsx"));
	assert.deepEqual(relatedTests(root, ["apps/terminal/src/components/row.tsx"]), [
		"src/lib/tests/row.test.tsx",
		"src/lib/tests/source.test.ts",
		"src/lib/tests/form.test.tsx",
	]);
});
