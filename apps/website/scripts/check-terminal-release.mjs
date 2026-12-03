#!/usr/bin/env node
// Release precondition for the website (deploy/website/README.md, 发布前提 7): the terminal that the site
// links into must already carry what the site relies on. Reads the live build-meta.json, then the terminal
// config at that commit from the local Git objects (run `git fetch origin` first), and fails when
//   - a dex in the committed market snapshot has no documentation link in hip3-deployers.ts (plan T1),
//   - geo.ts still blocks a country that legal/terms.md §2.2 does not name (ADR 0042: JP), or
//   - geo.ts does not block Myanmar or a Ukrainian region that §2.2 names (plan T4, ADR 0062), or
//     its restricted lists are not written in the one form this script reads: a single top-level
//     `export const NAME: <exact type> = …;` with no block comment or template literal before it.
// Read-only: it writes nothing and changes no setting.
//
//   pnpm --filter @sairn/website terminal:check

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_URL } from "../src/config/brand.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SNAPSHOT = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "src/data/market-structure.json"), "utf8"));
const COUNTRIES_NOT_IN_TERMS = ["JP"];
const TERMS_COUNTRIES_REQUIRED_IN_TERMINAL = ["MM"];
const TERMS_REGIONS_REQUIRED_IN_TERMINAL = { UA: ["43", "40", "14", "09"] };

const DECLARATION_TYPES = {
	TRADE_RESTRICTED_COUNTRIES: "readonly string[]",
	TRADE_RESTRICTED_REGIONS: "Readonly<Record<string, readonly string[]>>",
};
const COUNTRY_ITEM = /\s*"([A-Z]{2})"\s*(,|$)/y;
const REGION_ENTRY = /\s*([A-Z]{2})\s*:\s*\[([^\]]*)\]\s*(,|$)/y;
const REGION_ITEM = /\s*"([A-Z0-9]{1,3})"\s*(,|$)/y;

function showAt(commit, path) {
	return execFileSync("git", ["show", `${commit}:${path}`], { cwd: WEBSITE_ROOT, encoding: "utf8" });
}

