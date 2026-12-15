import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { chromium } from "@playwright/test";

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MOTION_HTML_PATH = resolve(REPOSITORY_ROOT, "brand/tools/Sairn-Motion-Library-v1.3.html");
const STUDIO_HTML_PATH = resolve(REPOSITORY_ROOT, "brand/tools/Sairn-Share-Studio-v1.3.html");
const MOTION_JS_PATH = resolve(REPOSITORY_ROOT, "brand/loader/sairn-motion.js");
const MOTION_README_PATH = resolve(REPOSITORY_ROOT, "brand/loader/README.md");

const MOTION_HTML = readFileSync(MOTION_HTML_PATH, "utf8");
const STUDIO_HTML = readFileSync(STUDIO_HTML_PATH, "utf8");

function loadStudioModules() {
	const scriptMatch = /<script>([\s\S]*?)<\/script>\s*<\/body>/i.exec(STUDIO_HTML);
	assert.ok(scriptMatch, "Share Studio script bundle must exist");
	const source = scriptMatch[1].replace(/load\('\/lib\/studio\.js'\);\}\)\(\);$/, "return load;})()");
	const loader = vm.runInNewContext(source, {
		Intl,
		URL,
		Map,
		Set,
		Array,
		Object,
		Number,
		String,
		Boolean,
		Math,
		JSON,
		Error,
		RangeError,
		TypeError,
	});
	return {
		defaults: loader("/lib/defaults.js"),
		format: loader("/lib/format.js"),
		model: loader("/lib/model.js"),
		render: loader("/lib/render.js"),
		tokens: loader("/lib/tokens.js"),
	};
}

test("exported sairn-motion.js loads safely under ESM and enforces size, phase, decorative and immutability rules", async () => {
	const previous = globalThis.SairnMotion;
	delete globalThis.SairnMotion;
	try {
		await import(`${pathToFileURL(MOTION_JS_PATH).href}?t=${Date.now()}`);
		const motion = globalThis.SairnMotion;
		assert.equal(typeof motion?.renderMotion, "function");

		// Reject invalid/injected size values
		for (const bad of ['10" onload="alert(1)', 0, -4, Number.NaN, Number.POSITIVE_INFINITY, "24"]) {
			assert.throws(() => motion.renderMotion("page-loading", { size: bad }), RangeError);
			assert.throws(() => motion.renderGlyph("success", { size: bad }), RangeError);
		}

		// Non-square motions keep their aspect ratio when size is supplied
		assert.match(motion.renderMotion("progress", { size: 200 }), /width="200" height="10"/);
		assert.match(motion.renderMotion("skeleton", { size: 320 }), /width="320" height="160"/);

		// decorative: true omits <title> while non-decorative keeps it
		assert.equal(motion.renderMotion("page-loading", { decorative: true }).includes("<title>"), false);
		assert.equal(motion.renderGlyph("success", { decorative: true }).includes("<title>"), false);
		assert.equal(motion.renderMotion("page-loading", { decorative: false }).includes("<title>"), true);

		// Prototype keys throw RangeError in both phase lookup helpers
		assert.throws(() => motion.motionForPhase("toString"), RangeError);
		assert.throws(() => motion.glyphForPhase("toString"), RangeError);
		assert.throws(() => motion.glyphForPhase("constructor"), RangeError);
		assert.equal(motion.glyphForPhase("idle"), null);
		assert.equal(motion.glyphForPhase("confirmed"), "success");

		// Mutating motionTokens().themes must not affect subsequent renders
		const tokens = motion.motionTokens();
		tokens.themes["on-dark"].signal = "#123456";
		assert.equal(motion.renderMotion("page-loading", { theme: "on-dark" }).includes("#123456"), false);
	} finally {
		if (previous === undefined) delete globalThis.SairnMotion;
		else globalThis.SairnMotion = previous;
	}
});

