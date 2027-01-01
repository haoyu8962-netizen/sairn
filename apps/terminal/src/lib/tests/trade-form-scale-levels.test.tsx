/** @vitest-environment jsdom */

import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TradeFormScale } from "@/components/trade/tradebox/trade-form-scale";
import {
	getOrderEntryFormSnapshot,
	hasUserOrderInput,
	useOrderEntryActions,
	useScaleLevels,
} from "@/stores/use-order-entry-store";
import { createI18nRoot } from "./harness/react";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("TradeFormScale number of orders", () => {
	let container: HTMLDivElement;
	let root: Root;
	let actions: ReturnType<typeof useOrderEntryActions>;
	let levels: ReturnType<typeof useScaleLevels>;

	function Form({ compact }: { compact: boolean }) {
		actions = useOrderEntryActions();
		levels = useScaleLevels();
		return (
			<TradeFormScale
				key={compact ? "phone" : "desktop"}
				compact={compact}
				desktop={!compact}
				midPrice="100"
				szDecimals={2}
				marketType="perp"
				disabled={false}
			/>
		);
	}

	function render(compact: boolean) {
		act(() => root.render(<Form compact={compact} />));
	}

	function field(): HTMLInputElement {
		const input = container.querySelector<HTMLInputElement>('input[aria-label="Number of Orders"]');
		if (!input) throw new Error("Missing Number of Orders input");
		return input;
	}

	function insert(value: string) {
		const input = field();
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		act(() => {
			setter?.call(input, value);
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
	}

	function press(keys: string[]) {
		for (const key of keys) {
			const { value } = field();
			insert(key === "Backspace" ? value.slice(0, -1) : value + key);
		}
	}

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		render(false);
		act(() => actions.resetForm());
	});

	afterEach(() => {
		act(() => actions.resetForm());
		act(() => root.unmount());
		container.remove();
	});

	it.each([
		["desktop", false],
		["phone", true],
	])("takes a count typed after clearing the default on %s", (_surface, compact) => {
		render(compact);
		expect(field().value).toBe("4");
		press(["Backspace", "2"]);
		expect(field().value).toBe("2");
		expect(levels).toBe(2);
	});

	it("replaces a two-digit count without joining the old digits", () => {
		act(() => actions.setScaleLevels(10));
		press(["Backspace", "Backspace", "5"]);
		expect(field().value).toBe("5");
		expect(levels).toBe(5);
	});

	it.each([
		["a lone minus", "-"],
		["a lone point", "."],
		["a minus and a point", "-."],
		["a number too long to count", "9".repeat(400)],
		["a number that would read back in exponent form", "1".padEnd(23, "0")],
	])("ignores %s inserted without a key press, then takes the next digit", (_what, inserted) => {
		insert(inserted);
		expect(field().value).toBe("4");
		expect(levels).toBe(4);

		press(["Backspace"]);
		insert(inserted);
		expect(field().value).toBe("");
		expect(levels).toBeNull();
		press(["2"]);
		expect(field().value).toBe("2");
		expect(levels).toBe(2);
	});

	it("keeps an emptied field empty, apart from a typed zero, across the desktop and phone forms", () => {
		press(["Backspace"]);
		expect(field().value).toBe("");
		expect(levels).toBeNull();
		render(true);
		expect(field().value).toBe("");

		press(["0"]);
		expect(field().value).toBe("0");
		expect(levels).toBe(0);
		press(["8"]);
		expect(field().value).toBe("8");
		expect(levels).toBe(8);
	});

	it("counts an emptied field as the user's input and returns to four orders on reset and on a filled draft", () => {
		expect(hasUserOrderInput()).toBe(false);
		press(["Backspace"]);
		expect(hasUserOrderInput()).toBe(true);
		act(() => actions.resetForm());
		expect(field().value).toBe("4");

		press(["Backspace"]);
		act(() =>
			actions.fillOrderForm(
				{
					side: "buy",
					orderType: "limit",
					sizeMode: "base",
					size: "1",
					limitPrice: "100",
					tif: "Gtc",
					reduceOnly: false,
					tpSlEnabled: false,
					tpPrice: "",
					slPrice: "",
				},
				"synthetic",
			),
		);
		expect(getOrderEntryFormSnapshot().scaleLevels).toBe(4);
		expect(field().value).toBe("4");
	});
});
