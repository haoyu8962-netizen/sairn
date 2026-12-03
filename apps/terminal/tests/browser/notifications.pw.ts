import { expect, type Locator, type Page, test } from "@playwright/test";

const feedbackSelector = "[data-order-feedback]";
const viewports = [
	{ width: 1280, height: 900 },
	{ width: 1000, height: 900 },
	{ width: 800, height: 900 },
	{ width: 390, height: 844 },
];

async function expectReadableCopy(locator: Locator, expected: string) {
	await expect.poll(async () => (await locator.textContent())?.replace(/[\u2066-\u2069]/gu, "")).toBe(expected);
}

async function waitForInitialFeedback(feedback: Locator) {
	await expect(feedback).toHaveCount(1, { timeout: 15_000 });
}

async function expectContainedFeedback(feedback: Locator, viewport: { width: number; height: number }) {
	await expect(async () => {
		const card = await feedback.boundingBox();
		expect(card).not.toBeNull();
		if (!card) return;
		expect(card.x).toBeGreaterThanOrEqual(15);
		expect(card.y).toBeGreaterThanOrEqual(15);
		expect(card.x + card.width).toBeLessThanOrEqual(viewport.width - 15);
		expect(card.y + card.height).toBeLessThanOrEqual(viewport.height - (viewport.width <= 1000 ? 67 : 23));
		const close = await feedback.getByRole("button").boundingBox();
		expect(close).not.toBeNull();
		if (!close) return;
		expect(close.width).toBeGreaterThanOrEqual(24);
		expect(close.height).toBeGreaterThanOrEqual(24);
		expect(close.x + close.width).toBeLessThanOrEqual(card.x + card.width);
		expect(close.y + close.height).toBeLessThanOrEqual(card.y + card.height);
		expect(await feedback.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
		for (const text of await feedback.locator("[data-order-summary], [data-order-detail]").all()) {
			const box = await text.boundingBox();
			expect(box).not.toBeNull();
			if (!box) continue;
			expect(box.x + box.width).toBeLessThanOrEqual(close.x);
			expect(
				await text.evaluate((element) => {
					const style = getComputedStyle(element);
					return (
						element.scrollWidth <= element.clientWidth &&
						element.scrollHeight <= element.clientHeight &&
						style.textOverflow !== "ellipsis" &&
						(style.webkitLineClamp === "none" || style.webkitLineClamp === "")
					);
				}),
			).toBe(true);
		}
	}).toPass();
}

async function observeActiveCards(page: Page) {
	await page.evaluate(() => {
		const observations = { maximum: 0 };
		Object.assign(window, { notificationObservations: observations });
		const observer = new MutationObserver(() => {
			const active = document.querySelectorAll('[data-sonner-toast]:not([data-removed="true"]) [data-order-feedback]');
			observations.maximum = Math.max(observations.maximum, active.length);
		});
		observer.observe(document.body, { childList: true, subtree: true, attributes: true });
	});
}

async function maximumActiveCards(page: Page) {
	return page.evaluate(() => {
		const observations: unknown = Reflect.get(window, "notificationObservations");
		if (
			!observations ||
			typeof observations !== "object" ||
			!("maximum" in observations) ||
			typeof observations.maximum !== "number"
		) {
			throw new Error("Notification observations are missing");
		}
		return observations.maximum;
	});
}

test.beforeEach(async ({ page }) => {
	await page.goto("/notifications.html");
	await expect(page.getByRole("heading", { name: "Notification fixture" })).toBeVisible();
});

test("updates one card in place across repeated lazy host mounts under StrictMode", async ({ page }) => {
	await observeActiveCards(page);
	for (let attempt = 0; attempt < 2; attempt += 1) {
		await page.getByRole("button", { name: "Submit synthetic order" }).click();
		const feedback = page.locator(feedbackSelector);
		await waitForInitialFeedback(feedback);
		await expect(feedback).toContainText("Submitting");
		await expect(page.locator("[data-sonner-toaster]:has(> [data-sonner-toast])")).toHaveCount(1);
		const original = await feedback.elementHandle();
		expect(original).not.toBeNull();
		await page.getByRole("button", { name: "Fill synthetic order" }).click();
		await expect(feedback).toHaveCount(1);
		await expect(feedback).toContainText("HYPE order filled");
		expect(await feedback.evaluate((element, initial) => element === initial, original)).toBe(true);
		await expect(feedback).toHaveCount(0, { timeout: 8_000 });
		await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("0");
	}
	expect(await maximumActiveCards(page)).toBe(1);
	await expect(page.locator("[data-sonner-toaster]")).toHaveCount(0);
});

test("keeps a late result when the previous pending card exits", async ({ page }) => {
	await page.getByRole("button", { name: "Submit synthetic order" }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	await expect(feedback).toContainText("Submitting");
	const taskId = await feedback.getAttribute("data-order-feedback");
	await feedback.getByRole("button", { name: "Dismiss", exact: true }).click();
	await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("1");
	await page.getByRole("button", { name: "Fill synthetic order" }).click();
	await expect(feedback).toHaveCount(1);
	await expect(feedback).toHaveAttribute("data-order-feedback", taskId ?? "");
	await expect(feedback).toContainText("HYPE order filled");
	await page.waitForTimeout(750);
	await expect(feedback).toHaveCount(1);
	await expect(feedback).toContainText("HYPE order filled");
	await expect(feedback).not.toContainText("Submitting");
	await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("1");
});

test("hides the initiating account's card and restores its current result", async ({ page }) => {
	await page.getByRole("button", { name: "Submit synthetic order" }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	await expect(feedback).toContainText("Submitting");
	await page.getByRole("button", { name: "Switch account" }).click();
	await expect(feedback).toHaveCount(0);
	await page.getByRole("button", { name: "Switch account" }).click();
	await expect(feedback).toHaveCount(1);
	await page.getByRole("button", { name: "Fill synthetic order" }).click();
	await expect(feedback).toContainText("HYPE order filled");
	await page.waitForTimeout(750);
	await expect(feedback).toHaveCount(1);
});

for (const viewport of viewports) {
	test(`positions ordinary notices and orders within the ${viewport.width}px viewport in both themes`, async ({ page }, testInfo) => {
		await page.setViewportSize(viewport);
		await page.getByRole("button", { name: "Start task", exact: true }).click();
		const feedback = page.locator(feedbackSelector);
		await waitForInitialFeedback(feedback);
		await expect(feedback).toContainText("Close All Positions");
		await page.getByRole("button", { name: "Ordinary notice", exact: true }).click();
		await expect(page.locator("[data-sonner-toaster]:has(> [data-sonner-toast])")).toHaveCount(
			viewport.width <= 1000 ? 2 : 1,
		);
		await expect(page.locator("[data-sonner-toast]")).toHaveCount(2);
		const ordinary = page.getByText("Ordinary notification", { exact: true });
		await expect(ordinary).toBeVisible();
		for (let theme = 0; theme < 2; theme += 1) {
			await page.getByRole("button", { name: "Switch theme" }).click();
			await ordinary.hover();
			if (viewport.width > 1000) {
				await expect(page.locator('[data-sonner-toast][data-expanded="true"]')).toHaveCount(2);
			} else {
				const header = page.locator("header");
				const lane = page.locator("[data-notification-lane]");
				const content = page.getByRole("heading", { name: "Notification fixture" });
				await expect(async () => {
					const order = await feedback.boundingBox();
					const other = await ordinary.boundingBox();
					const bar = await header.boundingBox();
					const reserved = await lane.boundingBox();
					const first = await content.boundingBox();
					if (!order || !other || !bar || !reserved || !first)
						throw new Error("Expected both notices, the mobile header and its lane");
					expect(Math.abs(reserved.y - (bar.y + bar.height))).toBeLessThan(1);
					expect(order.y).toBeGreaterThanOrEqual(reserved.y);
					expect(order.y + order.height).toBeLessThanOrEqual(reserved.y + reserved.height + 0.5);
					expect(first.y).toBeGreaterThanOrEqual(reserved.y + reserved.height);
					expect(order.y + order.height).toBeLessThan(other.y);
					expect(Math.abs(order.x + order.width / 2 - viewport.width / 2)).toBeLessThan(2);
				}).toPass();
			}
			const notices = page.locator("[data-sonner-toast]");
			await expect(async () => {
				for (const notice of await notices.all()) {
					const box = await notice.boundingBox();
					expect(box).not.toBeNull();
					if (!box) continue;
					expect(box.x).toBeGreaterThanOrEqual(15);
					expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 15);
					expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - (viewport.width <= 1000 ? 67 : 23));
				}
			}).toPass();
			await page.screenshot({
				path: testInfo.outputPath(`notification-stack-theme-${theme}.png`),
				animations: "disabled",
			});
		}
		await page.getByRole("button", { name: "Switch route" }).click();
		await expect(feedback).toHaveCount(1);
	});

	test(`keeps verified fill copy compact and reactive at ${viewport.width}px in both themes`, async ({
		page,
	}, testInfo) => {
		await page.setViewportSize(viewport);
		await page.getByRole("button", { name: "Verified synthetic fill", exact: true }).click();
		const feedback = page.locator(feedbackSelector);
		await waitForInitialFeedback(feedback);
		const original = await feedback.elementHandle();
		const taskId = await feedback.getAttribute("data-order-feedback");
		for (let theme = 0; theme < 2; theme += 1) {
			await page.getByRole("button", { name: "Switch theme" }).click();
			for (const locale of ["English", "Chinese"]) {
				await page.getByRole("button", { name: locale, exact: true }).click();
				await feedback.hover();
				await expectReadableCopy(
					feedback.locator("[data-order-summary]"),
					locale === "English" ? "Bought 1.25 HYPE" : "已买入 1.25 HYPE",
				);
				await expectReadableCopy(
					feedback.locator("[data-order-detail]"),
					locale === "English" ? "Avg. $101.125" : "均价 $101.125",
				);
				await expect(feedback).not.toContainText("111");
				await expect(feedback).not.toContainText("Size:");
				await expect(feedback).toHaveAttribute("data-order-feedback", taskId ?? "");
				expect(await feedback.evaluate((element, initial) => element === initial, original)).toBe(true);
				await expect(page.locator("[data-sonner-toaster]:has(> [data-sonner-toast])")).toHaveCount(1);
				await expect(feedback.locator("[data-order-scroll]")).not.toHaveAttribute("tabindex");
				await page.locator("[data-sonner-toast]").focus();
				await page.keyboard.press("Tab");
				await expect(feedback.getByRole("button")).toBeFocused();
				await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("1");
				await expectContainedFeedback(feedback, viewport);
				const contentHeight = await feedback.evaluate((element) => {
					const copy = [...element.querySelectorAll("[data-order-summary], [data-order-detail]")];
					const top = Math.min(...copy.map((entry) => entry.getBoundingClientRect().top));
					const bottom = Math.max(...copy.map((entry) => entry.getBoundingClientRect().bottom));
					const lineHeight = Math.max(...copy.map((entry) => Number.parseFloat(getComputedStyle(entry).lineHeight)));
					return { height: bottom - top, twoLines: lineHeight * 2 + 4 };
				});
				expect(contentHeight.height).toBeLessThanOrEqual(contentHeight.twoLines);
				await page.screenshot({
					path: testInfo.outputPath(`compact-fill-${theme}-${locale}.png`),
					animations: "disabled",
				});
			}
		}
		await feedback.getByRole("button").click();
		await expect(feedback).toHaveCount(0);
		await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("0");
	});

	test(`wraps long markets and rejection details without covering controls at ${viewport.width}px`, async ({
		page,
	}, testInfo) => {
		await page.setViewportSize(viewport);
		for (let theme = 0; theme < 2; theme += 1) {
			await page.getByRole("button", { name: "Switch theme" }).click();
			for (const scenario of ["Long market fill", "Long rejection", "Twenty rejections"]) {
				await page.getByRole("button", { name: scenario, exact: true }).click();
				const feedback = page.locator(feedbackSelector);
				await waitForInitialFeedback(feedback);
				await feedback.hover();
				await expect(feedback).toContainText("SYNTHETICMARKETWITHANUNBROKENLONGSYMBOL");
				if (scenario === "Long rejection") {
					await expect(feedback.getByRole("alert")).toContainText(
						"SYNTHETICREFERENCEWITHANUNBROKENLONGIDENTIFIER. Review the order details before trying again.",
					);
				}
				if (scenario === "Twenty rejections") {
					const body = feedback.locator('[data-order-scroll="body"]');
					for (let index = 1; index <= 20; index += 1) {
						await expect(body).toContainText(`Synthetic rejection ${index}:`);
					}
					expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
					await expect(feedback.locator("[data-order-summary]")).toBeInViewport();
					await body.focus();
					await body.press("End");
					await expect
						.poll(() =>
							body.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1),
						)
						.toBe(true);
					await expect(feedback.getByRole("button")).toBeInViewport();
				}
				await expectContainedFeedback(feedback, viewport);
				await page.screenshot({
					path: testInfo.outputPath(`long-copy-${theme}-${scenario.replaceAll(" ", "-")}.png`),
					animations: "disabled",
				});
				await feedback.getByRole("button").click();
				await expect(feedback).toHaveCount(0);
				await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("0");
			}
		}
	});
}

