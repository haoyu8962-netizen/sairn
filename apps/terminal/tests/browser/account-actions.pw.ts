import { expect, type Locator, type Page, test } from "@playwright/test";

async function readGridGeometry(page: Page) {
	return page.locator("[data-panel]").evaluateAll((panels) =>
		panels.map((panel) => {
			const { x, y, width, height } = panel.getBoundingClientRect();
			return { name: panel.getAttribute("data-panel"), x: x + scrollX, y: y + scrollY, width, height };
		}),
	);
}

async function expectTopActions(page: Page, locale: "en" | "zh") {
	const panel = page.locator('[data-panel="accountInfo"]');
	const deposit = panel.getByRole("button", { name: locale === "en" ? "Deposit" : "存款", exact: true });
	const withdraw = panel.getByRole("button", { name: locale === "en" ? "Withdraw" : "提款", exact: true });
	const transfer = panel.getByRole("button", { name: locale === "en" ? "Perps / Spot" : "合约 / 现货", exact: true });
	await expect(deposit).toBeVisible();
	await expect(withdraw).toBeVisible();
	await expect(transfer).toBeVisible();
	await expect(deposit.locator("svg")).toHaveCount(0);
	await expect(withdraw.locator("svg")).toHaveCount(0);
	await expect
		.poll(() =>
			panel.evaluate((element) => {
				const panel = element.getBoundingClientRect();
				const actions = element.querySelector('[data-slot="account-panel-actions"]');
				const buttons = actions?.querySelectorAll("button");
				const section = element.querySelector("section");
				const metrics = section?.closest("[data-grid-content-part]");
				const table = document.querySelector('[data-panel="accountTable"]');
				const book = document.querySelector('[data-panel="marketData"]');
				const heading = element.querySelector("h2");
				if (!buttons || buttons.length < 3 || !section || !metrics || !table || !book || !heading)
					return ["missing regions"];
				const [deposit, withdraw, transfer] = [...buttons].map((button) => button.getBoundingClientRect());
				const metricRect = metrics.getBoundingClientRect();
				const headingRect = heading.getBoundingClientRect();
				const tableRect = table.getBoundingClientRect();
				const bookRect = book.getBoundingClientRect();
				const stacked = window.innerWidth <= 1420;
				const errors: string[] = [];
				if (Math.abs(deposit.y - withdraw.y) > 1) errors.push("primary actions not in one row");
				if (Math.abs(deposit.width - withdraw.width) > 1) errors.push("primary action widths differ");
				if (Math.abs(withdraw.x - deposit.right - 8) > 1) errors.push("primary action gap differs");
				if (deposit.y - panel.y < 8 || deposit.y - panel.y > 16) errors.push("actions are not at panel top");
				if (Math.abs(transfer.y - deposit.bottom - 8) > 1) errors.push("transfer gap differs");
				if (Math.abs(transfer.width - withdraw.right + deposit.x) > 1) errors.push("transfer is not full width");
				if (Math.abs(metricRect.top - transfer.bottom - 12) > 1) errors.push("divider top gap differs");
				if (Math.abs(section.getBoundingClientRect().top - metricRect.top - 13) > 1)
					errors.push("divider bottom gap differs");
				if (headingRect.width > 1 || headingRect.height > 1) errors.push("Account heading consumes visible height");
				if (stacked && (Math.abs(panel.y - bookRect.bottom - 3) > 1 || Math.abs(tableRect.y - bookRect.y) > 1))
					errors.push("account boundaries differ");
				if (!stacked && (Math.abs(tableRect.y - panel.y) > 1 || Math.abs(tableRect.bottom - panel.bottom) > 1))
					errors.push("account boundaries differ");
				if (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1)
					errors.push("panel overflows");
				for (const button of buttons) {
					const rect = button.getBoundingClientRect();
					const style = getComputedStyle(button);
					if (button.scrollWidth > button.clientWidth + 1 || rect.left < panel.left || rect.right > panel.right)
						errors.push("action text clips");
					if (rect.height < 32 || rect.height > 36) errors.push("action height differs");
					if (
						Math.abs(
							Number.parseFloat(style.borderRadius) - 8 * Number.parseFloat(style.getPropertyValue("--radius-factor")),
						) > 0.1
					)
						errors.push("action radius diverges from shared token");
				}
				return errors;
			}),
		)
		.toEqual([]);
}

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw error;
	});
});

for (const width of [1001, 1363, 2016]) {
	for (const theme of ["light", "dark"] as const) {
		test(`keeps ${theme} account actions above metrics in the real grid at ${width}px`, async ({ page }) => {
			await page.setViewportSize({ width, height: 1330 });
			await page.goto("/account-actions.html");
			await page.getByRole("button", { name: `Theme ${theme}`, exact: true }).click();
			await expect(page.locator("html")).toHaveClass(new RegExp(`(^| )${theme}( |$)`));
			await expectTopActions(page, "en");
			const initial = await readGridGeometry(page);
			await page.getByRole("button", { name: "中文", exact: true }).click();
			await expectTopActions(page, "zh");
			expect(await readGridGeometry(page)).toEqual(initial);
			await page.getByRole("button", { name: "English", exact: true }).click();
			await expectTopActions(page, "en");
			await page.screenshot({ path: test.info().outputPath(`account-actions-${width}-${theme}.png`), fullPage: true });
		});
	}
}

test("routes enabled controls and preserves shared-mode, snapshot, and region guards", async ({ page }) => {
	await page.setViewportSize({ width: 1363, height: 1330 });
	await page.goto("/account-actions.html");
	const panel = page.locator('[data-panel="accountInfo"]');
	const captured = page.getByRole("status", { name: "Opened funds actions" });
	await panel.getByRole("button", { name: "Deposit", exact: true }).click();
	await panel.getByRole("button", { name: "Withdraw", exact: true }).click();
	await panel.getByRole("button", { name: "Perps / Spot", exact: true }).click();
	await expect(captured).toHaveText('["deposit","withdraw","toPerp"]');
	const initial = await readGridGeometry(page);
	await page.getByRole("button", { name: "Unified", exact: true }).click();
	const transfer = panel.getByRole("button", { name: "Perps / Spot", exact: true });
	await expect(transfer).toHaveCount(0);
	await expect(captured).toHaveText('["deposit","withdraw","toPerp"]');
	await page.getByRole("button", { name: "Snapshot", exact: true }).click();
	const withdraw = panel.getByRole("button", { name: "Withdraw", exact: true });
	await expect(withdraw).toBeDisabled();
	await withdraw.evaluate((button) => (button as HTMLButtonElement).click());
	await expect(captured).toHaveText('["deposit","withdraw","toPerp"]');
	await page.getByRole("button", { name: "Snapshot", exact: true }).click();
	await expect(withdraw).toBeEnabled();
	expect(await readGridGeometry(page)).toEqual(initial);
	await page.getByRole("button", { name: "Restricted", exact: true }).click();
	await expect(panel.getByRole("button")).toHaveCount(0);
	await expect(captured).toHaveText('["deposit","withdraw","toPerp"]');
});

test("keeps disconnected funding inert while allowing only the sponsored email deposit exception", async ({ page }) => {
	await page.setViewportSize({ width: 1001, height: 1330 });
	await page.goto("/account-actions.html");
	const panel = page.locator('[data-panel="accountInfo"]');
	const captured = page.getByRole("status", { name: "Opened funds actions" });
	await page.getByRole("button", { name: "Disconnected", exact: true }).click();
	const deposit = panel.getByRole("button", { name: "Deposit", exact: true });
	const withdraw = panel.getByRole("button", { name: "Withdraw", exact: true });
	await expect(deposit).toBeDisabled();
	await expect(withdraw).toBeDisabled();
	await deposit.evaluate((button) => (button as HTMLButtonElement).click());
	await expect(captured).toHaveText("[]");
	await page.getByRole("button", { name: "Sponsored email", exact: true }).click();
	await expect(deposit).toBeEnabled();
	await expect(withdraw).toBeDisabled();
	await deposit.click();
	await expect(captured).toHaveText('["deposit"]');
	await page.getByRole("button", { name: "Agent only", exact: true }).click();
	await expect(panel.getByRole("button")).toHaveCount(0);
	await expect(captured).toHaveText('["deposit"]');
});

