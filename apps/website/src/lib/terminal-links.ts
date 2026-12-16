// Links into the terminal with the website UTM set. Kept apart from src/lib/markets/structure.ts, whose
// build-time checks must not run for pages that only need a link (header, Fees, FAQ, legal pages).

import { APP_URL } from "../config/brand.ts";
import { DEFAULT_LOCALE, getLocale, type LocaleCode } from "../i18n/locales.ts";

const UTM = { utm_source: "website", utm_medium: "site", utm_campaign: "en_home" } as const;

/** Path segment as the terminal writes it (`getTradePathForMarketName`): `:` and `@` stay literal. */
function encodeTradeSegment(segment: string): string {
	return encodeURIComponent(segment).replace(/%3A/gi, ":").replace(/%40/gi, "@");
}

export const TERMINAL_PAGE_TYPES = ["home", "learn", "glossary", "markets"] as const;
export type TerminalPageType = (typeof TERMINAL_PAGE_TYPES)[number];

/** Page language and type of a new page (contract §12). Existing pages pass nothing and keep their links. */
export interface TerminalLinkOptions {
	locale: LocaleCode;
	pageType: TerminalPageType;
}

/**
 * `${APP_URL}<path>` with the website UTM set; `slot` names the link's place on the page. With `options` the
 * campaign is `<locale lowercased>_<pageType>` and `lang` follows the language table (German has none).
 */
export function terminalUrl(path: string, slot: string, options?: TerminalLinkOptions): string {
	if (!path.startsWith("/")) throw new Error(`terminal path "${path}" must start with /`);
	if (!/^[a-z0-9_]+$/.test(slot)) throw new Error(`UTM slot "${slot}" must be lowercase letters, digits or _`);
	if (options === undefined) {
		const query = new URLSearchParams({ ...UTM, utm_content: slot });
		return `${APP_URL}${path}?${query.toString()}`;
	}
	if (!(TERMINAL_PAGE_TYPES as readonly string[]).includes(options.pageType)) {
		throw new Error(`terminal page type "${options.pageType}" is not one of ${TERMINAL_PAGE_TYPES.join(", ")}`);
	}
	const language = getLocale(options.locale);
	const query = new URLSearchParams({
		...UTM,
		utm_campaign: `${language.code.toLowerCase()}_${options.pageType}`,
		utm_content: slot,
	});
	if (language.terminalLang !== null) query.set("lang", language.terminalLang);
	return `${APP_URL}${path}?${query.toString()}`;
}

/**
 * The shared header's terminal link (Nav.astro). The existing pages pass neither prop and keep the link they always
 * had; a new page passes `pageType` (C: `learn` or `glossary`, D: `markets`, the language homes: `home`). `locale`
 * without `pageType` throws: a default would label every article or market page `<locale>_home` (contract §12).
 */
export function headerTerminalUrl(locale: LocaleCode | undefined, pageType: TerminalPageType | undefined): string {
	if (locale === undefined && pageType === undefined) return terminalUrl("/", "header");
	if (pageType === undefined) {
		throw new Error(
			`Nav: locale "${locale}" without pageType; a new page passes pageType ` +
				`(${TERMINAL_PAGE_TYPES.map((type) => `"${type}"`).join(", ")}) for its terminal campaign`,
		);
	}
	return terminalUrl("/", "header", { locale: locale ?? DEFAULT_LOCALE, pageType });
}

/** `${APP_URL}/trade/<coin>` with the website UTM set. */
export function terminalTradeUrl(coin: string, slot: string, options?: TerminalLinkOptions): string {
	return terminalUrl(`/trade/${encodeTradeSegment(coin)}`, slot, options);
}

/** A UTM slot fragment for a coin: `io:OAI` → `io_oai`. */
export function coinSlot(coin: string): string {
	return coin.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}