test("updates number preferences in an existing compiled notification", async ({ page }) => {
	await page.getByRole("button", { name: "Verified synthetic fill", exact: true }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	const original = await feedback.elementHandle();
	const taskId = await feedback.getAttribute("data-order-feedback");
	await expectReadableCopy(feedback.locator("[data-order-detail]"), "Avg. $101.125");
	await page.getByRole("button", { name: "German numbers", exact: true }).click();
	await expectReadableCopy(feedback.locator("[data-order-detail]"), "Avg. $101,125");
	await page.getByRole("button", { name: "Chinese", exact: true }).click();
	await expectReadableCopy(feedback.locator("[data-order-detail]"), "均价 $101,125");
	await page.getByRole("button", { name: "English numbers", exact: true }).click();
	await expectReadableCopy(feedback.locator("[data-order-detail]"), "均价 $101.125");
	await expect(feedback).toHaveAttribute("data-order-feedback", taskId ?? "");
	expect(await feedback.evaluate((element, initial) => element === initial, original)).toBe(true);
	await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("1");
});

test("removes the extra tab stop when an overflowing notice becomes a short result", async ({ page }) => {
	await page.getByRole("button", { name: "Twenty rejections", exact: true }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	await feedback.hover();
	const original = await feedback.elementHandle();
	const body = feedback.locator('[data-order-scroll="body"]');
	await expect(body).toHaveAttribute("tabindex", "0");
	await page.locator("[data-sonner-toast]").focus();
	await page.keyboard.press("Tab");
	await expect(body).toBeFocused();
	await body.press("End");
	await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
	await page.getByRole("button", { name: "Fill synthetic order", exact: true }).click();
	await expect(feedback.getByRole("status")).toContainText("order filled");
	await expect(body).not.toHaveAttribute("tabindex");
	expect(await feedback.evaluate((element, initial) => element === initial, original)).toBe(true);
	await page.locator("[data-sonner-toast]").focus();
	await page.keyboard.press("Tab");
	await expect(feedback.getByRole("button")).toBeFocused();
});

test("keeps combined batch errors and child results reachable in a short mobile viewport", async ({
	page,
}, testInfo) => {
	const viewport = { width: 800, height: 360 };
	await page.setViewportSize(viewport);
	await page.getByRole("button", { name: "Twenty rejections with children", exact: true }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	await feedback.hover();
	await expectContainedFeedback(feedback, viewport);
	const body = feedback.locator('[data-order-scroll="body"]');
	const children = feedback.getByRole("region", { name: "Order results" });
	await expect(children.getByRole("listitem")).toHaveCount(20);
	for (const region of [body, children]) {
		expect(await region.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
	}
	await body.focus();
	await body.press("End");
	await expect
		.poll(() => body.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1))
		.toBe(true);
	await body.press("Tab");
	await expect(feedback.getByRole("button")).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(children).toBeFocused();
	await children.press("End");
	await expect
		.poll(() => children.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1))
		.toBe(true);
	await expect(feedback.getByRole("button")).toBeInViewport({ ratio: 1 });
	await expectContainedFeedback(feedback, viewport);
	await page.screenshot({ path: testInfo.outputPath("short-combined-results.png"), animations: "disabled" });
	await feedback.getByRole("button").click();
	await expect(feedback).toHaveCount(0);
});

test.describe("touch scrolling", () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	test("scrolls error details without dismissing the card", async ({ page, context }, testInfo) => {
		await page.getByRole("button", { name: "Twenty rejections", exact: true }).click();
		const feedback = page.locator(feedbackSelector);
		await waitForInitialFeedback(feedback);
		await feedback.getByRole("button").hover();
		const body = feedback.locator('[data-order-scroll="body"]');
		const box = await body.boundingBox();
		expect(box).not.toBeNull();
		if (!box) throw new Error("Scrollable feedback body is missing");
		const x = box.x + box.width / 2;
		const y = box.y + box.height - 25;
		const cdp = await context.newCDPSession(page);
		await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
		for (let step = 1; step <= 10; step += 1) {
			await cdp.send("Input.dispatchTouchEvent", {
				type: "touchMove",
				touchPoints: [{ x, y: y - step * 18, id: 1 }],
			});
			await page.waitForTimeout(20);
		}
		await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		const toast = page.locator("[data-sonner-toast]");
		await expect(toast).toHaveAttribute("data-swiping", "false");
		for (const axis of ["x", "y"]) {
			const offset = await toast.evaluate(
				(element, name) => getComputedStyle(element).getPropertyValue(name).trim(),
				`--swipe-amount-${axis}`,
			);
			expect(offset === "" || Number.parseFloat(offset) === 0).toBe(true);
		}
		await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
		await expect(feedback).toHaveCount(1);
		await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("1");
		await expectContainedFeedback(feedback, { width: 390, height: 844 });
		await page.screenshot({ path: testInfo.outputPath("touch-scrolled-errors.png"), animations: "disabled" });
		await feedback.getByRole("button").click();
		await expect(feedback).toHaveCount(0);
		await expect(page.getByRole("status", { name: "Queued tasks" })).toHaveText("0");
	});
});

test.describe("touch stacks", () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
	test("keeps timing the receipts after a tap closes the other stack's last card", async ({ page }) => {
		await page.getByRole("button", { name: "Close HYPE" }).tap();
		const receipts = page.locator('[data-y-position="top"] [data-sonner-toast]');
		await expect(receipts).toHaveCount(1, { timeout: 15_000 });
		await page.getByRole("button", { name: "Close HYPE" }).tap();
		await expect(receipts).toHaveCount(2);
		await page.getByRole("button", { name: "Ordinary notice", exact: true }).tap();
		const ordinary = page.locator('[data-y-position="bottom"] [data-sonner-toast]');
		await expect(ordinary).toHaveCount(1);
		await ordinary.getByRole("button", { name: "Dismiss" }).tap();
		await expect(page.locator('[data-y-position="bottom"]')).toHaveCount(0);
		await expect(receipts).toHaveCount(0, { timeout: 20_000 });
	});

	test("lets a tap that a receipt covered mid-press reach the control below the header", async ({ page, context }) => {
		const feedback = page.locator(feedbackSelector);
		const rejections = page.getByRole("button", { name: "Twenty rejections", exact: true });
		await rejections.tap();
		await waitForInitialFeedback(feedback);
		await feedback.getByRole("button", { name: "Dismiss", exact: true }).tap();
		await expect(feedback).toHaveCount(0);
		const control = page.getByRole("button", { name: "English", exact: true });
		await expect(async () => {
			const lane = await page.evaluate(() =>
				document.documentElement.style.getPropertyValue("--top-notification-lane"),
			);
			expect(lane).toBe("");
		}).toPass();
		const before = await control.boundingBox();
		if (!before) throw new Error("Expected the first fixture control");
		const point = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
		await page.evaluate(() => {
			document.addEventListener(
				"click",
				(event) => {
					const target = event.target instanceof Element ? event.target : null;
					document.documentElement.dataset.lastClick = target?.closest("button")?.textContent ?? target?.tagName ?? "";
				},
				{ capture: true },
			);
		});
		const cdp = await context.newCDPSession(page);
		await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...point, id: 1 }] });
		await rejections.evaluate((element: HTMLElement) => element.click());
		await waitForInitialFeedback(feedback);
		const card = await feedback.boundingBox();
		if (!card) throw new Error("Expected the receipt");
		expect(card.y).toBeLessThan(point.y);
		expect(card.y + card.height).toBeGreaterThan(point.y);
		await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lastClick)).toBe("English");
		await expect(async () => {
			const after = await control.boundingBox();
			expect(after?.y ?? 0).toBeGreaterThan(card.y + card.height);
		}).toPass();
		await feedback.getByRole("button", { name: "Dismiss", exact: true }).tap();
		await expect(feedback).toHaveCount(0);
	});
});

