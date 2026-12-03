/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const observerState = vi.hoisted(() => {
	const state = { callback: null as ResizeObserverCallback | null };
	class ResizeObserverMock implements ResizeObserver {
		constructor(callback: ResizeObserverCallback) {
			state.callback = callback;
		}
		disconnect() {}
		observe() {}
		unobserve() {}
	}
	vi.stubGlobal("ResizeObserver", ResizeObserverMock);
	return state;
});

import { ScrollArea } from "@/components/ui/scroll-area";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface ViewportMetrics {
	clientHeight: number;
	scrollHeight: number;
	clientWidth: number;
	scrollWidth: number;
}

describe("ScrollArea", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		observerState.callback = null;
		if (typeof Element.prototype.getAnimations !== "function") {
			Object.defineProperty(Element.prototype, "getAnimations", {
				configurable: true,
				value: () => [],
			});
		}
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	async function renderMeasured(metrics: ViewportMetrics, scrollableRegionLabel?: string) {
		await act(async () => {
			root.render(
				<ScrollArea className="h-40 w-64" scrollableRegionLabel={scrollableRegionLabel}>
					<div style={{ height: metrics.scrollHeight, width: metrics.scrollWidth }}>Account table content</div>
				</ScrollArea>,
			);
		});

		const viewport = container.querySelector<HTMLDivElement>('[data-slot="scroll-area-viewport"]');
		if (!viewport || !observerState.callback) throw new Error("ScrollArea viewport or ResizeObserver not initialized");

		Object.defineProperties(viewport, {
			clientHeight: { configurable: true, value: metrics.clientHeight },
			scrollHeight: { configurable: true, value: metrics.scrollHeight },
			clientWidth: { configurable: true, value: metrics.clientWidth },
			scrollWidth: { configurable: true, value: metrics.scrollWidth },
		});

		await act(async () => {
			observerState.callback?.([], {} as ResizeObserver);
			await Promise.resolve();
		});

		return viewport;
	}

	it("renders no scrollbar, thumb or corner while the content overflows on both axes", async () => {
		await renderMeasured({ clientHeight: 160, scrollHeight: 600, clientWidth: 256, scrollWidth: 1200 });

		expect(container.querySelector('[data-slot="scroll-area-scrollbar"]')).toBeNull();
		expect(container.querySelector('[data-slot="scroll-area-thumb"]')).toBeNull();
		expect(container.querySelector("[data-orientation]")).toBeNull();
		const scrollRoot = container.querySelector('[data-slot="scroll-area"]');
		expect(scrollRoot?.children).toHaveLength(1);
		expect(scrollRoot?.firstElementChild?.getAttribute("data-slot")).toBe("scroll-area-viewport");
	});

	it("keeps the viewport scrollable on both axes with the native scrollbars hidden", async () => {
		const viewport = await renderMeasured({
			clientHeight: 160,
			scrollHeight: 600,
			clientWidth: 256,
			scrollWidth: 1200,
		});

		expect(viewport.style.overflow).toBe("scroll");
		expect(viewport.classList).toContain("base-ui-disable-scrollbar");
		viewport.scrollTop = 120;
		viewport.scrollLeft = 300;
		expect(viewport.scrollTop).toBe(120);
		expect(viewport.scrollLeft).toBe(300);
	});

	it("lets the keyboard reach an overflowing viewport and leaves a fitting one out of the tab order", async () => {
		const overflowing = await renderMeasured({
			clientHeight: 160,
			scrollHeight: 160,
			clientWidth: 256,
			scrollWidth: 1200,
		});
		expect(overflowing.tabIndex).toBe(0);
		expect(overflowing.className).toContain("focus-visible:ring-stroke-focus/40");

		Object.defineProperty(overflowing, "scrollWidth", { configurable: true, value: 256 });
		await act(async () => {
			observerState.callback?.([], {} as ResizeObserver);
			await Promise.resolve();
		});

		expect(overflowing.tabIndex).toBe(-1);
	});

	it("names the focusable viewport as a region only while its content overflows", async () => {
		const viewport = await renderMeasured(
			{ clientHeight: 160, scrollHeight: 160, clientWidth: 256, scrollWidth: 1200 },
			"Positions",
		);
		expect(viewport.getAttribute("role")).toBe("region");
		expect(viewport.getAttribute("aria-label")).toBe("Positions");
		expect(viewport.tabIndex).toBe(0);

		Object.defineProperty(viewport, "scrollWidth", { configurable: true, value: 256 });
		await act(async () => {
			observerState.callback?.([], {} as ResizeObserver);
			await Promise.resolve();
		});
		expect(viewport.isConnected).toBe(true);
		expect(viewport.getAttribute("role")).toBe("presentation");
		expect(viewport.hasAttribute("aria-label")).toBe(false);
		expect(viewport.tabIndex).toBe(-1);
	});

	it("keeps an unlabelled viewport presentational", async () => {
		const viewport = await renderMeasured({
			clientHeight: 160,
			scrollHeight: 600,
			clientWidth: 256,
			scrollWidth: 1200,
		});
		expect(viewport.getAttribute("role")).toBe("presentation");
		expect(viewport.hasAttribute("aria-label")).toBe(false);
	});
});
