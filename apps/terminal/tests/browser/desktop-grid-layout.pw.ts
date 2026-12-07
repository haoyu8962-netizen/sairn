import { expect, type Page, test } from "@playwright/test";
import { contrastRatio } from "../../src/lib/tests/harness/color-contrast";
import { type CtaReading, ctaLabelInkPixels, type PaintedCta, paintedCta, readCtaLocator } from "./cta-contrast";
import {
	borderAllowances,
	CTA_ALLOWED,
	CTA_PROTECTED,
	describeFinding,
	PAINT_PROPERTIES,
	pendingPaintAnimations,
	SCROLL_ALLOWED,
	SCROLL_PROTECTED,
	SCROLLBAR_PSEUDO_PROTECTED,
	type StyleRuleAllowance,
	styleRuleOffenders,
} from "./style-guards";

type PanelBounds = { top: number; bottom: number; left: number; right: number; height: number; width: number };

async function bounds(page: Page): Promise<Record<string, PanelBounds>> {
	return page.locator("[data-panel]").evaluateAll((panels) =>
		Object.fromEntries(
			panels.map((panel) => {
				const rect = panel.getBoundingClientRect();
				return [
					panel.getAttribute("data-panel"),
					{
						top: rect.top,
						bottom: rect.bottom,
						left: rect.left,
						right: rect.right,
						height: rect.height,
						width: rect.width,
					},
				];
			}),
		),
	);
}

function stackedGaps(rects: Record<string, PanelBounds>) {
	return [
		rects.chart.bottom - rects.tradingInterface.bottom,
		rects.accountTable.top - rects.chart.bottom - 3,
		rects.marketData.top - rects.chart.bottom - 3,
		rects.accountInfo.top - rects.marketData.bottom - 3,
		rects.tradingInterface.left - rects.chart.right - 3,
		rects.marketData.left - rects.tradingInterface.left,
		rects.accountInfo.left - rects.tradingInterface.left,
		rects.accountTable.right - rects.chart.right,
	];
}

function sideBySideGaps(rects: Record<string, PanelBounds>) {
	return [
		rects.chart.bottom - rects.marketData.bottom,
		rects.chart.bottom - rects.tradingInterface.bottom,
		rects.accountTable.top - rects.accountInfo.top,
		rects.accountTable.bottom - rects.accountInfo.bottom,
		rects.accountTable.top - rects.chart.bottom - 3,
	];
}

async function expectAligned(page: Page) {
	const stacked = (page.viewportSize()?.width ?? 0) <= 1420;
	await expect
		.poll(async () => {
			const rects = await bounds(page);
			const gaps = stacked ? stackedGaps(rects) : sideBySideGaps(rects);
			return Math.max(...gaps.map((gap) => Math.abs(gap)));
		})
		.toBeLessThanOrEqual(1);
	const rects = Object.values(await bounds(page));
	for (let index = 0; index < rects.length; index++) {
		for (const second of rects.slice(index + 1)) {
			const first = rects[index];
			expect(
				first.right <= second.left ||
					second.right <= first.left ||
					first.bottom <= second.top ||
					second.bottom <= first.top,
			).toBe(true);
		}
	}
}

async function dragHandle(page: Page, panel: string, handle: string, dx: number, dy: number) {
	const target = page.locator(`[data-panel="${panel}"] .react-resizable-handle-${handle}`);
	await target.scrollIntoViewIfNeeded();
	const rect = await target.boundingBox();
	if (!rect) throw new Error("Missing resize handle");
	const x = rect.x + rect.width / 2;
	const y = rect.y + rect.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + dx, y + dy, { steps: 8 });
	await page.mouse.up();
}

const runtimeErrors: string[] = [];

test.beforeEach(async ({ page }) => {
	runtimeErrors.length = 0;
	page.on("pageerror", (error) => runtimeErrors.push(error.message));
	await page.setViewportSize({ width: 1545, height: 1391 });
	await page.goto("/desktop-grid-layout.html");
	await expect(page.locator('[data-panel="chart"]')).toBeVisible();
});

test.afterEach(() => expect(runtimeErrors).toEqual([]));

