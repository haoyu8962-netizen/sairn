// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Toaster, toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_TOAST_DURATION_MS = 100;
const TOAST_EXIT_DURATION_MS = 300;

describe("Sonner pointer cancellation", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		vi.useFakeTimers();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		act(() => root.render(<Toaster duration={TEST_TOAST_DURATION_MS} />));
	});

	afterEach(() => {
		toast.dismiss();
		act(() => {
			vi.runAllTimers();
			root.unmount();
		});
		container.remove();
		vi.useRealTimers();
	});

	it("resets an interrupted top swipe and still dismisses on the next completed swipe", async () => {
		const dismissed = vi.fn();
		await act(async () => {
			toast.error("Order details", { position: "top-center", duration: Infinity, onDismiss: dismissed });
			await vi.advanceTimersByTimeAsync(0);
		});
		const card = container.querySelector<HTMLElement>("[data-sonner-toast]");
		if (!card) throw new Error("Expected an order notification");
		Object.defineProperty(card, "setPointerCapture", { value: vi.fn() });

		function pointer(type: string, y: number) {
			act(() => card?.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY: y, pointerId: 1 })));
		}
		function dragUp() {
			pointer("pointerdown", 150);
			pointer("pointermove", 135);
			pointer("pointermove", 70);
		}

		dragUp();
		expect(card.style.getPropertyValue("--swipe-amount-y")).toBe("-80px");
		pointer("pointercancel", 70);
		expect(card.getAttribute("data-swiping")).toBe("false");
		expect(card.getAttribute("data-swiped")).toBe("false");
		pointer("pointermove", 60);
		expect(card.style.getPropertyValue("--swipe-amount-y")).toBe("0px");
		expect(card.style.getPropertyValue("--swipe-amount-x")).toBe("0px");
		expect(dismissed).not.toHaveBeenCalled();

		dragUp();
		pointer("pointerup", 70);
		expect(dismissed).toHaveBeenCalledOnce();
		expect(card.getAttribute("data-swipe-out")).toBe("true");
	});
	it("resumes auto-dismiss when a touch gesture is cancelled", async () => {
		await act(async () => {
			toast.success("Close order submitted");
			await vi.advanceTimersByTimeAsync(0);
		});

		const toaster = document.querySelector<HTMLOListElement>("[data-sonner-toaster]");
		expect(toaster).not.toBeNull();
		expect(document.querySelector("[data-sonner-toast]")).not.toBeNull();

		act(() => {
			toaster?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
			toaster?.dispatchEvent(new Event("pointercancel", { bubbles: true }));
		});

		await act(() => vi.advanceTimersByTimeAsync(TEST_TOAST_DURATION_MS + TOAST_EXIT_DURATION_MS));

		expect(document.querySelector("[data-sonner-toast]")).toBeNull();
	});
});
