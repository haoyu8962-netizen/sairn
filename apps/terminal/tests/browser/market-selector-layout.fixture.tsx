import { i18n } from "@lingui/core";
import { Drawer } from "@sairn/ui";
import Big from "big.js";
import { useEffect, useState } from "react";
import type { MarketRow } from "@/components/trade/chart/token-selector-categories";
import { TokenSelectorPopup } from "@/components/trade/chart/token-selector-popup";
import { MobileMarketBarView } from "@/components/trade/mobile/mobile-market-bar-view";
import {
	MobileTokenSelectorView,
	shouldHideMobileQuoteSuffix,
} from "@/components/trade/mobile/mobile-token-selector-view";
import type { NumberFormatLocale } from "@/config/i18n";
import { getIconUrlFromMarketName } from "@/domain/market";
import { useNumberFormat } from "@/lib/format";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { getTradePriceDecimals } from "@/lib/trade/trades";
import { messages as ar } from "@/locales/ar/messages.po";
import { messages as en } from "@/locales/en/messages.po";
import { messages as es } from "@/locales/es/messages.po";
import { messages as fr } from "@/locales/fr/messages.po";
import { messages as hi } from "@/locales/hi/messages.po";
import { messages as id } from "@/locales/id/messages.po";
import { messages as ja } from "@/locales/ja/messages.po";
import { messages as ko } from "@/locales/ko/messages.po";
import { messages as pt } from "@/locales/pt/messages.po";
import { messages as ru } from "@/locales/ru/messages.po";
import { messages as tr } from "@/locales/tr/messages.po";
import { messages as vi } from "@/locales/vi/messages.po";
import { messages as zh } from "@/locales/zh/messages.po";
import { messages as zhTW } from "@/locales/zh-TW/messages.po";
import { useGlobalSettingsActions } from "@/stores/use-global-settings-store";
import { setFixtureMarkets } from "./market-selector-layout.browser";
import "./market-selector-layout.css";

const catalogs = { en, ar, ru, es, fr, zh, "zh-TW": zhTW, ja, ko, vi, id, pt, hi, tr };
type FixtureLocale = keyof typeof catalogs;

export interface BarMarket {
	pairName: string | null;
	kind: "perp" | "spot" | "builderPerp";
	kindBadge?: string;
	leverage?: string;
	price: string | null;
	prevDayPx: string;
	szDecimals: number;
}

export interface ListMarket {
	name: string;
	kind: "perp" | "spot" | "builderPerp";
	pairName: string;
	szDecimals: number;
	markPx: string;
	prevDayPx: string;
	dayNtlVlm: string;
	openInterest: string;
	maxLeverage?: number;
	quoteToken?: string;
	tokenId?: string;
}

export interface FixtureOptions {
	surface: "bar" | "sheet";
	locale?: FixtureLocale;
	theme?: "dark" | "light";
	numberFormat?: NumberFormatLocale;
	bar?: BarMarket;
	markets?: ListMarket[];
}

declare global {
	interface Window {
		renderMarketSelectorFixture: (options: FixtureOptions) => Promise<void>;
		switchMarketSelectorLocale: (locale: FixtureLocale) => Promise<void>;
	}
}

const element = document.getElementById("root");
if (!element) throw new Error("Missing fixture root");
const root = createI18nRoot(element);
document.body.style.margin = "0";

function SettingsSync({ theme, numberFormat }: { theme: "dark" | "light"; numberFormat: NumberFormatLocale }) {
	const { setTheme, setNumberFormatLocale } = useGlobalSettingsActions();
	useEffect(() => {
		setTheme(theme);
		setNumberFormatLocale(numberFormat);
	}, [setTheme, setNumberFormatLocale, theme, numberFormat]);
	return null;
}

function signed(text: string, positive: boolean): string {
	return positive ? `+${text}` : text;
}