test("keeps trading geometry fixed while account content adapts across breakpoints", async ({ page }) => {
	await expectAligned(page);
	const initial = await bounds(page);
	const mounts = await page
		.locator("[data-mount-id]")
		.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-mount-id")));
	await page.getByRole("button", { name: "Expand trade" }).click();
	await expect
		.poll(() => page.locator('[data-slot="fixture-trade-scroll"]').evaluate((element) => element.scrollHeight))
		.toBe(850);
	expect(await bounds(page)).toEqual(initial);
	await expectAligned(page);
	await page.getByRole("button", { name: "Expand account" }).click();
	await expect.poll(async () => (await bounds(page)).accountInfo.height).toBeGreaterThan(729);
	await expectAligned(page);
	await page.getByRole("button", { name: "Contract content" }).click();
	await expect.poll(async () => (await bounds(page)).accountInfo.height).toBe(initial.accountInfo.height);
	await expect.poll(async () => (await bounds(page)).tradingInterface.height).toBe(initial.tradingInterface.height);
	for (const width of [1001, 1280, 1420, 1421, 1545]) {
		await page.setViewportSize({ width, height: 1391 });
		await expectAligned(page);
	}
	expect(
		await page
			.locator("[data-mount-id]")
			.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-mount-id"))),
	).toEqual(mounts);
});

test("resizes the shared area in both directions and restores user geometry without saving stretched content", async ({
	page,
}) => {
	const initial = await bounds(page);
	await dragHandle(page, "chart", "s", 0, 132);
	await expect.poll(async () => (await bounds(page)).chart.height).toBeGreaterThan(initial.chart.height + 90);
	await expectAligned(page);
	const expanded = await bounds(page);
	await dragHandle(page, "chart", "s", 0, -99);
	await expect.poll(async () => (await bounds(page)).chart.height).toBeLessThan(expanded.chart.height - 60);
	await expectAligned(page);
	const resized = await bounds(page);
	await page.getByRole("button", { name: "Expand trade" }).click();
	await expect
		.poll(() => page.locator('[data-slot="fixture-trade-scroll"]').evaluate((element) => element.scrollHeight))
		.toBe(850);
	expect(await bounds(page)).toEqual(resized);
	await page.reload();
	await expectAligned(page);
	await expect.poll(async () => (await bounds(page)).chart.height).toBe(resized.chart.height);
	await dragHandle(page, "chart", "e", -97, 0);
	await expect.poll(async () => (await bounds(page)).chart.width).toBeLessThan(resized.chart.width - 60);
	await expectAligned(page);
	const narrowed = await bounds(page);
	await page.reload();
	await expectAligned(page);
	await expect.poll(async () => (await bounds(page)).chart.width).toBe(narrowed.chart.width);
	await dragHandle(page, "chart", "e", 97, 0);
	await expectAligned(page);
	await expect.poll(async () => (await bounds(page)).chart.width).toBe(resized.chart.width);
});

test("stacks the right column at the medium breakpoint and resizes its boundaries independently", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1316, height: 1391 });
	await expectAligned(page);
	const initial = await bounds(page);
	expect(initial.tradingInterface.top).toBeLessThan(initial.marketData.top);
	expect(initial.marketData.top).toBeLessThan(initial.accountInfo.top);
	expect(Math.abs(initial.tradingInterface.height - 676.8)).toBeLessThanOrEqual(1);
	expect(Math.abs(initial.marketData.height - 670.2)).toBeLessThanOrEqual(1);
	expect(Math.abs(initial.accountTable.height - 459)).toBeLessThanOrEqual(1);
	expect(Math.abs(initial.tradingInterface.width - initial.marketData.width)).toBeLessThanOrEqual(1);
	expect(Math.abs(initial.chart.width - initial.accountTable.width)).toBeLessThanOrEqual(1);
	expect(initial.chart.width / initial.tradingInterface.width).toBeGreaterThan(2.4);
	await page.getByRole("button", { name: "Expand account" }).click();
	await expect.poll(async () => (await bounds(page)).accountInfo.height).toBeGreaterThan(729);
	await expectAligned(page);
	expect(Math.abs((await bounds(page)).accountTable.height - initial.accountTable.height)).toBeLessThanOrEqual(1);
	await page.getByRole("button", { name: "Contract content" }).click();
	await expect.poll(async () => (await bounds(page)).accountInfo.height).toBe(initial.accountInfo.height);
	await dragHandle(page, "chart", "s", 0, 66);
	await expect.poll(async () => (await bounds(page)).chart.height).toBeGreaterThan(initial.chart.height + 40);
	await expectAligned(page);
	const taller = await bounds(page);
	const initialOffset = initial.tradingInterface.height - initial.chart.height;
	expect(Math.abs(taller.tradingInterface.height - taller.chart.height - initialOffset)).toBeLessThanOrEqual(1);
	expect(Math.abs(taller.marketData.height - initial.marketData.height)).toBeLessThanOrEqual(1);
	await dragHandle(page, "marketData", "s", 0, 66);
	await expect.poll(async () => (await bounds(page)).marketData.height).toBeGreaterThan(taller.marketData.height + 40);
	await expectAligned(page);
	const deeperBook = await bounds(page);
	expect(Math.abs(deeperBook.chart.height - taller.chart.height)).toBeLessThanOrEqual(1);
	expect(Math.abs(deeperBook.accountTable.height - taller.accountTable.height)).toBeLessThanOrEqual(1);
	await dragHandle(page, "chart", "e", -95, 0);
	await expect.poll(async () => (await bounds(page)).chart.width).toBeLessThan(deeperBook.chart.width - 60);
	await expectAligned(page);
	const narrowed = await bounds(page);
	expect(narrowed.tradingInterface.width).toBeGreaterThan(deeperBook.tradingInterface.width + 60);
	await page.reload();
	await expectAligned(page);
	const restored = await bounds(page);
	expect(Math.abs(restored.chart.width - narrowed.chart.width)).toBeLessThanOrEqual(1);
	expect(Math.abs(restored.chart.height - narrowed.chart.height)).toBeLessThanOrEqual(1);
	expect(Math.abs(restored.marketData.height - narrowed.marketData.height)).toBeLessThanOrEqual(1);
	await page.setViewportSize({ width: 1545, height: 1391 });
	await expectAligned(page);
	expect((await bounds(page)).marketData.top).toBeLessThan((await bounds(page)).accountTable.top);
});

