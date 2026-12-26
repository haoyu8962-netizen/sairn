export type Check = (value: unknown) => boolean;

/** A check for every field of a type. */
export type Shape<Type> = { readonly [Field in keyof Type]-?: Check };

export const isText: Check = (value) => typeof value === "string";
export const isCount: Check = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function oneOf(...allowed: readonly string[]): Check {
	return (value) => typeof value === "string" && allowed.includes(value);
}

export function matches(pattern: RegExp): Check {
	return (value) => typeof value === "string" && pattern.test(value);
}

export function orNull(check: Check): Check {
	return (value) => value === null || check(value);
}

/** Whether it has the shape's fields, no others, and each of them passes its check. */
export function hasShape(value: unknown, shape: Readonly<Record<string, Check>>): boolean {
	if (typeof value !== "object" || value === null) return false;
	const fields = value as Record<string, unknown>;
	const isComplete = Object.keys(shape).every((name) => Object.hasOwn(fields, name) && shape[name](fields[name]));
	return isComplete && Object.keys(fields).every((name) => Object.hasOwn(shape, name));
}
