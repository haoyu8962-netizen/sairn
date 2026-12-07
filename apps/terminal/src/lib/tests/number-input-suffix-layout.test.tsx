/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	NumberInput,
	type NumberInputSuffixOverflow,
	resolveNumberInputSuffixLayout,
} from "@/components/ui/number-input";

function createRandom(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

describe("resolveNumberInputSuffixLayout", () => {
	it("has no layout before the field has a box", () => {
		expect(
			resolveNumberInputSuffixLayout({ fieldWidth: 0, suffixWidth: 40, suffixEndInset: 8, overflow: "clip" }),
		).toBeNull();
	});

	it("reproduces the 320px Withdraw reading: Max 119.69px at a 12px inset needs more than the former 124px", () => {
		const layout = resolveNumberInputSuffixLayout({
			fieldWidth: 286,
			suffixWidth: 119.69,
			suffixEndInset: 12,
			overflow: "stack",
		});
		expect(layout).toEqual({ reserve: 140, stacked: false, suffixMaxWidth: null });
	});

	it.each([
		[141, 286, false],
		[142, 286, false],
		[143, 286, false],
		[144, 286, true],
	])("stacks a %ipx need in a %ipx field only past half the field (%s)", (needed, fieldWidth, stacked) => {
		const layout = resolveNumberInputSuffixLayout({
			fieldWidth,
			suffixWidth: needed - 8 - 12,
			suffixEndInset: 12,
			overflow: "stack",
		});
		expect(layout?.stacked).toBe(stacked);
	});

	it("holds its invariants for every overflow mode across random suffixes and fields", () => {
		const random = createRandom(20261207);
		for (let run = 0; run < 5000; run += 1) {
			const fieldWidth = 40 + random() * 1400;
			const suffixWidth = random() * 600;
			const suffixEndInset = random() * 24;
			const overflow: NumberInputSuffixOverflow = random() < 0.5 ? "clip" : "stack";
			const layout = resolveNumberInputSuffixLayout({ fieldWidth, suffixWidth, suffixEndInset, overflow });
			if (!layout) throw new Error("expected a layout");
			const needed = Math.ceil(suffixWidth + suffixEndInset + 8);
			const half = Math.floor(fieldWidth / 2);
			if (needed <= half) {
				expect(layout).toEqual({ reserve: needed, stacked: false, suffixMaxWidth: null });
			} else if (overflow === "stack") {
				expect(layout).toEqual({ reserve: needed, stacked: true, suffixMaxWidth: null });
			} else {
				expect(layout.stacked).toBe(false);
				expect(layout.reserve).toBe(half);
				expect(layout.suffixMaxWidth).toBe(Math.max(0, half - suffixEndInset - 8));
				expect(layout.reserve).toBeLessThanOrEqual(fieldWidth);
			}
			const again = resolveNumberInputSuffixLayout({ fieldWidth, suffixWidth, suffixEndInset, overflow });
			expect(again).toEqual(layout);
		}
	});
});

describe("NumberInput suffix layout", () => {
	let container: HTMLDivElement;
	let root: Root;
	const geometry = { field: 286, content: 90, inset: 12 };

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
			return this.classList.contains("group/number-suffix") ? geometry.field : 0;
		});
		vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
			return this.classList.contains("inline-block") ? geometry.content : 0;
		});
		const computed = window.getComputedStyle.bind(window);
		vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
			const style = computed(element);
			if (element.tagName === "BUTTON" || element.tagName === "SPAN") {
				return { ...style, right: `${geometry.inset}px` } as CSSStyleDeclaration;
			}
			if (element.tagName === "INPUT") return { ...style, paddingLeft: "12px" } as CSSStyleDeclaration;
			return style;
		});
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.restoreAllMocks();
	});

	function render(maxLabel: string, overflow?: NumberInputSuffixOverflow) {
		act(() => {
			root.render(
				<NumberInput
					value="123456789.12"
					onChange={vi.fn()}
					maxLabel={maxLabel}
					onMaxClick={vi.fn()}
					suffixOverflow={overflow}
				/>,
			);
		});
		const input = container.querySelector("input");
		const field = container.querySelector<HTMLElement>(".group\\/number-suffix");
		const suffix = field?.querySelector("button");
		if (!input || !field || !suffix) throw new Error("expected the field");
		return { input, field, suffix };
	}

	it("writes the measured reserve before the commit ends", () => {
		geometry.content = 90;
		const { input, field } = render("Max: 12.34");
		expect(field.dataset.suffixLayout).toBe("inline");
		expect(input.style.paddingRight).toBe("110px");
	});

	it("keeps a clipped suffix inside half the field and the field on one row by default", () => {
		geometry.content = 200;
		const { input, field, suffix } = render("Max: 123,456,789,012,345.12");
		expect(field.dataset.suffixLayout).toBe("inline");
		expect(input.style.paddingRight).toBe("143px");
		expect(suffix.style.maxWidth).toBe("123px");
		expect(suffix.className).toContain("overflow-hidden");
		expect(suffix.className).toContain("text-ellipsis");
	});

	it("moves a wide suffix below the value only when the caller opts in, and back without hysteresis", () => {
		geometry.content = 200;
		const view = render("Max: 123,456,789,012,345.12", "stack");
		expect(view.field.dataset.suffixLayout).toBe("stacked");
		expect(view.input.style.paddingRight).toBe("12px");
		expect(view.suffix.style.maxWidth).toBe("");
		expect(view.suffix.className).toContain("group-data-[suffix-layout=stacked]/number-suffix:ml-auto");
		geometry.content = 90;
		const back = render("Max: 12.34", "stack");
		expect(back.field.dataset.suffixLayout).toBe("inline");
		expect(back.input.style.paddingRight).toBe("110px");
		geometry.content = 200;
		expect(render("Max: 123,456,789,012,345.12", "stack").field.dataset.suffixLayout).toBe("stacked");
	});

	it("keeps the fallback padding while the field has no box", () => {
		geometry.field = 0;
		const { input, field } = render("Max: 12.34");
		expect(field.dataset.suffixLayout).toBeUndefined();
		expect(input.style.paddingRight).toBe("");
		expect(input.className).toContain("pr-20");
		geometry.field = 286;
	});

	it("observes both the field and the suffix content so a resize or a late font re-measures before paint", () => {
		const observed: Element[] = [];
		const callbacks: ResizeObserverCallback[] = [];
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(callback: ResizeObserverCallback) {
					callbacks.push(callback);
				}
				observe(target: Element) {
					observed.push(target);
				}
				disconnect() {}
				unobserve() {}
			},
		);
		geometry.content = 90;
		const view = render("Max: 12.34");
		expect(observed).toContain(view.field);
		expect(observed).toContain(view.suffix.firstElementChild);
		geometry.content = 120;
		act(() => callbacks.at(-1)?.([], {} as ResizeObserver));
		expect(view.input.style.paddingRight).toBe("140px");
		vi.unstubAllGlobals();
	});

	it("re-measures on every commit, including a locale change that only re-renders the label", () => {
		geometry.content = 90;
		const view = render("Max: 12.34");
		expect(view.input.style.paddingRight).toBe("110px");
		geometry.content = 120;
		render("Max: 12.34");
		expect(view.input.style.paddingRight).toBe("140px");
	});
});
