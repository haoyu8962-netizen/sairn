import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TOKEN_SELECTOR_MOBILE_SHEET_CLASS } from "@/components/trade/chart/token-selector-content";
import { headerInner } from "@/components/trade/mobile/mobile-header-view";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const COMPONENTS_DIR = resolve(TEST_DIR, "../..", "components");

function readComponent(path: string) {
	return readFileSync(resolve(COMPONENTS_DIR, path), "utf8");
}

describe("mobile landscape safe area", () => {
	it("keeps the header background full width while insetting its controls", () => {
		const header = readComponent("trade/mobile/mobile-header-view.tsx");

		expect(header).toContain("headerInner");
		expect(headerInner).toContain("pl-[max(0.625rem,var(--sal))]");
		expect(headerInner).toContain("pr-[max(0.625rem,var(--sar))]");
	});

	it("keeps alert backgrounds full width while insetting their content", () => {
		const geoBanner = readComponent("trade/geo/geo-restriction-banner.tsx");
		const offlineBanner = readComponent("trade/mobile/offline-banner.tsx");

		expect(geoBanner).toContain("w-full");
		expect(geoBanner).toContain("pl-[max(1rem,var(--sal))]");
		expect(geoBanner).toContain("pr-[max(1rem,var(--sar))]");
		expect(offlineBanner).toContain("pl-[max(0.75rem,var(--sal))]");
		expect(offlineBanner).toContain("pr-[max(0.75rem,var(--sar))]");
	});

	it("keeps the full-screen market selector's surface full width while insetting its content", () => {
		const tokenSelector = readComponent("trade/chart/token-selector-popup.tsx");
		const sheetClasses = TOKEN_SELECTOR_MOBILE_SHEET_CLASS.split(/\s+/u);

		expect(tokenSelector).toContain("className={TOKEN_SELECTOR_MOBILE_SHEET_CLASS}");
		expect(tokenSelector).not.toContain('className="inset-0');
		expect(sheetClasses).toEqual(expect.arrayContaining(["inset-y-0", "left-0", "right-0", "bg-modal", "p-0"]));
		expect(sheetClasses).toEqual(expect.arrayContaining(["pl-[var(--sal)]", "pr-[var(--sar)]"]));
		expect(sheetClasses.indexOf("pl-[var(--sal)]")).toBeGreaterThan(sheetClasses.indexOf("p-0"));
		expect(sheetClasses.indexOf("pr-[var(--sar)]")).toBeGreaterThan(sheetClasses.indexOf("p-0"));
		expect(TOKEN_SELECTOR_MOBILE_SHEET_CLASS).not.toMatch(/(?:^|\s)(?:left|right|inset-x)-\[var\(--sa[lr]\)\]/u);
		expect(TOKEN_SELECTOR_MOBILE_SHEET_CLASS).not.toMatch(/(?:^|\s)(?:ps|pe|start|end)-\[var/u);
	});
});
