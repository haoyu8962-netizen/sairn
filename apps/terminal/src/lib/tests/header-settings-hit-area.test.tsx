/** @vitest-environment jsdom */

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeaderIconButtonView } from "@/components/trade/header/header-icon-button-view";
import { headerLanguage, headerSettings } from "@/components/trade/mobile/mobile-header-view";

function classesOf(className: string) {
	const container = document.createElement("div");
	container.innerHTML = renderToStaticMarkup(
		<HeaderIconButtonView className={className} aria-label="Settings">
			x
		</HeaderIconButtonView>,
	);
	return container.querySelector("button")?.className.split(/\s+/) ?? [];
}

describe("phone header Settings hit area (UI audit E-R3)", () => {
	it("keeps the 44px Settings button's target on its own box instead of the 8px inset of the 32px default", () => {
		const classes = classesOf(headerSettings);
		expect(classes).toEqual(expect.arrayContaining(["size-11", "before:inset-0"]));
		expect(classes).not.toContain("before:-inset-2");
	});

	it("leaves the Language trigger's classes without a pseudo inset", () => {
		expect(headerLanguage.split(/\s+/).filter((name) => name.startsWith("before:"))).toEqual([]);
	});
});