test("pauses a short receipt while the hotkey focuses its list and resumes after Escape and blur", async ({ page }) => {
	await page.getByRole("button", { name: "Close HYPE" }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	await page.mouse.move(5, 5);
	await page.keyboard.press("Alt+KeyT");
	await expect(feedback.locator("xpath=ancestor::ol[@data-sonner-toaster]")).toBeFocused();
	await page.waitForTimeout(7000);
	await expect(feedback).toHaveCount(1);
	await page.keyboard.press("Escape");
	await page.waitForTimeout(7000);
	await expect(feedback).toHaveCount(1);
	await page.getByRole("heading", { name: "Notification fixture" }).click();
	await expect(feedback).toHaveCount(0, { timeout: 9000 });
});

test("resumes a short receipt after a mouse click on its list focuses the list and the pointer leaves", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByRole("button", { name: "Close HYPE" }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	const list = feedback.locator("xpath=ancestor::ol[@data-sonner-toaster]");
	const box = await list.boundingBox();
	if (!box) throw new Error("Expected the notification list");
	await page.mouse.click(box.x + 2, box.y + box.height / 2);
	await expect(list).toBeFocused();
	await page.mouse.move(5, 5);
	await expect(feedback).toHaveCount(0, { timeout: 9000 });
});

test("resumes a short receipt after a mouse click focuses it and the pointer leaves", async ({ page }) => {
	await page.getByRole("button", { name: "Close HYPE" }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	await feedback.locator("[data-order-summary]").click();
	await expect(feedback.locator("xpath=ancestor::li[@data-sonner-toast]")).toBeFocused();
	await page.mouse.move(5, 5);
	await expect(feedback).toHaveCount(0, { timeout: 9000 });
});

test("keeps both stacks and the sheet close control reachable when a phone rotates", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await page.getByRole("button", { name: "Start task", exact: true }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	const initial = await feedback.elementHandle();
	await page.getByRole("button", { name: "Ordinary notice", exact: true }).click();
	const top = page.locator('.toaster[data-y-position="top"]');
	const bottom = page.locator('.toaster[data-y-position="bottom"]');
	for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }, { width: 844, height: 390 }]) {
		await page.setViewportSize(size);
		await expect(async () => {
			const upper = await top.boundingBox();
			const lower = await bottom.boundingBox();
			if (!upper || !lower) throw new Error("Both notification stacks are required");
			expect(upper.y + upper.height).toBeLessThan(lower.y);
		}).toPass();
		await page.getByRole("button", { name: "Open sheet" }).click();
		const close = page.getByRole("button", { name: "Close sheet" });
		await close.click();
		await expect(close).toHaveCount(0);
		expect(await feedback.evaluate((element, original) => element === original, initial)).toBe(true);
	}
	// Reach the close buttons using the keyboard with both regions mounted.
	await page.keyboard.press("Alt+KeyT");
	await expect(bottom).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(bottom.locator("[data-sonner-toast]")).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(bottom.getByRole("button")).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(top.locator("[data-sonner-toast]")).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(feedback.getByRole("button")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(feedback).toHaveCount(0);
});

