/** @vitest-environment jsdom */

import type { FocusEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { revealKeyboardFocusedControl } from "@/lib/ui/reveal-focused-control";

function focusEventFor(target: HTMLElement) {
	return { target } as unknown as FocusEvent<HTMLElement>;
}

function mountButton(insideCell: boolean, focusVisible: boolean) {
	const button = document.createElement("button");
	if (insideCell) {
		const table = document.createElement("table");
		const row = table.createTBody().insertRow();
		row.insertCell().appendChild(button);
		document.body.appendChild(table);
	} else {
		document.body.appendChild(button);
	}
	const scrollIntoView = vi.fn();
	button.scrollIntoView = scrollIntoView;
	vi.spyOn(button, "matches").mockImplementation((selector: string) => selector === ":focus-visible" && focusVisible);
	return { button, scrollIntoView };
}

describe("revealKeyboardFocusedControl", () => {
	afterEach(() => {
		document.body.replaceChildren();
		vi.restoreAllMocks();
	});

	it("never scrolls a table-cell control that pointer focus reached", () => {
		const { button, scrollIntoView } = mountButton(true, false);
		revealKeyboardFocusedControl(focusEventFor(button));
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it("scrolls a keyboard-focused table-cell control into view on both axes", () => {
		const { button, scrollIntoView } = mountButton(true, true);
		revealKeyboardFocusedControl(focusEventFor(button));
		expect(scrollIntoView).toHaveBeenCalledTimes(1);
		expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
	});

	it("leaves a keyboard-focused control outside a table cell alone", () => {
		const { button, scrollIntoView } = mountButton(false, true);
		revealKeyboardFocusedControl(focusEventFor(button));
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});
