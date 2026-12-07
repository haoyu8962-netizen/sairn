import { type ElementHandle, expect, type Locator, type Page } from "@playwright/test";

/** The interface languages added in p43; the order-entry suites switch to each through the real catalog. */
export const ADDED_LOCALES = ["ko", "zh-TW", "vi", "tr", "ru", "pt", "id"] as const;
/** The added languages whose order-entry labels measured widest before their fixes (2026-11-26 work record). */
export const LONG_ADDED_LOCALES = ["ru", "pt", "tr", "vi"] as const;
/** `data-order-type` values of the fixture in the order the order-type menus list them. */
export const ORDER_TYPE_IDS = [
	"market",
	"limit",
	"stopMarket",
	"stopLimit",
	"takeProfitMarket",
	"takeProfitLimit",
	"twap",
	"scale",
] as const;

export interface OrderEntryLabels {
	orderType: string;
	advancedOrderTypes: string;
	orders: string[];
	/** What the phone order-type trigger shows: the take-profit types use their compact names there. */
	triggers: string[];
	cross: string;
	isolated: string;
	marginMode: string;
	size: string;
	useMax: string;
	price: string;
	startPrice: string;
	endPrice: string;
	advancedSettings: string;
	triggerPrice: string;
	maxPrice: string;
}

interface OrderEntryFixtureApi {
	activate(locale: string): Promise<{ locale: string; fontsReady: boolean }>;
	setMarginMode(marginMode: "cross" | "isolated"): void;
	labels(): OrderEntryLabels;
}

type FixtureWindow = Window & { __orderEntryFixture?: OrderEntryFixtureApi };

/** Activates `locale` with `dynamicActivate`, waits for its font subsets and returns its catalog labels. */
export async function activateLocale(page: Page, locale: string): Promise<OrderEntryLabels> {
	const result = await page.evaluate((next) => {
		const api = (window as FixtureWindow).__orderEntryFixture;
		if (!api) throw new Error("Missing order-entry fixture API");
		return api.activate(next);
	}, locale);
	expect(result, `${locale} catalog and fonts`).toEqual({ locale, fontsReady: true });
	await expect(page.locator("html")).toHaveAttribute("lang", locale);
	const labels = await page.evaluate(() => {
		const api = (window as FixtureWindow).__orderEntryFixture;
		if (!api) throw new Error("Missing order-entry fixture API");
		return api.labels();
	});
	if (locale !== "en") expect(labels.orderType, `${locale} renders its own catalog`).not.toBe("Order type");
	expect(new Set(labels.orders).size, `${locale} order type labels are distinct`).toBe(ORDER_TYPE_IDS.length);
	return labels;
}

/** Fails unless `locator` resolves to the very element `handle` held before the language switch. */
export async function expectSameNode(locator: Locator, handle: ElementHandle | null, message: string): Promise<void> {
	expect(handle, message).not.toBeNull();
	expect(await locator.evaluate((node, held) => node === held, handle), message).toBe(true);
}

export function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Switches the fixture's margin mode the way a confirmed margin-mode change updates `useAssetLeverage`. */
export async function setMarginMode(page: Page, marginMode: "cross" | "isolated"): Promise<void> {
	await page.evaluate((next) => {
		const api = (window as FixtureWindow).__orderEntryFixture;
		if (!api) throw new Error("Missing order-entry fixture API");
		api.setMarginMode(next);
	}, marginMode);
}
