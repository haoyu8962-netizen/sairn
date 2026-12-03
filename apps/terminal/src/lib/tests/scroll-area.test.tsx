/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const observerState = vi.hoisted(() => {
	const state = { observers: [] as { callback: ResizeObserverCallback; targets: Element[] }[] };
	class ResizeObserverMock implements ResizeObserver {
		private readonly entry: { callback: ResizeObserverCallback; targets: Element[] };
		constructor(callback: ResizeObserverCallback) {
			this.entry = { callback, targets: [] };
			state.observers.push(this.entry);
		}
		disconnect() {
			this.entry.targets = [];
		}
		observe(target: Element) {
			this.entry.targets.push(target);
		}
		unobserve(target: Element) {
			this.entry.targets = this.entry.targets.filter((entry) => entry !== target);
		}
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
		observerState.observers = [];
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

	async function deliver(observes: (target: Element) => boolean) {
		await act(async () => {
			for (const observer of observerState.observers) {
				if (observer.targets.some(observes)) observer.callback([], {} as ResizeObserver);
			}
			await Promise.resolve();
		});
	}

	async function resizeViewport(viewport: HTMLDivElement, metrics: Partial<ViewportMetrics>) {
		setMetrics(viewport, metrics);
		await deliver((target) => target === viewport);
	}

	async function resizeContent(viewport: HTMLDivElement, metrics: Partial<ViewportMetrics>) {
		setMetrics(viewport, metrics);
		await deliver((target) => target !== viewport);
	}

	function setMetrics(viewport: HTMLDivElement, metrics: Partial<ViewportMetrics>) {
		for (const [name, value] of Object.entries(metrics)) {
			Object.defineProperty(viewport, name, { configurable: true, value });
		}
	}

	async function renderMeasured(metrics: ViewportMetrics, scrollableRegionLabel?: string) {
		await act(async () => {
			root.render(
				<ScrollArea className="h-40 w-64" scrollableRegionLabel={scrollableRegionLabel}>
					<div style={{ height: metrics.scrollHeight, width: metrics.scrollWidth }}>Account table content</div>
				</ScrollArea>,
			);
		});

		const viewport = container.querySelector<HTMLDivElement>('[data-slot="scroll-area-viewport"]');
		if (!viewport || !observerState.observers.some((observer) => observer.targets.includes(viewport))) {
			throw new Error("ScrollArea viewport or ResizeObserver not initialized");
		}

		setMetrics(viewport, metrics);
		await deliver(() => true);

		return viewport;
	}

	it("renders no scrollbar, thumb or corner while the content overflows on both axes", async () => {
		await renderMeasured({ clientHeight: 160, scrollHeight: 600, clientWidth: 256, scrollWidth: 1200 });

		expect(container.querySelector('[data-slot="scroll-area-scrollbar"]')).toBeNull();
		expect(container.querySelector('[data-slot="scroll-area-thumb"]')).toBeNull();
		expect(container.querySelector("[data-orientation]")).toBeNull();
		const scrollRoot = container.querySelector('[data-slot="scroll-area"]');
		expect([...(scrollRoot?.children ?? [])].map((child) => child.getAttribute("data-slot"))).toEqual([
			"scroll-area-viewport",
			"scroll-area-focus-ring",
		]);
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

		await resizeViewport(overflowing, { scrollWidth: 256 });

		expect(overflowing.tabIndex).toBe(-1);
	});

	it("draws the keyboard focus ring inside the area, above the content it scrolls", async () => {
		const viewport = await renderMeasured({
			clientHeight: 160,
			scrollHeight: 600,
			clientWidth: 256,
			scrollWidth: 1200,
		});
		const ring = viewport.nextElementSibling;
		const ringTokens = ring?.getAttribute("class")?.split(/\s+/) ?? [];
		const viewportTokens = viewport.className.split(/\s+/);

		expect(ring?.getAttribute("data-slot")).toBe("scroll-area-focus-ring");
		expect(ring?.getAttribute("aria-hidden")).toBe("true");
		expect(ring?.childNodes).toHaveLength(0);
		expect(viewportTokens).toEqual(expect.arrayContaining(["peer", "outline-none"]));
		expect(
			viewportTokens.filter((token) => /(?:^|:)(?:ring|outline)-/u.test(token) && token !== "outline-none"),
		).toEqual([]);
		expect(ringTokens).toEqual(
			expect.arrayContaining([
				"pointer-events-none",
				"absolute",
				"inset-0",
				"rounded-[inherit]",
				"peer-focus-visible:outline-2",
				"peer-focus-visible:-outline-offset-2",
				"peer-focus-visible:outline-stroke-focus",
			]),
		);
		expect(ringTokens.filter((token) => /^z-\d+$/u.test(token))).toHaveLength(1);
		expect(
			ringTokens.filter((token) => !token.startsWith("peer-focus-visible:") && /outline|ring/u.test(token)),
		).toEqual([]);
	});

	it("names the focusable viewport as a region only while its content overflows", async () => {
		const viewport = await renderMeasured(
			{ clientHeight: 160, scrollHeight: 160, clientWidth: 256, scrollWidth: 1200 },
			"Positions",
		);
		expect(viewport.getAttribute("role")).toBe("region");
		expect(viewport.getAttribute("aria-label")).toBe("Positions");
		expect(viewport.tabIndex).toBe(0);

		await resizeViewport(viewport, { scrollWidth: 256 });
		expect(viewport.isConnected).toBe(true);
		expect(viewport.getAttribute("role")).toBe("presentation");
		expect(viewport.hasAttribute("aria-label")).toBe(false);
		expect(viewport.tabIndex).toBe(-1);
	});

	it("follows rows added or removed while the viewport keeps its size", async () => {
		const viewport = await renderMeasured(
			{ clientHeight: 300, scrollHeight: 300, clientWidth: 1800, scrollWidth: 1800 },
			"Positions",
		);
		expect(viewport.getAttribute("role")).toBe("presentation");
		expect(viewport.tabIndex).toBe(-1);

		await resizeContent(viewport, { scrollHeight: 400 });
		expect(viewport.getAttribute("role")).toBe("region");
		expect(viewport.getAttribute("aria-label")).toBe("Positions");
		expect(viewport.tabIndex).toBe(0);

		await resizeContent(viewport, { scrollHeight: 300 });
		expect(viewport.getAttribute("role")).toBe("presentation");
		expect(viewport.hasAttribute("aria-label")).toBe(false);
		expect(viewport.tabIndex).toBe(-1);

		await resizeContent(viewport, { scrollWidth: 2400 });
		expect(viewport.getAttribute("role")).toBe("region");
		expect(viewport.tabIndex).toBe(0);
		expect(viewport.children).toHaveLength(1);
		expect(viewport.firstElementChild?.getAttribute("data-slot")).toBe("scroll-area-content");
		expect(viewport.firstElementChild?.textContent).toBe("Account table content");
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

	it("keeps an unlabelled wrapper's children directly in the viewport, so their widths follow the visible width", async () => {
		const viewport = await renderMeasured({
			clientHeight: 160,
			scrollHeight: 600,
			clientWidth: 256,
			scrollWidth: 1200,
		});

		expect(container.querySelector('[data-slot="scroll-area-content"]')).toBeNull();
		expect(viewport.children).toHaveLength(1);
		expect(viewport.firstElementChild?.textContent).toBe("Account table content");
	});
});