function readCta(page: Page, name: string): Promise<CtaReading> {
	return readCtaLocator(page.locator(`[data-cta="${name}"]`));
}

/** The longest delay plus duration among the button's computed transitions, in milliseconds. */
function transitionTime(page: Page, name: string) {
	return page.locator(`[data-cta="${name}"]`).evaluate((button) => {
		const style = getComputedStyle(button);
		const seconds = (value: string) =>
			value.split(",").map((part) => {
				const trimmed = part.trim();
				return trimmed.endsWith("ms") ? Number.parseFloat(trimmed) / 1000 : Number.parseFloat(trimmed);
			});
		const durations = seconds(style.transitionDuration);
		const delays = seconds(style.transitionDelay);
		const count = Math.max(durations.length, delays.length);
		let longest = 0;
		for (let index = 0; index < count; index += 1) {
			const total = (durations[index % durations.length] ?? 0) + (delays[index % delays.length] ?? 0);
			longest = Math.max(longest, total);
		}
		return Math.ceil(longest * 1000);
	});
}

async function readSettledCta(page: Page, name: string): Promise<CtaReading> {
	await page.waitForTimeout((await transitionTime(page, name)) + 50);
	let previous = await readCta(page, name);
	for (let attempt = 0; attempt < 20; attempt += 1) {
		await page.waitForTimeout(60);
		const next = await readCta(page, name);
		if (JSON.stringify(next) === JSON.stringify(previous)) return next;
		previous = next;
	}
	throw new Error(`${name} did not settle`);
}

