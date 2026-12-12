/** @vitest-environment jsdom */

import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

const onlineState = vi.hoisted(() => ({ value: false }));

vi.mock("@/hooks/use-mobile", () => ({
	useOnlineStatus: () => onlineState.value,
}));

import { OfflineBanner } from "@/components/trade/mobile/offline-banner";

describe("OfflineBanner touch targets", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		onlineState.value = false;
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		vi.useRealTimers();
		container.remove();
	});

	it("gives the back-online state the same 44px row as the offline state", () => {
		act(() => root.render(<OfflineBanner />));
		const offline = container.querySelector('[role="alert"]');
		const offlineRow = offline?.firstElementChild;
		expect(offline?.textContent).toContain("You're offline");
		expect(offlineRow?.className.split(/\s+/)).toContain("min-h-11");

		onlineState.value = true;
		act(() => root.render(<OfflineBanner />));
		const online = container.querySelector('[role="alert"]');
		// No commit may remove the slot between offline and back online.
		expect(online).toBe(offline);
		expect(online?.getAttribute("aria-live")).toBe("polite");
		expect(online?.textContent).toContain("Back online");
		expect(online?.firstElementChild?.className.split(/\s+/)).toContain("min-h-11");
	});

	it("stays hidden initially and restarts the notice after another interruption", () => {
		vi.useFakeTimers();
		const render = (online: boolean) => {
			onlineState.value = online;
			act(() => root.render(<OfflineBanner />));
		};
		render(true);
		expect(container.childElementCount).toBe(0);
		render(false);
		render(true);
		act(() => vi.advanceTimersByTime(2000));
		render(false);
		act(() => vi.advanceTimersByTime(1000));
		expect(container.textContent).toContain("You're offline");
		render(true);
		act(() => vi.advanceTimersByTime(2999));
		expect(container.textContent).toContain("Back online");
		act(() => vi.advanceTimersByTime(1));
		expect(container.childElementCount).toBe(0);
	});

	it("keeps retry and dismiss on the 44px mobile target contract", () => {
		act(() => root.render(<OfflineBanner />));

		const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
		expect(buttons).toHaveLength(2);
		for (const button of buttons) expect(button.className).toContain("touch-target");
	});
});
