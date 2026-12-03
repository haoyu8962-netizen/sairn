import type { FocusEvent } from "react";

/**
 * Brings a table-cell control that the keyboard focused fully into view inside its scroll container, honouring
 * its `scroll-margin`. Chromium's own focus scrolling leaves a control that is already inside the scrollport where
 * it is, so a control under a sticky table column stays hidden; `scrollIntoView` with `nearest` applies the
 * margins on both axes. A pointer focus is left alone, so a click never moves its target before it lands.
 */
export function revealKeyboardFocusedControl(event: FocusEvent<HTMLElement>) {
	const target = event.target;
	if (!(target instanceof HTMLElement) || !target.closest("td, th")) return;
	if (!target.matches(":focus-visible")) return;
	target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}
