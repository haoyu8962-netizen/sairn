import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import type { ObjectArgumentSchema } from "./arguments.ts";
import { ToolError } from "./errors.ts";
import type { CallScope, InfoClient } from "./info-client.ts";
import type { MarketData } from "./market-data.ts";
import type { StructuredResult } from "./result.ts";

export interface ToolContext {
	network: DraftNetwork;
	/** Origin of the Sairn web app that confirmation links open, e.g. `https://app.example`. */
	appOrigin: string;
	info: InfoClient;
	markets: MarketData;
	scope: CallScope;
	/** Milliseconds since the epoch. */
	now: () => number;
	randomBytes?: (length: number) => Uint8Array;
}

export type JsonSchema = Record<string, unknown>;

export interface ToolDefinition {
	name: string;
	title: string;
	description: string;
	inputSchema: ObjectArgumentSchema;
	outputSchema: JsonSchema;
	run: (args: Record<string, unknown>, context: ToolContext) => Promise<StructuredResult>;
}

export function requireAccount(args: Record<string, unknown>): string {
	const account = args.account;
	if (typeof account === "string") return account.toLowerCase();
	throw new ToolError(
		"ACCOUNT_NOT_SET",
		"No account address was given. This remote server has no login, so it only reads an address the user provides.",
		"Ask the user for the address they trade with. If they prefer not to share it, tell them to look in Sairn directly.",
	);
}

/** Output-schema building blocks. */
export const S = {
	string: { type: "string" } as JsonSchema,
	nullableString: { type: ["string", "null"] } as JsonSchema,
	decimal: { type: "string", pattern: "^-?[0-9]+(\\.[0-9]+)?$" } as JsonSchema,
	nullableDecimal: { type: ["string", "null"], pattern: "^-?[0-9]+(\\.[0-9]+)?$" } as JsonSchema,
	integer: { type: "integer" } as JsonSchema,
	nullableInteger: { type: ["integer", "null"] } as JsonSchema,
	boolean: { type: "boolean" } as JsonSchema,
	enumOf: (values: readonly string[]): JsonSchema => ({ type: "string", enum: values }),
	nullableEnumOf: (values: readonly string[]): JsonSchema => ({ type: ["string", "null"], enum: [...values, null] }),
	array: (items: JsonSchema): JsonSchema => ({ type: "array", items }),
	object: (properties: Record<string, JsonSchema>): JsonSchema => ({
		type: "object",
		additionalProperties: false,
		required: Object.keys(properties),
		properties,
	}),
};

export function resultSchema(properties: Record<string, JsonSchema>): JsonSchema {
	return S.object({
		network: S.enumOf(["mainnet", "testnet"]),
		account: S.nullableString,
		asOf: S.string,
		...properties,
	});
}