test("exported sairn-motion.js still works under CommonJS module.exports", () => {
	const source = readFileSync(MOTION_JS_PATH, "utf8");
	const cjsModule = { exports: {} };
	vm.runInNewContext(source, { module: cjsModule, exports: cjsModule.exports, globalThis: {} });
	assert.equal(typeof cjsModule.exports.renderMotion, "function");
	assert.equal(typeof cjsModule.exports.renderGlyph, "function");
});

test("Motion Library README and UI cover static glyphs, mono preview, trailing newline, and pause-safe replay", () => {
	const readme = readFileSync(MOTION_README_PATH, "utf8");
	assert.match(readme, /glyphs\/<外观>\/static\/<符号>\.svg/);
	assert.match(readme, /glyphs\/<外观>\/16\/static\/<符号>\.svg/);
	assert.match(MOTION_HTML, /\.srm\.srm-reset \.srm-anim\{animation:none!important\}/);
	assert.match(MOTION_HTML, /pauseBtn\.disabled = reduced;/);
	assert.match(MOTION_HTML, /panel\('mono', '单色 · currentColor'\)/);
	assert.match(MOTION_HTML, /JSON\.stringify\(motionTokens\(\), null, 2\) \+ '\\n'/);
});

test("Data, trade, and result motions (04-13) are decoupled from the logo mark and keep concentric status geometry", () => {
	const source = readFileSync(MOTION_JS_PATH, "utf8");
	const cjsModule = { exports: {} };
	vm.runInNewContext(source, { module: cjsModule, exports: cjsModule.exports, globalThis: {} });
	const motion = cjsModule.exports;

	// Only brand-intro and page-loading embed the full srm-mark
	for (const id of ["brand-intro", "page-loading"]) {
		assert.equal(motion.renderMotion(id, { theme: "on-dark" }).includes("srm-mark"), true, `${id} keeps srm-mark`);
	}

	// Data motions (04-06) are frameless pure graphics without srm-mark
	for (const id of ["ai-analyzing", "data-syncing", "reconnecting"]) {
		for (const theme of ["on-dark", "on-light", "mono"]) {
			const svg = motion.renderMotion(id, { theme });
			assert.equal(svg.includes("srm-mark"), false, `${id} (${theme}) must not embed srm-mark`);
		}
	}

	// Trade in-progress motions (07-09) use concentric hollow rings centred at (512, 512)
	for (const id of ["wallet-awaiting", "submitting", "awaiting-result"]) {
		for (const theme of ["on-dark", "on-light", "mono"]) {
			for (const reducedMotion of [false, true]) {
				const svg = motion.renderMotion(id, { theme, reducedMotion });
				assert.equal(svg.includes("srm-mark"), false, `${id} (${theme}) must not embed srm-mark`);
				assert.match(svg, /<circle class="" cx="512" cy="512" r="307" fill="none" stroke="[^"]+" stroke-width="58"\/>/);
			}
		}
	}

	// Submitting uses neutral colour in both motion and glyph (never success colour for in-flight loop)
	assert.match(motion.renderMotion("submitting", { theme: "on-dark" }), /stroke="#A5BFBC"/);
	assert.match(motion.renderMotion("submitting", { theme: "on-light" }), /stroke="#536C70"/);
	assert.match(motion.renderGlyph("submitting", { theme: "on-dark" }), /stroke="#A5BFBC"/);
	assert.match(motion.renderGlyph("submitting", { theme: "on-light" }), /stroke="#536C70"/);

	// Result motions (10-13) use concentric filled badges centred at (512, 512)
	for (const id of ["success", "error", "cancelled", "unknown"]) {
		for (const theme of ["on-dark", "on-light", "mono"]) {
			for (const reducedMotion of [false, true]) {
				const svg = motion.renderMotion(id, { theme, reducedMotion });
				assert.equal(svg.includes("srm-mark"), false, `${id} (${theme}) must not embed a shrunk logo mark`);
				if (theme === "mono") {
					assert.match(svg, /<circle class="srm-anim srm-token" cx="512" cy="512" r="307" fill="none" stroke="currentColor" stroke-width="58"\/>/);
				} else {
					assert.match(svg, /<circle class="srm-anim srm-token" cx="512" cy="512" r="336" fill="#[0-9A-F]{6}"\/>/);
				}
			}
		}
	}

	const successSvg = motion.renderMotion("success", { theme: "on-dark" });
	assert.match(successSvg, /d="M363 512 L463 612 L661 414"/);
	assert.match(successSvg, /stroke-dasharray:424/);
});

