import { readBoundedDecimal } from "@sairn/hl-core/decimal";

/** The exchange answered something this program does not understand. */
export class UnreadableAnswerError extends Error {
	constructor(expected: string) {
		super(`expected ${expected}`);
		this.name = "UnreadableAnswerError";
	}
}

/** Reading an answer field by field; whatever is not there or of another type throws. Unknown fields are ignored. */

export function readObject(value: unknown): Readonly<Record<string, unknown>> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new UnreadableAnswerError("an object");
	return value as Record<string, unknown>;
}

export function readList(value: unknown): readonly unknown[] {
	if (!Array.isArray(value)) throw new UnreadableAnswerError("a list");
	return value;
}

export function readText(value: unknown): string {
	if (typeof value !== "string") throw new UnreadableAnswerError("text");
	return value;
}

export function readFlag(value: unknown): boolean {
	if (typeof value !== "boolean") throw new UnreadableAnswerError("true or false");
	return value;
}

export function readInteger(value: unknown): number {
	if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new UnreadableAnswerError("a whole number");
	return value;
}

/** A price or size used for arithmetic. Reject zero as well as malformed or negative input. */
export function readPositiveDecimal(value: unknown): string {
	const text = readText(value).trim();
	if (!readBoundedDecimal(text)?.gt(0)) throw new UnreadableAnswerError("a positive decimal");
	return text;
}

/** Decimal text as the exchange sent it. */
export function readDecimal(value: unknown): string {
	const text = readText(value);
	if (!readBoundedDecimal(text)) throw new UnreadableAnswerError("a decimal");
	return text;
}