const PLACEHOLDER_PROTECTED = ["background*", "opacity", "border*"];
// Rules other than the placeholder's own classes that may set its fill, opacity or border.
const PLACEHOLDER_RULE = ".desktop-terminal-grid > .react-grid-placeholder";
const RESET_BORDER: Record<string, string> = { color: "currentcolor", style: "solid", width: "0px" };
const PLACEHOLDER_ALLOWED: StyleRuleAllowance[] = [
	...borderAllowances(
		"*",
		"document/base",
		(property) => (property.startsWith("border-image-") ? "initial" : RESET_BORDER[property.split("-").at(-1) as string]),
		"the Tailwind reset in @layer base (`border: 0 solid`)",
	),
	...borderAllowances(
		"*",
		"document/base",
		() => "border-color: var(--stroke-weak)",
		"the shared default border colour in @layer base",
	).filter((entry) => entry.property.endsWith("-color")),
	...borderAllowances(
		PLACEHOLDER_RULE,
		"document/components",
		() => "border: 1px solid var(--action)",
		"the application's own placeholder rule in styles.css @layer components",
	),
	...[
		["background-color", "var(--fill-weak)"],
		["opacity", "0.45"],
	].map(([property, value]) => ({
		selector: PLACEHOLDER_RULE,
		property,
		source: "document/components",
		value,
		reason: "the application's own placeholder rule in styles.css @layer components",
	})),
	...[
		["background-color", "red"],
		...["attachment", "clip", "image", "origin", "position-x", "position-y", "repeat", "size"].map((part) => [
			`background-${part}`,
			"initial",
		]),
		["opacity", "0.2"],
	].map(([property, value]) => ({
		selector: ".react-grid-item.react-grid-placeholder",
		property,
		source: "document/vendor",
		value,
		reason: "react-grid-layout's own placeholder (`background: red; opacity: 0.2`), imported into @layer vendor below components",
	})),
];
/** Opens the styles fixture with the theme stored the way the application stores it, and checks the root. */
async function openStylesFixture(page: Page, theme: "light" | "dark", query = "") {
	await page.addInitScript((storedTheme) => {
		localStorage.setItem("global-settings-v2", JSON.stringify({ version: 4, state: { theme: storedTheme } }));
	}, theme);
	await page.goto(`/desktop-grid-styles.html${query}`);
	await expect
		.poll(() =>
			page.evaluate(() => [...document.documentElement.classList].filter((name) => name === "light" || name === "dark")),
		)
		.toEqual([theme]);
	expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
		await probeColor(page, "var(--bg-base)"),
	);
}

function probeColor(page: Page, value: string) {
	return page.evaluate((cssValue) => {
		const probe = document.createElement("div");
		probe.style.backgroundColor = cssValue;
		document.body.append(probe);
		const color = getComputedStyle(probe).backgroundColor;
		probe.remove();
		return color;
	}, value);
}

