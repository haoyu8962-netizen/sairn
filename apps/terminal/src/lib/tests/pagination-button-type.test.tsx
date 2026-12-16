/** @vitest-environment jsdom */

import { Pagination } from "@sairn/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

function render(currentPage: number, totalPages: number, variant: "desktop" | "mobile") {
	const container = document.createElement("div");
	container.innerHTML = renderToStaticMarkup(
		<form>
			<Pagination currentPage={currentPage} totalPages={totalPages} variant={variant} />
		</form>,
	);
	return container;
}

function pageLabels(container: HTMLElement) {
	return [...container.querySelectorAll("nav > div > *")]
		.slice(1, -1)
		.map((element) => (element.tagName === "BUTTON" ? Number(element.textContent) : "ellipsis"));
}

describe("Pagination inside a form (UI audit #15)", () => {
	it("gives every button type=button for every page of every length, on both variants", () => {
		for (let totalPages = 1; totalPages <= 25; totalPages += 1) {
			for (let currentPage = 1; currentPage <= totalPages; currentPage += 1) {
				for (const variant of ["desktop", "mobile"] as const) {
					const buttons = [...render(currentPage, totalPages, variant).querySelectorAll("button")];
					expect(buttons.length, `${variant} ${currentPage}/${totalPages}`).toBeGreaterThanOrEqual(2);
					for (const button of buttons) {
						expect(button.getAttribute("type"), `${variant} ${currentPage}/${totalPages} ${button.outerHTML}`).toBe(
							"button",
						);
					}
				}
			}
		}
	});

	it("keeps the desktop page list ordered, bounded and anchored on the first, current and last page", () => {
		for (let totalPages = 1; totalPages <= 25; totalPages += 1) {
			for (let currentPage = 1; currentPage <= totalPages; currentPage += 1) {
				const labels = pageLabels(render(currentPage, totalPages, "desktop"));
				const pages = labels.filter((label): label is number => label !== "ellipsis");
				const context = `${currentPage}/${totalPages}: ${labels.join(",")}`;
				expect(pages[0], context).toBe(1);
				expect(pages.at(-1), context).toBe(totalPages);
				expect(pages, context).toContain(currentPage);
				expect(labels.length, context).toBeLessThanOrEqual(7);
				for (let index = 1; index < labels.length; index += 1) {
					const previous = labels[index - 1];
					const label = labels[index];
					expect(previous === "ellipsis" && label === "ellipsis", context).toBe(false);
					if (typeof previous === "number" && typeof label === "number") expect(label, context).toBe(previous + 1);
					if (label === "ellipsis") {
						const next = labels[index + 1];
						expect(typeof previous === "number" && typeof next === "number" && next - previous >= 2, context).toBe(
							true,
						);
					}
				}
			}
		}
	});
});
