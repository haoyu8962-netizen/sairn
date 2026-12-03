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

	it("keeps the next card's height while the front card exits", async () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
			return new DOMRect(0, 0, 300, Number(this.getAttribute("data-testid")));
		});
		await publish("Back", { id: "back", duration: Infinity, testId: "40" });
		await publish("Front", { id: "front", duration: Infinity, testId: "120" });
		const list = container.querySelector<HTMLElement>('ol[data-y-position="bottom"]');
		expect(list?.style.getPropertyValue("--front-toast-height")).toBe("120px");
		act(() => toast.dismiss("front"));
		for (let elapsed = 0; elapsed < 250; elapsed += 50) {
			expect(list?.style.getPropertyValue("--front-toast-height")).not.toBe("0px");
			await advance(50);
		}
		expect(list?.style.getPropertyValue("--front-toast-height")).toBe("40px");
	});

	it("pauses the front card while the hotkey focuses its list and resumes after Escape and blur", async () => {
		const closed = vi.fn();
		await publish("Listed", { id: "listed", duration: 3000, onAutoClose: closed });
		await advance(1000);
		const list = container.querySelector<HTMLElement>("ol[data-sonner-toaster]");
		act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", altKey: true })));
		expect(document.activeElement).toBe(list);
		await advance(60_000);
		expect(closed).not.toHaveBeenCalled();
		act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })));
		await advance(60_000);
		expect(closed).not.toHaveBeenCalled();
		act(() => list?.blur());
		await advance(1900);
		expect(closed).not.toHaveBeenCalled();
		await advance(150);
		expect(closed).toHaveBeenCalledOnce();
	});

	it("does not treat focus from a pointer press as reading", async () => {
		const closed = vi.fn();
		await publish("Clicked", { id: "clicked", duration: 3000, onAutoClose: closed });
		const card = container.querySelector<HTMLElement>("[data-sonner-toast]");
		const matches = Element.prototype.matches;
		vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
			return selector === ":focus-visible" ? false : matches.call(this, selector);
		});
		act(() => card?.focus());
		expect(document.activeElement).toBe(card);
		await advance(2900);
		expect(closed).not.toHaveBeenCalled();
		await advance(150);
		expect(closed).toHaveBeenCalledOnce();
	});

	it("treats the hotkey as reading when its list already has focus", async () => {
		const closed = vi.fn();
		await publish("Refocused", { id: "refocused", duration: 3000, onAutoClose: closed });
		const list = container.querySelector<HTMLElement>("ol[data-sonner-toaster]");
		act(() => list?.focus());
		act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", altKey: true })));
		act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })));
		expect(document.activeElement).toBe(list);
		await advance(60_000);
		expect(closed).not.toHaveBeenCalled();
		act(() => list?.blur());
		await advance(2900);
		expect(closed).not.toHaveBeenCalled();
		await advance(150);
		expect(closed).toHaveBeenCalledOnce();
	});

	it("does not treat focus on the list from anything but the hotkey as reading", async () => {
		const closed = vi.fn();
		await publish("Padded", { id: "padded", duration: 3000, onAutoClose: closed });
		const list = container.querySelector<HTMLElement>("ol[data-sonner-toaster]");
		act(() => list?.focus());
		expect(document.activeElement).toBe(list);
		await advance(2900);
		expect(closed).not.toHaveBeenCalled();
		await advance(150);
		expect(closed).toHaveBeenCalledOnce();
	});

	describe("closing the last card of one stack", () => {
		async function publishTwoStacks(closed: () => void) {
			await publish("Bottom first", { id: "bottom-first", duration: 3000, onAutoClose: closed });
			await publish("Bottom second", { id: "bottom-second", duration: 3000, onAutoClose: closed });
			await publish("Top", { id: "top", duration: Infinity, position: "top-center", closeButton: true });
			const top = container.querySelector<HTMLElement>('ol[data-y-position="top"]');
			expect(top).not.toBeNull();
			return top as HTMLElement;
		}

		async function expectTopRemovedAndBottomTimed(closed: ReturnType<typeof vi.fn>) {
			const topList = () => container.querySelector('ol[data-y-position="top"]');
			for (let elapsed = 0; elapsed < 1000 && topList(); elapsed += 50) await advance(50);
			expect(topList()).toBeNull();
			expect(container.querySelector('[data-expanded="true"]')).toBeNull();
			// Small steps let React commit each front change before the next timer is due.
			for (let elapsed = 0; elapsed < 7000 && closed.mock.calls.length < 2; elapsed += 50) await advance(50);
			expect(closed).toHaveBeenCalledTimes(2);
		}

		it("resumes the other stack after a mouse closes it", async () => {
			const closed = vi.fn();
			const top = await publishTwoStacks(closed);
			act(() => {
				top.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
				top.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
			});
			expect(container.querySelectorAll('[data-expanded="true"]').length).toBeGreaterThan(0);
			act(() => top.querySelector<HTMLButtonElement>("[data-close-button]")?.click());
			await expectTopRemovedAndBottomTimed(closed);
		});

		it("resumes the other stack after a tap closes it", async () => {
			const closed = vi.fn();
			const top = await publishTwoStacks(closed);
			const close = top.querySelector<HTMLButtonElement>("[data-close-button]");
			if (close) Object.defineProperty(close, "setPointerCapture", { value: vi.fn() });
			act(() => {
				close?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 2, pointerType: "touch" }));
				close?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
				close?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 2, pointerType: "touch" }));
				close?.click();
			});
			await expectTopRemovedAndBottomTimed(closed);
		});

		it("resumes the other stack when a press outlives the closed stack", async () => {
			const closed = vi.fn();
			const top = await publishTwoStacks(closed);
			act(() => {
				top.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 3, pointerType: "touch" }));
			});
			act(() => toast.dismiss("top"));
			await expectTopRemovedAndBottomTimed(closed);
		});

		it("releases the closed stack's expansion after a press on the other stack", async () => {
			const closed = vi.fn();
			const top = await publishTwoStacks(closed);
			const bottomCard = container.querySelector<HTMLElement>('ol[data-y-position="bottom"] [data-sonner-toast]');
			if (bottomCard) Object.defineProperty(bottomCard, "setPointerCapture", { value: vi.fn() });
			act(() => {
				top.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
				top.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
			});
			act(() => {
				bottomCard?.dispatchEvent(
					new PointerEvent("pointerdown", { bubbles: true, pointerId: 5, pointerType: "touch" }),
				);
				bottomCard?.dispatchEvent(
					new PointerEvent("pointercancel", { bubbles: true, pointerId: 5, pointerType: "touch" }),
				);
			});
			act(() => toast.dismiss("top"));
			await expectTopRemovedAndBottomTimed(closed);
		});

		it("releases the closed stack's press after the hotkey expands the other stack", async () => {
			const closed = vi.fn();
			const top = await publishTwoStacks(closed);
			act(() => {
				top.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 6, pointerType: "mouse" }));
			});
			act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", altKey: true })));
			act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })));
			act(() => (document.activeElement as HTMLElement | null)?.blur());
			act(() => toast.dismiss("top"));
			await expectTopRemovedAndBottomTimed(closed);
		});

		it("resumes the other stack after the hotkey's stack closes", async () => {
			const closed = vi.fn();
			await publish("Notice", { id: "notice", duration: Infinity });
			await publish("Top first", { id: "top-first", duration: 3000, position: "top-center", onAutoClose: closed });
			await publish("Top second", { id: "top-second", duration: 3000, position: "top-center", onAutoClose: closed });
			act(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT", altKey: true })));
			expect(document.activeElement).toBe(container.querySelector('ol[data-y-position="bottom"]'));
			act(() => (document.activeElement as HTMLElement | null)?.blur());
			await advance(10_000);
			expect(closed).not.toHaveBeenCalled();
			act(() => toast.dismiss("notice"));
			const bottomList = () => container.querySelector('ol[data-y-position="bottom"]');
			for (let elapsed = 0; elapsed < 1000 && bottomList(); elapsed += 50) await advance(50);
			expect(bottomList()).toBeNull();
			for (let elapsed = 0; elapsed < 7000 && closed.mock.calls.length < 2; elapsed += 50) await advance(50);
			expect(closed).toHaveBeenCalledTimes(2);
		});

		it("keeps a press on the remaining stack paused", async () => {
			const closed = vi.fn();
			await publish("Kept", { id: "kept", duration: Infinity });
			await publish("Held", { id: "held", duration: 3000, position: "top-center", onAutoClose: closed });
			const top = container.querySelector<HTMLElement>('ol[data-y-position="top"]');
			act(() => {
				top?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 4, pointerType: "touch" }));
			});
			act(() => toast.dismiss("kept"));
			for (let elapsed = 0; elapsed < 10_000; elapsed += 50) await advance(50);
			expect(container.querySelector('ol[data-y-position="bottom"]')).toBeNull();
			expect(closed).not.toHaveBeenCalled();
			act(() => {
				top?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 4, pointerType: "touch" }));
			});
			for (let elapsed = 0; elapsed < 4000 && closed.mock.calls.length === 0; elapsed += 50) await advance(50);
			expect(closed).toHaveBeenCalledOnce();
		});

		it("keeps a press on the remaining stack paused when the hovered stack closes", async () => {
			const closed = vi.fn();
			await publish("Kept", { id: "kept", duration: Infinity });
			await publish("Held", { id: "held", duration: 3000, position: "top-center", onAutoClose: closed });
			const bottom = container.querySelector<HTMLElement>('ol[data-y-position="bottom"]');
			const top = container.querySelector<HTMLElement>('ol[data-y-position="top"]');
			act(() => {
				bottom?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
				bottom?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
				top?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, pointerType: "touch" }));
			});
			act(() => toast.dismiss("kept"));
			for (let elapsed = 0; elapsed < 10_000; elapsed += 50) await advance(50);
			expect(container.querySelector('ol[data-y-position="bottom"]')).toBeNull();
			expect(closed).not.toHaveBeenCalled();
			act(() => {
				top?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, pointerType: "touch" }));
			});
			for (let elapsed = 0; elapsed < 4000 && closed.mock.calls.length === 0; elapsed += 50) await advance(50);
			expect(closed).toHaveBeenCalledOnce();
		});

		it("keeps the hovered remaining stack expanded when the pressed stack closes", async () => {
			const closed = vi.fn();
			await publish("Bottom first", { id: "bottom-first", duration: 3000, onAutoClose: closed });
			await publish("Bottom second", { id: "bottom-second", duration: 3000, onAutoClose: closed });
			await publish("Top", { id: "top", duration: Infinity, position: "top-center" });
			const top = container.querySelector<HTMLElement>('ol[data-y-position="top"]');
			const bottom = container.querySelector<HTMLElement>('ol[data-y-position="bottom"]');
			act(() => {
				top?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 8, pointerType: "touch" }));
				top?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 8, pointerType: "touch" }));
				bottom?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
				bottom?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
			});
			act(() => toast.dismiss("top"));
			for (let elapsed = 0; elapsed < 10_000; elapsed += 50) await advance(50);
			expect(container.querySelector('ol[data-y-position="top"]')).toBeNull();
			expect(bottom?.querySelector('[data-expanded="true"]')).not.toBeNull();
			expect(closed).not.toHaveBeenCalled();
		});

		it("keeps the hovered remaining stack expanded", async () => {
			const closed = vi.fn();
			await publish("Bottom first", { id: "bottom-first", duration: 3000, onAutoClose: closed });
			await publish("Bottom second", { id: "bottom-second", duration: 3000, onAutoClose: closed });
			await publish("Top", { id: "top", duration: Infinity, position: "top-center" });
			const bottom = container.querySelector<HTMLElement>('ol[data-y-position="bottom"]');
			act(() => {
				bottom?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
				bottom?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
			});
			act(() => toast.dismiss("top"));
			for (let elapsed = 0; elapsed < 10_000; elapsed += 50) await advance(50);
			expect(container.querySelector('ol[data-y-position="top"]')).toBeNull();
			expect(bottom?.querySelector('[data-expanded="true"]')).not.toBeNull();
			expect(closed).not.toHaveBeenCalled();
		});
	});
});
