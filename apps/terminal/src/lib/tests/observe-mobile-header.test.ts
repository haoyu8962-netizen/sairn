// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { observeMobileHeader } from "@/components/trade/mobile/observe-mobile-header";

let bottom = 57;
const callbacks: Array<() => void> = [];
const disconnect = vi.fn();

class FakeResizeObserver {
	constructor(callback: () => void) {
		callbacks.push(callback);
	}
	observe() {}
	disconnect() {
		disconnect();
	}
}

function headerBottom() {
	return document.documentElement.style.getPropertyValue("--mobile-header-bottom");
}

describe("observeMobileHeader", () => {
	beforeEach(() => {
		bottom = 57;
		callbacks.length = 0;
		disconnect.mockClear();
		vi.stubGlobal("ResizeObserver", FakeResizeObserver);
	});

	afterEach(() => {
		document.body.replaceChildren();
		document.documentElement.style.removeProperty("--mobile-header-bottom");
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("publishes the bottom of the whole header region and removes it on cleanup", () => {
		const region = document.createElement("div");
		region.setAttribute("data-mobile-header-region", "");
		const header = document.createElement("header");
		region.append(header);
		document.body.append(region);
		vi.spyOn(region, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 390, bottom));
		vi.spyOn(header, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 390, 20));
		const cleanup = observeMobileHeader(header);
		expect(headerBottom()).toBe("57px");
		bottom = 121;
		for (const callback of callbacks) callback();
		expect(headerBottom()).toBe("121px");
		cleanup?.();
		expect(disconnect).toHaveBeenCalledOnce();
		expect(headerBottom()).toBe("");
	});
});
