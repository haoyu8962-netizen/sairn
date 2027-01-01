/** @vitest-environment jsdom */

import { act, type ChangeEvent, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileOrderModificationModal } from "@/components/trade/mobile/mobile-order-modification-modal";
import { MobileTradePriceField } from "@/components/trade/mobile/mobile-trade-price-field";
import { normalizeDecimalInputEvent } from "@/components/ui/decimal-input-event";
import { NumberInput } from "@/components/ui/number-input";
import { createI18nRoot } from "./harness/react";

const formatSettings = vi.hoisted(() => ({
	numberFormatLocale: "en-US" as "en-US" | "de-DE" | "fr-FR",
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	getResolvedFormatLocale: () => formatSettings.numberFormatLocale,
}));

describe("decimal input normalization", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		formatSettings.numberFormatLocale = "en-US";
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.unstubAllGlobals();
	});

	function typeValue(value: string, input = container.querySelector<HTMLInputElement>("input")): void {
		if (!input) throw new Error("input not rendered");
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		act(() => {
			setter?.call(input, value);
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
	}

	it("accepts a typed comma as the decimal point in NumberInput when the format displays a comma", () => {
		formatSettings.numberFormatLocale = "de-DE";
		const onChange = vi.fn((event: { target: HTMLInputElement }) => event.target.value);
		act(() => root.render(<NumberInput value="" onChange={onChange} />));

		typeValue("1,5");

		expect(onChange).toHaveBeenCalledOnce();
		expect(onChange.mock.results[0]?.value).toBe("1.5");
	});

	it("passes a normalized decimal through MobileTradePriceField, PriceInput and NumberInput", () => {
		formatSettings.numberFormatLocale = "de-DE";
		const onValue = vi.fn();
		act(() =>
			root.render(
				<MobileTradePriceField label="Price" inputMode="decimal" value="" onChange={(e) => onValue(e.target.value)} />,
			),
		);
		typeValue("1,5");
		expect(onValue).toHaveBeenCalledExactlyOnceWith("1.5");
	});

	it("normalizes each of the three mobile modification fields before notifying its own handler", () => {
		formatSettings.numberFormatLocale = "de-DE";
		vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		const trigger = vi.fn();
		const limit = vi.fn();
		const size = vi.fn();
		act(() =>
			root.render(
				<MobileOrderModificationModal
					open
					marketLabel="ETH"
					directionLabel="Buy"
					directionTone="positive"
					typeLabel="Stop Limit"
					sizeValue=""
					triggerPriceValue=""
					limitPriceValue=""
					sizeInvalid={false}
					triggerPriceInvalid={false}
					limitPriceInvalid={false}
					isInteractionLocked={false}
					isConfirmDisabled={false}
					onSizeChange={size}
					onTriggerPriceChange={trigger}
					onLimitPriceChange={limit}
					onOpenChange={vi.fn()}
					onConfirm={vi.fn()}
				/>,
			),
		);
		typeValue("1,5", document.querySelector<HTMLInputElement>('input[aria-label="Trigger Price"]'));
		typeValue("2,5", document.querySelector<HTMLInputElement>('input[aria-label="Price"]'));
		typeValue("3,5", document.querySelector<HTMLInputElement>('input[aria-label="Size"]'));
		expect(trigger).toHaveBeenCalledExactlyOnceWith("1.5");
		expect(limit).toHaveBeenCalledExactlyOnceWith("2.5");
		expect(size).toHaveBeenCalledExactlyOnceWith("3.5");
	});

	it("lets the comma key through NumberInput's keydown filter only when the format displays a comma", () => {
		const onChange = vi.fn();
		const pressKey = (key: string): boolean => {
			const input = container.querySelector<HTMLInputElement>("input");
			if (!input) throw new Error("input not rendered");
			let accepted = false;
			act(() => {
				accepted = input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
			});
			return accepted;
		};

		formatSettings.numberFormatLocale = "de-DE";
		act(() => root.render(<NumberInput value="1" onChange={onChange} />));
		expect(pressKey(",")).toBe(true);
		expect(pressKey(".")).toBe(true);
		expect(pressKey("x")).toBe(false);

		formatSettings.numberFormatLocale = "en-US";
		act(() => root.render(<NumberInput value="2" onChange={onChange} />));
		expect(pressKey(",")).toBe(false);
		expect(pressKey(".")).toBe(true);
	});

	describe("typing a separator or a sign over a selection", () => {
		interface TypingOptions {
			allowNegative?: boolean;
			selection?: [start: number, end: number];
		}

		function typeKeys(initial: string, keys: string, { allowNegative = false, selection }: TypingOptions = {}): string {
			let current = initial;
			function Field() {
				const [value, setValue] = useState(initial);
				current = value;
				return (
					<NumberInput allowNegative={allowNegative} value={value} onChange={(event) => setValue(event.target.value)} />
				);
			}
			act(() => root.render(<Field />));
			const input = container.querySelector<HTMLInputElement>("input");
			if (!input) throw new Error("input not rendered");
			input.setSelectionRange(selection?.[0] ?? 0, selection?.[1] ?? initial.length);
			for (const key of keys) {
				const accepted = input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
				if (!accepted) continue;
				const start = input.selectionStart ?? 0;
				const edited = input.value.slice(0, start) + key + input.value.slice(input.selectionEnd ?? start);
				const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
				act(() => {
					setter?.call(input, edited);
					input.setSelectionRange(start + 1, start + 1);
					input.dispatchEvent(new Event("input", { bubbles: true }));
				});
			}
			expect(input.value).toBe(current);
			return current;
		}

		it.each([
			["the whole value", "1.5", ".5", [0, 3], ".5"],
			["the start, with the point", "1.55", ".", [0, 2], ".55"],
			["the middle, with the point", "12.34", ".", [1, 4], "1.4"],
			["the end, with the point", "1.5", ".2", [1, 3], "1.2"],
			["only the point", "1.5", ".", [1, 2], "1.5"],
		] as const)("replaces %s", (_part, initial, keys, [start, end], expected) => {
			expect(typeKeys(initial, keys, { selection: [start, end] })).toBe(expected);
		});

		it.each([
			["at the start", [0, 1]],
			["at the end", [2, 3]],
			["without a selection", [3, 3]],
		] as const)("still refuses a second point %s when the first one stays", (_part, [start, end]) => {
			expect(typeKeys("1.5", ".", { selection: [start, end] })).toBe("1.5");
		});

		it("replaces the whole value with a typed comma when the format displays a comma", () => {
			formatSettings.numberFormatLocale = "de-DE";
			expect(typeKeys("1.5", ",5")).toBe(".5");
			expect(typeKeys("1.5", ",", { selection: [3, 3] })).toBe("1.5");
		});

		it("replaces a selected negative value with another one and keeps a single sign", () => {
			expect(typeKeys("-1.5", "-.5", { allowNegative: true })).toBe("-.5");
			expect(typeKeys("-1.5", "-", { allowNegative: true, selection: [0, 0] })).toBe("-1.5");
			expect(typeKeys("1.5", "-", { selection: [0, 3] })).toBe("1.5");
		});
	});

	it.each([
		["the whole value", "0.5", "0.5"],
		["the start, keeping the point", "3.5", "3.5"],
		["the middle, replacing the point", "1.25", "1.25"],
		["a second point", "1.5.2", null],
	])("accepts a pasted value over %s only as one number", (_part, pasted, expected) => {
		const accepted: string[] = [];
		act(() => root.render(<NumberInput value="1.5" onChange={(event) => accepted.push(event.target.value)} />));
		typeValue(pasted);
		expect(accepted).toEqual(expected === null ? [] : [expected]);
	});

	it.each([
		["-", false, null],
		["-.", false, null],
		[".", false, "."],
		["", false, ""],
		["-", true, "-"],
		["-.", true, "-."],
	])(
		"takes an inserted %j with allowNegative=%s only when a number can follow it",
		(inserted, allowNegative, expected) => {
			const accepted: string[] = [];
			act(() =>
				root.render(
					<NumberInput
						allowNegative={allowNegative}
						value="1"
						onChange={(event) => accepted.push(event.target.value)}
					/>,
				),
			);
			typeValue(inserted);
			expect(accepted).toEqual(expected === null ? [] : [expected]);
		},
	);

	it("keeps rejecting a comma in NumberInput under the default format", () => {
		const onChange = vi.fn();
		act(() => root.render(<NumberInput value="" onChange={onChange} />));

		typeValue("1,5");

		expect(onChange).not.toHaveBeenCalled();
	});

	it("rewrites the DOM value in place and keeps the caret for string-variant inputs", () => {
		formatSettings.numberFormatLocale = "fr-FR";
		const seen: Array<{ value: string; caret: number | null }> = [];
		function BareInput() {
			const [value, setValue] = useState("15");
			return (
				<input
					inputMode="decimal"
					value={value}
					onChange={(event) => {
						const next = normalizeDecimalInputEvent(event).target.value;
						seen.push({ value: next, caret: event.target.selectionStart });
						setValue(next);
					}}
				/>
			);
		}
		act(() => root.render(<BareInput />));
		const input = container.querySelector<HTMLInputElement>("input");
		if (!input) throw new Error("input not rendered");

		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		act(() => {
			setter?.call(input, "1,5");
			input.setSelectionRange(2, 2);
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});

		expect(seen).toEqual([{ value: "1.5", caret: 2 }]);
		expect(input.value).toBe("1.5");
		expect(input.selectionStart).toBe(2);
	});

	it("leaves the event untouched under the default format", () => {
		const onChange = vi.fn((event: ChangeEvent<HTMLInputElement>) => normalizeDecimalInputEvent(event).target.value);
		act(() => root.render(<input inputMode="decimal" value="" onChange={onChange} />));

		typeValue("0,25");

		expect(onChange.mock.results[0]?.value).toBe("0,25");
	});
});
