/** @vitest-environment jsdom */

import { act, createElement, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeverageEditor, parseLeverageInput } from "@/components/trade/tradebox/leverage-editor";
import { createI18nRoot } from "./harness/react";

const sliderHarness = vi.hoisted(() => ({
	props: null as Record<string, unknown> | null,
}));

vi.mock("@/components/trade/tradebox/leverage-slider", () => ({
	LeverageSlider: (props: Record<string, unknown>) => {
		sliderHarness.props = props;
		return createElement("div", { "data-testid": "leverage-slider" });
	},
}));

describe("LeverageEditor", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		sliderHarness.props = null;
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.clearAllMocks();
	});

	function renderEditor(
		onChange: (value: number) => void,
		onDraftChange: (value: number | null) => void,
		variant: "sheet" | "modal" = "sheet",
		onInputValidityChange?: (isValid: boolean) => void,
	) {
		act(() => {
			root.render(
				<LeverageEditor
					value={5}
					max={20}
					disabled={false}
					onChange={onChange}
					onDraftChange={onDraftChange}
					onInputValidityChange={onInputValidityChange}
					variant={variant}
				/>,
			);
		});
	}

	function getInput(): HTMLInputElement {
		const input = container.querySelector('input[aria-label="Leverage"]');
		if (!(input instanceof HTMLInputElement)) throw new Error("Leverage input not found");
		return input;
	}

	function changeInput(input: HTMLInputElement, value: string) {
		const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		valueSetter?.call(input, value);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}

	it("keeps drag values in the modal draft and commits once on pointer release", () => {
		const onChange = vi.fn();
		const onDraftChange = vi.fn();
		renderEditor(onChange, onDraftChange);

		const onValueChange = sliderHarness.props?.onChange as ((value: number) => void) | undefined;
		const onValueCommitted = sliderHarness.props?.onCommit as ((value: number) => void) | undefined;

		act(() => {
			onValueChange?.(11);
			onValueChange?.(12);
			onValueChange?.(13);
		});

		expect(onDraftChange).toHaveBeenNthCalledWith(1, 11);
		expect(onDraftChange).toHaveBeenNthCalledWith(2, 12);
		expect(onDraftChange).toHaveBeenNthCalledWith(3, 13);
		expect(onChange).not.toHaveBeenCalled();

		act(() => onValueCommitted?.(13));

		expect(onDraftChange).toHaveBeenLastCalledWith(null);
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith(13);
	});

	it("clears the transient draft when a pointer interaction is cancelled", () => {
		const onChange = vi.fn();
		const onDraftChange = vi.fn();
		renderEditor(onChange, onDraftChange);

		const onValueChange = sliderHarness.props?.onChange as ((value: number) => void) | undefined;
		const onCancel = sliderHarness.props?.onCancel as (() => void) | undefined;

		act(() => onValueChange?.(12));
		act(() => onCancel?.());

		expect(onDraftChange).toHaveBeenNthCalledWith(1, 12);
		expect(onDraftChange).toHaveBeenNthCalledWith(2, null);
		expect(onChange).not.toHaveBeenCalled();
	});

	it.each(["sheet", "modal"] as const)("uses the shared geometry without extra stops in %s", (variant) => {
		renderEditor(vi.fn(), vi.fn(), variant);
		expect(sliderHarness.props?.controlClassName).toBeUndefined();
		expect(sliderHarness.props?.trackClassName).toBeUndefined();
		expect(sliderHarness.props?.thumbClassName).toBeUndefined();
		expect(container.querySelector("[data-slider-ticks]")).toBeNull();
	});

	describe("high leverage warning during a slider gesture", () => {
		const WARNING = "High leverage significantly increases liquidation risk";

		function DraftingEditor({ initial, withDraft = true }: { initial: number; withDraft?: boolean }) {
			const [canonical, setCanonical] = useState(initial);
			const [draft, setDraft] = useState<number | null>(null);
			return (
				<LeverageEditor
					value={draft ?? canonical}
					max={40}
					disabled={false}
					onChange={(next) => {
						setDraft(null);
						setCanonical(next);
					}}
					onDraftChange={withDraft ? setDraft : undefined}
				/>
			);
		}

		function findWarning(): HTMLParagraphElement | null {
			return [...container.querySelectorAll("p")].find((node) => node.textContent?.includes(WARNING)) ?? null;
		}

		function slider() {
			const props = sliderHarness.props;
			if (!props) throw new Error("Leverage slider not rendered");
			return {
				start: props.onInteractionStart as (value: number) => void,
				preview: props.onChange as (value: number) => void,
				commit: props.onCommit as (value: number) => void,
				cancel: props.onCancel as (() => void) | undefined,
				end: props.onInteractionEnd as () => void,
			};
		}

		it.each([
			["with a drag draft", true],
			["when previews change the value directly", false],
		])("does not mount the warning while a drag crosses 10x upwards %s", (_label, withDraft) => {
			act(() => root.render(<DraftingEditor initial={5} withDraft={withDraft} />));
			expect(findWarning()).toBeNull();

			act(() => slider().start(5));
			for (const value of [9, 10, 11, 25, 40]) {
				act(() => slider().preview(value));
				expect(getInput().value).toBe(String(value));
				expect(findWarning()).toBeNull();
			}

			act(() => {
				slider().commit(40);
				slider().end();
			});
			expect(getInput().value).toBe("40");
			expect(findWarning()).not.toBeNull();
		});

		it("keeps the same warning node while a drag crosses 10x downwards", () => {
			act(() => root.render(<DraftingEditor initial={25} />));
			const warning = findWarning();
			expect(warning).not.toBeNull();

			act(() => slider().start(25));
			for (const value of [11, 10, 9, 1]) {
				act(() => slider().preview(value));
				expect(getInput().value).toBe(String(value));
				expect(findWarning()).toBe(warning);
			}

			act(() => {
				slider().commit(1);
				slider().end();
			});
			expect(warning?.isConnected).toBe(false);
			expect(findWarning()).toBeNull();
		});

		it("restores the starting warning state when the drag is cancelled", () => {
			act(() => root.render(<DraftingEditor initial={5} />));

			act(() => slider().start(5));
			act(() => slider().preview(30));
			expect(findWarning()).toBeNull();

			act(() => {
				slider().cancel?.();
				slider().end();
			});
			expect(getInput().value).toBe("5");
			expect(findWarning()).toBeNull();
		});

		it("updates the warning at once for keyboard and typed values, which are not gestures", () => {
			act(() => root.render(<DraftingEditor initial={5} />));

			act(() => slider().commit(11));
			expect(findWarning()).not.toBeNull();

			act(() => changeInput(getInput(), "8"));
			expect(findWarning()).toBeNull();
		});
	});

	it("accepts only canonical decimal integers within the market maximum", () => {
		expect(parseLeverageInput("1", 20)).toBe(1);
		expect(parseLeverageInput("20", 20)).toBe(20);
		for (const invalid of ["", "0", "01", "1.5", "1e1", "-1", "+1", " 1", "21", "999999999999999999999"]) {
			expect(parseLeverageInput(invalid, 20)).toBeNull();
		}
	});

	it("keeps invalid text as a non-submittable draft and restores the canonical value on blur", () => {
		const onChange = vi.fn();
		const onDraftChange = vi.fn();
		const onInputValidityChange = vi.fn();
		renderEditor(onChange, onDraftChange, "sheet", onInputValidityChange);
		const input = getInput();

		act(() => changeInput(input, ""));

		expect(input.value).toBe("");
		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(onInputValidityChange).toHaveBeenLastCalledWith(false);
		expect(onDraftChange).toHaveBeenLastCalledWith(null);
		expect(onChange).not.toHaveBeenCalled();

		act(() => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));

		expect(input.value).toBe("5");
		expect(input.getAttribute("aria-invalid")).toBe("false");
		expect(onInputValidityChange).toHaveBeenLastCalledWith(true);
	});

	it("restores the canonical value on Escape without committing an invalid draft", () => {
		const onChange = vi.fn();
		const onInputValidityChange = vi.fn();
		renderEditor(onChange, vi.fn(), "sheet", onInputValidityChange);
		const input = getInput();

		act(() => changeInput(input, "21"));
		expect(input.value).toBe("21");
		expect(onChange).not.toHaveBeenCalled();

		act(() => input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" })));

		expect(input.value).toBe("5");
		expect(onInputValidityChange).toHaveBeenLastCalledWith(true);
		expect(onChange).not.toHaveBeenCalled();
	});

	it("commits a valid text value without clamping it to a different displayed value", () => {
		const onChange = vi.fn();
		const onInputValidityChange = vi.fn();
		renderEditor(onChange, vi.fn(), "sheet", onInputValidityChange);
		const input = getInput();

		act(() => changeInput(input, "12"));

		expect(input.value).toBe("12");
		expect(onChange).toHaveBeenCalledWith(12);
		expect(onInputValidityChange).toHaveBeenLastCalledWith(true);
	});

	it("ends a valid text edit on Enter without changing the committed pending value", () => {
		const onChange = vi.fn();
		function ControlledEditor() {
			const [value, setValue] = useState(5);
			return (
				<LeverageEditor
					value={value}
					max={20}
					disabled={false}
					onChange={(next) => {
						onChange(next);
						setValue(next);
					}}
					onDraftChange={vi.fn()}
				/>
			);
		}
		act(() => root.render(<ControlledEditor />));
		const input = getInput();

		act(() => changeInput(input, "12"));
		expect(input.value).toBe("12");

		act(() => input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })));

		expect(input.value).toBe("12");
		expect(input.getAttribute("aria-invalid")).toBe("false");
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith(12);
	});

	it("forgets the value before an edit that was cut off by the editor being disabled", () => {
		function ControlledEditor({ disabled }: { disabled: boolean }) {
			const [value, setValue] = useState(5);
			return <LeverageEditor value={value} max={20} disabled={disabled} onChange={setValue} />;
		}
		act(() => root.render(<ControlledEditor disabled={false} />));
		act(() => changeInput(getInput(), "12"));
		act(() => root.render(<ControlledEditor disabled />));
		act(() => root.render(<ControlledEditor disabled={false} />));

		act(() => changeInput(getInput(), "3"));
		act(() => changeInput(getInput(), "30"));
		act(() => getInput().dispatchEvent(new FocusEvent("focusout", { bubbles: true })));

		expect(getInput().value).toBe("12");
	});

	describe("max position row", () => {
		const BTC_TIERS = [
			{ lowerBound: "0.0", maxLeverage: 40 },
			{ lowerBound: "150000000.0", maxLeverage: 20 },
		] as const;

		function DraftingEditor({ onCommit }: { onCommit: (value: number) => void }) {
			const [value, setValue] = useState(20);
			const [draft, setDraft] = useState<number | null>(null);
			return (
				<LeverageEditor
					value={draft ?? value}
					max={40}
					disabled={false}
					onChange={(next) => {
						onCommit(next);
						setDraft(null);
						setValue(next);
					}}
					onDraftChange={setDraft}
					marginTiers={BTC_TIERS}
					quoteSymbol="USDC"
				/>
			);
		}

		function getRow(): HTMLElement {
			const row = container.querySelector('[data-slot="info-row"]');
			if (!(row instanceof HTMLElement)) throw new Error("Position limit row not found");
			return row;
		}

		function getRowValue(): string | null | undefined {
			return container.querySelector('[data-slot="info-row-value"]')?.textContent;
		}

		function previewSlider(value: number) {
			(sliderHarness.props?.onChange as (value: number) => void)(value);
		}

		it("follows slider previews on the same row node without committing", () => {
			const onCommit = vi.fn();
			act(() => root.render(<DraftingEditor onCommit={onCommit} />));
			const row = getRow();
			expect(getRowValue()).toBe("No tier limit");

			act(() => previewSlider(21));
			expect(getRow()).toBe(row);
			expect(getRowValue()).toBe("$150,000,000");

			act(() => previewSlider(20));
			expect(getRow()).toBe(row);
			expect(getRowValue()).toBe("No tier limit");

			act(() => previewSlider(25));
			expect(getRow()).toBe(row);
			expect(getRowValue()).toBe("$150,000,000");
			expect(onCommit).not.toHaveBeenCalled();

			act(() => (sliderHarness.props?.onCancel as () => void)());
			expect(getRow()).toBe(row);
			expect(getRowValue()).toBe("No tier limit");
			expect(onCommit).not.toHaveBeenCalled();
		});

		it("follows a valid typed leverage and returns to the value before the edit for invalid text", () => {
			act(() => root.render(<DraftingEditor onCommit={vi.fn()} />));
			const input = getInput();

			act(() => changeInput(input, "25"));
			expect(getRowValue()).toBe("$150,000,000");

			act(() => changeInput(input, "41"));
			expect(input.getAttribute("aria-invalid")).toBe("true");
			expect(getRowValue()).toBe("No tier limit");

			act(() => changeInput(input, ""));
			expect(getRowValue()).toBe("No tier limit");
		});

		it("sits between the leverage input and the high leverage warning", () => {
			act(() => {
				root.render(
					<LeverageEditor
						value={25}
						max={40}
						disabled={false}
						onChange={vi.fn()}
						onDraftChange={vi.fn()}
						marginTiers={BTC_TIERS}
						quoteSymbol="USDC"
					/>,
				);
			});
			const warning = [...container.querySelectorAll("p")].find((node) =>
				node.textContent?.includes("High leverage significantly increases liquidation risk"),
			);
			if (!warning) throw new Error("High leverage warning not found");

			expect(getInput().compareDocumentPosition(getRow()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
			expect(getRow().compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		});

		it("renders nothing extra without margin tiers", () => {
			renderEditor(vi.fn(), vi.fn());

			expect(container.querySelector('[data-slot="info-row"]')).toBeNull();
			expect(container.textContent).not.toContain("Max position size");
		});
	});

	it("keeps an invalid Enter draft visible and non-committing", () => {
		const onChange = vi.fn();
		const onInputValidityChange = vi.fn();
		renderEditor(onChange, vi.fn(), "sheet", onInputValidityChange);
		const input = getInput();

		act(() => changeInput(input, "21"));
		act(() => input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })));

		expect(input.value).toBe("21");
		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(onInputValidityChange).toHaveBeenLastCalledWith(false);
		expect(onChange).not.toHaveBeenCalled();
	});
});