for (const width of [375, 393]) {
	test(`pairs mobile funding actions and hides shared-mode transfer at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: width === 375 ? 666 : 852 });
		await page.goto("/account-actions.html?surface=mobile");
		const actions = page.locator('[data-slot="mobile-account-actions"]');
		const deposit = actions.getByRole("button", { name: "Deposit", exact: true });
		const withdraw = actions.getByRole("button", { name: "Withdraw", exact: true });
		const transfer = actions.getByRole("button", { name: "Perps / Spot", exact: true });
		await expect(deposit).toBeVisible();
		const a = await deposit.boundingBox();
		const b = await withdraw.boundingBox();
		expect(a && b && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1 && a.height >= 44).toBe(true);
		await expect(transfer).toBeVisible();
		await page.getByRole("button", { name: "Unified", exact: true }).click();
		await expect(transfer).toHaveCount(0);
		await page.getByRole("button", { name: "中文", exact: true }).click();
		await expect(actions.getByRole("button", { name: "存款", exact: true })).toBeVisible();
		await expect(actions.getByRole("button", { name: "提款", exact: true })).toBeVisible();
		expect(await actions.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
		await page.screenshot({ path: test.info().outputPath(`mobile-account-${width}.png`), fullPage: true });
	});
}

for (const width of [390, 1363, 1600]) {
	test(`shows the confirmed new account value without changing funding controls at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: width === 390 ? 844 : 1330 });
		await page.goto(`/account-actions.html${width === 390 ? "?surface=mobile" : ""}`);
		await page.getByRole("button", { name: "Theme dark" }).click();
		const summary = page.locator("section[aria-labelledby]");
		await expect(summary.getByRole("progressbar")).toHaveCount(1);
		const deposit = page.getByRole("button", { name: "Deposit", exact: true });
		await page.evaluate(() => document.fonts.ready);
		const before = await deposit.boundingBox();
		const grid = await readGridGeometry(page);
		await page.getByRole("button", { name: "New account" }).click();
		await expect(summary.getByRole("heading")).toHaveText("Account Value");
		await expect(summary.getByText("$0.00", { exact: true })).toBeVisible();
		await expect(summary.getByText("No open positions", { exact: true })).toBeVisible();
		await expect(summary.getByRole("progressbar")).toHaveCount(0);
		await expect(deposit).toBeEnabled();
		expect(await deposit.boundingBox()).toEqual(before);
		await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeDisabled();
		await expect(page.getByRole("button", { name: "Perps / Spot", exact: true })).toBeDisabled();
		await page.getByRole("button", { name: "Snapshot", exact: true }).click();
		await expect(summary.getByRole("progressbar")).toHaveCount(1);
		expect(await deposit.boundingBox()).toEqual(before);
		await page.getByRole("button", { name: "Snapshot", exact: true }).click();
		await expect(summary.getByText("No open positions", { exact: true })).toBeVisible();
		await page.getByRole("button", { name: "العربية", exact: true }).click();
		await expect(summary.getByText("لا توجد مراكز مفتوحة", { exact: true })).toBeVisible();
		await summary.scrollIntoViewIfNeeded();
		await expect(summary).toBeInViewport({ ratio: 0.99 });
		await page.getByRole("button", { name: "中文" }).click();
		await expect(summary.getByRole("heading")).toHaveText("账户价值");
		await expect(summary.getByText("暂无持仓", { exact: true })).toBeVisible();
		await expect.poll(() => readGridGeometry(page)).toEqual(grid);
		expect(await summary.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
		const overview = width === 390 ? summary : summary.locator("..");
		await overview.screenshot({ path: test.info().outputPath(`new-account-${width}.png`) });
		await page.getByRole("button", { name: "Unified", exact: true }).click();
		await expect(summary.getByRole("heading")).toHaveText("统一账户概要");
		await expect(summary.getByRole("progressbar")).toHaveCount(1);
	});
}

async function waitForDialogTransition(page: Page) {
	const dialog = page.getByRole("dialog");
	let previous = "";
	await expect
		.poll(
			async () => {
				const state = await dialog.evaluate((node) => {
					const { x, y, width, height } = node.getBoundingClientRect();
					return JSON.stringify([node.getAnimations().length, x, y, width, height]);
				});
				const settled = state === previous && state.startsWith("[0,");
				previous = state;
				return settled;
			},
			{ intervals: [120] },
		)
		.toBe(true);
}

async function expectFundsDialogScroll(
	page: Page,
	closeName: string,
	overflow: "none" | "required" | "any",
	fixedControlNames: string[] = [],
) {
	const dialog = page.getByRole("dialog");
	await waitForDialogTransition(page);
	const body = dialog.locator('[data-slot="funds-modal-body"]');
	const fixedControls = [closeName, ...fixedControlNames].map((name) =>
		dialog.getByRole("button", { name, exact: true }),
	);
	for (const control of fixedControls) {
		expect(await control.evaluate((node) => node.closest('[data-slot="funds-modal-body"]'))).toBeNull();
		await expect(control).toBeVisible();
		await expect(control).toBeInViewport({ ratio: 1 });
	}
	expect(await readContentUnderFixedControls(body, fixedControls, [0])).toEqual([]);
	const metrics = await body.evaluate((element) => {
		const node = element as HTMLElement;
		const popup = node.closest('[role="dialog"]') as HTMLElement;
		return {
			scrollbar: getComputedStyle(node).scrollbarWidth,
			bodyOverflow: getComputedStyle(node).overflowY,
			gutter: node.offsetWidth - node.clientWidth,
			bodyOverflows: node.scrollHeight > node.clientHeight + 1,
			popupScrolls: popup.scrollHeight > popup.clientHeight + 1,
			popupOverflow: getComputedStyle(popup).overflowY,
		};
	});
	expect(metrics.scrollbar).toBe("none");
	expect(metrics.bodyOverflow).toBe("auto");
	expect(metrics.gutter).toBe(0);
	expect(metrics.popupScrolls).toBe(false);
	expect(metrics.popupOverflow).toBe("hidden");
	if (overflow === "none") expect(metrics.bodyOverflows).toBe(false);
	if (overflow === "required") expect(metrics.bodyOverflows).toBe(true);
	if (!metrics.bodyOverflows) return;

	const controlsBefore = await Promise.all(fixedControls.map((control) => control.boundingBox()));
	const bodyBox = await body.boundingBox();
	if (!bodyBox || controlsBefore.some((box) => box === null)) throw new Error("Funds dialog geometry is unavailable");
	await page.mouse.move(bodyBox.x + bodyBox.width / 2, bodyBox.y + bodyBox.height / 2);
	await page.mouse.wheel(0, 2_000);
	await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
	await expect
		.poll(() => body.evaluate((node) => Math.abs(node.scrollTop + node.clientHeight - node.scrollHeight) <= 1))
		.toBe(true);
	expect(await Promise.all(fixedControls.map((control) => control.boundingBox()))).toEqual(controlsBefore);
	for (const control of fixedControls) await expect(control).toBeInViewport({ ratio: 1 });
	expect(await dialog.evaluate((node) => node.scrollTop)).toBe(0);
	await page.mouse.wheel(0, -2_000);
	await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBe(0);

	const scrollRange = await body.evaluate((node) => node.scrollHeight - node.clientHeight);
	const offsets = Array.from({ length: Math.ceil(scrollRange / 8) + 1 }, (_, step) => Math.min(step * 8, scrollRange));
	expect(await readContentUnderFixedControls(body, fixedControls, offsets)).toEqual([]);
	await body.evaluate((node) => {
		node.scrollTop = 0;
	});
}

/**
 * The close and back buttons reach below the header. At every scroll offset each of them must be
 * the topmost element across its own box, and the only body content allowed under it is the form's
 * sticky heading band, painted fully opaque in the dialog's own surface colour. This samples nine
 * points per control at each offset through hit testing: it is not a pixel proof, and it does not
 * see content painted with `pointer-events: none`. Returns each offender as `offset: description`.
 */
