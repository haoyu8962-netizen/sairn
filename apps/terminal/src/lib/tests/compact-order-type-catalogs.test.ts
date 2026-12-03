import { setupI18n } from "@lingui/core";
import { describe, expect, it } from "vitest";
import { COMPACT_ORDER_TYPE_MESSAGES, ORDER_TYPE_MESSAGES } from "@/config/trade";
import { linguiMessageId, readPoEntries } from "./harness/po-catalog";

/**
 * The phone order-type trigger and the desktop advanced order-type tab show the two take-profit types under their own
 * message context, so the short form a narrow trigger or tab needs never replaces the full name in the menu, the
 * tab's title and accessible name, the history tables or the confirmation (docs/i18n-presentation.md,
 * docs/order-entry-surface-parity.md). Languages whose full name fits the desktop tab at 1440px copy it; Spanish,
 * Portuguese, Russian, French, Vietnamese and Arabic use the `TP` they already write in `TP Price` (`Цена TP`,
 * `Prix TP`, `Giá TP`, `سعر TP`).
 */
const COMPACT = {
	ar: { market: "TP بسعر السوق", limit: "TP محدد" },
	en: { market: "TP Market", limit: "TP Limit" },
	es: { market: "TP a mercado", limit: "TP límite" },
	fr: { market: "TP Market", limit: "TP Limit" },
	hi: { market: "TP Market", limit: "TP Limit" },
	id: { market: "TP market", limit: "TP limit" },
	ja: { market: "利確成行", limit: "利確指値" },
	ko: { market: "익절 시장가", limit: "익절 지정가" },
	pt: { market: "TP a mercado", limit: "TP limite" },
	ru: { market: "TP-маркет", limit: "TP-лимит" },
	tr: { market: "Kâr al piyasa", limit: "Kâr al limit" },
	vi: { market: "TP thị trường", limit: "TP giới hạn" },
	zh: { market: "止盈市价", limit: "止盈限价" },
	"zh-TW": { market: "停利市價", limit: "停利限價" },
} as const;

describe("compact take-profit order types", () => {
	it("covers exactly the two take-profit types", () => {
		expect(Object.keys(COMPACT_ORDER_TYPE_MESSAGES).sort()).toEqual(["takeProfitLimit", "takeProfitMarket"]);
	});

	for (const [locale, compact] of Object.entries(COMPACT)) {
		const entries = readPoEntries(locale);
		const messages = Object.fromEntries(
			entries.map((entry) => [linguiMessageId(entry.message, entry.context), entry.translation]),
		);
		const i18n = setupI18n({ locale, messages: { [locale]: messages } });

		it(`${locale} keeps the compact names apart from the full names`, () => {
			const compactEntries = entries.filter((entry) => entry.context === "Compact order type");
			expect(compactEntries.map(({ message, references, flags }) => ({ message, references, flags }))).toEqual([
				{ message: "TP Limit", references: ["src/config/trade.ts"], flags: [] },
				{ message: "TP Market", references: ["src/config/trade.ts"], flags: [] },
			]);
			expect(i18n._(COMPACT_ORDER_TYPE_MESSAGES.takeProfitMarket)).toBe(compact.market);
			expect(i18n._(COMPACT_ORDER_TYPE_MESSAGES.takeProfitLimit)).toBe(compact.limit);
			expect(i18n._(ORDER_TYPE_MESSAGES.takeProfitMarket)).not.toBe("");
			expect(i18n._(ORDER_TYPE_MESSAGES.takeProfitLimit)).not.toBe("");
		});
	}
});