function hasCommit(commit) {
	try {
		execFileSync("git", ["cat-file", "-e", `${commit}^{commit}`], { cwd: WEBSITE_ROOT, stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
}

function readQuotedList(body, item) {
	const values = [];
	item.lastIndex = 0;
	while (item.lastIndex < body.length) {
		if (/^\s*$/.test(body.slice(item.lastIndex))) break;
		const match = item.exec(body);
		if (!match) return null;
		values.push(match[1]);
		if (match[2] === "") break;
	}
	return values;
}

function declarationBody(source, name, open, close) {
	const starts = [...source.matchAll(new RegExp(`export const ${name}\\b`, "g"))].map((match) => match.index);
	if (starts.length !== 1) return undefined;
	const [start] = starts;
	if (start > 0 && source[start - 1] !== "\n") return undefined;
	if (/\/\*|`/.test(source.slice(0, start))) return undefined;
	const head = `export const ${name}: ${DECLARATION_TYPES[name]} = ${open}`;
	if (!source.startsWith(head, start)) return undefined;
	const end = source.indexOf(`${close};`, start + head.length);
	if (end === -1 || !/^(\r?\n|$)/.test(source.slice(end + 2))) return undefined;
	return source.slice(start + head.length, end);
}

export function documentedDexes(source) {
	const table = /HIP3_DEPLOYER_DOCUMENTATION_URLS[^=]*=\s*\{([^}]*)\}/.exec(source)?.[1];
	if (table === undefined) return null;
	return [...table.matchAll(/^\s*["']?([a-z0-9]+)["']?\s*:\s*"https:\/\/[^"]+"/gm)].map((match) => match[1]);
}

export function restrictedCountries(source) {
	const body = declarationBody(source, "TRADE_RESTRICTED_COUNTRIES", "[", "]");
	if (body === undefined) return null;
	return readQuotedList(body, COUNTRY_ITEM);
}

export function restrictedRegions(source) {
	const body = declarationBody(source, "TRADE_RESTRICTED_REGIONS", "{", "}");
	if (body === undefined) return null;
	const regions = {};
	REGION_ENTRY.lastIndex = 0;
	while (REGION_ENTRY.lastIndex < body.length) {
		if (/^\s*$/.test(body.slice(REGION_ENTRY.lastIndex))) break;
		const match = REGION_ENTRY.exec(body);
		if (!match || Object.hasOwn(regions, match[1])) return null;
		const codes = readQuotedList(match[2], REGION_ITEM);
		if (!codes) return null;
		regions[match[1]] = codes;
		if (match[3] === "") break;
	}
	return regions;
}

export function jurisdictionProblems(countries, regions) {
	const problems = [];
	for (const country of COUNTRIES_NOT_IN_TERMS) {
		if (countries.includes(country)) {
			problems.push(`the live terminal still blocks ${country}, which Terms §2.2 does not name; release ADR 0042 first`);
		}
	}
	for (const country of TERMS_COUNTRIES_REQUIRED_IN_TERMINAL) {
		if (!countries.includes(country)) {
			problems.push(
				`the live terminal does not block ${country}, which Terms §2.2 names; release website plan §10 T4 first`,
			);
		}
	}
	for (const [country, codes] of Object.entries(TERMS_REGIONS_REQUIRED_IN_TERMINAL)) {
		const blocked = Object.hasOwn(regions, country) ? regions[country] : [];
		for (const code of codes) {
			if (!blocked.includes(code)) {
				problems.push(
					`the live terminal does not block ${country}-${code}, which Terms §2.2 names; release website plan §10 T4 first`,
				);
			}
		}
	}
	return problems;
}

export async function checkTerminalRelease({
	fetchBuildMeta = () => fetch(`${APP_URL}/build-meta.json`, { cache: "no-store" }),
	commitExists = hasCommit,
	readAt = showAt,
	log = console.log,
	error = console.error,
} = {}) {
	const problems = [];
	const response = await fetchBuildMeta();
	if (!response.ok) throw new Error(`${APP_URL}/build-meta.json answered ${response.status}`);
	const meta = await response.json();
	if (!/^[0-9a-f]{40}$/.test(meta.commit ?? "")) throw new Error(`build-meta.json has no full commit: ${meta.commit}`);
	log(`live terminal: release ${meta.release}, commit ${meta.commit}`);
	if (!commitExists(meta.commit)) {
		throw new Error(`commit ${meta.commit} is not in the local repository; run git fetch origin and retry`);
	}

	const documented = documentedDexes(readAt(meta.commit, "apps/terminal/src/config/hip3-deployers.ts"));
	if (!documented) problems.push("could not read HIP3_DEPLOYER_DOCUMENTATION_URLS at the live commit");
	else {
		for (const dex of SNAPSHOT.dexes.filter((entry) => entry.dex !== "")) {
			if (!documented.includes(dex.dex)) {
				problems.push(`the live terminal has no documentation link for dex "${dex.dex}" (${dex.fullName}); release T1 first`);
			}
		}
	}

	const geo = readAt(meta.commit, "apps/terminal/src/config/geo.ts");
	const countries = restrictedCountries(geo);
	const regions = restrictedRegions(geo);
	if (!countries) problems.push("could not read TRADE_RESTRICTED_COUNTRIES at the live commit");
	if (!regions) problems.push("could not read TRADE_RESTRICTED_REGIONS at the live commit");
	if (countries && regions) problems.push(...jurisdictionProblems(countries, regions));

	if (problems.length > 0) {
		error(`terminal:check found ${problems.length} problem(s); do not publish the website:`);
		for (const problem of problems) error(`  - ${problem}`);
		return 1;
	}
	log("terminal:check passed");
	return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	checkTerminalRelease().then(
		(exitCode) => {
			process.exitCode = exitCode;
		},
		(error) => {
			console.error(error instanceof Error ? error.message : error);
			process.exitCode = 1;
		},
	);
}