async function readContentUnderFixedControls(body: Locator, controls: Locator[], offsets: number[]) {
	const handles = await Promise.all(controls.map((control) => control.elementHandle()));
	return body.evaluate(
		(node, { controlNodes, scrollOffsets }) => {
			const popup = node.closest('[role="dialog"]') as HTMLElement;
			const heading = node.querySelector('[data-slot="funds-modal-heading"]');
			const surface = getComputedStyle(popup).backgroundColor;
			const offenders: string[] = [];
			if (heading) {
				const band = getComputedStyle(heading).backgroundColor;
				if (band !== surface || !/^rgb\(/.test(surface)) offenders.push(`heading band is ${band} on ${surface}`);
				let opacity = 1;
				for (let element: Element | null = heading; element; element = element === popup ? null : element.parentElement) {
					opacity *= Number(getComputedStyle(element).opacity);
				}
				if (opacity !== 1) offenders.push(`heading band has opacity ${opacity}`);
			}
			for (const offset of scrollOffsets) {
				node.scrollTop = offset;
				const bodyBox = node.getBoundingClientRect();
				for (const control of controlNodes) {
					if (!control) continue;
					const box = control.getBoundingClientRect();
					const label = control.getAttribute("aria-label") ?? control.textContent?.trim();
					for (const fraction of [0.25, 0.5, 0.75]) {
						for (const y of [box.top + box.height * 0.25, box.top + box.height / 2, box.top + box.height * 0.75]) {
							const top = document.elementFromPoint(box.left + box.width * fraction, y);
							if (!top || !control.contains(top)) offenders.push(`${offset}: ${label} is covered by ${top?.tagName}`);
						}
					}
					for (const x of [box.left + 1, (box.left + box.right) / 2, box.right - 1]) {
						for (const y of [box.top + 1, (box.top + box.bottom) / 2, box.bottom - 1]) {
							if (y < bodyBox.top || y > bodyBox.bottom) continue;
							const content = document
								.elementsFromPoint(x, y)
								.find((element) => element !== node && node.contains(element));
							if (!content || heading?.contains(content) || (heading && content.contains(heading))) continue;
							offenders.push(`${offset}: ${content.tagName.toLowerCase()} ${content.textContent?.trim().slice(0, 40)}`);
						}
					}
				}
			}
			return [...new Set(offenders)];
		},
		{ controlNodes: handles, scrollOffsets: offsets },
	);
}

async function readFundingAddressGeometry(page: Page) {
	return page
		.getByRole("dialog")
		.locator("[data-address-state]")
		.evaluate((card) => {
			const field = card.querySelector('[class*="min-h-11"]') as HTMLElement;
			const frame = card.querySelector('[class*="size-[140px]"]') as HTMLElement;
			return {
				card: (card as HTMLElement).offsetHeight,
				field: field.offsetHeight,
				frame: frame.offsetHeight,
			};
		});
}

for (const width of [375, 393, 1363]) {
	for (const theme of ["light", "dark"] as const) {
		test(`keeps ${theme} funding forms readable and drafts stable at ${width}px`, async ({ page }) => {
			await page.setViewportSize({ width, height: width === 375 ? 666 : 852 });
			await page.goto("/account-actions.html?surface=funds");
			await page.getByRole("button", { name: `Theme ${theme}`, exact: true }).click();
			await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
			const dialog = page.getByRole("dialog");
			await expect(dialog.getByRole("heading", { name: "Withdraw USDC to Arbitrum" })).toBeVisible();
			await expect(dialog.getByRole("combobox")).toHaveCount(0);
			await expect(dialog.getByText("Minimum", { exact: false })).toContainText("0.40 USDC");
			await dialog.getByLabel("Amount", { exact: true }).fill("2.50");
			const address = "0x2222222222222222222222222222222222222222";
			await dialog.getByLabel("Destination address", { exact: true }).fill(address);
			await expect(dialog.getByText("$2.30", { exact: true })).toBeVisible();
			expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
			await expectFundsDialogScroll(page, "Close", width === 375 ? "any" : "none");
			await dialog.getByRole("button", { name: "Withdraw to Arbitrum", exact: true }).scrollIntoViewIfNeeded();
			await expect(dialog.getByRole("button", { name: "Withdraw to Arbitrum", exact: true })).toBeInViewport();
			await page.screenshot({ path: test.info().outputPath(`withdraw-${width}-${theme}.png`) });
			await dialog.getByRole("button", { name: "Close", exact: true }).click();
			await page.getByRole("button", { name: "中文", exact: true }).click();
			await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
			await expect(dialog.getByLabel("数量", { exact: true })).toHaveValue("2.50");
			await expect(dialog.getByLabel("目标地址", { exact: true })).toHaveValue(address);
			await dialog.getByRole("button", { name: "关闭", exact: true }).click();
			await page.getByRole("button", { name: "Open deposit", exact: true }).click();
			await expect(dialog.getByText("发送至此地址的 USDC 会自动存入您的交易账户。", { exact: true })).toBeVisible();
			await expect(dialog.getByRole("button", { name: /^存款/ })).toHaveCount(0);
			await expect(dialog.locator("canvas")).toBeVisible();
			await expect
				.poll(() =>
					dialog
						.locator('img[src^="/coins/"]')
						.evaluateAll((images) => images.every((image) => (image as HTMLImageElement).naturalWidth > 0)),
				)
				.toBe(true);
			await expect(dialog.getByRole("combobox")).toHaveCount(0);
			expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
			await expect(dialog.locator('[data-slot="qr-token-logo"]')).toBeVisible();
			const route = dialog.locator('[data-slot="funds-route-details"]');
			await expect(route.locator("img")).toHaveCount(2);
			expect(
				await route.evaluate((node) => {
					const [asset, network] = [...node.children].map((child) => child.getBoundingClientRect());
					return Math.abs(asset.y - network.y) <= 1 && Math.abs(asset.height - network.height) <= 1;
				}),
			).toBe(true);
			await expectFundsDialogScroll(page, "关闭", width === 375 ? "required" : "none");
			const readyAddress = await readFundingAddressGeometry(page);
			await dialog.getByRole("button", { name: "关闭", exact: true }).click();
			await page.getByRole("button", { name: "Toggle address", exact: true }).click();
			await page.getByRole("button", { name: "Open deposit", exact: true }).click();
			await expect(dialog.locator('[data-address-state="loading"]')).toBeVisible();
			expect(await readFundingAddressGeometry(page)).toEqual(readyAddress);
			await dialog.getByRole("button", { name: "关闭", exact: true }).click();
			await page.getByRole("button", { name: "Toggle address", exact: true }).click();
			await page.getByRole("button", { name: "Open deposit", exact: true }).click();
			await expect(dialog.locator('[data-address-state="ready"]')).toBeVisible();
			await dialog.getByRole("button", { name: "完成", exact: true }).scrollIntoViewIfNeeded();
			await expect(dialog.getByRole("button", { name: "完成", exact: true })).toBeInViewport();
			await page.screenshot({ path: test.info().outputPath(`deposit-${width}-${theme}.png`) });
			await dialog.getByRole("button", { name: "完成", exact: true }).click();
			await page.getByRole("button", { name: "English", exact: true }).click();
			await page.getByRole("button", { name: "Toggle email", exact: true }).click();
			await page.getByRole("button", { name: "Toggle data", exact: true }).click();
			await page.getByRole("button", { name: "Open deposit", exact: true }).click();
			await expect(dialog.getByRole("alert")).toHaveCount(0);
			await expect(dialog.getByRole("button", { name: "Deposit", exact: true })).toBeDisabled();
			await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("2.50");
			await dialog.getByRole("button", { name: "Retry", exact: true }).click();
			await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("2.50");
			await expect(dialog.getByRole("button", { name: "Deposit", exact: true })).toBeEnabled();
		});
	}
}

for (const viewport of [
	{ width: 375, height: 260 },
	{ width: 375, height: 666 },
	{ width: 1363, height: 260 },
	{ width: 1363, height: 852 },
]) {
	test(`keeps the deposit status screen on the funds scroll structure at ${viewport.width}x${viewport.height}`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		await page.goto("/account-actions.html?surface=funds");
		const dialog = page.getByRole("dialog");
		const overflow = viewport.height < 300 ? "required" : "none";

		await page.getByRole("button", { name: "Open status", exact: true }).click();
		await expect(dialog.getByText("Waiting for chain confirmation", { exact: true })).toBeVisible();
		await expectFundsDialogScroll(page, "Close", overflow);
		await dialog.getByRole("button", { name: "Dismiss status", exact: true }).scrollIntoViewIfNeeded();
		await dialog.getByRole("button", { name: "Dismiss status", exact: true }).click();
		await expect(dialog).toHaveCount(0);
	});

	test(`keeps content from scrolling under the close button of every funds form at ${viewport.width}x${viewport.height}`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		await page.goto("/account-actions.html?surface=funds");
		const dialog = page.getByRole("dialog");
		const overflow = viewport.height < 300 ? "required" : "any";
		const forms = [
			{ open: "Open deposit", heading: "Deposit USDC from Arbitrum", layout: "funding-address", overflow },
			{ open: "Open withdraw", heading: "Withdraw USDC to Arbitrum", focus: "Amount", overflow },
			{ before: "Toggle email", open: "Open deposit", heading: "Deposit USDC from Arbitrum", overflow },
			{ before: "Toggle card funding", open: "Open deposit", heading: "Deposit", layout: "methods", overflow: "any" },
			{ open: "Open deposit", transfer: true, heading: "Deposit USDC from Arbitrum", overflow },
			{ before: "Toggle email", open: "Open deposit", transfer: true, heading: "Deposit USDC from Arbitrum", overflow },
		] as const;

		for (const form of forms) {
			if ("before" in form) await page.getByRole("button", { name: form.before, exact: true }).click();
			await page.getByRole("button", { name: form.open, exact: true }).click();
			const methods = dialog.locator('[data-deposit-layout="methods"]');
			const back = dialog.getByRole("button", { name: "Back", exact: true });
			if ("transfer" in form) {
				await waitForDialogTransition(page);
				await methods.locator('[data-deposit-method="transfer"]').click();
				await expect(methods).toHaveCount(0);
			}
			const heading = dialog.locator('[data-slot="funds-modal-heading"]');
			await expect(heading).toHaveCount(1);
			await expect(heading).toContainText(form.heading);
			if ("layout" in form) await expect(dialog.locator(`[data-deposit-layout="${form.layout}"]`)).toBeVisible();
			await expect(back).toHaveCount("transfer" in form ? 1 : 0);
			await expectFundsDialogScroll(page, "Close", form.overflow, "transfer" in form ? ["Back"] : []);

			if ("focus" in form && viewport.height < 300) {
				const body = dialog.locator('[data-slot="funds-modal-body"]');
				const input = dialog.getByLabel(form.focus, { exact: true });
				const readField = () =>
					body.evaluate((node, label) => {
						const field = node.querySelector(`input[aria-label="${label}"]`) ?? node.querySelector("input");
						const band = node.querySelector('[data-slot="funds-modal-heading"]');
						if (!field || !band) throw new Error("Funds form field geometry is unavailable");
						const box = field.getBoundingClientRect();
						return {
							top: box.top,
							bottom: box.bottom,
							bandBottom: band.getBoundingClientRect().bottom,
							bodyTop: node.getBoundingClientRect().top,
						};
					}, form.focus);
				const focusFrom = async (scroll: (node: HTMLElement) => void) => {
					await input.evaluate((node) => (node as HTMLElement).blur());
					await body.evaluate(scroll);
					const before = await readField();
					return { before, focus: () => input.evaluate((node) => (node as HTMLElement).focus()) };
				};
				const expectClearOfBand = () =>
					expect
						.poll(async () => {
							const field = await readField();
							return field.top - field.bandBottom;
						})
						.toBeGreaterThanOrEqual(-0.5);

				// A field revealed from out of view lands below the band in every engine.
				const bottom = await focusFrom((node) => {
					node.scrollTop = node.scrollHeight;
				});
				expect(bottom.before.bottom).toBeLessThan(bottom.before.bodyTop);
				await bottom.focus();
				await expectClearOfBand();

				// A field inside the scrollport with its top edge 3px under the band is moved clear where
				// focus honours `scroll-padding`. WebKit leaves it where the user scrolled it.
				const covered = await focusFrom((node) => {
					const field = node.querySelector("input") as HTMLElement;
					const band = node.querySelector('[data-slot="funds-modal-heading"]') as HTMLElement;
					node.scrollTop = 0;
					for (let pass = 0; pass < 4; pass += 1) {
						node.scrollTop += field.getBoundingClientRect().top - band.getBoundingClientRect().bottom + 3;
					}
				});
				expect(covered.before.bandBottom - covered.before.top).toBeCloseTo(3, 0);
				expect(covered.before.bottom).toBeGreaterThan(covered.before.bandBottom);
				await covered.focus();
				if (page.context().browser()?.browserType().name() === "chromium") await expectClearOfBand();
			}

			if ("transfer" in form) {
				await back.click();
				await expect(methods).toBeVisible();
			}
			await dialog.getByRole("button", { name: "Close", exact: true }).click();
			await expect(dialog).toHaveCount(0);
		}
	});
}

