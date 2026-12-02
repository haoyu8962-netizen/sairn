// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Toaster, toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("notification reading time", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		vi.useFakeTimers();
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
		act(() => root.render(<Toaster />));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	async function advance(ms: number) {
		await act(() => vi.advanceTimersByTimeAsync(ms));
	}

	async function publish(message: string, options: Parameters<typeof toast.success>[1]) {
		await act(async () => {
			toast.success(message, options);
			await vi.advanceTimersByTimeAsync(0);
		});
	}

	it("spends the remaining period after a persistent notice has covered a short result", async () => {
		const closed = vi.fn();
		await publish("First result", { id: "first", duration: 3000, onAutoClose: closed });
		await advance(2100);
		await publish("Pending", { id: "cover", duration: Infinity });
		await advance(120_000);
		expect(closed).not.toHaveBeenCalled();
		act(() => toast.dismiss("cover"));
		// Sonner removes a dismissed card after its exit animation, then the next card becomes front.
		const front = () => container.querySelector('[data-front="true"]')?.textContent;
		for (let frame = 0; frame < 12 && front() !== "First result"; frame++) await advance(50);
		expect(front()).toBe("First result");
		await advance(800);
		expect(closed).not.toHaveBeenCalled();
		await advance(150);
		expect(closed).toHaveBeenCalledOnce();
	});

	it("counts each position independently and pauses only the focused result", async () => {
		const bottomClosed = vi.fn();
		const topClosed = vi.fn();
		await publish("Bottom", { id: "bottom", duration: 3000, closeButton: true, onAutoClose: bottomClosed });
		await publish("Top", {
			id: "top",
			duration: 3000,
			position: "top-center",
			closeButton: true,
			onAutoClose: topClosed,
		});
		await advance(1000);
		const topButton = container.querySelector<HTMLButtonElement>('[data-y-position="top"] button');
		const bottomButton = container.querySelector<HTMLButtonElement>('[data-y-position="bottom"] button');
		expect(topButton).toBeTruthy();
		expect(bottomButton).toBeTruthy();
		act(() => topButton?.focus());
		await advance(1100);
		act(() => bottomButton?.focus());
		expect(document.activeElement).toBe(bottomButton);
		await advance(1900);
		expect(topClosed).not.toHaveBeenCalled();
		await advance(200);
		expect(topClosed).toHaveBeenCalledOnce();
		expect(bottomClosed).not.toHaveBeenCalled();
		act(() => bottomButton?.blur());
		await advance(800);
		expect(bottomClosed).not.toHaveBeenCalled();
		await advance(200);
		expect(bottomClosed).toHaveBeenCalledOnce();
	});

	it("resumes when a focused action is removed by a result update", async () => {
		const closed = vi.fn();
		const options = { id: "replaced-control", duration: 3000, onAutoClose: closed };
		await publish("Review", { ...options, closeButton: true });
		act(() => container.querySelector<HTMLButtonElement>("button")?.focus());
		await advance(6000);
		expect(closed).not.toHaveBeenCalled();
		await publish("Completed", { ...options, budgetKey: "done", closeButton: false });
		expect(container.querySelector("button")).toBeNull();
		await advance(3000);
		expect(closed).toHaveBeenCalledOnce();
	});

	it("focuses the occupied stack when only a nondefault position is present", async () => {
		await publish("Top", { id: "only-top", duration: Infinity, position: "top-center" });
		expect(container.querySelectorAll("ol")).toHaveLength(1);
		act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", altKey: true })));
		expect(document.activeElement).toBe(container.querySelector('ol[data-y-position="top"]'));
	});

	it("preserves elapsed time on republish and restarts on a new result with the same duration", async () => {
		const closed = vi.fn();
		const options = { id: "same", duration: 3000, budgetKey: "unknown", onAutoClose: closed };
		await publish("Unconfirmed", options);
		await advance(2000);
		await publish("Rejected", { ...options, budgetKey: "failed" });
		await advance(1500);
		await publish("Rejeté", { ...options, budgetKey: "failed" });
		await advance(1400);
		expect(closed).not.toHaveBeenCalled();
		await advance(150);
		expect(closed).toHaveBeenCalledOnce();
	});

	it("retains a new result published during the previous result's exit animation", async () => {
		const closed = vi.fn();
		const options = { id: "late", duration: 3000, onAutoClose: closed };
		await publish("Unknown", { ...options, budgetKey: "unknown" });
		await advance(3000);
		expect(closed).toHaveBeenCalledTimes(1);
		await publish("Filled", { ...options, budgetKey: "filled" });
		await advance(2999);
		expect(container.querySelector('[data-removed="false"]')?.textContent).toBe("Filled");
		expect(closed).toHaveBeenCalledTimes(1);
		await advance(1);
		expect(closed).toHaveBeenCalledTimes(2);
	});

	it("finishes an explicit dismissal even if a different budget is published during exit", async () => {
		const id = "dismissed-during-update";
		await publish("Pending", { id, duration: Infinity });
		act(() => toast.dismiss(id));
		await advance(50);
		expect(container.querySelector('[data-removed="true"]')).not.toBeNull();
		await publish("Late receipt", { id, duration: 3000, budgetKey: "late" });
		await advance(500);
		expect(container.querySelector("[data-sonner-toast]")).toBeNull();
	});
	it("suspends the remaining budget while the page is hidden", async () => {
		let hidden = false;
		vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
		const closed = vi.fn();
		await publish("Confirmed", { id: "hidden", duration: 3000, onAutoClose: closed });
		await advance(1000);
		function changeVisibility(value: boolean) {
			hidden = value;
			act(() => document.dispatchEvent(new Event("visibilitychange")));
		}
		changeVisibility(true);
		await advance(60_000);
		expect(closed).not.toHaveBeenCalled();
		changeVisibility(false);
		await advance(1900);
		expect(closed).not.toHaveBeenCalled();
		await advance(100);
		expect(closed).toHaveBeenCalledOnce();
	});

	it("measures the front card in each position and groups the implicit and explicit default together", async () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
			return new DOMRect(0, 0, 300, Number(this.getAttribute("data-testid")));
		});
		await publish("Bottom first", { id: "b1", duration: Infinity, testId: "40" });
		await publish("Top", { id: "t", duration: Infinity, testId: "80", position: "top-center" });
		await publish("Bottom second", { id: "b2", duration: Infinity, testId: "120", position: "bottom-right" });
		const bottom = container.querySelector<HTMLElement>('ol[data-y-position="bottom"]');
		const top = container.querySelector<HTMLElement>('ol[data-y-position="top"]');
		expect(bottom?.style.getPropertyValue("--front-toast-height")).toBe("120px");
		expect(top?.style.getPropertyValue("--front-toast-height")).toBe("80px");
		expect(bottom?.querySelector<HTMLElement>('[data-testid="40"]')?.style.getPropertyValue("--offset")).toBe("134px");
	});
});
