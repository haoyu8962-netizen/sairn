import { i18n } from "@lingui/core";
import { type ReactNode, useEffect } from "react";
import { TradeRow } from "@/components/trade/orderbook/trade-row";
import { type NumberFormatLocale, numberFormatLocales } from "@/config/i18n";
import { type NumberFormatters, useNumberFormat } from "@/lib/format";
import { createI18nRoot } from "@/lib/tests/harness/react";
import type { ProcessedTrade } from "@/lib/trade/trades";
import {
	useGlobalSettingsActions,
	useNumberFormatLocale,
	useSetTheme,
	useTheme,
} from "@/stores/use-global-settings-store";
import "./number-bidi.css";

const params = new URLSearchParams(location.search);
const requestedFormat = params.get("numberFormat") ?? "en-US";
if (!Object.hasOwn(numberFormatLocales, requestedFormat)) throw new Error(`Fixture has no number format ${requestedFormat}`);
const numberFormat = requestedFormat as NumberFormatLocale;
const locale = params.get("locale") === "ar" ? "ar" : "en";
const theme = params.get("theme") === "light" ? "light" : "dark";

interface Sample {
	name: string;
	text: string;
	unit?: boolean;
}

function buildSamples(formatters: NumberFormatters): Sample[] {
	return [
		{ name: "whole", text: formatters.formatDecimalString("10000") },
		{ name: "nine-digits", text: formatters.formatNumber("123456789.12") },
		{ name: "beyond-double", text: formatters.formatDecimalString("9007199254740993.01") },
		{ name: "tiny", text: formatters.formatDecimalString("0.000000012345") },
		{ name: "negative", text: formatters.formatNumber(-10000.5, 1) },
		{ name: "usd", text: formatters.formatUSD(95000, { compact: false, decimals: 0 }) },
		{ name: "negative-usd", text: formatters.formatUSD(-1234.5, { compact: false }) },
		{ name: "price", text: formatters.formatPrice("88140.12", { szDecimals: 4 }) },
		{ name: "percent", text: formatters.formatPercent(123.456, { signDisplay: "always" }) },
		{ name: "token", text: formatters.formatToken("12345.6789", 4) },
		{ name: "number-compact-grouped", text: formatters.formatNumber(1e16, { compact: true }) },
		{
			name: "quote-compact",
			text: formatters.formatQuoteAmount(1234.56, "USDH", { compact: true, decimals: 2 }),
			unit: true,
		},
	];
}

const CONTROL_SAMPLES: Sample[] = [{ name: "control-ascii-space", text: "10 000" }];

const TRADES: { name: string; compact: boolean; trade: ProcessedTrade }[] = [
	{
		name: "full-row",
		compact: false,
		trade: { id: "1", hash: "0x1", time: "14:35:09", price: "95123.45", size: "123456.7891", side: "buy" },
	},
	{
		name: "compact-row",
		compact: true,
		trade: { id: "2", hash: "0x2", time: "14:35:10", price: "3456.78", size: "1234.5678", side: "sell" },
	},
];

function SentenceAround({ value }: { value: ReactNode }) {
	if (locale === "ar") return <>الحد {value} دولار</>;
	return <>Limit {value} per day</>;
}

function SampleLine({ sample, context, control }: { sample: Sample; context: "bare" | "sentence"; control: boolean }) {
	const value = (
		<span
			data-sample={sample.name}
			data-context={context}
			data-control={control ? "true" : undefined}
			data-unit={sample.unit ? "true" : undefined}
		>
			{sample.text}
		</span>
	);
	return (
		<p dir={locale === "ar" ? "rtl" : "ltr"} lang={locale} data-line={context} className="font-sans text-sm">
			{context === "sentence" ? <SentenceAround value={value} /> : value}
		</p>
	);
}

function Fixture() {
	const { setNumberFormatLocale } = useGlobalSettingsActions();
	const setTheme = useSetTheme();
	const activeFormat = useNumberFormatLocale();
	const activeTheme = useTheme();
	const formatters = useNumberFormat();
	useEffect(() => setNumberFormatLocale(numberFormat), [setNumberFormatLocale]);
	useEffect(() => setTheme(theme), [setTheme]);
	if (activeFormat !== numberFormat || activeTheme !== theme) return null;
	const samples = buildSamples(formatters);
	return (
		<main data-ready="true" data-format={activeFormat} data-theme={activeTheme} className="bg-background p-4 text-fg">
			{(["bare", "sentence"] as const).map((context) => (
				<section key={context}>
					{samples.map((sample) => (
						<SampleLine key={sample.name} sample={sample} context={context} control={false} />
					))}
					{CONTROL_SAMPLES.map((sample) => (
						<SampleLine key={sample.name} sample={sample} context={context} control />
					))}
				</section>
			))}
			<p data-advance="true" className="font-sans text-sm">
				{`1 2${String.fromCodePoint(0xa0)}3`}
			</p>
			<section data-surface="trade-rows" dir={locale === "ar" ? "rtl" : "ltr"} lang={locale} className="flex flex-col gap-2">
				{TRADES.map((entry) => (
					<div
						key={entry.name}
						data-trade={entry.name}
						className={entry.compact ? "w-1/2 min-w-0 px-1.5" : "w-full min-w-0 px-2"}
					>
						<TradeRow trade={entry.trade} priceDecimals={2} szDecimals={4} isTestnet={false} compact={entry.compact} />
					</div>
				))}
			</section>
		</main>
	);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
i18n.loadAndActivate({ locale, messages: {} });
document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
createI18nRoot(root).render(<Fixture />);
