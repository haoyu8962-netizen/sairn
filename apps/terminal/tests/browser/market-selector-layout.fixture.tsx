import { i18n } from "@lingui/core";
import { Drawer, DrawerContent } from "@sairn/ui";
import Big from "big.js";
import { createRef, useEffect } from "react";
import type { MarketRow, MarketScope } from "@/components/trade/chart/token-selector-categories";
import {
	TOKEN_SELECTOR_MOBILE_SCRIM_CLASS,
	TOKEN_SELECTOR_MOBILE_SHEET_CLASS,
	TokenSelectorContent,
} from "@/components/trade/chart/token-selector-content";
import { MobileMarketBarView } from "@/components/trade/mobile/mobile-market-bar-view";
import { MobileTokenSelectorView } from "@/components/trade/mobile/mobile-token-selector-view";
import type { NumberFormatLocale } from "@/config/i18n";
import { useNumberFormat } from "@/lib/format";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { getTradePriceDecimals } from "@/lib/trade/trades";
import { messages as ar } from "@/locales/ar/messages.po";
import { messages as en } from "@/locales/en/messages.po";
import { messages as es } from "@/locales/es/messages.po";
import { messages as fr } from "@/locales/fr/messages.po";
import { messages as ru } from "@/locales/ru/messages.po";
import { messages as zh } from "@/locales/zh/messages.po";
import { useGlobalSettingsActions } from "@/stores/use-global-settings-store";
import "./market-selector-layout.css";

const catalogs = { en, ar, ru, es, fr, zh };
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
	kind: "perp" | "spot";
	pairName: string;
	szDecimals: number;
	markPx: string;
	prevDayPx: string;
	dayNtlVlm: string;
	openInterest: string;
	maxLeverage?: number;
}

export interface FixtureOptions {
	surface: "bar" | "sheet";
	locale?: FixtureLocale;
	theme?: "dark" | "light";
	numberFormat?: NumberFormatLocale;
	bar?: BarMarket;
	list?: { scope: MarketScope; markets: ListMarket[]; subcategories?: { value: string; label: string }[] };
}

declare global {
	interface Window {
		renderMarketSelectorFixture: (options: FixtureOptions) => Promise<void>;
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
						pairName={market.pairName}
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
				expanded={false}
				expandLabel="Expand"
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
			circulatingSupply: "1000000000",
			tokensInfo: [
				{ name: baseName, displayName: baseName, szDecimals: market.szDecimals },
				{ name: quoteName, displayName: quoteName, szDecimals: 6 },
			],
		} as unknown as MarketRow;
	}
	return { ...base, kind: "perp", maxLeverage: market.maxLeverage ?? 3 } as unknown as MarketRow;
}

function SheetFixture({ list }: { list: NonNullable<FixtureOptions["list"]> }) {
	const markets = list.markets.map(toMarketRow);
	const rows = markets.map((market) => ({ id: market.name, original: market }));
	const rowHeight = 48;
	const virtualItems = rows.map((_, index) => ({
		index,
		key: index,
		start: index * rowHeight,
		end: (index + 1) * rowHeight,
		size: rowHeight,
		lane: 0,
	}));
	const noop = () => undefined;
	const table = { getHeaderGroups: () => [{ headers: [] }] };
	return (
		<div data-slot="fixture-page" className="flex min-h-dvh flex-col bg-background">
			<header data-slot="fixture-page-header" className="h-12 shrink-0 bg-error" />
			<main className="flex-1" />
			<nav data-slot="fixture-page-nav" className="h-14 shrink-0 bg-warning" />
			<Drawer side="bottom" modal="trap-focus" open>
				<DrawerContent
					className={TOKEN_SELECTOR_MOBILE_SHEET_CLASS}
					overlayClassName={TOKEN_SELECTOR_MOBILE_SCRIM_CLASS}
					aria-labelledby="fixture-selector-heading"
				>
					<TokenSelectorContent
						selectedMarket={undefined}
						scope={list.scope}
						subcategory="all"
						subcategories={list.subcategories ?? []}
						search=""
						setSearch={noop}
						isLoading={false}
						hasClassificationError={false}
						onRetryClassifications={noop}
						isFavorite={() => false}
						sorting={[{ id: "volume", desc: true }]}
						handleSort={noop}
						handleSelect={noop}
						handleSubcategorySelect={noop}
						handleScopeSelect={noop}
						toggleFavorite={noop}
						table={table as never}
						rows={rows as never}
						virtualItems={virtualItems as never}
						virtualTotalSize={rows.length * rowHeight}
						containerRef={createRef<HTMLDivElement>()}
						filteredMarkets={markets as never}
						highlightedIndex={-1}
						headingId="fixture-selector-heading"
						mobile
						onClose={noop}
					/>
				</DrawerContent>
			</Drawer>
		</div>
	);
}

window.renderMarketSelectorFixture = async (options) => {
	const locale = options.locale ?? "en";
	i18n.loadAndActivate({ locale, messages: catalogs[locale] });
	document.documentElement.lang = locale;
	document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
	const theme = options.theme ?? "dark";
	root.render(
		<>
			<SettingsSync theme={theme} numberFormat={options.numberFormat ?? "en-US"} />
			{options.surface === "bar" && options.bar ? (
				<MarketBarFixture market={options.bar} />
			) : (
				<SheetFixture list={options.list ?? { scope: "perp", markets: [] }} />
			)}
		</>,
	);
	for (let attempt = 0; attempt < 200 && !document.documentElement.classList.contains(theme); attempt += 1) {
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	if (!document.documentElement.classList.contains(theme)) throw new Error(`Theme ${theme} was not applied`);
	await document.fonts.ready;
	await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
};