for (const width of [320, 390, 608, 960, 1000, 1001, 1363]) {
	test(`groups deposit methods and keeps the deposit shell centered at ${width}px`, async ({ page, browserName }) => {
		await page.setViewportSize({ width, height: 852 });
		await page.goto("/account-actions.html?surface=funds");
		await page.getByRole("button", { name: "Theme dark", exact: true }).click();
		await page.getByRole("button", { name: "Toggle card funding" }).click();
		await page.getByRole("button", { name: "Open deposit" }).click();
		const dialog = page.getByRole("dialog");
		const transfer = dialog.locator('[data-deposit-method="transfer"]');
		const fiat = dialog.locator('[data-deposit-method="fiat"]');
		await expect(fiat).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		await waitForDialogTransition(page);
		const expectedWidth = width > 1000 ? 448 : Math.min(608, width);
		const box = await dialog.boundingBox();
		expect(box?.width).toBe(expectedWidth);
		expect(box?.x).toBeCloseTo((width - expectedWidth) / 2, 0);
		const first = await transfer.boundingBox();
		const last = await fiat.boundingBox();
		if (!first || !last) throw new Error("Missing deposit methods");
		expect(first.height).toBeGreaterThanOrEqual(66);
		expect(first.y + first.height).toBeCloseTo(last.y);
		expect(first.width).toBe(last.width);
		await expect(transfer).toHaveCSS("border-top-width", "0px");
		await expect(fiat).toHaveCSS("border-bottom-left-radius", "10px");
		const divider = await fiat.evaluate((node) => {
			const style = getComputedStyle(node, "::before");
			return [style.height, style.insetInlineStart, style.insetInlineEnd, style.pointerEvents];
		});
		expect(divider).toEqual(["1px", "56px", "12px", "none"]);
		await dialog.screenshot({ path: test.info().outputPath(`grouped-methods-${width}.png`) });
		await transfer.focus();
		// macOS WebKit skips native buttons on plain Tab with its default keyboard settings.
		await page.keyboard.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");
		await expect(fiat).toBeFocused();
		await expect(fiat).toHaveCSS("outline-style", "solid");
		const close = dialog.getByRole("button", { name: "Close", exact: true });
		const before = await close.boundingBox();
		await transfer.click();
		await expect(dialog.getByRole("button", { name: "Back", exact: true })).toBeVisible();
		await waitForDialogTransition(page);
		expect((await close.boundingBox())?.x).toBe(before?.x);
	});
}

test.describe("deposit method touch targets", () => {
	test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

	test("routes taps on each side of the deposit divider to the intended method", async ({ page }) => {
		await page.goto("/account-actions.html?surface=funds");
		await page.getByRole("button", { name: "Toggle card funding" }).tap();
		await page.getByRole("button", { name: "Open deposit" }).tap();
		const dialog = page.getByRole("dialog");
		const fiat = dialog.locator('[data-deposit-method="fiat"]');
		const purchases = page.locator('output[aria-label="Fixture card purchases"]');
		// A touch browser can snap a tap just above the divider to a hit-testable pseudo-element.
		async function tapNearDivider(offset: number) {
			await expect(fiat).toBeInViewport({ ratio: 1 });
			await page.evaluate(() => document.fonts.ready);
			await waitForDialogTransition(page);
			const box = await fiat.boundingBox();
			if (!box) throw new Error("Missing card funding method");
			await page.touchscreen.tap(Math.round(box.x + box.width / 2), Math.round(box.y) + offset);
		}

		await tapNearDivider(-3);
		await expect(dialog.getByRole("heading", { name: "Deposit USDC from Arbitrum" })).toBeVisible();
		await expect(purchases).toHaveText("0");
		await dialog.getByRole("button", { name: "Back", exact: true }).tap();
		await tapNearDivider(3);
		await expect(dialog).toHaveCount(0);
		await expect(purchases).toHaveText("1");
	});
});

for (const width of [375, 1363]) {
	for (const theme of ["light", "dark"] as const) {
		test(`offers ${theme} card funding as its own deposit method at ${width}px`, async ({ page }) => {
			await page.setViewportSize({ width, height: width === 375 ? 666 : 852 });
			await page.goto("/account-actions.html?surface=funds");
			await page.getByRole("button", { name: `Theme ${theme}`, exact: true }).click();
			await page.getByRole("button", { name: "Toggle card funding", exact: true }).click();
			const dialog = page.getByRole("dialog");
			for (const walletKind of ["embedded", "external"] as const) {
				if (walletKind === "external") await page.getByRole("button", { name: "Toggle email", exact: true }).click();
				await page.getByRole("button", { name: "Open deposit", exact: true }).click();
				const methods = dialog.locator('[data-deposit-layout="methods"]');
				await expect(methods.getByRole("heading", { name: "Deposit", exact: true })).toBeVisible();
				const transfer = methods.locator('[data-deposit-method="transfer"]');
				const fiat = methods.locator('[data-deposit-method="fiat"]');
				await expect(transfer).toContainText("Transfer USDC");
				await expect(fiat).toContainText("Buy USDC with a card");
				await expect(fiat.getByText("ETH on Arbitrum", { exact: false })).toHaveCount(walletKind === "external" ? 1 : 0);
				await expect(dialog.getByRole("heading", { name: "Deposit USDC from Arbitrum" })).toHaveCount(0);
				expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
				await expect(fiat).toBeInViewport({ ratio: 1 });
				await expectFundsDialogScroll(page, "Close", "none");
				await page.screenshot({ path: test.info().outputPath(`deposit-methods-${walletKind}-${width}-${theme}.png`) });

				await transfer.click();
				await expect(dialog.getByRole("heading", { name: "Deposit USDC from Arbitrum" })).toBeVisible();
				await expect(dialog.locator('[data-deposit-layout="methods"]')).toHaveCount(0);
				await dialog.getByRole("button", { name: "Close", exact: true }).click();
				await expect(dialog).toHaveCount(0);

				await page.getByRole("button", { name: "Open deposit", exact: true }).click();
				await methods.locator('[data-deposit-method="fiat"]').click();
				await expect(dialog).toHaveCount(0);
			}
			await expect(page.getByRole("status", { name: "Fixture card purchases" })).toHaveText("2");

			await page.getByRole("button", { name: "Toggle data", exact: true }).click();
			await page.getByRole("button", { name: "Open deposit", exact: true }).click();
			await expect(dialog.locator('[data-deposit-method="fiat"]')).toBeDisabled();
			await expect(dialog.locator('[data-deposit-method="transfer"]')).toBeEnabled();
			const notice = dialog.getByRole("alert");
			await expect(notice).toHaveText("Deposits are not available in your region.");
			await expect(notice).toBeInViewport({ ratio: 1 });
			expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
			await page.screenshot({ path: test.info().outputPath(`deposit-methods-unavailable-${width}-${theme}.png`) });
		});
	}
}

for (const width of [375, 393, 1001, 1363]) {
	test(`keeps mode summaries and funding controls consistent at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: width === 375 ? 666 : 852 });
		await page.goto(`/account-actions.html${width <= 1000 ? "?surface=mobile" : ""}`);
		const heading = page.locator(width <= 1000 ? "section h2" : '[data-panel="accountInfo"] section h3');
		for (const mode of [
			{ button: "Unified", en: "Unified Account Summary", zh: "统一账户概要", ratio: "统一账户比率", transfer: false },
			{
				button: "Portfolio mode",
				en: "Portfolio Margin Summary",
				zh: "投资组合保证金概要",
				ratio: "投资组合保证金率",
				transfer: false,
			},
			{
				button: "Manual mode",
				en: "Manual Account Summary",
				zh: "手动账户概要",
				ratio: "账户保证金率",
				transfer: true,
			},
			{ button: "Unresolved mode", en: "Account Summary", zh: "账户概要", ratio: "账户保证金率", transfer: true },
		]) {
			await page.getByRole("button", { name: mode.button, exact: true }).click();
			await expect(heading).toHaveText(mode.en);
			await page.getByRole("button", { name: "中文", exact: true }).click();
			await expect(heading).toHaveText(mode.zh);
			await expect(page.getByRole("progressbar", { name: mode.ratio })).toHaveCount(1);
			await expect(page.getByRole("button", { name: "合约 / 现货", exact: true })).toHaveCount(mode.transfer ? 1 : 0);
			expect(await heading.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
			if (width > 1000) {
				expect(
					await page
						.locator('[data-panel="accountInfo"] [data-slot="info-row-label"]')
						.evaluateAll((labels) => labels.every((e) => e.scrollWidth <= e.clientWidth + 1)),
				).toBe(true);
			}
			await page.getByRole("button", { name: "English", exact: true }).click();
			await expect(heading).toHaveText(mode.en);
		}
		await expect(page.getByRole("status", { name: "Opened funds actions" })).toHaveText("[]");
	});

	test(`preserves mode selection and quiet unavailable state at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: width === 375 ? 666 : 852 });
		await page.goto("/account-actions.html?surface=mode");
		const unified = page.getByRole("button", { name: "Unified account", exact: false });
		await unified.click();
		await expect(unified).toHaveAttribute("aria-pressed", "true");
		await page.getByRole("button", { name: "中文", exact: true }).click();
		await expect(page.getByRole("button", { name: "统一账户", exact: false })).toHaveAttribute("aria-pressed", "true");
		await expect(page.getByRole("button", { name: "手动", exact: false })).toBeVisible();
		await expect(page.getByRole("button", { name: "投资组合保证金", exact: false })).toBeDisabled();
		await expect(page.getByRole("link", { name: "投资组合保证金的准入条件与限额" })).toBeVisible();
		await page.getByRole("button", { name: "Unresolved mode", exact: true }).click();
		await expect(page.getByRole("button", { name: "确认", exact: true })).toBeDisabled();
		await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
		await expect(page.getByText("pre-alpha", { exact: false })).toHaveCount(0);
		await expect(page.getByText("无法加载当前账户模式", { exact: false })).toHaveCount(0);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});
}

const FUNDS_STATE_VIEWPORTS = [
	{ width: 1363, height: 852, touch: false },
	{ width: 393, height: 852, touch: true },
	{ width: 390, height: 844, touch: true },
	{ width: 320, height: 568, touch: true },
	{ width: 568, height: 320, touch: true },
	{ width: 667, height: 375, touch: true },
];

async function readControlBoxesOnce(page: Page, names: string[]) {
	const dialog = page.getByRole("dialog");
	const boxes: Record<string, { x: number; y: number; width: number; height: number } | null> = {};
	for (const name of names) boxes[name] = await dialog.getByRole("button", { name, exact: true }).boundingBox();
	return boxes;
}

