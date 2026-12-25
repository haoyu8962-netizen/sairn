import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MOBILE_ACCOUNT_CARD_CLASS } from "@/components/trade/mobile/mobile-account-card";
import { MOBILE_ACCOUNT_SUBROW_CLASS } from "@/components/trade/mobile/mobile-account-subrow";
import { MOBILE_FILTER_CHIP_CLASS } from "@/components/trade/mobile/mobile-filter-chip";
import { positionsFade, positionsTab, positionsTabs } from "@/components/trade/mobile/mobile-positions-tabs-view";

function source(file: string) {
	return readFileSync(resolve(__dirname, "../../components/trade", file), "utf8");
}

const INLINE_MOBILE_SUBROWS = ["mobile/mobile-positions-tab.tsx", "mobile/mobile-orders-tab.tsx"] as const;

const SHARED_MOBILE_SUBROWS = [
	"mobile/mobile-history-tab.tsx",
	"mobile/mobile-funding-tab.tsx",
	"mobile/mobile-orders-history-tab.tsx",
] as const;

const SUBROW_TOKENS = ["h-9", "shrink-0", "border-b", "border-market-close-stroke-card", "px-3.5"] as const;

const PHONE_ACCOUNT_CONTROL_FILES = [
	"mobile/mobile-balances-tab.tsx",
	"mobile/mobile-bulk-disclosure-actions.tsx",
	"mobile/mobile-funding-tab.tsx",
	"mobile/mobile-history-tab.tsx",
	"mobile/mobile-orders-history-tab.tsx",
	"mobile/mobile-orders-tab.tsx",
	"mobile/mobile-position-actions.tsx",
	"mobile/mobile-position-card.tsx",
	"mobile/mobile-position-sort.tsx",
	"mobile/mobile-positions-tab.tsx",
	"mobile/mobile-twap-tab.tsx",
] as const;

const PHONE_ACCOUNT_CARD_FILES = [
	"mobile/mobile-funding-tab.tsx",
	"mobile/mobile-history-tab.tsx",
	"mobile/mobile-orders-history-tab.tsx",
	"mobile/mobile-orders-tab.tsx",
	"mobile/mobile-position-card.tsx",
	"mobile/mobile-twap-fill-history-list.tsx",
	"mobile/mobile-twap-history-list.tsx",
	"mobile/mobile-twap-tab.tsx",
] as const;

/** Every resting border colour in a class list; a focus border is the keyboard ring and stays. */
function visibleBorders(classes: string) {
	return classes
		.split(/\s+/)
		.filter((token) => /(?:^|:)!?border-/.test(token) && !token.startsWith("focus-visible:"))
		.filter((token) => !/(?:^|:)!?border-(?:transparent|0)$/.test(token));
}

function controlClassLists(text: string) {
	const tags = [...text.matchAll(/<(?:button|Button)\b[\s\S]*?className=(?:"([^"]*)"|\{cn\(\s*"([^"]*)")/g)];
	const constants = [...text.matchAll(/const \w*(?:ClassName|_CLASS) =\s*"([^"]*)"/g)];
	return [...tags.map((match) => match[1] ?? match[2]), ...constants.map((match) => match[1])];
}

