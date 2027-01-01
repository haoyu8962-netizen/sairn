import { i18n } from "@lingui/core";
import { afterAll, describe, expect, it } from "vitest";
import { buildOrderConfirmationRows, type OrderConfirmationDraft } from "@/domain/trade/order-confirmation";
import { getNumberFormatters } from "@/lib/format";
import { linguiMessageId, readPoEntries } from "./harness/po-catalog";

/**
 * Hyperliquid's order-types page: "Randomize: If enabled, the size of each sub-order will be adjusted randomly up to
 * ±20%", while suborders go out at a fixed interval. No language may say that the option varies the timing.
 */
const RANDOMIZE_SIZE = {
	ar: "عشوائية الحجم",
	en: "Randomize size",
	es: "Aleatorizar tamaño",
	fr: "Taille aléatoire",
	hi: "आकार को रैंडमाइज़ करें",
	id: "Acak ukuran",
	ja: "数量をランダム化",
	ko: "수량 무작위화",
	pt: "Aleatorizar tamanho",
	ru: "Случайный размер",
	tr: "Miktarı rastgeleleştir",
	vi: "Ngẫu nhiên hóa số lượng",
	zh: "随机化数量",
	"zh-TW": "隨機化數量",
} as const;

const TWAP_DRAFT = {
	orderType: "twap",
	twapMinutes: 30,
	twapRandomize: true,
	twapTriggerPrice: null,
	twapStopPrice: null,
} as unknown as OrderConfirmationDraft;

function activate(locale: string) {
	const messages = Object.fromEntries(
		readPoEntries(locale).map((entry) => [linguiMessageId(entry.message, entry.context), entry.translation]),
	);
	i18n.loadAndActivate({ locale, messages });
}

describe("TWAP randomize label", () => {
	afterAll(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

	it.each(Object.entries(RANDOMIZE_SIZE))("says in %s that the option varies the size", (locale, label) => {
		activate(locale);
		const row = buildOrderConfirmationRows(TWAP_DRAFT, getNumberFormatters()).find(
			({ key }) => key === "twapRandomize",
		);
		expect(row?.label).toBe(label);
	});

	it("does not call a randomized TWAP one with a random interval in the Russian TWAP history", () => {
		const entry = readPoEntries("ru").find(({ message }) => message === "Randomized");
		expect(entry?.translation).toBe("Случайный размер");
	});
});
