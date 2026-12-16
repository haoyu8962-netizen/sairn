// The one exemption from the button rules of tests/built/buttons.test.mjs, apart so that node tests can try it on
// hand-written markup (tests/market-directory-links.test.mjs) without a build.

import { coinSlot } from "../../src/lib/terminal-links.ts";
import { byName, closest, elementChildren } from "./html.mjs";

/**
 * The market directory's table link of a contract without a page of its own (MarketGroup.astro): marked
 * data-directory-link, in the last cell of a market row of a table inside a market directory or listing, with the
 * slot `directory_<the row's market>` (coinSlot() of the row's data-market-coin). It is navigation in a table, not a
 * call to action, so it is not a .btn (review of the integration branch, 2026-11-29: once the first market page was
 * released, the ETH row failed this test). A link carrying the marker anywhere else fails: in another cell of the
 * row, with another market's slot (a BTC link in the ETH row), with an empty suffix (`directory_`), or outside a
 * row (review of the integration branch, 2026-11-30, B minor 1). Every other terminal link is held to the button
 * rules.
 */
export function directoryLinkProblem(link) {
	if (!("data-directory-link" in link.attrs)) return null;
	const slot = new URL(link.attrs.href).searchParams.get("utm_content") ?? "";
	const cell = closest(link, byName("td"));
	const row = cell && closest(cell, (element) => element.name === "tr" && "data-market-row" in element.attrs);
	const table = row && closest(row, byName("table"));
	const directory = table && closest(table, (element) => element.name === "main" && ("data-market-directory" in element.attrs || "data-market-listing" in element.attrs));
	if (!directory) return "carries data-directory-link outside a market row of a market directory's table";
	const cells = elementChildren(row).filter((child) => child.name === "td" || child.name === "th");
	if (cells.at(-1) !== cell) return "carries data-directory-link outside the last cell of its market row";
	const coin = row.attrs["data-market-coin"] ?? "";
	if (coin === "") return "carries data-directory-link in a market row without data-market-coin";
	const expected = `directory_${coinSlot(coin)}`;
	if (slot !== expected) return `carries data-directory-link with the slot ${slot}, not ${expected} of its row`;
	if ("data-own-page" in link.attrs) return "carries data-directory-link and data-own-page";
	return null;
}
