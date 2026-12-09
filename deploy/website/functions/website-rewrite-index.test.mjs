import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const directory = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(directory, "website-rewrite-index.js"), "utf8");
const { handler } = vm.runInNewContext(`${source}\n({ handler })`, {});

function rewrite(uri, querystring = {}) {
	const request = { method: "GET", uri, querystring, headers: { host: { value: "sairn.ai" } }, cookies: {} };
	return handler({ request });
}

test("directory paths with or without a trailing slash resolve to their index.html", () => {
	assert.equal(rewrite("/").uri, "/index.html");
	assert.equal(rewrite("/risk").uri, "/risk/index.html");
	assert.equal(rewrite("/risk/").uri, "/risk/index.html");
	assert.equal(rewrite("/ja").uri, "/ja/index.html");
	assert.equal(rewrite("/markets/openai/").uri, "/markets/openai/index.html");
});

test("files keep their path", () => {
	for (const uri of [
		"/index.html",
		"/404.html",
		"/favicon.ico",
		"/robots.txt",
		"/sitemap-index.xml",
		"/og-website-1200x630.png",
		"/_astro/index.B1c2D3e4.css",
		"/_astro/ibm-plex-sans.woff2",
	]) {
		assert.equal(rewrite(uri).uri, uri);
	}
});

test("the request is returned, not a response, and keeps its query string", () => {
	const result = rewrite("/risk", { ref: { value: "x" } });
	assert.equal(result.method, "GET");
	assert.deepEqual(result.querystring, { ref: { value: "x" } });
	assert.equal(result.statusCode, undefined);
});

test("the function stays within the CloudFront Functions JavaScript subset", () => {
	assert.doesNotMatch(source, /\b(?:let|const|class|import|export|async|await)\b|=>/);
	assert.ok(Buffer.byteLength(source, "utf8") < 10240);
});