for (const theme of ["light", "dark"] as const) {
	for (const width of [1440, 1100, 1001]) {
		test(`styles the resize placeholder and handles with application tokens (${theme}, ${width}px)`, async ({ page }) => {
			await page.setViewportSize({ width, height: 1000 });
			await openStylesFixture(page, theme);
			const chart = page.locator('[data-panel="chart"]');
			await expect(chart).toBeVisible();
			const layerOrder = await page.evaluate(() => {
				const order: string[] = [];
				const visit = (rules: CSSRuleList) => {
					for (const rule of Array.from(rules)) {
						const names: string[] = [];
						if (rule instanceof CSSLayerStatementRule) names.push(...rule.nameList);
						if (rule instanceof CSSLayerBlockRule) names.push(rule.name);
						for (const name of names) if (!order.includes(name)) order.push(name);
						if (rule instanceof CSSImportRule && rule.styleSheet) visit(rule.styleSheet.cssRules);
						if (rule instanceof CSSMediaRule && matchMedia(rule.media.mediaText).matches) visit(rule.cssRules);
						if (rule instanceof CSSSupportsRule && CSS.supports(rule.conditionText)) visit(rule.cssRules);
						if (rule instanceof CSSContainerRule) visit(rule.cssRules);
					}
				};
				for (const sheet of Array.from(document.styleSheets)) visit(sheet.cssRules);
				return order;
			});
			expect(layerOrder.filter((name) => ["base", "vendor", "components", "utilities"].includes(name))).toEqual([
				"base",
				"vendor",
				"components",
				"utilities",
			]);
			const grid = page.locator(".desktop-terminal-grid");
			expect(await grid.evaluate((element) => getComputedStyle(element).position)).toBe("relative");
			expect(await grid.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
			const handle = chart.locator(".react-resizable-handle").first();
			const geometry = await handle.evaluate((element) => {
				const style = getComputedStyle(element);
				const after = getComputedStyle(element, "::after");
				return {
					position: style.position,
					width: style.width,
					height: style.height,
					opacity: style.opacity,
					cursor: style.cursor,
					afterContent: after.content,
					afterBorderColor: after.borderRightColor,
					afterBorderWidth: after.borderRightWidth,
					afterOpacity: after.opacity,
				};
			});
			const strokeStrong = await probeColor(page, "var(--stroke-strong)");
			expect(geometry).toMatchObject({
				position: "absolute",
				width: "20px",
				height: "20px",
				opacity: "1",
				afterContent: '""',
				afterBorderColor: strokeStrong,
				afterBorderWidth: "2px",
				afterOpacity: "0",
			});
			expect(geometry.cursor).toMatch(/-resize$/);
			expect(geometry.afterBorderColor).not.toBe("rgba(0, 0, 0, 0.4)");
			await chart.hover();
			await expect.poll(() => handle.evaluate((element) => getComputedStyle(element, "::after").opacity)).toBe("0.8");

			const box = await handle.boundingBox();
			if (!box) throw new Error("Missing resize handle");
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await page.mouse.down();
			await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2 - 40, { steps: 6 });
			const placeholder = page.locator(".react-grid-placeholder");
			await expect(placeholder).toHaveCount(1);
			const reading = await placeholder.evaluate((element) => {
				const style = getComputedStyle(element);
				return {
					background: style.backgroundColor,
					backgroundImage: style.backgroundImage,
					border: style.borderTopColor,
					opacity: style.opacity,
				};
			});
			const border = await placeholder.evaluate((element) => {
				const style = getComputedStyle(element);
				return ["Top", "Right", "Bottom", "Left"].map((side) => [
					style.getPropertyValue(`border-${side.toLowerCase()}-style`),
					style.getPropertyValue(`border-${side.toLowerCase()}-width`),
				]);
			});
			const placeholderRules = await styleRuleOffenders(placeholder, {
				properties: PLACEHOLDER_PROTECTED,
				allowed: PLACEHOLDER_ALLOWED,
			});
			const resizing = await chart.evaluate((element) => element.classList.contains("resizing"));
			await page.mouse.up();
			expect(resizing).toBe(true);
			expect(reading).toEqual({
				background: await probeColor(page, "var(--fill-weak)"),
				backgroundImage: "none",
				border: await probeColor(page, "var(--action)"),
				opacity: "0.45",
			});
			expect(reading.background).not.toBe("rgb(255, 0, 0)");
			expect(border).toEqual([
				["solid", "1px"],
				["solid", "1px"],
				["solid", "1px"],
				["solid", "1px"],
			]);
			expect(placeholderRules.map(describeFinding)).toEqual([]);
		});
	}

	for (const width of [1600, 390]) {
	test(`keeps every disabled trading CTA readable at rest, under hover and while pressed (${theme}, ${width}px)`, async ({
		page,
	}) => {
		test.setTimeout(180_000);
		await page.setViewportSize({ width, height: 1000 });
		await openStylesFixture(page, theme, "?cta");
		await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
		await expect(page.locator("[data-cta-samples]")).toHaveCount(4);
		const findings: string[] = [];
		const readings: string[] = [];
		for (const background of ["surface", "modal"]) {
			for (const direction of ["ltr", "rtl"]) {
				const sample = page.locator(`[data-cta-samples="${background}-${direction}"]`);
				expect(await sample.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
					await probeColor(page, `var(--bg-${background === "surface" ? "raised" : "modal"})`),
				);
				for (const variant of ["buy", "sell", "cyan", "restricted"]) {
					for (const size of ["desktop", "mobile"]) {
						const name = `${background}-${direction}-${variant}-${size}`;
						const enabled = paintedCta(await readCta(page, `${name}-enabled`));
						const disabledButton = page.locator(`[data-cta="${name}-disabled"]`);
						const states: Record<string, PaintedCta> = { rest: paintedCta(await readCta(page, `${name}-disabled`)) };
						if ((await ctaLabelInkPixels(page, disabledButton, states.rest.fill)) === 0) {
							findings.push(`${name} disabled rest label has no ink pixels`);
						}
						for (const finding of await styleRuleOffenders(disabledButton, {
							properties: CTA_PROTECTED,
							allowed: CTA_ALLOWED,
						})) {
							findings.push(`${name} ${describeFinding(finding)}`);
						}
						await disabledButton.hover();
						for (const animation of await pendingPaintAnimations(disabledButton, PAINT_PROPERTIES)) {
							findings.push(`${name} hover animates ${animation.properties.join(",")} on ${animation.element} (${animation.kind})`);
						}
						states.hover = paintedCta(await readSettledCta(page, `${name}-disabled`));
						await page.mouse.down();
						for (const animation of await pendingPaintAnimations(disabledButton, PAINT_PROPERTIES)) {
							findings.push(`${name} press animates ${animation.properties.join(",")} on ${animation.element} (${animation.kind})`);
						}
						states.active = paintedCta(await readSettledCta(page, `${name}-disabled`));
						await page.mouse.up();
						await page.mouse.move(0, 0);
						for (const [state, painted] of Object.entries(states)) {
							readings.push(`${name} ${state}: ${painted.ratio.toFixed(3)}:1 (opacity ${painted.opacity})`);
							if (painted.ratio < 4.5) findings.push(`${name} disabled ${state} text ${painted.ratio.toFixed(3)}:1`);
						}
						if (variant !== "restricted" && contrastRatio(states.rest.fill, enabled.fill) < 1.1) {
							findings.push(`${name} disabled fill matches the enabled fill`);
						}
					}
				}
			}
		}
		const enabledBuy = page.locator('[data-cta="surface-ltr-buy-desktop-enabled"]');
		await enabledBuy.hover();
		expect((await readSettledCta(page, "surface-ltr-buy-desktop-enabled")).buttonLayers.at(-1)?.opacity).toBe(0.9);
		await page.mouse.down();
		expect((await readSettledCta(page, "surface-ltr-buy-desktop-enabled")).buttonLayers.at(-1)?.opacity).toBe(0.8);
		await page.mouse.move(0, 0);
		await page.mouse.up();
		console.info(readings.filter((line) => line.includes("-ltr-") && line.includes("-desktop ")).join("\n"));
		expect(findings).toEqual([]);
	});
	}
}

