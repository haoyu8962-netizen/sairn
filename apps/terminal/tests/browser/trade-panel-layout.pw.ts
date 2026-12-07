import { expect, type Page, test } from "@playwright/test";

async function panelHeight(page: Page) {
	return page.locator('[data-panel="tradingInterface"]').evaluate((element) => element.getBoundingClientRect().height);
}

async function geometry(page: Page) {
	return page.locator("[data-panel]").evaluateAll((panels) => ({
		height: document.documentElement.scrollHeight,
		panels: panels.map((panel) => {
			const rect = panel.getBoundingClientRect();
			return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width, height: rect.height };
		}),
	}));
}

async function settleLayout(page: Page) {
	await page.evaluate(
		() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
	);
}

async function expectFooterAtBottom(page: Page) {
	await page.locator('[data-slot="trade-panel-body"]').evaluate((element) => {
		element.scrollTop = element.scrollHeight;
	});
	await expect
		.poll(async () =>
			page.locator('[data-panel="tradingInterface"]').evaluate((panel) => {
				const top = panel.querySelector('[data-slot="trade-panel-fields"]')?.getBoundingClientRect();
				const footer = panel.querySelector('[data-slot="trade-panel-footer"]');
				const lastRow = footer?.lastElementChild?.lastElementChild?.lastElementChild;
				if (!top || !footer || !lastRow) throw new Error("Missing trade panel sections");
				const fees = lastRow.getBoundingClientRect();
				const bounds = panel.getBoundingClientRect();
				const footerBounds = footer.getBoundingClientRect();
				return Math.max(
					Math.abs(bounds.bottom - fees.bottom - 12),
					Math.abs(footerBounds.bottom - bounds.bottom),
					Math.max(0, top.bottom - footerBounds.top),
				);
			}),
		)
		.toBeLessThanOrEqual(1);
}

async function expectFieldsReachable(page: Page) {
	const outerScroll = await page.evaluate(() => scrollY);
	await page.locator('[data-slot="trade-panel-body"]').evaluate((element) => {
		const lastField = element.querySelector('input[aria-label="Last field"]');
		if (!lastField) throw new Error("Missing last field");
		element.scrollTop += lastField.getBoundingClientRect().top - element.getBoundingClientRect().top;
	});
	expect(
		await page.locator('[data-slot="trade-panel-fields"]').evaluate((element) => getComputedStyle(element).overflowY),
	).not.toMatch(/auto|scroll/);
	await expect(page.getByRole("textbox", { name: "Last field", exact: true })).toBeInViewport();
	await page.getByRole("textbox", { name: "Last field", exact: true }).focus();
	await expect(page.getByRole("textbox", { name: "Last field", exact: true })).toBeFocused();
	await page.getByRole("textbox", { name: "Last field", exact: true }).press("Tab");
	await expect(page.getByRole("button", { name: "Connect Wallet", exact: true })).toBeFocused();
	expect(await page.evaluate(() => scrollY)).toBe(outerScroll);
}

const runtimeErrors: string[] = [];

test.beforeEach(async ({ page }) => {
	runtimeErrors.length = 0;
	page.on("pageerror", (error) => runtimeErrors.push(error.message));
});

test.afterEach(() => expect(runtimeErrors).toEqual([]));