test("Share Studio token template never draws a fabricated chart when demo is false and validates series endpoint", () => {
	const { defaults, model, render } = loadStudioModules();
	const card = defaults.createDefault("token");
	card.demo = false;
	card.source = "Hyperliquid";
	card.date = "2026.12.08 · 08:00 UTC";
	card.title = "ETH 观察";
	card.subtitle = "简短副标题";
	card.insight = "简短观察。";
	assert.equal(model.validateCard(card).length, 0);

	for (const format of ["portrait", "square", "story", "landscape"]) {
		const { svg } = render.layoutCard(card, { format, preview: false });
		assert.equal(svg.includes("area-tk"), false, `token demo=false should not draw fake chart in ${format}`);
	}

	// Real series whose endpoint mismatches price must fail validation for token too
	card.price = 5000;
	card.series = [100, 110, 120];
	assert.ok(model.validateCard(card).some((msg) => msg.includes("价格须等于趋势序列的最后一个点")));
});

test("Share Studio preserves drafts across the real editor's save and reload cycle", async (t) => {
	const browser = await chromium.launch();
	t.after(() => browser.close());
	const page = await browser.newPage();
	page.setDefaultTimeout(5000);
	await page.goto(pathToFileURL(STUDIO_HTML_PATH).href);
	const initial = await page.evaluate(() => window.SairnStudio.getState());
	const token = {
		...initial.cards.token,
		demo: false,
		source: "Hyperliquid",
		date: "2026.12.08",
		title: "旧稿",
		price: 3,
		series: [1, 2],
	};
	const key = "sairn.share-studio.v2";
	const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
	const title = page.locator("#field-title");
	const price = page.locator("#field-price");
	const status = page.locator("#save-status");
	const select = (id) => page.locator(`#template-nav [data-template="${id}"]`).click();

	for (const version of [1, 2]) {
		await t.test(`v${version} keeps an editable price mismatch without accepting it for export`, async () => {
			const draft = structuredClone(initial);
			draft.version = version;
			draft.selected = "token";
			draft.cards.token = { ...token, unexpected: "drop me" };
			draft.cards.trade = { ...initial.cards.invite };
			draft.cards.update = null;
			draft.cards.market = { ...token, template: "market" };
			await page.evaluate((draft) => {
				localStorage.removeItem("sairn.share-studio.v1");
				localStorage.removeItem("sairn.share-studio.v2");
				localStorage.setItem(`sairn.share-studio.v${draft.version}`, JSON.stringify(draft));
			}, draft);
			await page.reload();
			assert.equal(await title.inputValue(), token.title);
			assert.equal(await price.inputValue(), "3");
			const { cards } = await saved();
			assert.deepEqual(cards.token, token);
			assert.deepEqual(cards.trade, initial.cards.trade);
			assert.deepEqual(cards.update, initial.cards.update);
			assert.deepEqual(cards.market, initial.cards.market);
			assert.match(await page.locator('[data-msg="price"]').textContent(), /最后一个点（2）.*JSON/);
			assert.equal(await page.locator("#canvas-wrap.is-stale").isVisible(), true);
			assert.match(await status.textContent(), /未通过校验的修改不会保存/);
			for (const id of ["export-png", "export-svg"]) assert.ok(await page.locator(`#${id}`).isDisabled());
			await page.locator("#export-json").click();
			assert.match(await page.locator("#toast").textContent(), /最后一个点/);

			await select("market");
			await title.fill("另一张卡");
			await page.reload();
			assert.equal(await title.inputValue(), "另一张卡");
			assert.deepEqual((await saved()).cards.token, token);
			await select("token");
			await price.fill("2");
			await page.reload();
			assert.deepEqual((await saved()).cards.token, { ...token, price: 2 });
			assert.ok(await page.locator("#export-svg").isEnabled());
			assert.match(await status.textContent(), /草稿已保存/);
		});
	}

	await t.test("invalid edits stay in memory with a warning until fixed, even across templates", async () => {
		await select("market");
		const before = (await saved()).cards.market;
		await price.fill("");
		await title.fill("编辑中");
		assert.match(await status.textContent(), /不会保存/);
		await select("trade");
		await title.fill("已修改的复盘");
		assert.match(await status.textContent(), /不会保存/);
		const { cards } = await saved();
		assert.deepEqual(cards.market, before);
		assert.equal(cards.trade.title, "已修改的复盘");
		await select("market");
		assert.equal(await price.inputValue(), "");
		await price.fill("0");
		assert.match(await status.textContent(), /不会保存/);
		assert.deepEqual((await saved()).cards.market, before);
		await price.fill("4");
		await page.reload();
		assert.equal(await title.inputValue(), "编辑中");
		assert.equal(await price.inputValue(), "4");
		assert.match(await status.textContent(), /草稿已保存/);
	});

	await t.test("storage recovery retries the most recent valid edit even if the card now has errors", async () => {
		await select("market");
		const before = (await saved()).cards.market;
		const write = await page.evaluateHandle(() => {
			const original = Storage.prototype.setItem;
			Storage.prototype.setItem = () => {
				throw new DOMException("Full", "QuotaExceededError");
			};
			return original;
		});
		await title.fill("存储不足时的修改");
		assert.match(await status.textContent(), /存储不可用/);
		assert.deepEqual((await saved()).cards.market, before);
		await price.fill("");
		await page.evaluate((write) => {
			Storage.prototype.setItem = write;
		}, write);
		await select("trade");
		await title.fill("存储恢复");
		assert.match(await status.textContent(), /不会保存/);
		await page.reload();
		assert.equal(await title.inputValue(), "存储恢复");
		assert.deepEqual((await saved()).cards.market, { ...before, title: "存储不足时的修改" });
	});

	await t.test("an image-free fallback does not discard another pending card's full snapshot", async () => {
		const png = await page.evaluate(() => {
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 1;
			return canvas.toDataURL();
		});
		const attach = async () => {
			await page.locator("#image-file").setInputFiles({
				name: "card.png",
				mimeType: "image/png",
				buffer: Buffer.from(png.split(",")[1], "base64"),
			});
			await page.locator("#image-clear").waitFor();
		};
		await select("update");
		await attach();
		const before = (await saved()).cards.update;
		assert.equal(before.image.src, png);
		await title.fill("");
		await select("announcement");
		await page.evaluate(() => {
			const write = Storage.prototype.setItem;
			Storage.prototype.setItem = function (key, value) {
				const { cards } = JSON.parse(value);
				if (cards.update.image && cards.announcement.image) throw new DOMException("Full", "QuotaExceededError");
				return write.call(this, key, value);
			};
		});
		await attach();
		assert.match(await status.textContent(), /配图.*未保存/);
		assert.equal((await saved()).cards.update.image, null);
		await page.locator("#image-clear").click();
		assert.doesNotMatch(await status.textContent(), /配图/);
		await page.reload();
		assert.deepEqual((await saved()).cards.update, before);
	});
});

