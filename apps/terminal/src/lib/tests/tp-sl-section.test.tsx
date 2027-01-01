// @vitest-environment jsdom

import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TpSlSection } from "@/components/trade/tradebox/tp-sl-section";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { createI18nRoot } from "./harness/react";

const numberFormatSetting = vi.hoisted(() => ({ locale: "en-US" }));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => numberFormatSetting.locale,
}));

describe("TpSlSection position ROE shortcuts", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		numberFormatSetting.locale = "en-US";
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("keeps ROE based on entry price while disabling targets invalid against the live mark", () => {
		const onTpPriceChange = vi.fn();
		act(() => {
			root.render(
				createElement(TpSlSection, {
					leverage: 20,
					onSlPriceChange: vi.fn(),
					onTpPriceChange,
					quickPercentMode: "roe",
					referencePrice: 100,
					side: "buy",
					size: 1,
					slPrice: "",
					szDecimals: 2,
					tpPrice: "",
					triggerValidationPrice: 102,
				}),
			);
		});

		const buttons = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Set to 25%"]');
		expect(buttons[0]?.disabled).toBe(true);

		const fiftyPercentButtons = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Set to 50%"]');
		expect(fiftyPercentButtons[0]?.disabled).toBe(false);
		act(() => fiftyPercentButtons[0]?.click());
		expect(onTpPriceChange).toHaveBeenCalledWith("102.50");
	});

	it("provides 44px input and shortcut targets when embedded in a mobile sheet", () => {
		act(() => {
			root.render(
				createElement(TpSlSection, {
					mobileTouchSafe: true,
					onSlPriceChange: vi.fn(),
					onTpPriceChange: vi.fn(),
					referencePrice: 100,
					side: "buy",
					size: 1,
					slPrice: "",
					tpPrice: "",
				}),
			);
		});

		const inputs = container.querySelectorAll<HTMLInputElement>('input[placeholder="Price"]');
		expect(inputs).toHaveLength(2);
		for (const input of inputs) expect(input.className).toContain("max-[1001px]:h-11");

		const shortcutButtons = container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Set to"]');
		expect(shortcutButtons.length).toBeGreaterThan(0);
		for (const button of shortcutButtons) {
			expect(button.className).toContain("max-[1001px]:min-h-11");
			expect(button.className).toContain("max-[1001px]:min-w-11");
		}
	});

	it("preserves exact string prices in the position-dialog precision mode", () => {
		const onTpPriceChange = vi.fn();
		act(() => {
			root.render(
				createElement(TpSlSection, {
					leverage: 20,
					onSlPriceChange: vi.fn(),
					onTpPriceChange,
					preserveFinancialPrecision: true,
					quickPercentMode: "roe",
					referencePrice: "9007199254740993",
					side: "buy",
					size: "0.123456789012345678",
					slPrice: "",
					szDecimals: 2,
					tpPrice: "",
				}),
			);
		});

		const buttons = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Set to 25%"]');
		act(() => buttons[0]?.click());
		expect(onTpPriceChange).toHaveBeenCalledWith("9119789245425255");
	});

	it("renders linked PnL inputs with an accessible unit toggle", () => {
		const onUnitToggle = vi.fn();
		act(() => {
			root.render(
				createElement(TpSlSection, {
					linkedReturnInputs: {
						onUnitToggle,
						sl: {
							ariaLabel: "Stop loss amount",
							onChange: vi.fn(),
							placeholder: "Loss",
							value: "5",
						},
						tp: {
							ariaLabel: "Take profit amount",
							onChange: vi.fn(),
							placeholder: "Profit",
							value: "10",
						},
						unitLabel: "%",
					},
					mobileTouchSafe: true,
					onSlPriceChange: vi.fn(),
					onTpPriceChange: vi.fn(),
					referencePrice: 100,
					side: "buy",
					size: 1,
					slPrice: "95",
					tpPrice: "105",
					tpError: "Invalid take profit",
				}),
			);
		});

		const tpPriceInput = container.querySelector<HTMLInputElement>('input[aria-label="Take Profit"]');
		const tpReturnInput = container.querySelector<HTMLInputElement>('input[aria-label="Take profit amount"]');
		expect(tpReturnInput?.value).toBe("10");
		expect(tpPriceInput?.inputMode).toBe("decimal");
		expect(tpPriceInput?.getAttribute("aria-invalid")).toBe("true");
		expect(tpReturnInput?.getAttribute("aria-invalid")).toBe("true");
		expect(tpPriceInput?.getAttribute("aria-describedby")).toBeTruthy();
		expect(container.querySelector(`label[for="${tpPriceInput?.id}"]`)?.textContent).toBe("Take Profit");
		expect(container.querySelector('[role="alert"]')?.textContent).toBe("Invalid take profit");
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Stop loss amount"]')?.value).toBe("5");
		const toggles = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Toggle profit and loss unit"]');
		expect(toggles).toHaveLength(2);
		for (const toggle of toggles) {
			expect(toggle.className).toContain("max-[1001px]:min-h-11");
			expect(toggle.textContent).toBe("%");
			expect(toggle.getAttribute("aria-pressed")).toBe("true");
		}
		act(() => toggles[0]?.click());
		expect(onUnitToggle).toHaveBeenCalledOnce();
	});

	it("keeps framed order fields compact with iOS-safe text on mobile", () => {
		act(() => {
			root.render(
				createElement(TpSlSection, {
					framed: true,
					linkedReturnInputs: {
						onUnitToggle: vi.fn(),
						sl: { ariaLabel: "Stop loss return", onChange: vi.fn(), placeholder: "Loss", value: "" },
						tp: { ariaLabel: "Take profit return", onChange: vi.fn(), placeholder: "Profit", value: "" },
						unitLabel: "%",
					},
					mobileTouchSafe: true,
					onSlPriceChange: vi.fn(),
					onTpPriceChange: vi.fn(),
					referencePrice: 100,
					side: "buy",
					size: 1,
					slPrice: "",
					tpError: "Invalid take profit",
					tpPrice: "100",
				}),
			);
		});

		const priceInput = container.querySelector<HTMLInputElement>('input[aria-label="Take Profit"]');
		const returnInput = container.querySelector<HTMLInputElement>('input[aria-label="Take profit return"]');
		const toggles = container.querySelectorAll<HTMLButtonElement>('button[role="combobox"][aria-label$="return unit"]');
		expect(priceInput?.parentElement?.className).toContain("h-8.25");
		expect(returnInput?.parentElement?.className).toContain("h-8.25");
		expect(priceInput?.parentElement?.className).not.toContain("max-[1001px]:h-11");
		expect(returnInput?.parentElement?.className).not.toContain("max-[1001px]:h-11");
		expect(priceInput?.className).toContain("text-xs");
		expect(returnInput?.className).toContain("text-xs");
		expect(priceInput?.className).not.toContain("max-[1001px]:h-11");
		expect(returnInput?.className).not.toContain("max-[1001px]:h-11");
		expect(priceInput?.className).toContain("max-[1001px]:text-base");
		expect(returnInput?.className).toContain("max-[1001px]:text-base");
		expect(priceInput?.getAttribute("aria-invalid")).toBe("true");
		expect(returnInput?.getAttribute("aria-invalid")).toBe("false");
		expect(returnInput?.getAttribute("aria-describedby")).toBeNull();
		expect(container.querySelector('[role="alert"]')?.textContent).toBe("Invalid take profit");
		expect(toggles).toHaveLength(2);
		for (const toggle of toggles) {
			expect(toggle.getAttribute("aria-haspopup")).toBe("listbox");
			expect(toggle.className).not.toMatch(/before:|after:|h-11/);
		}
	});

	it("formats TP/SL PnL with the verified non-default quote token", () => {
		act(() => {
			root.render(
				createElement(TpSlSection, {
					onSlPriceChange: vi.fn(),
					onTpPriceChange: vi.fn(),
					preserveFinancialPrecision: true,
					quoteSymbol: "USDT0",
					referencePrice: "100",
					side: "buy",
					size: "2",
					slPrice: "95",
					tpPrice: "110",
				}),
			);
		});

		expect(container.textContent).toContain("+20.00 USDT0");
		expect(container.textContent).toContain("-10.00 USDT0");
		expect(container.textContent).not.toContain("$");
	});

	it("writes the estimated PnL and Risk/Reward amounts in the position's collateral, bare when it is unknown", () => {
		function renderSection(pnlCollateralSymbol: string | null) {
			root.render(
				createElement(TpSlSection, {
					onSlPriceChange: vi.fn(),
					onTpPriceChange: vi.fn(),
					pnlCollateralSymbol,
					preserveFinancialPrecision: true,
					quoteSymbol: pnlCollateralSymbol === null ? "USDC" : "USDT0",
					referencePrice: "100",
					side: "buy",
					size: "2",
					slPrice: "90",
					tpPrice: "110",
				}),
			);
		}
		function getRiskRewardAmounts(): string[] {
			const label = Array.from(container.querySelectorAll("span")).find((span) => span.textContent === "Risk/Reward");
			const amounts = label?.parentElement?.parentElement?.lastElementChild;
			return Array.from(amounts?.children ?? []).map((element) => element.textContent ?? "");
		}

		act(() => renderSection(null));
		expect(container.textContent).toContain("+20.00");
		expect(container.textContent).toContain("-20.00");
		expect(container.textContent).not.toContain("$");
		expect(container.textContent).not.toContain("USDC");
		expect(getRiskRewardAmounts()).toEqual(["-20.00", "+20.00"]);

		act(() => renderSection("USDT"));
		expect(container.textContent).toContain("+20.00 USDT");
		expect(container.textContent).not.toContain("USDT0");
		expect(getRiskRewardAmounts()).toEqual(["-20.00 USDT", "+20.00 USDT"]);
	});

	it("rewrites the estimated TP/SL PnL in place when the number format changes", () => {
		act(() => {
			root.render(
				createElement(TpSlSection, {
					onSlPriceChange: vi.fn(),
					onTpPriceChange: vi.fn(),
					preserveFinancialPrecision: true,
					quoteSymbol: "USDC",
					referencePrice: "100",
					side: "buy",
					size: "200",
					slPrice: "95",
					tpPrice: "110",
				}),
			);
		});
		expect(container.textContent).toContain("+$2,000.00");
		expect(container.textContent).toContain("-$1,000.00");
		const tpPriceInput = container.querySelector<HTMLInputElement>('input[placeholder="Price"]');

		numberFormatSetting.locale = "de-DE";
		act(() => notifyNumberFormatChange());

		expect(container.querySelector<HTMLInputElement>('input[placeholder="Price"]')).toBe(tpPriceInput);
		expect(tpPriceInput?.value).toBe("110");
		expect(container.textContent).toContain("+$2.000,00");
		expect(container.textContent).toContain("-$1.000,00");
		expect(container.textContent).not.toContain("2,000.00");
	});

	it.each([
		["buy", "90", "70", true],
		["buy", "90", "70", false],
		["sell", "110", "130", true],
		["sell", "110", "130", false],
		["buy", "100", "70", true],
		["buy", "100", "70", false],
	] as const)(
		"shows no risk/reward for a %s whose take profit at %s earns nothing (stop %s, exact %s)",
		(side, tpPrice, slPrice, preserveFinancialPrecision) => {
			function renderSection(takeProfit: string) {
				root.render(
					createElement(TpSlSection, {
						onSlPriceChange: vi.fn(),
						onTpPriceChange: vi.fn(),
						preserveFinancialPrecision,
						quoteSymbol: "USDC",
						referencePrice: preserveFinancialPrecision ? "100" : 100,
						side,
						size: preserveFinancialPrecision ? "1" : 1,
						slPrice,
						tpPrice: takeProfit,
					}),
				);
			}

			act(() => renderSection(side === "buy" ? "130" : "70"));
			expect(container.textContent).toContain("Risk/Reward1:1");

			act(() => renderSection(tpPrice));
			expect(container.textContent).not.toContain("Risk/Reward");
			expect(container.textContent).toContain("-$30.00");
			if (tpPrice !== "100") expect(container.textContent).toContain("-$10.00");
		},
	);

	it("writes the risk/reward ratio with the number-format decimal sign", () => {
		function renderSection(tpPrice: string) {
			root.render(
				createElement(TpSlSection, {
					onSlPriceChange: vi.fn(),
					onTpPriceChange: vi.fn(),
					preserveFinancialPrecision: true,
					quoteSymbol: "USDC",
					referencePrice: "100",
					side: "buy",
					size: "200",
					slPrice: "90",
					tpPrice,
				}),
			);
		}
		function getRiskRewardLabel(): string | null | undefined {
			const label = Array.from(container.querySelectorAll("span")).find((span) => span.textContent === "Risk/Reward");
			return label?.nextElementSibling?.textContent;
		}

		act(() => renderSection("115"));
		expect(getRiskRewardLabel()).toBe("1:1.5");

		numberFormatSetting.locale = "de-DE";
		act(() => notifyNumberFormatChange());
		expect(getRiskRewardLabel()).toBe("1:1,5");

		act(() => renderSection("104"));
		expect(getRiskRewardLabel()).toBe("2,5:1");

		numberFormatSetting.locale = "fr-FR";
		act(() => notifyNumberFormatChange());
		expect(getRiskRewardLabel()).toBe("2,5:1");

		act(() => renderSection("120"));
		expect(getRiskRewardLabel()).toBe("1:2");
	});
});