test("reserves a lane for a single market-close fill below the live header", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByRole("button", { name: "Close HYPE" }).click();
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	await feedback.hover();
	await expect(feedback.locator("[data-order-summary]")).toContainText("8.75");
	await expect(feedback.getByRole("list")).toHaveCount(0);
	const region = page.locator("[data-mobile-header-region]");
	const lane = page.locator("[data-notification-lane]");
	const content = page.getByRole("heading", { name: "Notification fixture" });
	for (const [size, additionalHeight] of [
		[{ width: 390, height: 844 }, 0],
		[{ width: 390, height: 844 }, 64],
		[{ width: 568, height: 320 }, 90],
		[{ width: 390, height: 844 }, 0],
	] as const) {
		await page.setViewportSize(size);
		await region.evaluate((element, height) => {
			element.style.paddingBottom = `${height}px`;
		}, additionalHeight);
		await expect(async () => {
			const header = await region.boundingBox();
			const card = await feedback.boundingBox();
			const reserved = await lane.boundingBox();
			const first = await content.boundingBox();
			if (!header || !card || !reserved || !first) throw new Error("Expected the mobile header, lane and receipt");
			expect(Math.abs(reserved.y - (header.y + header.height))).toBeLessThan(1);
			expect(Math.abs(card.y - (reserved.y + 8))).toBeLessThan(2);
			expect(card.y + card.height).toBeLessThanOrEqual(reserved.y + reserved.height + 0.5);
			expect(first.y).toBeGreaterThanOrEqual(reserved.y + reserved.height);
		}).toPass();
	}
	await page.getByRole("button", { name: "Switch theme" }).click();
	await feedback.getByRole("button", { name: "Dismiss", exact: true }).click();
	await expect(feedback).toHaveCount(0);
	await expect(async () => {
		const reserved = await lane.boundingBox();
		expect(reserved?.height ?? 0).toBe(0);
	}).toPass();
});