async function readControlBoxes(page: Page, names: string[]) {
	await page.getByRole("dialog").evaluate((dialog) => {
		for (const node of [dialog, ...dialog.querySelectorAll("*")]) if (node.scrollTop > 0) node.scrollTop = 0;
	});
	let previous = JSON.stringify(await readControlBoxesOnce(page, names));
	for (let attempt = 0; attempt < 40; attempt += 1) {
		await page.waitForTimeout(100);
		const current = JSON.stringify(await readControlBoxesOnce(page, names));
		if (current === previous) return JSON.parse(current) as Awaited<ReturnType<typeof readControlBoxesOnce>>;
		previous = current;
	}
	throw new Error("dialog controls did not settle");
}

async function scriptClick(page: Page, name: string) {
	await page.evaluate((label) => {
		const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.trim() === label);
		if (!button) throw new Error(`missing fixture control ${label}`);
		button.click();
	}, name);
}

for (const viewport of FUNDS_STATE_VIEWPORTS) {
	test(`keeps Withdraw and Deposit controls in place across data and address states at ${viewport.width}x${viewport.height}`, async ({
		browser,
	}) => {
		test.setTimeout(90_000);
		const context = await browser.newContext({
			baseURL: test.info().project.use.baseURL,
			viewport: { width: viewport.width, height: viewport.height },
			hasTouch: viewport.touch,
		});
		const page = await context.newPage();
		try {
			await page.goto("/account-actions.html?surface=funds");
			await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
			const dialog = page.getByRole("dialog");
			await expect(dialog.getByRole("heading", { name: "Withdraw USDC to Arbitrum" })).toBeVisible();
			await dialog.getByLabel("Amount", { exact: true }).fill("2.50");
			const withdrawControls = ["Withdraw to Arbitrum", "Close"];
			const readyWithdraw = await readControlBoxes(page, withdrawControls);
			await scriptClick(page, "Toggle data");
			await expect(dialog.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
			expect(await readControlBoxes(page, withdrawControls)).toEqual(readyWithdraw);
			await scriptClick(page, "Toggle data");
			await expect(dialog.getByRole("button", { name: "Retry", exact: true })).toHaveCount(0);
			expect(await readControlBoxes(page, withdrawControls)).toEqual(readyWithdraw);
			await dialog.getByRole("button", { name: "Close", exact: true }).click();

			await page.getByRole("button", { name: "Open deposit", exact: true }).click();
			await expect(dialog.locator('[data-address-state="ready"]')).toBeVisible();
			const depositControls = ["Done", "Close"];
			const readyDeposit = await readControlBoxes(page, depositControls);
			await scriptClick(page, "Toggle address error");
			await expect(dialog.locator('[data-address-state="pending"]')).toBeVisible();
			expect(await readControlBoxes(page, depositControls)).toEqual(readyDeposit);
			await dialog.getByRole("button", { name: "Retry", exact: true }).click();
			await expect(dialog.locator('[data-address-state="ready"]')).toBeVisible();
			expect(await readControlBoxes(page, depositControls)).toEqual(readyDeposit);
		} finally {
			await context.close();
		}
	});
}

for (const viewport of FUNDS_STATE_VIEWPORTS) {
	for (const theme of ["light", "dark"] as const) {
		test(`keeps every Withdraw amount clear of its Max label in ${theme} at ${viewport.width}x${viewport.height}`, async ({
			page,
		}) => {
			test.setTimeout(120_000);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto("/account-actions.html?surface=funds");
			await page.getByRole("button", { name: `Theme ${theme}`, exact: true }).click();
			for (const largeMax of [false, true]) {
				if (largeMax) await page.getByRole("button", { name: "Toggle large max", exact: true }).click();
				await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
				const dialog = page.getByRole("dialog");
				const input = dialog.getByLabel("Amount", { exact: true });
				for (let digits = 1; digits <= 15; digits += 1) {
					const value = `${"9876543210123456".slice(0, digits)}.12`;
					await input.fill(value);
					const reading = await input.evaluate((node) => {
						const field = node as HTMLInputElement;
						const wrapper = field.parentElement as HTMLElement;
						const max = wrapper.querySelector("button") as HTMLElement;
						const style = getComputedStyle(field);
						const context = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
						context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
						const rect = field.getBoundingClientRect();
						const contentLeft =
							rect.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);
						const contentRight =
							rect.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight);
						const range = document.createRange();
						range.selectNodeContents(max);
						const maxRect = range.getBoundingClientRect();
						const dialogRect = (field.closest('[role="dialog"]') as HTMLElement).getBoundingClientRect();
						return {
							layout: wrapper.dataset.suffixLayout,
							textWidth: context.measureText(field.value).width,
							contentWidth: contentRight - contentLeft,
							textBoxOverlapsMax:
								rect.bottom > maxRect.top && rect.top < maxRect.bottom && contentRight > maxRect.left - 0.5,
							maxInsideDialog: maxRect.right <= dialogRect.right && maxRect.left >= dialogRect.left,
						};
					});
					expect(reading.textBoxOverlapsMax, `${value} ${reading.layout}`).toBe(false);
					expect(reading.maxInsideDialog, value).toBe(true);
					if (digits <= 9)
						expect(reading.textWidth, `${value} ${reading.layout}`).toBeLessThanOrEqual(reading.contentWidth + 0.5);
				}
				await dialog.getByRole("button", { name: "Close", exact: true }).click();
			}
		});
	}
}

async function collectSuffixFrames(page: Page) {
	await page.addInitScript(() => {
		const frames: Array<{ label: string; layout: string; overlap: boolean; maxRight: number }> = [];
		Object.assign(window, { suffixFrames: frames });
		function sample() {
			const input = document.querySelector<HTMLInputElement>('[role="dialog"] [data-suffix-layout] input');
			const field = input?.parentElement;
			const max = field?.querySelector("button");
			if (input && field && max) {
				const inputBox = input.getBoundingClientRect();
				const style = getComputedStyle(input);
				const range = document.createRange();
				range.selectNodeContents(max);
				const maxBox = range.getBoundingClientRect();
				const contentRight =
					inputBox.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight);
				const sameRow = inputBox.bottom > maxBox.top && inputBox.top < maxBox.bottom;
				frames.push({
					label: max.textContent ?? "",
					layout: field.dataset.suffixLayout ?? "",
					overlap: sameRow && contentRight > maxBox.left + 0.5,
					maxRight: Math.round(max.getBoundingClientRect().right * 100) / 100,
				});
			}
			requestAnimationFrame(sample);
		}
		requestAnimationFrame(sample);
	});
}

for (const viewport of [
	{ width: 320, height: 850 },
	{ width: 390, height: 844 },
	{ width: 1363, height: 852 },
]) {
	test(`keeps the Withdraw Max label clear of the amount in every frame of a short-long-short round trip and a language switch at ${viewport.width}px`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await collectSuffixFrames(page);
		await page.setViewportSize(viewport);
		await page.goto("/account-actions.html?surface=funds");
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
		for (const locale of ["English", "العربية"]) {
			await page.getByRole("button", { name: locale, exact: true }).click();
			await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
			const dialog = page.getByRole("dialog");
			const input = dialog.locator('[data-suffix-layout] input');
			await input.fill("987654321012345.12");
			await page.evaluate(() =>
				Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
			);
			const read = () =>
				input.evaluate((node) => {
					const field = node.parentElement as HTMLElement;
					const max = field.querySelector("button") as HTMLElement;
					return {
						label: max.textContent ?? "",
						layout: field.dataset.suffixLayout,
						padding: getComputedStyle(node).paddingRight,
						maxRight: Math.round(max.getBoundingClientRect().right * 100) / 100,
					};
				});
			let short = await read();
			await expect
				.poll(async () => {
					const next = await read();
					const settled = JSON.stringify(next) === JSON.stringify(short);
					short = next;
					return settled;
				})
				.toBe(true);
			await scriptClick(page, "Toggle large max");
			await expect.poll(async () => (await read()).label).toContain("123");
			let long = await read();
			await expect
				.poll(async () => {
					const next = await read();
					const settled = JSON.stringify(next) === JSON.stringify(long);
					long = next;
					return settled;
				})
				.toBe(true);
			expect(long.maxRight).toBe(short.maxRight);
			await scriptClick(page, "Toggle large max");
			await expect.poll(read).toEqual(short);
			await scriptClick(page, "Toggle large max");
			await expect.poll(read).toEqual(long);
			await scriptClick(page, locale === "English" ? "العربية" : "English");
			await scriptClick(page, locale === "English" ? "English" : "العربية");
			await expect.poll(read).toEqual(long);
			await scriptClick(page, "Toggle large max");
			await expect.poll(read).toEqual(short);
			await dialog.getByRole("button", { name: locale === "English" ? "Close" : "إغلاق", exact: true }).click();
			if (viewport.width === 320 && locale === "العربية") expect(long.layout).toBe("stacked");
			expect(short.layout).toBe("inline");
		}
		const frames = await page.evaluate(
			() => (window as unknown as { suffixFrames: Array<{ overlap: boolean }> }).suffixFrames,
		);
		expect(frames.length).toBeGreaterThan(20);
		expect(frames.filter((frame) => frame.overlap)).toEqual([]);
	});
}

