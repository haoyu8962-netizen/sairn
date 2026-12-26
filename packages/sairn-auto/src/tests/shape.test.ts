import { describe, expect, it } from "vitest";
import { type Check, hasShape, isCount, isText, matches, oneOf, orNull } from "../shape.ts";

describe("a shape", () => {
	const SHAPE = { name: isText, count: isCount };

	it("is had by a value with exactly its fields", () => {
		expect(hasShape({ name: "", count: 0 }, SHAPE)).toBe(true);
	});

	it.each<[string, unknown]>([
		["nothing", null],
		["no value", undefined],
		["a text", "name"],
		["a number", 5],
		["a list", ["", 0]],
		["a field less", { name: "" }],
		["a field more", { name: "", count: 0, extra: undefined }],
		["a field of another type", { name: 5, count: 0 }],
		["inherited fields", Object.create({ name: "", count: 0 })],
	])("is not had by %s", (_, value) => {
		expect(hasShape(value, SHAPE)).toBe(false);
	});

	it.each<[string, Check, unknown[], unknown[]]>([
		["a text", isText, ["", "x"], [5, null, undefined, ["x"], {}]],
		[
			"a count",
			isCount,
			[0, 7, Number.MAX_SAFE_INTEGER],
			[-1, 0.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1, "7", null],
		],
		["one of several texts", oneOf("a", "b"), ["a", "b"], ["c", "", ["a"], null]],
		["a pattern", matches(/^5$/), ["5"], ["55", 5, ["5"], null]],
		["nothing or a text", orNull(isText), [null, "x"], [undefined, 5]],
	])("checks for %s", (_, check, good, bad) => {
		expect(good.map(check)).toEqual(good.map(() => true));
		expect(bad.map(check)).toEqual(bad.map(() => false));
	});
});
