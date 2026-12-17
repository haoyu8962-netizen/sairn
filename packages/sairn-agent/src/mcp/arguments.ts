import { invalidArgument } from "./errors.ts";

/**
 * The JSON Schema subset the tools publish, and the one validator that reads it. The official SDK answers a
 * schema failure with plain text (`Input validation error…`), which carries no error code, so the SDK is given a
 * validator that accepts anything and every tool checks its arguments here against the same strict schema it
 * publishes, answering INVALID_ARGUMENT with the field and what it accepts.
 */
export type ArgumentSchema =
	| {
			type: "string";
			description?: string;
			enum?: readonly string[];
			pattern?: string;
			minLength?: number;
			maxLength?: number;
			default?: string;
	  }
	| { type: "integer"; description?: string; minimum: number; maximum: number; default?: number }
	| { type: "boolean"; description?: string; default?: boolean }
	| {
			type: "array";
			description?: string;
			items: { type: "string"; enum: readonly string[] };
			uniqueItems: true;
			maxItems: number;
	  };

export interface ObjectArgumentSchema {
	type: "object";
	additionalProperties: false;
	required: readonly string[];
	properties: Readonly<Record<string, ArgumentSchema>>;
}

export function objectArguments(
	properties: Record<string, ArgumentSchema>,
	required: readonly string[] = [],
): ObjectArgumentSchema {
	return { type: "object", additionalProperties: false, required, properties };
}

/** A positive decimal written plainly: digits, an optional fraction, no sign, exponent or spaces. */
export const DECIMAL_PATTERN = "^(?:0|[1-9][0-9]{0,29})(?:\\.[0-9]{1,30})?$";
export const ADDRESS_PATTERN = "^0x[0-9a-fA-F]{40}$";

export const MARKET_ARGUMENT: ArgumentSchema = {
	type: "string",
	minLength: 1,
	maxLength: 64,
	description: "Market ID: perp:BTC for a perpetual, spot:BTC/USDC for a spot pair.",
};

export const ACCOUNT_ARGUMENT: ArgumentSchema = {
	type: "string",
	pattern: ADDRESS_PATTERN,
	description: "Account address (0x followed by 40 hex digits). Ask the user for it; never guess.",
};

function describeValue(schema: ArgumentSchema): string {
	switch (schema.type) {
		case "string":
			if (schema.enum) return `one of ${schema.enum.map((value) => `"${value}"`).join(", ")}`;
			if (schema.pattern === DECIMAL_PATTERN) return 'a plain decimal string such as "0.01" or "100"';
			if (schema.pattern === ADDRESS_PATTERN) return "an address: 0x followed by 40 hex digits";
			if (schema.maxLength === undefined) return "a string in the form the tool description gives";
			return `a string of at most ${schema.maxLength} characters`;
		case "integer":
			return `a whole number from ${schema.minimum} to ${schema.maximum}`;
		case "boolean":
			return "true or false";
		case "array":
			return `a list of distinct values from ${schema.items.enum.map((value) => `"${value}"`).join(", ")}`;
	}
}

function isValid(schema: ArgumentSchema, value: unknown): boolean {
	switch (schema.type) {
		case "string":
			if (typeof value !== "string") return false;
			if (schema.enum && !schema.enum.includes(value)) return false;
			if (schema.minLength !== undefined && value.length < schema.minLength) return false;
			if (schema.maxLength !== undefined && value.length > schema.maxLength) return false;
			return schema.pattern === undefined || new RegExp(schema.pattern).test(value);
		case "integer":
			return Number.isSafeInteger(value) && (value as number) >= schema.minimum && (value as number) <= schema.maximum;
		case "boolean":
			return typeof value === "boolean";
		case "array":
			return (
				Array.isArray(value) &&
				value.length <= schema.maxItems &&
				new Set(value).size === value.length &&
				value.every((item) => typeof item === "string" && schema.items.enum.includes(item))
			);
	}
}

/**
 * The arguments as given, after checking them against `schema`; throws INVALID_ARGUMENT naming the first problem.
 * An optional argument sent as `null` counts as left out, as several clients send it that way.
 */
export function readArguments(schema: ObjectArgumentSchema, input: unknown): Record<string, unknown> {
	const values = input === undefined || input === null ? {} : input;
	if (typeof values !== "object" || Array.isArray(values)) throw invalidArgument("Arguments must be a JSON object.");
	const record = values as Record<string, unknown>;
	for (const name of Object.keys(record)) {
		if (!Object.hasOwn(schema.properties, name)) {
			throw invalidArgument(
				`An argument this tool does not take was given. Accepted: ${Object.keys(schema.properties).join(", ")}.`,
			);
		}
	}
	for (const name of schema.required) {
		if (record[name] === undefined || record[name] === null) throw invalidArgument(`Missing argument "${name}".`);
	}
	const read: Record<string, unknown> = {};
	for (const [name, property] of Object.entries(schema.properties)) {
		const value = record[name];
		if (value === undefined || value === null) continue;
		if (!isValid(property, value)) throw invalidArgument(`"${name}" must be ${describeValue(property)}.`);
		read[name] = value;
	}
	return read;
}