test("Share Studio rejects mismatched token prices in both single-card and workspace imports", () => {
	const { defaults, model } = loadStudioModules();
	const cards = defaults.createDefaults();
	Object.assign(cards.token, {
		demo: false,
		source: "Hyperliquid",
		date: "2026.12.08",
		price: 3,
		series: [1, 2],
	});
	assert.throws(() => model.decodeWorkspaceImport({ data: cards.token }), /最后一个点/);
	assert.throws(() => model.decodeWorkspaceImport({ cards }), /最后一个点/);
});

test("Share Studio trade template reports hero and cell overflows and formats zero/leverage consistently", () => {
	const { defaults, format, render } = loadStudioModules();

	// Zero and sub-cent values avoid +$0.00 / -$0.00
	assert.equal(format.signedMoney(0), "$0.00");
	assert.equal(format.signedMoney(-0.001), "$0.00");
	assert.equal(format.signedMoney(0.001), "$0.00");
	assert.equal(format.signedMoney(12.34), "+$12.34");
	assert.equal(format.signedMoney(-12.34), "−$12.34");

	// Tiny positive PnL/ROE that rounds to 0.00% / $0.00 must render in neutral text color, not green
	const tiny = defaults.createDefault("trade");
	tiny.trade.entry = 10000;
	tiny.trade.exit = 10000.001;
	tiny.trade.quantity = 1;
	tiny.trade.leverage = 3.25;
	tiny.trade.fees = 0;
	tiny.trade.funding = 0;
	const tinySvg = render.layoutCard(tiny, { format: "portrait", appearance: "brand", preview: false }).svg;
	assert.match(tinySvg, />3\.25×</);
	assert.match(tinySvg, /fill="#F4F8F4" data-figure="true"[^>]*>0\.00%</);
	assert.match(tinySvg, /净盈亏<\/text><text[^>]*fill="#F4F8F4"[^>]*>\$0\.00</);

	// Oversized hero PnL must emit both overflow issue and data-truncated="true"
	const hugeHero = defaults.createDefault("trade");
	hugeHero.heroMetric = "pnl";
	hugeHero.trade.entry = 100000000;
	hugeHero.trade.exit = 200000000;
	hugeHero.trade.quantity = 10000;
	const heroRes = render.layoutCard(hugeHero, { format: "landscape", preview: false });
	assert.ok(heroRes.issues.some((i) => i.field === "heroMetric" && i.kind === "overflow"));
	assert.match(heroRes.svg, /data-field="heroMetric" data-truncated="true"/);

	// Oversized cell value (fees) must also emit a layoutCard overflow issue
	const hugeFees = defaults.createDefault("trade");
	hugeFees.trade.fees = 123456789012;
	const feesRes = render.layoutCard(hugeFees, { format: "portrait", preview: false });
	assert.ok(feesRes.issues.some((i) => i.kind === "overflow"));
});