for (const viewport of [
	{ width: 320, height: 700 },
	{ width: 375, height: 700 },
	{ width: 390, height: 844 },
	{ width: 1363, height: 852 },
]) {
	for (const locale of ["English", "العربية"]) {
		test(`keeps the close-size slider and field in place while a long symbol replaces a short one during a drag in ${locale} at ${viewport.width}px`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			await page.goto("/account-actions.html?surface=suffix");
			await page.getByRole("button", { name: locale, exact: true }).click();
			const section = page.getByTestId("fixture-close-sizing");
			const slider = section.getByRole("slider");
			const sizeInput = section.locator("input").first();
			const read = () =>
				sizeInput.evaluate((node) => {
					const field = node.parentElement as HTMLElement;
					const suffix = field.querySelector("span") as HTMLElement;
					const fieldBox = field.getBoundingClientRect();
					const suffixBox = suffix.getBoundingClientRect();
					return {
						fieldHeight: fieldBox.height,
						layout: field.dataset.suffixLayout,
						suffixInside: suffixBox.left >= fieldBox.left - 0.5 && suffixBox.right <= fieldBox.right + 0.5,
					};
				});
			const before = await read();
			const sliderBefore = await slider.boundingBox();
			if (!sliderBefore) throw new Error("missing slider");
			await page.mouse.move(sliderBefore.x + sliderBefore.width / 2, sliderBefore.y + sliderBefore.height / 2);
			await page.mouse.down();
			await scriptClick(page, "Toggle long symbol");
			await expect.poll(async () => (await read()).layout).toBe("inline");
			const during = await read();
			expect(await slider.boundingBox()).toEqual(sliderBefore);
			await scriptClick(page, "Toggle long symbol");
			expect(await slider.boundingBox()).toEqual(sliderBefore);
			await page.mouse.up();
			expect(during.fieldHeight).toBe(before.fieldHeight);
			expect(during.suffixInside).toBe(true);
			expect(before.suffixInside).toBe(true);
		});
	}
}

