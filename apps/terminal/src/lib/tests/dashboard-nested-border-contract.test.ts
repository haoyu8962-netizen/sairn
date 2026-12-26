import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const COMPONENTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../components");

const DASHBOARD_DIRS = [
	"portfolio",
	"earn",
	"staking",
	"vaults",
	"referrals",
	"leaderboard",
	"funding-comparison",
	"funding-history",
	"historical-orders",
	"trade-history",
	"api-wallet",
	"agents",
] as const;

const SEMANTIC_OUTLINE =
	/^!?border-(?:stroke-)?(?:info|success|warning|error|signal|brand|selected|focus|transparent|market-(?:up|down))/;

function isNeutralOutlinedCard(classes: string): boolean {
	const tokens = classes.split(/\s+/);
	return (
		tokens.includes("border") && tokens.includes("rounded-16") && !tokens.some((token) => SEMANTIC_OUTLINE.test(token))
	);
}

const ALLOWED = [
	{
		file: "api-wallet/api-wallet-credential-box.tsx",
		classes: "w-full space-y-3 rounded-16 border border-api-wallet-stroke-card bg-api-wallet-card p-3.5",
		reason: "one-time private key card inside a dialog",
	},
	{
		file: "api-wallet/api-wallet-credential-box.tsx",
		classes: "overflow-hidden rounded-16 border border-api-wallet-stroke-input bg-surface px-3 py-2.5",
		reason: "private key value inside a dialog",
	},
] as const;

function findOutlinedCards() {
	return DASHBOARD_DIRS.flatMap((dir) =>
		readdirSync(resolve(COMPONENTS_DIR, dir), { recursive: true, encoding: "utf8" })
			.filter((file) => file.endsWith(".tsx") && !/modal|dialog|__tests__/.test(file))
			.sort()
			.flatMap((file) => {
				const source = readFileSync(resolve(COMPONENTS_DIR, dir, file), "utf8");
				return [...source.matchAll(/"([^"\n]*)"/g)]
					.map((match) => match[1])
					.filter(isNeutralOutlinedCard)
					.map((classes) => ({ file: `${dir}/${file}`, classes }));
			}),
	);
}

describe("dashboard nested border contract", () => {
	it("outlines no card inside a raised dashboard surface", () => {
		expect(findOutlinedCards()).toEqual(ALLOWED.map(({ file, classes }) => ({ file, classes })));
	});

	it("recognizes a neutral outline with or without a border colour and leaves semantic notices alone", () => {
		expect(isNeutralOutlinedCard("rounded-16 border border-stroke-weak p-3")).toBe(true);
		expect(isNeutralOutlinedCard("rounded-16 border p-3")).toBe(true);
		expect(isNeutralOutlinedCard("rounded-16 border border-stroke-weak/60 p-3")).toBe(true);
		expect(isNeutralOutlinedCard("rounded-16 border border-stroke-warning-weak p-3")).toBe(false);
		expect(isNeutralOutlinedCard("rounded-16 border-b p-3")).toBe(false);
	});

	it("gives the shared Alert no coloured side bar", () => {
		const alert = readFileSync(resolve(COMPONENTS_DIR, "../../../../packages/ui/src/alert.tsx"), "utf8");
		expect(alert).not.toMatch(/\bw-1\b|\bborder-[sl]-\d/);
	});
});
