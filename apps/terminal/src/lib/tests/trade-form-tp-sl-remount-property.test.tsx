// @vitest-environment jsdom

import { act, createElement, Fragment } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TradeFormTpSl } from "@/components/trade/tradebox/trade-form-tp-sl";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { createI18nRoot } from "./harness/react";

/**
 * Property: whatever sequence of unit changes, typed returns and remounts (a remount is what the 1000/1001px
 * breakpoint does to the order form) the user goes through, the TP/SL return units and the typed return survive
 * every remount, and turning TP/SL off and on returns both rows to the default unit as before.
 * Deterministic: a fixed-seed generator, so a failure names the seed and the step.
 */

function mulberry32(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

type Kind = "tp" | "sl";
type Step =
	| { op: "toggle"; kind: Kind }
	| { op: "type"; kind: Kind; value: string }
	| { op: "remount" }
	| { op: "cycleTpSl" };

const RETURN_VALUES = ["5", "10", "12.5", "40", "0.", "0.0", "0.001"];

function makeSteps(seed: number, length: number): Step[] {
	const random = mulberry32(seed);
	const steps: Step[] = [];
	for (let index = 0; index < length; index += 1) {
		const roll = random();
		const kind: Kind = random() < 0.5 ? "tp" : "sl";
		if (roll < 0.3) steps.push({ op: "toggle", kind });
		else if (roll < 0.6)
			steps.push({ op: "type", kind, value: RETURN_VALUES[Math.floor(random() * RETURN_VALUES.length)] ?? "5" });
		else if (roll < 0.9) steps.push({ op: "remount" });
		else steps.push({ op: "cycleTpSl" });
	}
	return steps;
}

const UNIT_SELECTOR = 'button[role="combobox"][aria-label$="return unit"]';
const RETURN_LABEL: Record<Kind, string> = { tp: "Take profit return", sl: "Stop loss return" };

describe("TradeFormTpSl return drafts across remounts (property)", () => {
	let container: HTMLDivElement;
	let root: Root;
	let actions!: ReturnType<typeof useOrderEntryActions>;

	function Probe() {
		actions = useOrderEntryActions();
		return null;
	}

	function mountForm() {
		act(() => {
			root.render(
				createElement(
					Fragment,
					null,
					createElement(Probe),
					createElement(TradeFormTpSl, {
						assetId: 0,
						marketId: "BTC",
						referencePrice: 100,
						size: 2,
						szDecimals: 4,
						disabled: false,
						quoteSymbol: "USDC",
						leverage: 10,
					}),
				),
			);
		});
	}

	function unmountForm() {
		act(() => root.render(createElement(Probe)));
	}

	function unitLabels(): string[] {
		return Array.from(container.querySelectorAll<HTMLButtonElement>(UNIT_SELECTOR)).map(
			(toggle) => toggle.textContent ?? "",
		);
	}

	function returnInput(kind: Kind): HTMLInputElement {
		const input = container.querySelector<HTMLInputElement>(`input[aria-label="${RETURN_LABEL[kind]}"]`);
		if (!input) throw new Error(`Missing ${RETURN_LABEL[kind]}`);
		return input;
	}

	function type(kind: Kind, value: string) {
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		const input = returnInput(kind);
		act(() => {
			setter?.call(input, value);
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
	}

	async function toggle(kind: Kind) {
		const trigger = container.querySelectorAll<HTMLButtonElement>(UNIT_SELECTOR)[kind === "tp" ? 0 : 1];
		if (!trigger) throw new Error("Missing return unit selector");
		const previous = trigger.textContent;
		await act(async () => {
			trigger.click();
			await Promise.resolve();
		});
		const listbox = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
		if (!listbox) throw new Error("Missing return unit listbox");
		const option = Array.from(listbox.querySelectorAll<HTMLElement>('[role="option"]')).find(
			(candidate) => candidate.textContent !== previous,
		);
		if (!option) throw new Error("Missing alternate return unit");
		await act(async () => {
			option.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
			await Promise.resolve();
			option.click();
			await Promise.resolve();
		});
	}

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => actions?.resetForm());
		act(() => root.unmount());
		container.remove();
	});

	for (const seed of [1, 7, 42, 2026, 31337, 65537]) {
		it(`keeps units and typed returns through seed ${seed}`, async () => {
			mountForm();
			act(() => actions.setTpSlEnabled(true));
			const model: Record<Kind, { unit: "%" | "$"; draft: string | null }> = {
				tp: { unit: "%", draft: null },
				sl: { unit: "%", draft: null },
			};
			for (const [index, step] of makeSteps(seed, 14).entries()) {
				const where = `seed ${seed}, step ${index} (${JSON.stringify(step)})`;
				if (step.op === "toggle") {
					await toggle(step.kind);
					model[step.kind] = { unit: model[step.kind].unit === "%" ? "$" : "%", draft: null };
				} else if (step.op === "type") {
					type(step.kind, step.value);
					model[step.kind].draft = step.value;
				} else if (step.op === "remount") {
					unmountForm();
					mountForm();
				} else {
					unmountForm();
					act(() => actions.setTpSlEnabled(false));
					act(() => actions.setTpSlEnabled(true));
					mountForm();
					model.tp = { unit: "%", draft: null };
					model.sl = { unit: "%", draft: null };
				}
				expect(unitLabels(), where).toEqual([model.tp.unit, model.sl.unit]);
				for (const kind of ["tp", "sl"] as const) {
					const draft = model[kind].draft;
					if (draft !== null) expect(returnInput(kind).value, `${where} ${kind} return`).toBe(draft);
				}
			}
		});
	}
});
