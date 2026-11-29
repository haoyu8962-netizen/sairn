// The ordinary build once the first market page is released (review of the integration branch, 2026-11-29: D's
// blocker and B's important 4; B's minor 1; B's important 2): in a copy of the website (market-config-copy.mjs), the
// ledger gets the first release the plan gives BTC in English, and src/content/blog/ its first post,
// review-entry.md, from the existing template. Then the ordinary `astro build` runs in the copy, and there the built
// tests of the button rules, the market pages, B's site checks and the learn pages run and must pass, none skipped:
// the ETH row of /markets/, which has no page of its own and links into the terminal, failed the button test as
// "directory_eth is not a .btn"; the English footer listed two "Markets" links; the blog post failed the
// registered-HTML check. The build and the tests read and write the copy's own .release/.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { findAll, normalizedText, parseHtml } from "./built/html.mjs";
import { copyOfWebsite, release } from "./market-config-copy.mjs";

const DIST_TESTS = ["tests/built/buttons.test.mjs", "tests/built/markets.test.mjs", "tests/built/i18n-site.test.mjs", "tests/built/learn-no-fixtures.test.mjs"];

function run(args, cwd) {
	const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" };
	for (const name of Object.keys(env)) if (name.startsWith("WEBSITE_") || name === "NODE_TEST_CONTEXT") delete env[name];
	return new Promise((done) => {
		const child = spawn(process.execPath, args, { cwd, env });
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("close", (status) => done({ status, output }));
	});
}

const POST = `---
title: "Review entry"
description: "A first post written from the existing template."
date: 2026-11-28
---

A first post.
`;

test("the first market release and the first blog post: the ordinary build passes the button, market, site and learn checks", async () => {
	const { root, website } = copyOfWebsite();
	try {
		await release(website, ["BTC"], ["en"]);
		mkdirSync(join(website, "src/content/blog"), { recursive: true });
		writeFileSync(join(website, "src/content/blog/review-entry.md"), POST);
		const build = await run(["--input-type=module", "-e", 'const { build } = await import("astro"); await build({ logLevel: "error" }); process.exit(0);'], website);
		assert.equal(build.status, 0, build.output.slice(-3000));
		const dist = join(website, "dist");
		assert.ok(existsSync(join(dist, "markets/btc/index.html")), "BTC's page is built");
		assert.ok(existsSync(join(dist, "blog/review-entry/index.html")), "the post is built");
		// The ETH row: no page of its own, a table link into the terminal marked as such, not a .btn.
		const directory = parseHtml(readFileSync(join(dist, "markets/index.html"), "utf8"));
		const eth = findAll(directory, (element) => element.name === "a" && /utm_content=directory_eth(?:&|$)/.test(element.attrs.href ?? ""));
		assert.equal(eth.length, 1);
		assert.ok("data-directory-link" in eth[0].attrs);
		// One "Markets" in the header and one in the footer, both to /markets/ (B minor 1).
		for (const file of ["index.html", "markets/index.html", "terms/index.html"]) {
			const document = parseHtml(readFileSync(join(dist, file), "utf8"));
			for (const part of ["header", "footer"]) {
				const region = findAll(document, (element) => element.name === part)[0];
				const markets = findAll(region, (element) => element.name === "a" && normalizedText(element) === "Markets").map((element) => element.attrs.href);
				assert.deepEqual(markets, ["/markets/"], `${file} ${part}`);
			}
		}
		const tests = await run(["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test", ...DIST_TESTS], website);
		assert.equal(tests.status, 0, tests.output.slice(-4000));
		assert.match(tests.output, /ℹ fail 0/);
		assert.match(tests.output, /ℹ skipped 0/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