for (const width of [1001, 1238, 1740]) {
	test(`keeps every panel stable through order-type and feedback changes at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 1305 });
		await page.goto("/trade-panel-layout.html");
		await expect(page.getByText("Fees", { exact: true })).toBeVisible();
		await expectFooterAtBottom(page);
		const initial = await geometry(page);
		const savedLayout = await page.evaluate(() => localStorage.getItem("trade-desktop-grid-layout-v12"));
		const lastField = await page.getByRole("textbox", { name: "Last field", exact: true }).elementHandle();
		for (const mode of ["limit", "market", "limit", "tall", "market", "limit"]) {
			await page.getByRole("button", { name: mode, exact: true }).click();
			await settleLayout(page);
			expect(await geometry(page)).toEqual(initial);
			await expectFooterAtBottom(page);
			await expectFieldsReachable(page);
			if (mode === "limit") await page.getByRole("textbox", { name: "Limit price", exact: true }).fill("100");
		}
		expect(await lastField?.evaluate((element) => element.isConnected)).toBe(true);
		await expect(page.getByRole("textbox", { name: "Limit price", exact: true })).toHaveValue("100");
		await page.getByRole("button", { name: "Toggle feedback", exact: true }).click();
		await settleLayout(page);
		expect(await geometry(page)).toEqual(initial);
		await expectFooterAtBottom(page);
		await page.getByRole("button", { name: "Connect Wallet", exact: true }).click();
		await expect(page.getByRole("status", { name: "Connection requests" })).toHaveText("1");
		expect(await page.evaluate(() => localStorage.getItem("trade-desktop-grid-layout-v12"))).toBe(savedLayout);
	});
}

test("keeps all controls reachable when requested-action feedback exceeds the panel height", async ({ page }) => {
	await page.setViewportSize({ width: 1238, height: 1305 });
	await page.goto("/trade-panel-layout.html");
	await expectFooterAtBottom(page);
	const initial = await geometry(page);
	await page.getByRole("button", { name: "tall", exact: true }).click();
	await page.getByRole("button", { name: "Toggle long feedback", exact: true }).click();
	await settleLayout(page);
	expect(await geometry(page)).toEqual(initial);
	await expectFieldsReachable(page);
	const body = page.locator('[data-slot="trade-panel-body"]');
	await body.evaluate((element) => {
		element.scrollTop = element.scrollHeight;
	});
	await expect(page.getByText("Fees", { exact: true })).toBeInViewport();
	await page.getByRole("button", { name: "Connect Wallet", exact: true }).click();
	await expect(page.getByRole("status", { name: "Connection requests" })).toHaveText("1");
	expect(await geometry(page)).toEqual(initial);
	await page.getByRole("button", { name: "Toggle long feedback", exact: true }).click();
	await page.getByRole("button", { name: "market", exact: true }).click();
	await expectFooterAtBottom(page);
	expect(await geometry(page)).toEqual(initial);
});

test("keeps fees at the bottom through manual grid expansion, contraction and reload", async ({ page }) => {
	await page.setViewportSize({ width: 1740, height: 1305 });
	await page.goto("/trade-panel-layout.html");
	await expectFooterAtBottom(page);
	const initial = await panelHeight(page);
	async function resize(dy: number) {
		const handle = page.locator('[data-panel="chart"] .react-resizable-handle-s');
		await handle.scrollIntoViewIfNeeded();
		const rect = await handle.boundingBox();
		if (!rect) throw new Error("Missing resize handle");
		const x = rect.x + rect.width / 2;
		const y = rect.y + rect.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x, y + dy, { steps: 8 });
		await page.mouse.up();
	}
	await resize(165);
	await expect.poll(() => panelHeight(page)).toBeGreaterThan(initial + 100);
	await expectFooterAtBottom(page);
	const expanded = await panelHeight(page);
	await resize(-99);
	await expect.poll(() => panelHeight(page)).toBeLessThan(expanded - 60);
	await expectFooterAtBottom(page);
	const userHeight = await panelHeight(page);
	const userGeometry = await geometry(page);
	await page.getByRole("button", { name: "tall", exact: true }).click();
	await settleLayout(page);
	expect(await geometry(page)).toEqual(userGeometry);
	await expectFieldsReachable(page);
	await page.reload();
	await expect.poll(() => panelHeight(page)).toBe(userHeight);
	await expectFooterAtBottom(page);
});

const WHEEL_LATCH_MS = 1000;
const SCROLL_SETTLE_MS = 150;

// The wheel goes to the centre of the part of the slot that is painted: its box clipped by the viewport
// and by the padding box (inside the borders and any scrollbar) of every ancestor that clips its overflow.
// The tall fields extend below the order-entry body; a wheel at the centre of their unclipped box
// (1060,634 at 1238x720) did not scroll the body in the Chrome channel although Chromium scrolled it there,
// while the centre of the visible part scrolls it in both. `hitsSlot` reports what is under the point; in
// this fixture the unclipped centre hits the fields too, so that check does not tell the two points apart.
async function visibleCentre(page: Page, slot: string) {
	return page.locator(`[data-slot="${slot}"]`).evaluate((element) => {
		const rect = element.getBoundingClientRect();
		let left = Math.max(rect.left, 0);
		let top = Math.max(rect.top, 0);
		let right = Math.min(rect.right, innerWidth);
		let bottom = Math.min(rect.bottom, innerHeight);
		for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
			const style = getComputedStyle(ancestor);
			const clipsX = style.overflowX !== "visible";
			const clipsY = style.overflowY !== "visible";
			if (!clipsX && !clipsY) continue;
			const clip = ancestor.getBoundingClientRect();
			const border = {
				left: Number.parseFloat(style.borderLeftWidth),
				right: Number.parseFloat(style.borderRightWidth),
				top: Number.parseFloat(style.borderTopWidth),
				bottom: Number.parseFloat(style.borderBottomWidth),
			};
			const scrollbarX = ancestor.offsetWidth - ancestor.clientWidth - border.left - border.right;
			const scrollbarY = ancestor.offsetHeight - ancestor.clientHeight - border.top - border.bottom;
			if (clipsX) {
				left = Math.max(left, clip.left + border.left);
				right = Math.min(right, clip.right - border.right - (scrollbarX >= 1 ? scrollbarX : 0));
			}
			if (clipsY) {
				top = Math.max(top, clip.top + border.top);
				bottom = Math.min(bottom, clip.bottom - border.bottom - (scrollbarY >= 1 ? scrollbarY : 0));
			}
		}
		if (right <= left || bottom <= top) return null;
		const x = (left + right) / 2;
		const y = (top + bottom) / 2;
		const hit = document.elementFromPoint(x, y);
		return { x, y, hitsSlot: hit !== null && element.contains(hit) };
	});
}

test("aims inside a clipping ancestor's borders and keeps a sub-pixel visible part", async ({ page }) => {
	await page.setViewportSize({ width: 400, height: 300 });
	await page.setContent(`
		<div style="position:absolute;left:100px;top:100px;width:100px;height:100px;overflow:hidden;border:20px solid #000">
			<div data-slot="bordered" style="position:absolute;left:-30px;top:-30px;width:40px;height:40px;background:#0a0"></div>
		</div>
		<div style="position:absolute;left:300px;top:100px;width:50px;height:50.5px;overflow:hidden">
			<div data-slot="subpixel" style="position:absolute;left:0;top:50px;width:50px;height:100px;background:#00a"></div>
		</div>`);
	const bordered = await visibleCentre(page, "bordered");
	expect(bordered).toEqual({ x: 125, y: 125, hitsSlot: true });
	const subpixel = await visibleCentre(page, "subpixel");
	expect(subpixel, "a 0.5px visible part is not empty").not.toBeNull();
	expect(subpixel?.x).toBe(325);
	expect(subpixel?.y).toBeCloseTo(150.25, 2);
});

async function wheelOver(page: Page, slot: string, deltaY: number) {
	const centre = await visibleCentre(page, slot);
	if (!centre) throw new Error(`${slot} has no visible area inside its clipping ancestors and the viewport`);
	expect(centre.hitsSlot, `the wheel point of ${slot} must hit ${slot} itself`).toBe(true);
	await page.mouse.move(centre.x, centre.y);
	await page.mouse.wheel(0, deltaY);
}

async function scrollOffsets(page: Page) {
	return page.evaluate(() => ({
		page: scrollY,
		body: document.querySelector('[data-slot="trade-panel-body"]')?.scrollTop ?? 0,
	}));
}

async function settledScrollOffsets(page: Page) {
	let previous = await scrollOffsets(page);
	await expect
		.poll(
			async () => {
				await page.waitForTimeout(SCROLL_SETTLE_MS);
				const current = await scrollOffsets(page);
				const settled = current.page === previous.page && current.body === previous.body;
				previous = current;
				return settled;
			},
			{ intervals: [0] },
		)
		.toBe(true);
	return previous;
}

async function resetScroll(page: Page) {
	await settledScrollOffsets(page);
	await page.evaluate(() => {
		scrollTo({ top: 0, behavior: "instant" });
		const body = document.querySelector('[data-slot="trade-panel-body"]');
		if (body) body.scrollTop = 0;
	});
	expect(await settledScrollOffsets(page)).toEqual({ page: 0, body: 0 });
	await page.waitForTimeout(WHEEL_LATCH_MS);
}

async function bodyScrollRange(page: Page) {
	return page
		.locator('[data-slot="trade-panel-body"]')
		.evaluate((element) => element.scrollHeight - element.clientHeight);
}

for (const width of [1238, 1740]) {
	test(`lets the wheel scroll the page over an order-entry body that fits at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 720 });
		await page.goto("/trade-panel-layout.html");
		await expect(page.getByText("Fees", { exact: true })).toBeVisible();
		await expectFooterAtBottom(page);
		expect(await bodyScrollRange(page)).toBe(0);
		expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeGreaterThan(200);
		for (const slot of ["trade-panel-fields", "trade-panel-footer", "fixture-trade-header"]) {
			await resetScroll(page);
			await wheelOver(page, slot, 120);
			await expect.poll(() => page.evaluate(() => scrollY), { message: `wheel over ${slot}` }).toBeGreaterThan(0);
		}
	});
}

test("scrolls an overflowing order-entry body first and the page once the body is at its end", async ({ page }) => {
	await page.setViewportSize({ width: 1238, height: 720 });
	await page.goto("/trade-panel-layout.html");
	await expect(page.getByText("Fees", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "tall", exact: true }).click();
	await settleLayout(page);
	expect(await bodyScrollRange(page)).toBeGreaterThan(200);
	const body = page.locator('[data-slot="trade-panel-body"]');
	await resetScroll(page);
	await wheelOver(page, "trade-panel-fields", 120);
	await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
	expect((await settledScrollOffsets(page)).page).toBe(0);
	await body.evaluate((element) => {
		element.scrollTop = element.scrollHeight;
	});
	await page.waitForTimeout(WHEEL_LATCH_MS);
	await wheelOver(page, "trade-panel-body", 120);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
	expect(
		await body.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop),
	).toBeLessThanOrEqual(1);
});
