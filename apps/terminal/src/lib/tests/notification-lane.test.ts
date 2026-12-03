// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	NOTIFICATION_LANE_PENDING_ATTRIBUTE,
	NOTIFICATION_LANE_PROPERTY,
	observeNotificationLane,
} from "@/components/ui/observe-notification-lane";

const heights = new WeakMap<Element, number>();
const resizeCallbacks: Array<() => void> = [];
const observed = new Set<Element>();

class FakeResizeObserver {
	constructor(callback: () => void) {
		resizeCallbacks.push(callback);
	}
	observe(element: Element) {
		observed.add(element);
	}
	unobserve(element: Element) {
		observed.delete(element);
	}
	disconnect() {
		observed.clear();
		resizeCallbacks.length = 0;
	}
}

function lane() {
	return document.documentElement.style.getPropertyValue(NOTIFICATION_LANE_PROPERTY);
}

function stack(position: "top" | "bottom", height: number) {
	const list = document.createElement("ol");
	list.setAttribute("data-sonner-toaster", "true");
	list.setAttribute("data-y-position", position);
	heights.set(list, height);
	return list;
}

async function settle() {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

const BELOW_STACK = { clientX: 10, clientY: 600 };

function pointer(
	type: string,
	pointerId = 1,
	target: EventTarget = document,
	pointerType = "mouse",
	isPrimary = false,
	point = BELOW_STACK,
) {
	target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, pointerType, isPrimary, ...point }));
}

function tap(type: string, pointerId: number, target: EventTarget = document, point = BELOW_STACK) {
	pointer(type, pointerId, target, "touch", false, point);
}

