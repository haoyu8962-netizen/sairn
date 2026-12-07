import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../..");
const NUMBER_INPUT = "components/ui/number-input.tsx";

/**
 * `.claude/rules/style-ui-guide.md`, Input suffixes: a suffix or Max label inside a number field takes part in
 * layout. `NumberInput` measures it and reserves its width; a caller that also writes a fixed inline-end
 * padding (`pr-*` / `pe-*`) on such a field reintroduces the overlap fixed on 2026-12-07 (C-R6).
 * Exceptions are listed with their reason and expected count, and an unused entry fails.
 */
const CALLER_EXCEPTIONS: ReadonlyArray<{ file: string; count: number; reason: string }> = [];

/** `NumberInput`'s own fallback, used only before the first measurement (no layout box yet). */
const NUMBER_INPUT_FALLBACK_PADDING = [
	'layout === null && hasMax && "pr-20"',
	'layout === null && hasSuffix && "pr-7"',
];

function listSources(directory: string): string[] {
	return readdirSync(directory).flatMap((entry) => {
		const path = join(directory, entry);
		if (statSync(path).isDirectory()) return entry === "tests" || entry === "__tests__" ? [] : listSources(path);
		return path.endsWith(".tsx") ? [path] : [];
	});
}

function readNumberInputElements(source: string): string[] {
	const elements: string[] = [];
	const pattern = /<(NumberInput|PriceInput)\b/gu;
	for (const match of source.matchAll(pattern)) {
		const start = match.index ?? 0;
		let depth = 0;
		let end = start;
		for (let index = start; index < source.length; index += 1) {
			const char = source[index];
			if (char === "{") depth += 1;
			if (char === "}") depth -= 1;
			if (depth === 0 && char === ">") {
				end = index;
				break;
			}
		}
		elements.push(source.slice(start, end + 1));
	}
	return elements;
}

function readTopLevelAttribute(element: string, name: string): string {
	let depth = 0;
	for (let index = 0; index < element.length; index += 1) {
		const char = element[index];
		if (char === "{") depth += 1;
		if (char === "}") depth -= 1;
		if (depth !== 0 || !element.startsWith(`${name}=`, index) || !/\s/u.test(element[index - 1] ?? "")) continue;
		const valueStart = index + name.length + 1;
		if (element[valueStart] === '"') return element.slice(valueStart, element.indexOf('"', valueStart + 1) + 1);
		let valueDepth = 0;
		for (let end = valueStart; end < element.length; end += 1) {
			if (element[end] === "{") valueDepth += 1;
			if (element[end] === "}") valueDepth -= 1;
			if (valueDepth === 0) return element.slice(valueStart, end + 1);
		}
	}
	return "";
}

function findFixedSuffixPadding(source: string): string[] {
	return readNumberInputElements(source).filter((element) => {
		const hasTrailing =
			readTopLevelAttribute(element, "suffix") !== "" ||
			readTopLevelAttribute(element, "maxLabel") !== "" ||
			element.startsWith("<PriceInput");
		if (!hasTrailing) return false;
		const className = readTopLevelAttribute(element, "className");
		return /(^|[\s"'`:])!?(pr|pe)-(\[|\d)/u.test(className);
	});
}

describe("input suffix layout contract", () => {
	it("keeps fixed inline-end padding off every number field with a suffix or Max label", () => {
		const offenders = new Map<string, number>();
		for (const path of listSources(join(SRC, "components"))) {
			const file = relative(SRC, path);
			if (file === NUMBER_INPUT) continue;
			const count = findFixedSuffixPadding(readFileSync(path, "utf8")).length;
			if (count > 0) offenders.set(file, count);
		}
		const expected = new Map(CALLER_EXCEPTIONS.map((entry) => [entry.file, entry.count]));
		expect(Object.fromEntries(offenders)).toEqual(Object.fromEntries(expected));
	});

	it("detects the pattern it forbids", () => {
		expect(
			findFixedSuffixPadding('<NumberInput suffix="%" className="h-11 px-2.5 pr-[22px] text-right" />'),
		).toHaveLength(1);
		expect(
			findFixedSuffixPadding('<NumberInput maxLabel={max} onMaxClick={f} className={cn("px-3 pe-12")} />'),
		).toHaveLength(1);
		expect(findFixedSuffixPadding('<NumberInput suffix="%" className="h-11 px-2.5 text-right" />')).toHaveLength(0);
		expect(findFixedSuffixPadding('<NumberInput className="pr-12" />')).toHaveLength(0);
		expect(
			findFixedSuffixPadding(
				'<NumberInput maxLabel={<span className="font-semibold">Max</span>} onChange={(e) => f(e)} className="px-3 pr-[7.75rem]" />',
			),
		).toHaveLength(1);
	});

	it("reserves the measured suffix width inside NumberInput", () => {
		const source = readFileSync(join(SRC, NUMBER_INPUT), "utf8");
		expect(source).toContain("resolveNumberInputSuffixLayout");
		expect(source).toContain("new ResizeObserver(update)");
		expect(source).toContain("paddingRight: measuredPaddingRight");
		for (const fallback of NUMBER_INPUT_FALLBACK_PADDING) expect(source).toContain(fallback);
		const fixedPadding = source.match(/"(pr|pe)-(\[[^\]]*\]|\d+)"/gu) ?? [];
		expect(fixedPadding).toEqual(['"pr-20"', '"pr-7"']);
	});
});
