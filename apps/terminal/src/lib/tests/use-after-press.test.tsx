// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAfterPress } from "@/hooks/ui/use-after-press";

let root: Root;
let runAfterPress: (run: () => void) => void;

function Harness() {
	runAfterPress = useAfterPress();
	return null;
}

function send(type: string, init: { id?: number; button?: number; buttons?: number } = {}) {
	const event = new MouseEvent(type, { bubbles: true, button: init.button ?? 0, buttons: init.buttons ?? 0 });
	if (type.startsWith("pointer")) Object.defineProperty(event, "pointerId", { value: init.id ?? 1 });
	document.body.dispatchEvent(event);
}

function setVisibility(value: DocumentVisibilityState) {
	Object.defineProperty(document, "visibilityState", { configurable: true, value });
	document.dispatchEvent(new Event("visibilitychange"));
}

describe("useAfterPress", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		root = createRoot(document.createElement("div"));
		act(() => root.render(<Harness />));
	});

	afterEach(() => {
		act(() => root.unmount());
		Reflect.deleteProperty(document, "visibilityState");
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("runs at once when nothing is pressed", () => {
		const run = vi.fn();
		runAfterPress(run);
		expect(run).toHaveBeenCalledOnce();
	});

	it("runs once, after the click of the press that is under way", () => {
		const run = vi.fn();
		send("pointerdown");
		send("mousedown");
		runAfterPress(run);
		send("pointerup");
		send("mouseup");
		send("click");
		expect(run).not.toHaveBeenCalled();
		vi.runAllTimers();
		expect(run).toHaveBeenCalledOnce();
		vi.runAllTimers();
		expect(run).toHaveBeenCalledOnce();
	});

	it("waits for the mouse events that follow a tap", () => {
		const run = vi.fn();
		send("pointerdown", { id: 7 });
		send("pointerup", { id: 7 });
		send("mousedown");
		runAfterPress(run);
		vi.runAllTimers();
		expect(run).not.toHaveBeenCalled();
		send("mouseup");
		vi.runAllTimers();
		expect(run).toHaveBeenCalledOnce();
	});

	it.each(["pointerup", "pointercancel"])("keeps waiting for the first finger after the second one's %s", (end) => {
		const run = vi.fn();
		send("pointerdown", { id: 1 });
		runAfterPress(run);
		send("pointerdown", { id: 2 });
		send(end, { id: 2 });
		vi.runAllTimers();
		expect(run).not.toHaveBeenCalled();
		send("pointerup", { id: 1 });
		vi.runAllTimers();
		expect(run).toHaveBeenCalledOnce();
	});

	it.each([
		["the window loses focus", () => window.dispatchEvent(new Event("blur"))],
		["the page is hidden", () => setVisibility("hidden")],
		["the pointer moves with no button down", () => send("pointermove")],
	])("stops waiting for a release that never arrives once %s", (_, end) => {
		const run = vi.fn();
		send("pointerdown");
		send("mousedown");
		runAfterPress(run);
		end();
		vi.runAllTimers();
		expect(run).toHaveBeenCalledOnce();
		const fromKeyboard = vi.fn();
		runAfterPress(fromKeyboard);
		expect(fromKeyboard).toHaveBeenCalledOnce();
	});

	it("takes the start of a native drag for the release, which no mouseup follows", () => {
		const run = vi.fn();
		send("pointerdown");
		send("mousedown");
		send("pointercancel");
		runAfterPress(run);
		expect(run).toHaveBeenCalledOnce();
	});

	it("clears a mouse press left without a mouseup when the pointer moves with no button down", () => {
		const run = vi.fn();
		send("mousedown");
		runAfterPress(run);
		send("pointermove");
		vi.runAllTimers();
		expect(run).toHaveBeenCalledOnce();
	});

	it("does not take a drag, another pointer's hover or a field's blur for the release", () => {
		const run = vi.fn();
		const field = document.body.appendChild(document.createElement("input"));
		send("pointerdown", { id: 1 });
		send("mousedown");
		runAfterPress(run);
		send("pointermove", { id: 1, buttons: 1 });
		send("pointermove", { id: 2 });
		field.dispatchEvent(new FocusEvent("blur"));
		vi.runAllTimers();
		expect(run).not.toHaveBeenCalled();
		field.remove();
	});

	it("drops the callback when the owner unmounts", () => {
		const run = vi.fn();
		send("pointerdown");
		runAfterPress(run);
		act(() => root.render(null));
		send("pointerup");
		vi.runAllTimers();
		expect(run).not.toHaveBeenCalled();
	});
});