for (const theme of ["light", "dark"] as const) {
	test(`keeps the registered horizontal strips free of any rule that shows their scrollbar (${theme})`, async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await openStylesFixture(page, theme, "?scroll");
		const findings: string[] = [];
		for (const sample of ["favorites", "market-overview", "account-header"]) {
			const scrollers = await page.locator(`[data-scroll-sample="${sample}"]`).evaluate((section) => {
				const found = [section, ...section.querySelectorAll("*")].filter((element) => {
					const overflow = getComputedStyle(element).overflowX;
					return overflow === "auto" || overflow === "scroll";
				});
				for (const [index, element] of found.entries()) element.setAttribute("data-scroll-strip", String(index));
				return found.length;
			});
			expect(scrollers, `${sample} horizontal scrollers`).toBe(1);
			const strip = page.locator(`[data-scroll-sample="${sample}"] [data-scroll-strip]`);
			await expect(strip).toHaveCount(1);
			await expect(strip).toBeVisible();
			const reading = await strip.evaluate((element: HTMLElement) => ({
				scrollbarWidth: getComputedStyle(element).scrollbarWidth,
				webkitScrollbarDisplay: getComputedStyle(element, "::-webkit-scrollbar").display,
				overflows: element.scrollWidth > element.clientWidth,
			}));
			expect(reading, sample).toEqual({ scrollbarWidth: "none", webkitScrollbarDisplay: "none", overflows: true });
			for (const finding of [
				...(await styleRuleOffenders(strip, { properties: SCROLL_PROTECTED, allowed: SCROLL_ALLOWED })),
				...(await styleRuleOffenders(strip, {
					properties: SCROLLBAR_PSEUDO_PROTECTED,
					pseudo: "::-webkit-scrollbar",
					allowed: SCROLL_ALLOWED,
				})),
			]) {
				findings.push(`${sample}: ${describeFinding(finding)}`);
			}
		}
		expect(findings).toEqual([]);
	});
}

