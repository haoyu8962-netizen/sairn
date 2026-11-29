// The one exemption from the button rules of tests/built/buttons.test.mjs, apart so that node tests can try it on
// hand-written markup (tests/market-directory-links.test.mjs) without a build.

import { byName, closest } from "./html.mjs";

/**
 * The market directory's table link of a contract without a page of its own (MarketGroup.astro): marked
 * data-directory-link, in the last cell of a market row of a table inside a market directory or listing, with a
 * `directory_` slot. It is navigation in a table, not a call to action, so it is not a .btn (review of the integration
 * branch, 2026-11-29: once the first market page was released, the ETH row failed this test). A link carrying the
 * marker anywhere else fails; every other terminal link is held to the button rules.
 */
export function directoryLinkProblem(link) {
	if (!("data-directory-link" in link.attrs)) return null;
	const slot = new URL(link.attrs.href).searchParams.get("utm_content") ?? "";
	const cell = closest(link, byName("td"));
	const row = cell && closest(cell, (element) => element.name === "tr" && "data-market-row" in element.attrs);
	const table = row && closest(row, byName("table"));
	const directory = table && closest(table, (element) => element.name === "main" && ("data-market-directory" in element.attrs || "data-market-listing" in element.attrs));
	if (!directory) return "carries data-directory-link outside a market row of a market directory's table";
	if (!slot.startsWith("directory_")) return `carries data-directory-link with the slot ${slot}, not directory_*`;
	if ("data-own-page" in link.attrs) return "carries data-directory-link and data-own-page";
	return null;
}