describe("observeNotificationLane", () => {
	let section: HTMLElement;

	beforeEach(() => {
		vi.stubGlobal("ResizeObserver", FakeResizeObserver);
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
			return new DOMRect(0, 0, 300, heights.get(this) ?? 0);
		});
		section = document.createElement("section");
		document.body.append(section);
	});

	afterEach(() => {
		section.remove();
		document.documentElement.style.removeProperty(NOTIFICATION_LANE_PROPERTY);
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("reserves the top stack's height and releases it when the stack unmounts", async () => {
		const cleanup = observeNotificationLane(section);
		expect(lane()).toBe("");
		section.append(stack("bottom", 120));
		await settle();
		expect(lane()).toBe("");
		const top = stack("top", 66);
		section.append(top);
		await settle();
		expect(lane()).toBe("66px");
		expect(observed.has(top)).toBe(true);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(lane()).toBe("140px");
		top.remove();
		await settle();
		expect(lane()).toBe("");
		expect(observed.has(top)).toBe(false);
		cleanup?.();
	});

	it("holds the lane while a pointer is pressed and applies it after the release", async () => {
		const cleanup = observeNotificationLane(section);
		pointer("pointerdown", 1);
		pointer("pointerdown", 2);
		const top = stack("top", 66);
		section.append(top);
		await settle();
		expect(lane()).toBe("");
		pointer("pointerup", 1);
		await settle();
		expect(lane()).toBe("");
		pointer("pointercancel", 2);
		expect(lane()).toBe("");
		await settle();
		expect(lane()).toBe("66px");
		pointer("pointerdown");
		top.remove();
		await settle();
		expect(lane()).toBe("66px");
		window.dispatchEvent(new Event("blur"));
		expect(lane()).toBe("");
		cleanup?.();
	});

	it("lets a press that started outside the stack through until the lane catches up", async () => {
		const cleanup = observeNotificationLane(section);
		pointer("pointerdown");
		const top = stack("top", 66);
		section.append(top);
		await settle();
		expect(lane()).toBe("");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		pointer("pointerup");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		await settle();
		expect(lane()).toBe("66px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		pointer("pointerdown");
		heights.set(top, 40);
		for (const callback of resizeCallbacks) callback();
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		top.remove();
		await settle();
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		pointer("pointerup");
		cleanup?.();
	});

	it("keeps the stack interactive for a press that started on it", async () => {
		const cleanup = observeNotificationLane(section);
		const top = stack("top", 66);
		const card = document.createElement("li");
		top.append(card);
		section.append(top);
		await settle();
		pointer("pointerdown", 4, card);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(lane()).toBe("66px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		pointer("pointerup", 4, card);
		await settle();
		expect(lane()).toBe("140px");
		cleanup?.();
	});

	it("holds the lane after a tap until its click, or a fallback when no click follows", async () => {
		vi.useFakeTimers();
		const cleanup = observeNotificationLane(section);
		tap("pointerdown", 5);
		const top = stack("top", 66);
		section.append(top);
		await vi.advanceTimersByTimeAsync(0);
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		tap("pointerup", 5);
		heights.set(top, 70);
		for (const callback of resizeCallbacks) callback();
		await vi.advanceTimersByTimeAsync(200);
		expect(lane()).toBe("");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(lane()).toBe("");
		await vi.advanceTimersByTimeAsync(0);
		expect(lane()).toBe("70px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		tap("pointerdown", 6);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		tap("pointerup", 6);
		await vi.advanceTimersByTimeAsync(200);
		expect(lane()).toBe("70px");
		await vi.advanceTimersByTimeAsync(1000);
		expect(lane()).toBe("140px");
		tap("pointerdown", 7);
		heights.set(top, 200);
		for (const callback of resizeCallbacks) callback();
		tap("pointercancel", 7);
		await vi.advanceTimersByTimeAsync(0);
		expect(lane()).toBe("200px");
		cleanup?.();
	});

	it("keeps the stack interactive while a tap that started on it waits for its click", async () => {
		vi.useFakeTimers();
		const cleanup = observeNotificationLane(section);
		const top = stack("top", 66);
		const card = document.createElement("li");
		top.append(card);
		section.append(top);
		await vi.advanceTimersByTimeAsync(0);
		tap("pointerdown", 8, card);
		tap("pointerup", 8, card);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(lane()).toBe("66px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(0);
		expect(lane()).toBe("140px");
		tap("pointerdown", 9);
		heights.set(top, 180);
		for (const callback of resizeCallbacks) callback();
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		tap("pointerup", 9);
		document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(0);
		expect(lane()).toBe("180px");
		cleanup?.();
	});

	it("ends a tap's click wait when the next press starts and keeps holding the lane for that press", async () => {
		vi.useFakeTimers();
		const cleanup = observeNotificationLane(section);
		tap("pointerdown", 10);
		const top = stack("top", 66);
		section.append(top);
		await vi.advanceTimersByTimeAsync(0);
		tap("pointerup", 10);
		await vi.advanceTimersByTimeAsync(100);
		expect(lane()).toBe("");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		tap("pointerdown", 11);
		expect(lane()).toBe("");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		await vi.advanceTimersByTimeAsync(50);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		tap("pointerup", 11);
		await vi.advanceTimersByTimeAsync(500);
		expect(lane()).toBe("");
		await vi.advanceTimersByTimeAsync(100);
		expect(lane()).toBe("140px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		cleanup?.();
	});

	it("gives the stack back to a press that lands on it while it lets presses through", async () => {
		vi.useFakeTimers();
		const cleanup = observeNotificationLane(section);
		tap("pointerdown", 14);
		const top = stack("top", 66);
		section.append(top);
		await vi.advanceTimersByTimeAsync(0);
		tap("pointerup", 14);
		await vi.advanceTimersByTimeAsync(100);
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		tap("pointerdown", 15, document, { clientX: 20, clientY: 30 });
		expect(lane()).toBe("");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		tap("pointerup", 15, document, { clientX: 20, clientY: 30 });
		top.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(0);
		expect(lane()).toBe("66px");
		tap("pointerdown", 16, document, { clientX: 20, clientY: 30 });
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(lane()).toBe("66px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		cleanup?.();
	});

	it("forgets a released press on the stack when the next press starts elsewhere", async () => {
		vi.useFakeTimers();
		const cleanup = observeNotificationLane(section);
		const top = stack("top", 66);
		const card = document.createElement("li");
		top.append(card);
		section.append(top);
		await vi.advanceTimersByTimeAsync(0);
		tap("pointerdown", 12, card);
		tap("pointerup", 12, card);
		await vi.advanceTimersByTimeAsync(100);
		tap("pointerdown", 13);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(lane()).toBe("66px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		cleanup?.();
	});

	it("protects a held press again when a press on the stack ends", async () => {
		const cleanup = observeNotificationLane(section);
		const top = stack("top", 66);
		const card = document.createElement("li");
		top.append(card);
		section.append(top);
		await settle();
		tap("pointerdown", 30);
		tap("pointerdown", 31, card);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		tap("pointerup", 31, card);
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		expect(lane()).toBe("66px");
		cleanup?.();
	});

	it("drops a pointer whose release never arrived when it, or a new primary touch, presses again", async () => {
		const cleanup = observeNotificationLane(section);
		pointer("pointerdown", 1);
		const top = stack("top", 66);
		section.append(top);
		await settle();
		expect(lane()).toBe("");
		pointer("pointerdown", 1);
		expect(lane()).toBe("");
		pointer("pointerup", 1);
		await settle();
		expect(lane()).toBe("66px");
		pointer("pointerdown", 20, document, "touch", true);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(lane()).toBe("66px");
		pointer("pointerdown", 1, document, "mouse", true);
		pointer("pointerup", 1);
		await settle();
		expect(lane()).toBe("66px");
		pointer("pointerdown", 21, document, "touch", true);
		expect(lane()).toBe("66px");
		pointer("pointercancel", 21, document, "touch");
		await settle();
		expect(lane()).toBe("140px");
		heights.set(top, 180);
		for (const callback of resizeCallbacks) callback();
		expect(lane()).toBe("180px");
		cleanup?.();
	});

	it("stops protecting a lost press on the stack once a new primary touch replaces it", async () => {
		const cleanup = observeNotificationLane(section);
		const top = stack("top", 66);
		const card = document.createElement("li");
		top.append(card);
		section.append(top);
		await settle();
		pointer("pointerdown", 5);
		pointer("pointerdown", 40, card, "touch", true);
		heights.set(top, 140);
		for (const callback of resizeCallbacks) callback();
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		pointer("pointerdown", 41, document, "touch", true, { clientX: 20, clientY: 30 });
		expect(lane()).toBe("66px");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		cleanup?.();
	});

	it("stops observing and clears the lane on cleanup", async () => {
		const cleanup = observeNotificationLane(section);
		const top = stack("top", 66);
		section.append(top);
		await settle();
		expect(lane()).toBe("66px");
		pointer("pointerdown");
		heights.set(top, 90);
		for (const callback of resizeCallbacks) callback();
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(true);
		cleanup?.();
		expect(lane()).toBe("");
		expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		expect(observed.size).toBe(0);
		pointer("pointerup");
		section.append(stack("top", 90));
		pointer("pointerdown");
		pointer("pointerup");
		await settle();
		expect(lane()).toBe("");
	});

	it("ignores clicks, presses, releases, focus loss, stack changes and its own timer after cleanup", async () => {
		vi.useFakeTimers();
		const cleanup = observeNotificationLane(section);
		const top = stack("top", 66);
		section.append(top);
		await vi.advanceTimersByTimeAsync(0);
		expect(lane()).toBe("66px");
		tap("pointerdown", 7);
		tap("pointerup", 7);
		cleanup?.();
		heights.set(top, 90);
		function expectUntouched() {
			expect(lane()).toBe("");
			expect(section.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)).toBe(false);
		}
		expectUntouched();
		document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		await vi.advanceTimersByTimeAsync(0);
		expectUntouched();
		pointer("pointerdown");
		expectUntouched();
		pointer("pointerup");
		await vi.advanceTimersByTimeAsync(0);
		expectUntouched();
		pointer("pointercancel");
		await vi.advanceTimersByTimeAsync(0);
		expectUntouched();
		window.dispatchEvent(new Event("blur"));
		expectUntouched();
		await vi.advanceTimersByTimeAsync(1000);
		expectUntouched();
		top.remove();
		section.append(stack("top", 120));
		await vi.advanceTimersByTimeAsync(0);
		expectUntouched();
	});
});