test("the style-rule guard reads nested declarations, layers, adopted sheets and exact values", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await openStylesFixture(page, "light", "?cta");
	const button = page.locator('[data-cta="surface-ltr-buy-desktop-disabled"]');
	await expect(button).toHaveCount(1);
	const guard = () => styleRuleOffenders(button, { properties: CTA_PROTECTED, allowed: CTA_ALLOWED });
	expect(await guard()).toEqual([]);
	const nestedType = await page.evaluate(() => {
		const style = document.createElement("style");
		style.dataset.guardProbe = "";
		style.textContent = [
			'[data-cta="surface-ltr-buy-desktop-disabled"] { &:hover { color: rgb(1, 2, 3); } opacity: 0.31; }',
			".guard-probe-unrelated { &:hover { color: rgb(1, 2, 3); } opacity: 0.32; }",
			"@layer base { * { opacity: 0.33; } button { color: red; } }",
			"button { opacity: 1; }",
			'[data-cta="surface-ltr-buy-desktop-disabled"] { -webkit-text-fill-color: rgb(7, 8, 9); }',
		].join("\n");
		document.head.append(style);
		const sheet = new CSSStyleSheet();
		sheet.replaceSync('[data-cta="surface-ltr-buy-desktop-disabled"] { background-color: rgb(4, 5, 6); }');
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		const first = (style.sheet as CSSStyleSheet).cssRules[0] as CSSStyleRule;
		return first.cssRules[1]?.constructor.name;
	});
	expect(nestedType).toBe("CSSNestedDeclarations");
	expect((await guard()).map(describeFinding).sort()).toEqual(
		[
			'[data-cta="surface-ltr-buy-desktop-disabled"] sets opacity: 0.31 (document)',
			':is([data-cta="surface-ltr-buy-desktop-disabled"]):hover sets color: rgb(1, 2, 3) (document)',
			'[data-cta="surface-ltr-buy-desktop-disabled"] sets background-color: rgb(4, 5, 6) (adopted)',
			"* sets opacity: 0.33 (document/base)",
			"button sets color: red (document/base)",
			"button sets opacity: 1 (document)",
			'[data-cta="surface-ltr-buy-desktop-disabled"] sets -webkit-text-fill-color: rgb(7, 8, 9) (document)',
		].sort(),
	);
	await page.evaluate(() => {
		document.querySelector("style[data-guard-probe]")?.remove();
		document.adoptedStyleSheets = [];
	});
	expect(await guard()).toEqual([]);
	await page.evaluate(() => {
		const style = document.createElement("style");
		style.dataset.guardProbe = "";
		style.textContent = "@keyframes guard-probe-fill { to { -webkit-text-fill-color: white; } }";
		document.head.append(style);
		const section = document.querySelector('[data-cta-samples="surface-ltr"]') as HTMLElement;
		section.style.animation = "guard-probe-fill 1s 60s both";
	});
	const onSection = (await pendingPaintAnimations(button, PAINT_PROPERTIES, 0)).filter((found) => found.element === "section");
	expect(onSection).toEqual([
		{ element: "section", kind: "CSSAnimation", properties: ["-webkit-text-fill-color"], playState: "running" },
	]);
});