test("Share Studio checks landscape left-column height, aligns header with anchor=end, and uses canonical viewBoxes", () => {
	const { defaults, render } = loadStudioModules();

	const tallLandscape = defaults.createDefault("token");
	tallLandscape.title = "第一行很长主标题\n第二行很长主标题\n第三行很长主标题\n第四行主标题";
	tallLandscape.subtitle = "第一行副标题内容测试长度表现\n第二行副标题内容测试长度表现\n第三行副标题内容测试长度表现";
	const res = render.layoutCard(tallLandscape, { format: "landscape", preview: false });
	assert.ok(res.issues.some((i) => i.field === "layout" && i.kind === "overflow"));

	const marketSvg = render.layoutCard(defaults.createDefault("market"), { format: "portrait", preview: false }).svg;
	assert.match(marketSvg, /viewBox="90 75 1244 330"/);
	assert.match(marketSvg, /text-anchor="end" letter-spacing="2\.5">MARKET INSIGHT<\/text>/);

	const annSvg = render.layoutCard(defaults.createDefault("announcement"), { format: "portrait", preview: false }).svg;
	assert.match(annSvg, /viewBox="290 183\.592 472 631"/);
});

test("Share Studio UI escapes dynamic unit text, avoids clipping, scopes license header, and uses theme PNG fill", () => {
	assert.match(STUDIO_HTML, /<span class="ss-count">\$\{esc\(o\.unit\)\}<\/span>/);
	assert.match(STUDIO_HTML, /\.ss-stage\{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:auto\}/);
	assert.match(STUDIO_HTML, /ctx\.fillStyle = \(options\.appearance \?\? 'brand'\) === 'paper' \? '#F5F4EE' : '#0A3038'/);
	assert.match(STUDIO_HTML, /Third-party license notices: the Apache License 2\.0 and MIT notices below apply/);
	assert.equal(STUDIO_HTML.includes("choiceOnRaised"), false);
	assert.equal(STUDIO_HTML.includes("lockupLight"), false);
});