test("lets a press that started before a receipt covered it click the control below the header", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const control = page.getByRole("button", { name: "English", exact: true });
	const before = await control.boundingBox();
	if (!before) throw new Error("Expected the first fixture control");
	const point = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
	await control.evaluate((element) => {
		element.addEventListener("click", () => element.setAttribute("data-clicked", ""), { once: true });
	});
	await page.mouse.move(point.x, point.y);
	await page.mouse.down();
	await page
		.getByRole("button", { name: "Twenty rejections", exact: true })
		.evaluate((element: HTMLElement) => element.click());
	const feedback = page.locator(feedbackSelector);
	await waitForInitialFeedback(feedback);
	const card = await feedback.boundingBox();
	if (!card) throw new Error("Expected the receipt");
	expect(card.y).toBeLessThan(point.y);
	expect(card.y + card.height).toBeGreaterThan(point.y);
	await page.mouse.up();
	await expect(control).toHaveAttribute("data-clicked", "");
	await expect(async () => {
		const after = await control.boundingBox();
		expect(after?.y ?? 0).toBeGreaterThan(card.y + card.height);
	}).toPass();
	await feedback.getByRole("button", { name: "Dismiss", exact: true }).click();
	await expect(feedback).toHaveCount(0);
});

for (const viewport of [
	{ width: 390, height: 844 },
	{ width: 1000, height: 900 },
]) {
	test(`pushes scrolled page content below a new receipt instead of covering it at ${viewport.width}px`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		await page.evaluate(() => {
			const spacer = document.createElement("div");
			spacer.style.height = "2000px";
			document.querySelector("main")?.append(spacer);
		});
		const control = page.getByRole("button", { name: "English", exact: true });
		const header = await page.locator("[data-mobile-header-region]").boundingBox();
		const start = await control.boundingBox();
		if (!header || !start) throw new Error("Expected the header and the first fixture control");
		await page.evaluate((distance) => window.scrollBy(0, distance), start.y - (header.y + header.height) - 8);
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
		await page
			.getByRole("button", { name: "Twenty rejections", exact: true })
			.evaluate((element: HTMLElement) => element.click());
		const feedback = page.locator(feedbackSelector);
		await waitForInitialFeedback(feedback);
		await expect(async () => {
			const card = await feedback.boundingBox();
			const after = await control.boundingBox();
			if (!card || !after) throw new Error("Expected the receipt and the control");
			expect(after.y).toBeGreaterThanOrEqual(card.y + card.height);
			const reachable = await control.evaluate((element) => {
				const box = element.getBoundingClientRect();
				return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
			});
			expect(reachable).toBe(true);
		}).toPass();
		await feedback.getByRole("button", { name: "Dismiss", exact: true }).click();
		await expect(feedback).toHaveCount(0);
	});
}