test("reads a CTA label with the style model and refuses what it cannot read", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await openStylesFixture(page, "light", "?cta");
	await page.evaluate(() => {
		const probes: Record<string, [string, string]> = {
			"group": ["background: rgb(255, 255, 255)", '<button style="background: rgb(0, 0, 0)"><span style="background: rgb(50, 50, 50); color: rgb(190, 190, 190); opacity: 0.7">Place order</span></button>'],
			"two-groups": ["background: rgb(255, 255, 255)", '<button style="background: rgb(0, 0, 0)"><span style="background: rgb(50, 50, 50); opacity: 0.8"><span style="background: rgb(52, 52, 52); color: rgb(254, 254, 254); opacity: 0.625">Place order</span></span></button>'],
			"child-fill": ["background: rgb(255, 255, 255)", '<button style="background: rgb(56, 56, 56)"><span style="background: rgb(72, 72, 72); color: rgb(200, 200, 200); opacity: 0.5">Place order</span></button>'],
			"hidden-only": ["background: rgb(255, 255, 255)", '<button style="background: rgb(0, 0, 0); color: white"><span hidden>Place order</span></button>'],
			"transparent-only": ["background: rgb(255, 255, 255)", '<button style="background: rgb(0, 0, 0); color: white"><span style="opacity: 0">Place order</span></button>'],
			"hidden-beside": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black">Place order<span style="display: none; color: white">a</span><span style="visibility: hidden; color: white">b</span><span style="font-size: 0; color: white">c</span><span style="opacity: 0; color: white">d</span></button>'],
			"svg-title": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black"><svg width="10" height="10"><title>white title</title></svg>Place order</button>'],
			"aria-hidden": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black"><span aria-hidden="true" style="color: rgb(250, 250, 250)">+</span>Place order</button>'],
			"text-fill": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black; -webkit-text-fill-color: white">Place order</button>'],
			"clip-text": ["background: rgb(255, 255, 255)", '<button style="background-color: rgb(0, 0, 0); -webkit-background-clip: text; background-clip: text; color: black">Place order</button>'],
			"label-image": ["background: rgb(255, 255, 255)", '<button style="background-color: rgb(198, 207, 217); background-image: linear-gradient(black, black); color: black">Place order</button>'],
			"surface-image": ["background-color: rgb(255, 255, 255); background-image: linear-gradient(black, black)", '<button style="background: rgba(198, 207, 217, 0.5); color: rgba(0, 9, 51, 0.65)">Place order</button>'],
			"translucent-surface": ["background: rgb(255, 255, 255); opacity: 0.9", '<button style="background: rgb(255, 255, 255); color: black">Place order</button>'],
			"surface-clip": ["background: rgb(255, 255, 255); -webkit-background-clip: text; background-clip: text", '<button style="background: transparent; color: black">Place order</button>'],
			"contents-opacity": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black"><span style="display: contents; opacity: 0">Place order</span></button>'],
			"contents-clip": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black"><span style="display: contents; background-color: red; -webkit-background-clip: text; background-clip: text">Place order</span></button>'],
			"contents-image": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black"><span style="display: contents; background-image: linear-gradient(red, blue)">Place order</span></button>'],
			"color-syntax": ["background: rgb(255, 255, 255)", '<button style="background: rgb(255, 255, 255); color: black">Place order<span style="color: color(srgb 1 0 0 / 0)">d</span></button>'],
			"text-outside": ["background: rgb(255, 255, 255); padding: 8px 260px", '<button style="position: relative; width: 120px; height: 32px; background: rgb(255, 255, 255); border: 2px solid black; color: black"><span style="position: absolute; left: -200px; top: 0">Place</span><span style="position: absolute; left: 160px; top: 0">order</span></button>'],
		};
		for (const [name, [surface, markup]] of Object.entries(probes)) {
			const host = document.createElement("div");
			host.dataset.paintProbe = name;
			host.setAttribute("style", `${surface}; padding: 4px`);
			host.innerHTML = markup;
			document.body.append(host);
		}
	});
	const probe = (name: string) => readCtaLocator(page.locator(`[data-paint-probe="${name}"] button`));
	// Pixel references, each the contrast of the grey glyph and fill pixels of a headless Chromium screenshot,
	// tolerance 0.005: "group" 133 / 35 (round-5 review, finding 2); "two-groups" 141 / 40 and "child-fill"
	// 128 / 64, read from these exact elements when this test was written (the round-6 review read 142 / 41 and
	// 128 / 64 from its own two-layer and child-fill probes).
	expect(paintedCta(await probe("group")).ratio).toBeCloseTo(4.259, 2);
	expect(paintedCta(await probe("two-groups")).ratio).toBeCloseTo(4.442, 2);
	expect(paintedCta(await probe("child-fill")).ratio).toBeCloseTo(2.625, 2);
	await expect(probe("hidden-only")).rejects.toThrow("The CTA has no painted label text");
	await expect(probe("transparent-only")).rejects.toThrow("The CTA has no painted label text");
	expect((await probe("hidden-beside")).labels.map((label) => label.text)).toEqual(["Place order"]);
	expect(paintedCta(await probe("hidden-beside")).ratio).toBeCloseTo(21, 0);
	expect((await probe("svg-title")).labels.map((label) => label.text)).toEqual(["Place order"]);
	expect((await probe("aria-hidden")).labels.map((label) => label.text)).toEqual(["+", "Place order"]);
	expect(paintedCta(await probe("aria-hidden")).ratio).toBeLessThan(1.1);
	expect(paintedCta(await probe("text-fill")).ratio).toBeCloseTo(1, 1);
	await expect(probe("clip-text")).rejects.toThrow("A label drawn through background-clip: text");
	await expect(probe("label-image")).rejects.toThrow("A background image under the label");
	await expect(probe("surface-image")).rejects.toThrow("The surface behind the CTA has a background image");
	await expect(probe("translucent-surface")).rejects.toThrow("An element at or above the surface is translucent");
	await expect(probe("surface-clip")).rejects.toThrow("The surface behind the CTA is drawn through background-clip: text");
	expect((await probe("contents-opacity")).labels.map((label) => label.text)).toEqual(["Place order"]);
	expect(paintedCta(await probe("contents-opacity")).ratio).toBeCloseTo(21, 0);
	expect(paintedCta(await probe("contents-clip")).ratio).toBeCloseTo(21, 0);
	expect(paintedCta(await probe("contents-image")).ratio).toBeCloseTo(21, 0);
	const colorSyntax = await probe("color-syntax");
	expect(() => paintedCta(colorSyntax)).toThrow("Unsupported CSS color: color(srgb 1 0 0 / 0)");
	const outside = page.locator('[data-paint-probe="text-outside"] button');
	expect(await ctaLabelInkPixels(page, outside, paintedCta(await probe("text-outside")).fill)).toBe(0);
});
