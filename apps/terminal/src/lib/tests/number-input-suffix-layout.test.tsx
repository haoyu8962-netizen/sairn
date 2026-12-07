/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NumberInput, resolveNumberInputSuffixLayout } from "@/components/ui/number-input";

function createRandom(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

describe("resolveNumberInputSuffixLayout", () => {
	it("has no layout before the field has a box", () => {
		expect(resolveNumberInputSuffixLayout({ fieldWidth: 0, suffixWidth: 40, suffixEndInset: 8 })).toBeNull();
	});

	it("reproduces the 320px Withdraw reading: Max 119.69px at a 12px inset needs more than the former 124px", () => {
		const layout = resolveNumberInputSuffixLayout({ fieldWidth: 286, suffixWidth: 119.69, suffixEndInset: 12 });
		expect(layout?.reserve).toBe(140);
		expect(layout?.reserve).toBeGreaterThan(124);
	});

	it("never lets the text box reach the suffix and stacks only a suffix wider than half the field", () => {
		const random = createRandom(20261207);
		for (let run = 0; run < 5000; run += 1) {
			const fieldWidth = 40 + random() * 1400;
			const suffixWidth = random() * 400;
			const suffixEndInset = random() * 24;
			const layout = resolveNumberInputSuffixLayout({ fieldWidth, suffixWidth, suffixEndInset });
			if (!layout) throw new Error("expected a layout");
			const suffixStart = fieldWidth - suffixEndInset - suffixWidth;
			expect(layout.reserve).toBeGreaterThanOrEqual(suffixWidth + suffixEndInset + 8);
			expect(layout.stacked).toBe(layout.reserve > fieldWidth / 2);
			if (!layout.stacked) expect(fieldWidth - layout.reserve).toBeLessThanOrEqual(suffixStart - 8 + 1e-9);
		}
	});
});

describe("NumberInput suffix layout", () => {
	let container: HTMLDivElement;
	let root: Root;
	const geometry = { field: 286, suffix: 152.13, inset: 12 };

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
			return this.dataset.suffixLayout ? geometry.field : 0;
		});
		vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
			return this.parentElement?.dataset.suffixLayout && this.tagName !== "INPUT" ? geometry.suffix : 0;
		});
		vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
			return this.parentElement?.dataset.suffixLayout ? geometry.field - geometry.inset - geometry.suffix : 0;
		});
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.restoreAllMocks();
	});

	function render(maxLabel: string) {
		act(() => {
			root.render(<NumberInput value="123456789.12" onChange={vi.fn()} maxLabel={maxLabel} onMaxClick={vi.fn()} />);
		});
		const input = container.querySelector("input");
		const field = container.querySelector<HTMLElement>("[data-suffix-layout]");
		if (!input || !field) throw new Error("expected the field");
		return { input, field };
	}

	it("reserves the measured Max width instead of a fixed padding", () => {
		geometry.suffix = 90;
		const { input, field } = render("Max: 12.34");
		expect(field.dataset.suffixLayout).toBe("inline");
		expect(input.style.paddingRight).toBe("110px");
		expect(input.className).not.toContain("pr-20");
	});

	it("moves a Max label wider than half the field below the value", () => {
		geometry.suffix = 152.13;
		const { input, field } = render("Max: 123,456,789.12");
		expect(field.dataset.suffixLayout).toBe("stacked");
		expect(input.style.paddingRight).toBe("");
		expect(field.className).toContain("flex-col");
		expect(field.querySelector("button")?.className).toContain("relative");
		expect(field.querySelector("button")?.className).not.toContain("absolute");
	});
});