test.describe("wheel scrolling over a card", () => {
	async function makePageScrollable(page: Page) {
		await page.evaluate(() => {
			const spacer = document.createElement("div");
			spacer.style.height = "300vh";
			document.body.append(spacer);
		});
	}

	test("lets the page scroll when the card's text fits", async ({ page }) => {
		await makePageScrollable(page);
		await page.getByRole("button", { name: "Submit synthetic order" }).click();
		const feedback = page.locator(feedbackSelector);
		await waitForInitialFeedback(feedback);
		const body = feedback.locator('[data-order-scroll="body"]');
		expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(false);
		await body.locator("[data-order-summary]").hover();
		await page.mouse.wheel(0, 300);
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
	});

	test("keeps the wheel inside overflowing details", async ({ page }) => {
		await makePageScrollable(page);
		await page.getByRole("button", { name: "Twenty rejections", exact: true }).click();
		const feedback = page.locator(feedbackSelector);
		await waitForInitialFeedback(feedback);
		const body = feedback.locator('[data-order-scroll="body"]');
		await expect(body).toHaveAttribute("tabindex", "0");
		await body.hover();
		for (let step = 0; step < 12; step += 1) await page.mouse.wheel(0, 600);
		await expect
			.poll(() => body.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1))
			.toBe(true);
		await page.mouse.wheel(0, 600);
		await page.waitForTimeout(300);
		expect(await page.evaluate(() => window.scrollY)).toBe(0);
	});
});