for (const locale of ["English", "العربية"]) {
	test(`focuses the close-size input from a press on its unit, short, clipped and short again, in ${locale} at 320px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 700 });
		await page.goto("/account-actions.html?surface=suffix");
		await page.getByRole("button", { name: locale, exact: true }).click();
		const sizeInput = page.getByTestId("fixture-close-sizing").locator("input").first();
		const suffix = sizeInput.locator("xpath=following-sibling::span[1]");
		const results: Array<{ title: string; focused: boolean }> = [];
		for (const long of [false, true, false]) {
			if (long !== (await suffix.textContent())?.includes("VERY-LONG")) await scriptClick(page, "Toggle long symbol");
			await expect.poll(async () => (await suffix.getAttribute("title")) ?? "").toMatch(long ? /VERY-LONG/ : /^$/);
			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			const box = await suffix.boundingBox();
			if (!box) throw new Error("missing suffix");
			await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
			results.push({
				title: await suffix.getAttribute("title").then((title) => title ?? ""),
				focused: await sizeInput.evaluate((node) => document.activeElement === node),
			});
		}
		expect(results.map((result) => result.focused)).toEqual([true, true, true]);
		expect(results[1].title).toContain("VERY-LONG");
	});
}

const UNIT_FOCUS_TARGETS = ["input", "unclipped unit", "clipped unit"] as const;
type UnitFocusTarget = (typeof UNIT_FOCUS_TARGETS)[number];

function unitField(page: Page, state: string) {
	const input = page.locator(`[data-unit-state="${state}"] input`);
	return { input, unit: input.locator("xpath=following-sibling::span[1]") };
}

async function setLongUnit(page: Page, long: boolean) {
	const { unit } = unitField(page, "editable");
	if (long !== (await unit.textContent())?.includes("VERY-LONG")) await scriptClick(page, "Toggle long symbol");
	await expect.poll(async () => (await unit.getAttribute("title")) ?? "").toMatch(long ? /VERY-LONG/ : /^$/);
}

/** Where a press on a target lands: the input's left part, or the unit's centre. */
async function targetPoint(page: Page, state: string, target: UnitFocusTarget) {
	const field = unitField(page, state);
	const box = await (target === "input" ? field.input : field.unit).boundingBox();
	if (!box) throw new Error(`missing ${state} ${target}`);
	return target === "input"
		? { x: box.x + 20, y: box.y + box.height / 2 }
		: { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Focuses the anchor button, presses the point (the pointer, or a tap) and reports what the press hit at that moment,
 * whether the field's input took focus and where focus ended.
 */
async function pressAt(page: Page, state: string, point: { x: number; y: number }, input: "mouse" | "touch" = "mouse") {
	await page.getByRole("button", { name: "Toggle label", exact: true }).focus();
	const hit = await page.evaluate(
		({ state, x, y }) => {
			const node = document.elementFromPoint(x, y);
			const field = document.querySelector(`[data-unit-state="${state}"]`);
			return { inField: node != null && field != null && field.contains(node), tag: node?.tagName ?? "" };
		},
		{ state, ...point },
	);
	if (input === "touch") await page.touchscreen.tap(point.x, point.y);
	else await page.mouse.click(point.x, point.y);
	const after = await page.evaluate((state) => {
		const field = document.querySelector<HTMLInputElement>(`[data-unit-state="${state}"] input`);
		const active = document.activeElement;
		return {
			focused: field != null && active === field,
			active: active ? `${active.tagName}:${active.getAttribute("aria-label") ?? ""}` : "",
			value: field?.value ?? "",
		};
	}, state);
	return { ...hit, ...after };
}

type PressReading = Awaited<ReturnType<typeof pressAt>>;

/** A field outside a dialog: input, unclipped unit, clipped unit. */
async function readFieldRow(page: Page, state: string) {
	const row: Record<string, PressReading> = {};
	for (const target of UNIT_FOCUS_TARGETS) {
		await setLongUnit(page, target === "clipped unit");
		row[target] = await pressAt(page, state, await targetPoint(page, state, target));
	}
	return row;
}

interface PressEvidence {
	popupMounted: boolean;
	popupEnding: boolean;
	fieldMounted: boolean;
	withinField: boolean;
	inPopup: boolean;
	inField: boolean;
	inBody: boolean;
	target: string;
	value: string;
}

/**
 * Records, in the capture phase of the real `pointerdown`, what the press met at that instant: whether the dialog and
 * the field are still mounted, whether the dialog carries its exit marker, whether the press point lies inside the
 * field's geometry at that moment, which node was hit and the input's value then.
 */
async function recordPressEvidence(page: Page, state: string) {
	await page.evaluate((state) => {
		const host = window as unknown as {
			unitPressEvidence: PressEvidence | null;
			unitPressState: string;
			unitPressListening?: boolean;
		};
		host.unitPressEvidence = null;
		host.unitPressState = state;
		if (host.unitPressListening) return;
		host.unitPressListening = true;
		window.addEventListener(
			"pointerdown",
			(event) => {
				const popup = document.querySelector('[role="dialog"]');
				const input = document.querySelector<HTMLInputElement>(`[data-unit-state="${host.unitPressState}"] input`);
				const field = input?.parentElement ?? null;
				const box = field?.getBoundingClientRect();
				const target = event.target instanceof Element ? event.target : null;
				host.unitPressEvidence = {
					popupMounted: popup != null,
					popupEnding: popup?.hasAttribute("data-ending-style") ?? false,
					fieldMounted: input != null,
					withinField:
						box != null &&
						event.clientX >= box.left &&
						event.clientX <= box.right &&
						event.clientY >= box.top &&
						event.clientY <= box.bottom,
					inPopup: popup != null && target != null && popup.contains(target),
					inField: field != null && target != null && field.contains(target),
					inBody: target != null && target !== document.documentElement && document.body.contains(target),
					target: target
						? `${target.tagName}${target.getAttribute("data-slot") ? `[data-slot=${target.getAttribute("data-slot")}]` : ""}${target.getAttribute("data-fixture-surface") ? `[data-fixture-surface=${target.getAttribute("data-fixture-surface")}]` : ""}${target.id ? `#${target.id}` : ""}.${[...target.classList].slice(0, 3).join(".")}`
						: "",
					value: input?.value ?? "",
				};
			},
			{ capture: true },
		);
	}, state);
}

async function readPressEvidence(page: Page) {
	return page.evaluate(() => (window as unknown as { unitPressEvidence: PressEvidence | null }).unitPressEvidence);
}

/** A field in a dialog, each target pressed during the dialog's exit transition (slowed through CDP). */
async function readExitRow(page: Page, presentation: "modal" | "drawer") {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("Animation.enable");
	const popup = page.locator('[role="dialog"]');
	const row: Record<string, PressReading & { valueBefore: string; atPress: PressEvidence | null }> = {};
	for (const target of UNIT_FOCUS_TARGETS) {
		await setLongUnit(page, target === "clipped unit");
		await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
		await page.getByRole("button", { name: `Open unit ${presentation === "modal" ? "dialog" : "drawer"}`, exact: true }).click();
		await expect(popup).toBeVisible();
		await expect(popup).not.toHaveAttribute("data-starting-style", "");
		await page.evaluate(() =>
			Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
		);
		await expect.poll(async () => (await unitField(page, presentation).unit.getAttribute("title")) ?? "").toMatch(
			target === "clipped unit" ? /VERY-LONG/ : /^$/,
		);
		const point = await targetPoint(page, presentation, target);
		await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.005 });
		await popup.getByRole("button", { name: "Close", exact: true }).click();
		await expect(popup).toHaveAttribute("data-ending-style", "");
		const valueBefore = await unitField(page, presentation).input.inputValue();
		await recordPressEvidence(page, presentation);
		const reading = await pressAt(page, presentation, point);
		row[target] = { ...reading, valueBefore, atPress: await readPressEvidence(page) };
		await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
		await expect(popup).toHaveCount(0);
	}
	return row;
}

function focusColumns(row: Record<string, { focused: boolean }>) {
	return UNIT_FOCUS_TARGETS.map((target) => row[target].focused);
}

/** The fixture page's own background, which a press falls through to while the phone sheet stops pointer events. */
const FIXTURE_CANVAS = "DIV.min-h-svh.bg-canvas.text-fg";

/** Every press during an exit met the mounted, ending dialog and field, inside the field's geometry, with the value unchanged. */
function expectExitPresses(row: Awaited<ReturnType<typeof readExitRow>>, label: string, hitsField: boolean) {
	for (const [target, reading] of Object.entries(row)) {
		const context = `${label} press on the ${target}`;
		expect(reading.valueBefore, `${context}: value before`).toBe("0.1234");
		expect(reading.value, `${context}: value after`).toBe("0.1234");
		expect(reading.atPress, `${context}: evidence at the press`).toMatchObject({
			popupMounted: true,
			popupEnding: true,
			fieldMounted: true,
			withinField: true,
			inPopup: hitsField,
			inField: hitsField,
			inBody: true,
			value: "0.1234",
		});
		if (!hitsField) expect(reading.atPress?.target, `${context}: the page canvas behind the sheet`).toBe(FIXTURE_CANVAS);
	}
}

test("gives a press on a clipped unit the focus result of a press on the input and on an unclipped unit in every state", async ({
	page,
}) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto("/account-actions.html?surface=suffix&part=unit-focus");
	const table: Record<string, boolean[]> = {};
	for (const state of ["editable", "read-only", "disabled", "inherited-disabled"]) {
		const row = await readFieldRow(page, state);
		for (const reading of Object.values(row)) expect(reading, `${state} press lands on the field`).toMatchObject({ inField: true, value: "0.1234" });
		if (state.endsWith("disabled")) {
			expect(row["clipped unit"].active, `${state} focus after a clipped unit`).toBe(row["unclipped unit"].active);
		}
		table[state] = focusColumns(row);
	}
	await page.setViewportSize({ width: 1363, height: 852 });
	const modal = await readExitRow(page, "modal");
	expectExitPresses(modal, "modal exit", true);
	table["modal exit"] = focusColumns(modal);
	await page.setViewportSize({ width: 320, height: 700 });
	const drawer = await readExitRow(page, "drawer");
	expectExitPresses(drawer, "drawer exit", false);
	table["drawer exit"] = focusColumns(drawer);
	const drawerTargets: Record<string, string[]> = { "drawer exit": Object.values(drawer).map((reading) => reading.atPress?.target ?? "") };
	for (const [theme, width] of [
		["light", 320],
		["dark", 390],
	] as const) {
		await scriptClick(page, `Theme ${theme}`);
		await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
		await page.setViewportSize({ width, height: 700 });
		const sample = await readExitRow(page, "drawer");
		const label = `drawer exit ${theme} ${width}`;
		expectExitPresses(sample, label, false);
		table[label] = focusColumns(sample);
		drawerTargets[label] = Object.values(sample).map((reading) => reading.atPress?.target ?? "");
	}
	test.info().annotations.push({ type: "unit-focus-table", description: JSON.stringify(table) });
	test.info().annotations.push({ type: "drawer-exit-targets", description: JSON.stringify(drawerTargets) });
	expect(table).toEqual({
		editable: [true, true, true],
		"read-only": [true, true, true],
		disabled: [false, false, false],
		"inherited-disabled": [false, false, false],
		"modal exit": [true, true, true],
		"drawer exit": [false, false, false],
		"drawer exit light 320": [false, false, false],
		"drawer exit dark 390": [false, false, false],
	});
});

test("leaves focus where an unclipped unit's press leaves it when a fieldset disables the input, after a remount too", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto("/account-actions.html?surface=suffix&part=unit-focus");
	const readings: Record<string, string[]> = {};
	for (const remount of [false, true]) {
		if (remount) await scriptClick(page, "Toggle label");
		const row: string[] = [];
		for (const target of ["unclipped unit", "clipped unit"] as const) {
			await setLongUnit(page, target === "clipped unit");
			row.push((await pressAt(page, "inherited-disabled", await targetPoint(page, "inherited-disabled", target))).active);
		}
		readings[remount ? "remounted" : "first"] = row;
	}
	expect(readings.first[1]).toBe(readings.first[0]);
	expect(readings.remounted[1]).toBe(readings.remounted[0]);
});

test("keeps forwarding a press on a clipped unit after the same field remounts its unit", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto("/account-actions.html?surface=suffix&part=unit-focus");
	await setLongUnit(page, true);
	const focused: boolean[] = [];
	for (let press = 0; press < 3; press += 1) {
		if (press > 0) await scriptClick(page, "Toggle label");
		await expect.poll(async () => (await unitField(page, "editable").unit.getAttribute("title")) ?? "").toMatch(/VERY-LONG/);
		focused.push((await pressAt(page, "editable", await targetPoint(page, "editable", "clipped unit"))).focused);
	}
	expect(focused).toEqual([true, true, true]);
});

test("focuses the input from a tap on its unit, short, clipped and short again", async ({ browser }) => {
	const context = await browser.newContext({
		baseURL: test.info().project.use.baseURL,
		viewport: { width: 320, height: 700 },
		hasTouch: true,
		isMobile: true,
	});
	const page = await context.newPage();
	try {
		await page.goto("/account-actions.html?surface=suffix&part=unit-focus");
		const focused: boolean[] = [];
		for (const long of [false, true, false]) {
			await setLongUnit(page, long);
			const target = long ? "clipped unit" : "unclipped unit";
			focused.push((await pressAt(page, "editable", await targetPoint(page, "editable", target), "touch")).focused);
		}
		expect(focused).toEqual([true, true, true]);
	} finally {
		await context.close();
	}
});

for (const width of [320, 375, 390]) {
	for (const locale of ["English", "العربية"]) {
		test(`keeps every Bridge amount whole, left to right and the Continue button in place in ${locale} at ${width}px`, async ({
			page,
		}) => {
			test.setTimeout(120_000);
			await page.setViewportSize({ width, height: 700 });
			await page.goto("/account-actions.html?surface=suffix&part=bridge");
			await page.getByRole("button", { name: locale, exact: true }).click();
			const surface = page.locator('[data-fixture-surface="bridge-amount"]');
			const input = surface.locator('[data-bridge-slot="usd-amount"] input');
			const next = surface.getByRole("button", { name: locale === "English" ? "Continue" : /.+/u }).last();
			const continueY = async () => (await next.boundingBox())?.y;
			const startY = await continueY();
			for (let digits = 1; digits <= 16; digits += 1) {
				for (const fraction of ["", ".98"]) {
					const value = `${"9876543210987654".slice(0, digits)}${fraction}`;
					await input.fill(value);
					const reading = await input.evaluate((node) => {
						const field = node as HTMLInputElement;
						const style = getComputedStyle(field);
						const row = field.parentElement as HTMLElement;
						const canvas = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
						canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
						const content =
							field.getBoundingClientRect().width -
							Number.parseFloat(style.borderLeftWidth) -
							Number.parseFloat(style.borderRightWidth) -
							Number.parseFloat(style.paddingLeft) -
							Number.parseFloat(style.paddingRight);
						return {
							direction: style.direction,
							hidden: canvas.measureText(field.value).width > content || field.scrollWidth > field.clientWidth + 1,
							inRow: field.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5,
							rowInside:
								row.getBoundingClientRect().left >= 0 && row.getBoundingClientRect().right <= document.documentElement.clientWidth,
							heights: [field.getBoundingClientRect().height, row.getBoundingClientRect().height],
						};
					});
					expect(reading, value).toEqual({
						direction: "ltr",
						hidden: false,
						inRow: true,
						rowInside: true,
						heights: [44, 44],
					});
					expect(await continueY(), value).toBe(startY);
				}
			}
			await input.fill("987654321.98");
			await input.press("Home");
			await input.press("Shift+End");
			expect(
				await input.evaluate((node) => [
					(node as HTMLInputElement).selectionStart,
					(node as HTMLInputElement).selectionEnd,
				]),
			).toEqual([0, 12]);
		});
	}
}

for (const width of [320, 390, 1440]) {
	for (const part of ["usdc", "hype"] as const) {
		for (const locale of ["English", "العربية"]) {
			test(`shows the largest recoverable ${part} amount whole in the pending funds notification in ${locale} at ${width}px`, async ({
				page,
			}) => {
				await page.setViewportSize({ width, height: 800 });
				await page.goto(`/account-actions.html?surface=suffix&part=${part}`);
				await page.getByRole("button", { name: locale, exact: true }).click();
				const amount = page.locator('[data-funds-recovery-slot="amount"]');
				await expect(amount).toBeVisible();
				await page.evaluate(() => document.fonts.ready);
				const reading = await amount.evaluate((node) => {
					const range = document.createRange();
					range.selectNodeContents(node);
					const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
					const body = node.closest('[data-funds-recovery-slot="summary"]') as HTMLElement;
					const toast = node.closest("[data-sonner-toast]") as HTMLElement;
					const bodyBox = body.getBoundingClientRect();
					const toastBox = toast.getBoundingClientRect();
					const lineTops = new Set(rects.map((rect) => Math.round(rect.top)));
					let clipped = false;
					for (let element: HTMLElement | null = body; element && element !== toast.parentElement; element = element.parentElement) {
						const style = getComputedStyle(element);
						const box = element.getBoundingClientRect();
						if (style.overflowX !== "visible" || style.overflowY !== "visible") {
							for (const rect of rects) {
								if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5 || rect.top < box.top - 0.5 || rect.bottom > box.bottom + 0.5)
									clipped = true;
							}
						}
					}
					return {
						text: node.textContent,
						lines: lineTops.size,
						inBody: rects.every((rect) => rect.left >= bodyBox.left - 0.5 && rect.right <= bodyBox.right + 0.5),
						inToast: rects.every((rect) => rect.left >= toastBox.left && rect.right <= toastBox.right),
						clipped,
						bodyScroll: body.scrollWidth <= body.clientWidth + 1,
					};
				});
				expect(reading.text).toMatch(part === "usdc" ? /9,007,199,254\.740991 USDC/u : /90,071,992\.54740991 HYPE/u);
				expect(reading).toMatchObject({ lines: 1, inBody: true, inToast: true, clipped: false, bodyScroll: true });
			});
		}
	}
}

for (const theme of ["light", "dark"] as const) {
	test(`renders the LI.FI credit at full opacity with at least 4.5:1 contrast in the ${theme} theme`, async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 700 });
		await page.goto("/account-actions.html?surface=suffix&part=bridge");
		await page.getByRole("button", { name: `Theme ${theme}`, exact: true }).click();
		await page.mouse.move(0, 0);
		const link = page.locator('a[href="https://li.fi"]');
		await expect(link).toBeVisible();
		const reading = await link.evaluate((node) => {
			const parse = (value: string) => {
				const [r, g, b, a = 1] = (value.match(/[\d.]+/gu) ?? []).map(Number);
				return { r, g, b, a };
			};
			let opacity = 1;
			let background: { r: number; g: number; b: number; a: number } | null = null;
			for (let element: Element | null = node; element; element = element.parentElement) {
				const style = getComputedStyle(element);
				opacity *= Number(style.opacity);
				const fill = parse(style.backgroundColor);
				if (!background && fill.a > 0.99) background = fill;
			}
			const base = background ?? { r: 255, g: 255, b: 255, a: 1 };
			const text = parse(getComputedStyle(node).color);
			const alpha = text.a * opacity;
			const mix = (channel: "r" | "g" | "b") => text[channel] * alpha + base[channel] * (1 - alpha);
			const luminance = (rgb: number[]) =>
				rgb
					.map((value) => value / 255)
					.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
					.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
			const foreground = luminance([mix("r"), mix("g"), mix("b")]);
			const backdrop = luminance([base.r, base.g, base.b]);
			const [high, low] = [foreground, backdrop].sort((left, right) => right - left);
			return { opacity, contrast: (high + 0.05) / (low + 0.05) };
		});
		expect(reading.opacity).toBe(1);
		expect(reading.contrast).toBeGreaterThanOrEqual(4.5);
	});
}

const ALL_LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;

for (const width of [320, 390, 960, 1363]) {
	test(`fits both deposit methods in all 14 languages at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 852 });
		await page.goto("/account-actions.html?surface=funds");
		await page.getByRole("button", { name: "Theme dark", exact: true }).click();
		await page.getByRole("button", { name: "Toggle card funding" }).click();
		const dialog = page.getByRole("dialog");
		for (const kind of ["embedded", "external"]) {
			if (kind === "external") await page.getByRole("button", { name: "Toggle email" }).click();
			await page.getByRole("button", { name: "Open deposit" }).click();
			await waitForDialogTransition(page);
			for (const locale of ALL_LOCALES) {
				await page.evaluate(
					(code) => (window as unknown as { loadFixtureLocale: (code: string) => Promise<void> }).loadFixtureLocale(code),
					locale,
				);
				await expect(page.locator("html")).toHaveAttribute("lang", locale);
				if (locale === "zh" && kind === "embedded") {
					await expect(dialog.getByRole("heading", { name: "存款", level: 3, exact: true })).toBeVisible();
					await dialog.screenshot({ path: test.info().outputPath(`deposit-zh-${width}.png`) });
				}
				const layout = await dialog.evaluate(async (node) => {
					await document.fonts.ready;
					const buttons = [...node.querySelectorAll<HTMLElement>("[data-deposit-method]")];
					const [first, second] = buttons.map((button) => button.getBoundingClientRect());
					const divider = getComputedStyle(buttons[1], "::before");
					return {
						overflow: [node, ...buttons, ...node.querySelectorAll("[data-deposit-method] span")].some(
							(element) => element.scrollWidth > element.clientWidth + 1,
						),
						gap: second.top - first.bottom,
						left: divider.left,
						right: divider.right,
					};
				});
				expect(layout, `${kind} ${locale}`).toEqual({
					overflow: false,
					gap: 0,
					left: locale === "ar" ? "12px" : "56px",
					right: locale === "ar" ? "56px" : "12px",
				});
			}
			await page.keyboard.press("Escape");
			await expect(dialog).toHaveCount(0);
		}
	});
}