function MarketBarFixture({ market }: { market: BarMarket }) {
	const [expanded, setExpanded] = useState(false);
	const numberFormat = useNumberFormat();
	const marketType = market.kind === "spot" ? "spot" : "perp";
	const decimals = getTradePriceDecimals(market.price, market.szDecimals, marketType);
	const priceText =
		market.price === null
			? null
			: numberFormat.formatNumber(market.price, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
	let changeText = `${numberFormat.formatDecimalString("0.00")} / ${numberFormat.formatDecimalString("0.00")}%`;
	if (market.price !== null) {
		const amount = new Big(market.price).minus(market.prevDayPx).round(decimals);
		const percent = new Big(market.price).minus(market.prevDayPx).div(market.prevDayPx).times(100);
		changeText = `${numberFormat.markLeadingSign(signed(numberFormat.formatDecimalString(amount.toFixed(decimals)), amount.gt(0)))} / ${numberFormat.markLeadingSign(`${signed(numberFormat.formatDecimalString(percent.toFixed(2)), percent.gt(0))}%`)}`;
	}
	return (
		<div data-slot="fixture-page" className="min-h-dvh bg-background">
			<MobileMarketBarView
				asset={<span data-slot="fixture-asset" className="block rounded-full bg-trading-panel-hover" />}
				selector={
					<MobileTokenSelectorView
						aria-label="Select token"
						onClick={() => {
							const clicks = Number(document.documentElement.dataset.triggerClicks ?? "0");
							document.documentElement.dataset.triggerClicks = String(clicks + 1);
						}}
						pairName={market.pairName}
						hideQuoteSuffix={shouldHideMobileQuoteSuffix(market.kind, market.pairName)}
						kindBadge={market.kindBadge === undefined ? null : market.kindBadge}
						leverageBadge={market.kind === "spot" ? undefined : (market.leverage ?? null)}
						isSpot={market.kind === "spot"}
						showAssetIcon={false}
					/>
				}
				priceSequence={0}
				priceDirection={null}
				priceText={priceText}
				pricePlaceholderLabel="Price · Unavailable"
				changeClassName={market.price === null ? "invisible text-trading-panel-subtle" : "text-trading-panel-success"}
				changeTitle={changeText}
				changeText={changeText}
				expanded={expanded}
				detailsId="fixture-market-details"
				expandLabel="Expand"
				onToggle={() => setExpanded((value) => !value)}
				details={
					expanded ? (
						<div id="fixture-market-details" data-slot="fixture-market-details" className="px-4 py-2 text-xs">
							Market details
						</div>
					) : null
				}
			/>
		</div>
	);
}

function toMarketRow(market: ListMarket): MarketRow {
	const now = Date.now();
	const base = {
		name: market.name,
		shortName: market.pairName.split(/[-/]/u)[0],
		pairName: market.pairName,
		szDecimals: market.szDecimals,
		markPx: market.markPx,
		midPx: market.markPx,
		prevDayPx: market.prevDayPx,
		dayNtlVlm: market.dayNtlVlm,
		openInterest: market.openInterest,
		funding: "0.0000125",
		markPriceStatus: "success",
		markPriceReceivedAt: now,
		assetContextLive: true,
	};
	if (market.kind === "spot") {
		const [baseName, quoteName] = market.pairName.split("/");
		return {
			...base,
			kind: "spot",
			iconUrl: getIconUrlFromMarketName(baseName, "spot"),
			circulatingSupply: "1000000000",
			tokensInfo: [
				{ name: baseName, displayName: baseName, szDecimals: market.szDecimals, tokenId: market.tokenId },
				{ name: quoteName, displayName: quoteName, szDecimals: 6 },
			],
		} as unknown as MarketRow;
	}
	return {
		...base,
		kind: market.kind,
		...(market.kind === "builderPerp" ? { dex: market.name.split(":")[0] } : null),
		iconUrl: getIconUrlFromMarketName(market.name, market.kind),
		maxLeverage: market.maxLeverage ?? 3,
	} as unknown as MarketRow;
}

function countSheetCloseRequest(open: boolean) {
	if (open) return;
	const requests = Number(document.documentElement.dataset.sheetCloseRequests ?? "0");
	document.documentElement.dataset.sheetCloseRequests = String(requests + 1);
}

function SheetFixture() {
	return (
		<div data-slot="fixture-page" className="flex min-h-dvh flex-col bg-background">
			<header data-slot="fixture-page-header" className="h-12 shrink-0 bg-error" />
			<main className="flex-1" />
			<nav data-slot="fixture-page-nav" className="h-14 shrink-0 bg-warning" />
			<Drawer side="bottom" modal="trap-focus" open onOpenChange={countSheetCloseRequest}>
				<TokenSelectorPopup
					selectedMarket={undefined}
					onValueChange={() => undefined}
					open
					onOpenChange={countSheetCloseRequest}
					mobile
					headingId="fixture-selector-heading"
				/>
			</Drawer>
		</div>
	);
}

function applyLocale(locale: FixtureLocale) {
	i18n.loadAndActivate({ locale, messages: catalogs[locale] });
	document.documentElement.lang = locale;
	document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
}

async function loadFonts() {
	await nextFrames();
	const text = document.body.innerText || "A";
	await Promise.all(
		["400", "500", "600", "700"].map((weight) => document.fonts.load(`${weight} 16px "IBM Plex Sans Variable"`, text)),
	);
	await document.fonts.ready;
	if (!document.fonts.check('700 16px "IBM Plex Sans Variable"', "ANSEM-19/USDC 0.00000123")) {
		throw new Error("IBM Plex Sans did not load");
	}
	await nextFrames();
}

function nextFrames() {
	return new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

window.renderMarketSelectorFixture = async (options) => {
	applyLocale(options.locale ?? "en");
	setFixtureMarkets((options.markets ?? []).map(toMarketRow));
	const theme = options.theme ?? "dark";
	root.render(
		<>
			<SettingsSync theme={theme} numberFormat={options.numberFormat ?? "en-US"} />
			{options.surface === "bar" && options.bar ? <MarketBarFixture market={options.bar} /> : <SheetFixture />}
		</>,
	);
	for (let attempt = 0; attempt < 200 && !document.documentElement.classList.contains(theme); attempt += 1) {
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	if (!document.documentElement.classList.contains(theme)) throw new Error(`Theme ${theme} was not applied`);
	await loadFonts();
};

window.switchMarketSelectorLocale = async (locale) => {
	applyLocale(locale);
	await loadFonts();
};
