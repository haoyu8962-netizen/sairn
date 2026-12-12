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

	it("clips a suffix only when the value would keep less than 72px, not at half the field", () => {
		const smallCap = resolveNumberInputSuffixLayout({
			fieldWidth: 176,
			suffixWidth: 70.67,
			suffixEndInset: 12,
			overflow: "clip",
		});
		expect(smallCap).toEqual({ reserve: 91, stacked: false, suffixMaxWidth: null });
		const boundary = (suffixWidth: number) =>
			resolveNumberInputSuffixLayout({ fieldWidth: 176, suffixWidth, suffixEndInset: 12, overflow: "clip" });
		expect(boundary(84)?.suffixMaxWidth).toBeNull();
		expect(boundary(85)).toEqual({ reserve: 104, stacked: false, suffixMaxWidth: 84 });
		const percent = resolveNumberInputSuffixLayout({
			fieldWidth: 94,
			suffixWidth: 10,
			suffixEndInset: 10,
			overflow: "clip",
		});
		expect(percent).toEqual({ reserve: 28, stacked: false, suffixMaxWidth: null });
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
			const limit = overflow === "stack" ? half : Math.max(half, Math.floor(fieldWidth - 72));
			if (needed <= limit) {
				expect(layout).toEqual({ reserve: needed, stacked: false, suffixMaxWidth: null });
			} else if (overflow === "stack") {
				expect(layout).toEqual({ reserve: needed, stacked: true, suffixMaxWidth: null });
			} else {
				expect(layout.stacked).toBe(false);
				expect(layout.reserve).toBe(limit);
				expect(fieldWidth - layout.reserve).toBeGreaterThanOrEqual(Math.min(72, fieldWidth / 2));
				expect(layout.suffixMaxWidth).toBe(Math.max(0, layout.reserve - suffixEndInset - 8));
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
			return this.querySelector(":scope > input") ? geometry.field : 0;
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
		const field = container.querySelector("input")?.parentElement ?? null;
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

	it("keeps a clipped suffix out of the last 72px and the field on one row by default, with its full text reachable", () => {
		geometry.content = 250;
		const { input, field, suffix } = render("Max: 123,456,789,012,345,678,901.12");
		expect(field.dataset.suffixLayout).toBe("inline");
		expect(input.style.paddingRight).toBe("214px");
		expect(suffix.style.maxWidth).toBe("194px");
		expect(suffix.style.pointerEvents).toBe("inherit");
		expect(suffix.title).toBe("Max: 123,456,789,012,345,678,901.12");
		expect(suffix.className).toContain("overflow-hidden");
		expect(suffix.className).toContain("text-ellipsis");
		geometry.content = 90;
		const back = render("Max: 12.34");
		expect(back.suffix.title).toBe("");
		expect(back.suffix.style.maxWidth).toBe("");
	});

	it("describes the input by its unit suffix", () => {
		act(() => {
			root.render(<NumberInput value="1" onChange={vi.fn()} suffix="SMALL2000" aria-describedby="error" />);
		});
		const input = container.querySelector("input");
		const suffix = input?.parentElement?.querySelector("span");
		expect(suffix?.id).toBeTruthy();
		expect(input?.getAttribute("aria-describedby")).toBe(`error ${suffix?.id}`);
	});

	it("focuses the input when its unit suffix is pressed, clipped or not, and never the Max button", () => {
		for (const content of [40, 250, 40]) {
			geometry.content = content;
			act(() => {
				root.render(<NumberInput value="1" onChange={vi.fn()} suffix="SMALL2000" />);
			});
			const input = container.querySelector("input") as HTMLInputElement;
			const suffix = input.parentElement?.querySelector("span") as HTMLElement;
			input.blur();
			const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
			suffix.dispatchEvent(press);
			expect(document.activeElement, `content ${content}`).toBe(input);
			expect(press.defaultPrevented).toBe(true);
			expect(suffix.style.pointerEvents).toBe(content === 250 ? "inherit" : "");
		}
		geometry.content = 40;
		const { input, suffix } = render("Max");
		input.blur();
		const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
		suffix.dispatchEvent(press);
		expect(press.defaultPrevented).toBe(false);
		expect(document.activeElement).not.toBe(input);
	});

	function pressUnit(props: { label?: string; readOnly?: boolean; disabled?: boolean }, fieldsetDisabled = false) {
		(document.activeElement as HTMLElement | null)?.blur();
		act(() => {
			root.render(
				<fieldset disabled={fieldsetDisabled}>
					<NumberInput value="1" onChange={vi.fn()} suffix="SMALL2000" {...props} />
				</fieldset>,
			);
		});
		const input = container.querySelector("input") as HTMLInputElement;
		const suffix = container.querySelector(`[id="${input.id}-suffix"]`) as HTMLElement;
		input.blur();
		const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
		suffix.dispatchEvent(press);
		return { suffix, focused: document.activeElement === input, prevented: press.defaultPrevented };
	}

	it("keeps forwarding a press on a clipped unit after the same field remounts its unit node", () => {
		geometry.content = 250;
		const first = pressUnit({});
		const labelled = pressUnit({ label: "Amount" });
		const back = pressUnit({});
		expect(labelled.suffix).not.toBe(first.suffix);
		expect(back.suffix).not.toBe(labelled.suffix);
		expect([first, labelled, back].map((reading) => reading.focused)).toEqual([true, true, true]);
	});

	it("forwards a clipped unit's press as an unclipped unit's falls through: read-only focuses, disabled does not", () => {
		geometry.content = 250;
		expect(pressUnit({ readOnly: true })).toMatchObject({ focused: true, prevented: true });
		expect(pressUnit({ disabled: true })).toMatchObject({ focused: false, prevented: false });
	});

	it("leaves a press on a clipped unit alone when the input is disabled through a fieldset, before and after a remount", () => {
		geometry.content = 250;
		expect(pressUnit({}, true)).toMatchObject({ focused: false, prevented: false });
		expect(pressUnit({ label: "Amount" }, true)).toMatchObject({ focused: false, prevented: false });
	});

	it("moves a wide suffix below the value only when the caller opts in, and back without hysteresis", () => {
		geometry.content = 200;
		expect(render("Max: 123,456,789,012,345.12").field.dataset.suffixLayout).toBe("inline");
		const view = render("Max: 123,456,789,012,345.12", "stack");
		expect(view.field.dataset.suffixLayout).toBe("stacked");
		expect(view.input.style.paddingRight).toBe("12px");
		expect(view.suffix.style.maxWidth).toBe("100%");
		expect(view.suffix.style.marginLeft).toBe("auto");
		expect(view.suffix.style.position).toBe("relative");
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