for (const width of [320, 375]) {
	test(`keeps the Bridge Continue button in place across every font-size step in all 14 languages at ${width}px`, async ({
		page,
	}) => {
		test.setTimeout(240_000);
		await page.setViewportSize({ width, height: 700 });
		await page.goto("/account-actions.html?surface=suffix&part=bridge");
		const surface = page.locator('[data-fixture-surface="bridge-amount"]');
		const input = surface.locator('[data-bridge-slot="usd-amount"] input');
		const moved: string[] = [];
		for (const locale of ALL_LOCALES) {
			await page.evaluate((code) => (window as unknown as { loadFixtureLocale: (code: string) => Promise<void> }).loadFixtureLocale(code), locale);
			await expect(page.locator("html")).toHaveAttribute("lang", locale);
			const next = surface.getByRole("button").last();
			await input.fill("");
			const start = (await next.boundingBox())?.y;
			for (const value of ["9", "98765432", "987654321", "9876543210", "987654321098", "9876543210987", "98765432109876", "9876543210987654.98"]) {
				await input.fill(value);
				const y = (await next.boundingBox())?.y;
				if (y !== start) moved.push(`${locale} ${value}: ${start} -> ${y}`);
			}
		}
		expect(moved).toEqual([]);
	});
}

for (const viewport of [
	{ width: 320, height: 850 },
	{ width: 1363, height: 852 },
]) {
	test(`keeps the Withdraw Max label in place and clear of the amount before and after focus, while hovered and after at ${viewport.width}px`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		await page.goto("/account-actions.html?surface=funds");
		await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
		const dialog = page.getByRole("dialog");
		const input = dialog.locator("[data-suffix-layout] input");
		await input.fill("987654321.12");
		await page.evaluate(() =>
			Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
		);
		await input.blur();
		const read = async () => {
			await page.evaluate(() =>
				Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
			);
			return input.evaluate((node) => {
				const field = node as HTMLInputElement;
				const max = field.parentElement?.querySelector("button") as HTMLElement;
				const style = getComputedStyle(field);
				const box = field.getBoundingClientRect();
				const contentRight = box.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight);
				const range = document.createRange();
				range.selectNodeContents(max);
				const text = range.getBoundingClientRect();
				const maxBox = max.getBoundingClientRect();
				return {
					max: [maxBox.left, maxBox.top, maxBox.width, maxBox.height].map((value) => Math.round(value * 100) / 100),
					gap: Math.round((text.left - contentRight) * 100) / 100,
					overlap: box.bottom > text.top && box.top < text.bottom && contentRight > text.left + 0.5,
				};
			});
		};
		const rest = await read();
		await input.focus();
		const focused = await read();
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("DOM.enable");
		await cdp.send("CSS.enable");
		const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
		const { nodeId } = await cdp.send("DOM.querySelector", {
			nodeId: root.nodeId,
			selector: '[role="dialog"] [data-suffix-layout] > button',
		});
		await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["hover"] });
		await dialog.locator("[data-suffix-layout] > button").hover({ force: true });
		const hovered = await read();
		await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
		await page.mouse.move(1, 1);
		const left = await read();
		await page.keyboard.press("Tab");
		await expect(dialog.locator("[data-suffix-layout] > button")).toBeFocused();
		const maxFocused = await read();
		expect(rest.overlap).toBe(false);
		expect(rest.gap).toBeGreaterThanOrEqual(0);
		expect({ focused, hovered, left, maxFocused }).toEqual({ focused: rest, hovered: rest, left: rest, maxFocused: rest });
	});
}

test("shows the whole read-only withdrawal address inside its box on phones", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 852 });
	await page.goto("/account-actions.html?surface=funds");
	await page.getByRole("button", { name: "Toggle email" }).click();
	await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
	await waitForDialogTransition(page);
	const dialog = page.getByRole("dialog");
	const address = dialog.locator('[data-slot="withdraw-destination"]');
	await expect(address).toHaveText(/^0x[0-9a-fA-F]{40}$/);
	for (const width of [320, 375, 393]) {
		await page.setViewportSize({ width, height: 852 });
		for (const locale of ["en", "ru", "ar"]) {
			await page.evaluate(
				(code) => (window as unknown as { loadFixtureLocale: (code: string) => Promise<void> }).loadFixtureLocale(code),
				locale,
			);
			await expect(page.locator("html")).toHaveAttribute("lang", locale);
			const reading = await address.evaluate((node) => {
				const box = node.getBoundingClientRect();
				const range = document.createRange();
				range.selectNodeContents(node);
				const outside = [...range.getClientRects()].filter(
					(line) => line.left < box.left || line.right > box.right || line.top < box.top || line.bottom > box.bottom,
				);
				let amount = node.closest('[role="dialog"]')?.querySelector('input[inputmode="decimal"]');
				while (amount && getComputedStyle(amount).borderTopWidth === "0px") amount = amount.parentElement;
				if (!amount) throw new Error("Missing the amount field");
				return {
					outside: outside.length,
					tall: box.height >= 44,
					corners: getComputedStyle(node).borderTopLeftRadius === getComputedStyle(amount).borderTopLeftRadius,
					edges: Math.abs(box.left - amount.getBoundingClientRect().left) < 1,
				};
			});
			expect(reading, `${locale} at ${width}px`).toEqual({ outside: 0, tall: true, corners: true, edges: true });
		}
	}
});

test("keeps the read-only withdrawal address a field the keyboard can reach and copy on desktop", async ({ page }) => {
	for (const width of [1001, 1440]) {
		await page.setViewportSize({ width, height: 852 });
		await page.goto("/account-actions.html?surface=funds");
		await page.getByRole("button", { name: "Toggle email" }).click();
		await page.getByRole("button", { name: "Open withdraw", exact: true }).click();
		await waitForDialogTransition(page);
		const dialog = page.getByRole("dialog");
		const address = dialog.getByRole("textbox", { name: "Destination address", exact: true });
		await expect(address).toHaveValue(/^0x[0-9a-fA-F]{40}$/);
		await expect(address).toHaveJSProperty("readOnly", true);
		await dialog.getByRole("button", { name: /^Max/ }).focus();
		await page.keyboard.press("Tab");
		await expect(address, `Tab at ${width}px`).toBeFocused();
		await page.keyboard.press("ControlOrMeta+a");
		const selected = await address.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd]);
		expect(selected, `selection at ${width}px`).toEqual([0, 42]);
	}
});
