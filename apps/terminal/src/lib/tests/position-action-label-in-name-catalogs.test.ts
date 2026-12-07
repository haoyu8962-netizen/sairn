import { describe, expect, it } from "vitest";
import { type PoEntry, readPoEntries } from "./harness/po-catalog";

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;

interface MessageRef {
	message: string;
	context?: string;
}

interface LabelInName {
	surface: string;
	visible: MessageRef[];
	name: MessageRef;
}

const DESKTOP_ROW_ACTION = "Position row action";

const LABEL_IN_NAME: LabelInName[] = [
	{
		surface: "desktop Limit",
		visible: [{ message: "Limit", context: "Order type" }],
		name: { message: "Limit Close {displayName}", context: DESKTOP_ROW_ACTION },
	},
	{
		surface: "desktop Market",
		visible: [{ message: "Market", context: "Order type" }],
		name: { message: "Market Close {displayName}", context: DESKTOP_ROW_ACTION },
	},
	{
		surface: "desktop Reverse",
		visible: [{ message: "Reverse", context: "Position action" }],
		name: { message: "Reverse {displayName} position", context: DESKTOP_ROW_ACTION },
	},
	{
		surface: "desktop TP/SL edit",
		visible: [
			{ message: "TP", context: "Position take-profit price label" },
			{ message: "SL", context: "Position stop-loss price label" },
		],
		name: { message: "Edit TP/SL for {displayName}" },
	},
	{
		surface: "desktop TP/SL description",
		visible: [
			{ message: "TP", context: "Position take-profit price label" },
			{ message: "SL", context: "Position stop-loss price label" },
		],
		name: { message: "TP {tpDisplay} SL {slDisplay}" },
	},
	{
		surface: "desktop TP/SL add",
		visible: [{ message: "Add" }],
		name: { message: "Add TP/SL for {displayName}" },
	},
	{
		surface: "phone Limit Close",
		visible: [{ message: "Limit Close" }],
		name: { message: "Limit Close {displayName}" },
	},
	{
		surface: "phone Market Close",
		visible: [{ message: "Market Close" }],
		name: { message: "Market Close {displayName}" },
	},
	{
		surface: "phone Reverse",
		visible: [{ message: "Reverse" }],
		name: { message: "Reverse {displayName} position" },
	},
	{
		surface: "phone TP/SL",
		visible: [{ message: "TP/SL" }],
		name: { message: "TP/SL for {displayName}" },
	},
	{
		surface: "phone TP/SL edit",
		visible: [{ message: "TP/SL" }],
		name: { message: "Edit TP/SL for {displayName}" },
	},
	{
		surface: "phone TP/SL add",
		visible: [{ message: "TP/SL" }],
		name: { message: "Add TP/SL for {displayName}" },
	},
	{
		surface: "desktop and phone market button, long",
		visible: [{ message: "Long" }],
		name: { message: "Switch to {displayName} market, long position" },
	},
	{
		surface: "desktop and phone market button, short",
		visible: [{ message: "Short" }],
		name: { message: "Switch to {displayName} market, short position" },
	},
	{
		surface: "phone isolated margin",
		visible: [{ message: "Margin" }],
		name: { message: "Adjust isolated margin for {displayName}" },
	},
];

function translate(entries: PoEntry[], ref: MessageRef, locale: string): string {
	const entry = entries.find(
		(candidate) =>
			candidate.message === ref.message &&
			candidate.context === (ref.context ?? "") &&
			!candidate.flags.includes("obsolete"),
	);
	if (!entry) throw new Error(`${locale}: missing ${ref.context ? `${ref.context} | ` : ""}${ref.message}`);
	return entry.translation || entry.message;
}

function normalize(text: string, locale: string): string {
	return text.replace(/\s+/g, " ").toLocaleLowerCase(locale);
}

describe("position action label in name", () => {
	it.each(LOCALES)("%s keeps every visible position action label inside its accessible name", (locale) => {
		const entries = readPoEntries(locale);
		const mismatches = LABEL_IN_NAME.flatMap(({ surface, visible, name }) => {
			const accessibleName = normalize(translate(entries, name, locale), locale);
			return visible.flatMap((ref) => {
				const label = translate(entries, ref, locale);
				return accessibleName.includes(normalize(label, locale))
					? []
					: [`${surface}: "${label}" is not in "${translate(entries, name, locale)}"`];
			});
		});

		expect(mismatches).toEqual([]);
	});
});