describe("account tab second row", () => {
	it("draws no outline on phone account controls, so only dividers are lines", () => {
		expect(visibleBorders("border border-stroke-weak data-popup-open:border-stroke-focus")).toHaveLength(2);
		const chip = MOBILE_FILTER_CHIP_CLASS.split(" ");
		expect(chip).toEqual(
			expect.arrayContaining(["border-transparent", "data-popup-open:border-transparent", "bg-fill-weak"]),
		);
		expect(chip).toContain("focus-visible:border-market-close-focus");
		expect(visibleBorders(MOBILE_FILTER_CHIP_CLASS)).toEqual([]);

		let checked = 0;
		for (const file of PHONE_ACCOUNT_CONTROL_FILES) {
			for (const classes of controlClassLists(source(file))) {
				checked += 1;
				expect(visibleBorders(classes), `${file}: ${classes}`).toEqual([]);
			}
		}
		expect(checked).toBeGreaterThanOrEqual(12);

		const outlined = [
			...source("mobile/mobile-balances-tab.tsx").matchAll(/variant="outline"[\s\S]*?className="([^"]*)"/g),
		];
		expect(outlined).toHaveLength(2);
		for (const [, classes] of outlined) {
			expect(classes.split(" ")).toEqual(
				expect.arrayContaining(["border-transparent", "data-disabled:border-transparent", "shadow-none"]),
			);
		}
	});

	it("gives every phone account card one borderless fill, collapsed and expanded", () => {
		expect(MOBILE_ACCOUNT_CARD_CLASS.split(" ")).toEqual([
			"rounded-[14px]",
			"border",
			"border-transparent",
			"bg-fill-weak",
		]);
		for (const file of PHONE_ACCOUNT_CARD_FILES) {
			const text = source(file);
			const cards = text.match(/\bdata-account-card\b/g) ?? [];
			expect(cards.length, file).toBeGreaterThan(0);
			expect(
				text.match(/data-account-card\s+className=\{cn\("[^"]*", MOBILE_ACCOUNT_CARD_CLASS\)\}/g),
				file,
			).toHaveLength(cards.length);
		}
		expect(source("mobile/mobile-disclosure-header.tsx")).not.toMatch(/\bbg-(?!fill-)/);
	});

	it("gives every phone filter row the same height, divider and side padding", () => {
		const sharedTokens = MOBILE_ACCOUNT_SUBROW_CLASS.split(" ");
		for (const token of [...SUBROW_TOKENS, "overflow-x-auto", "overflow-y-hidden"]) {
			expect(sharedTokens, `MOBILE_ACCOUNT_SUBROW_CLASS: ${token}`).toContain(token);
		}
		for (const file of SHARED_MOBILE_SUBROWS) {
			expect(source(file), file).toContain("className={MOBILE_ACCOUNT_SUBROW_CLASS}");
		}
		for (const file of INLINE_MOBILE_SUBROWS) {
			const rows = [...source(file).matchAll(/className="(flex h-9 [^"]*)"/g)].map((match) => match[1].split(" "));
			expect(rows, file).toHaveLength(1);
			for (const token of SUBROW_TOKENS) expect(rows[0], `${file}: ${token}`).toContain(token);
		}
	});

	it("starts the TWAP sub-tabs on the text edge of the account tabs, at their weight", () => {
		expect(positionsTabs.split(" ")).toContain("ps-3.5");
		expect(positionsTab.split(" ")).toContain("px-2.5");
		expect(positionsTab.split(" ")).toContain("font-medium");

		const tabs = source("twap/twap-subview-tabs.tsx");
		expect(tabs).toContain("MOBILE_ACCOUNT_SUBROW_CLASS");
		expect(tabs).toContain(
			"h-10 shrink-0 items-stretch overflow-x-auto overflow-y-hidden border-b border-market-close-stroke-card px-5",
		);
		expect(tabs).toMatch(/"h-full min-h-0 px-2\.5 after:inset-x-2\.5 /);
		expect(tabs).toMatch(/ px-3 py-0 text-xs font-medium [^"]*after:inset-x-3 /);
		expect(tabs).not.toContain("font-semibold");
		expect(tabs.match(/border-b border-market-close-stroke-card/g)).toHaveLength(1);

		const desktopHeader = source("positions/account-table-header-view.tsx");
		expect(desktopHeader).toMatch(/border-b border-market-close-stroke-card px-5"/);
		const desktopTab = /ACCOUNT_TAB_TRIGGER_CLASS =\s*"([^"]*)"/.exec(desktopHeader)?.[1].split(" ") ?? [];
		expect(desktopTab).toContain("px-3");
		expect(desktopTab).toContain("font-medium");
	});

	it("names an unfiltered Order History filter the same way on both layouts", () => {
		for (const file of ["positions/orders-history-tab.tsx", "mobile/mobile-orders-history-tab.tsx"]) {
			const text = source(file);
			expect(text, file).toContain('{ value: "all", label: t`Type` }');
			expect(text, file).toContain('{ value: "all", label: t`Status` }');
			expect(text, file).not.toMatch(/t`All (?:types|statuses)`/);
		}
	});

	it("forbids vertical scrolling on phone second-row strips and desktop TWAP sub-tabs", () => {
		for (const file of [
			"mobile/mobile-history-tab.tsx",
			"mobile/mobile-funding-tab.tsx",
			"mobile/mobile-orders-history-tab.tsx",
			"twap/twap-subview-tabs.tsx",
		]) {
			const text = source(file);
			expect(text, file).toContain("MOBILE_ACCOUNT_SUBROW_CLASS");
		}
		const tabs = source("twap/twap-subview-tabs.tsx");
		expect(tabs).toContain("overflow-y-hidden");
		expect(tabs).not.toContain("min-h-10");
	});

	it("uses logical inline padding and edge fade on the phone account tab strip", () => {
		const tabsTokens = positionsTabs.split(" ");
		expect(tabsTokens).toContain("pe-7");
		expect(tabsTokens).not.toContain("pr-7");
		const fadeTokens = positionsFade.split(" ");
		expect(fadeTokens).toContain("end-0");
		expect(fadeTokens).not.toContain("right-0");
		expect(fadeTokens).toContain("rtl:bg-linear-to-l");
	});
});
