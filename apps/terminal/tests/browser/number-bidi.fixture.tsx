import { i18n } from "@lingui/core";
import { useEffect } from "react";
import { type NumberFormatLocale, numberFormatLocales } from "@/config/i18n";
import { type NumberFormatters, useNumberFormat } from "@/lib/format";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { useGlobalSettingsActions, useNumberFormatLocale } from "@/stores/use-global-settings-store";
import "./number-bidi.css";

const params = new URLSearchParams(location.search);
const requestedFormat = params.get("numberFormat") ?? "en-US";
if (!Object.hasOwn(numberFormatLocales, requestedFormat)) throw new Error(`Fixture has no number format ${requestedFormat}`);
const numberFormat = requestedFormat as NumberFormatLocale;
const locale = params.get("locale") === "ar" ? "ar" : "en";

interface Sample {
	name: string;
	text: string;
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
	];
}

const CONTROL_SAMPLES: Sample[] = [{ name: "control-ascii-space", text: "10 000" }];

function SampleLine({ sample, context, control }: { sample: Sample; context: "bare" | "sentence"; control: boolean }) {
	const value = (
		<span data-sample={sample.name} data-context={context} data-control={control ? "true" : undefined}>
			{sample.text}
		</span>
	);
	return (
		<p dir={locale === "ar" ? "rtl" : "ltr"} lang={locale} className="font-sans text-sm">
			{context === "sentence" ? <>الحد {value} دولار</> : value}
		</p>
	);
}

function Fixture() {
	const { setNumberFormatLocale } = useGlobalSettingsActions();
	const activeFormat = useNumberFormatLocale();
	const formatters = useNumberFormat();
	useEffect(() => setNumberFormatLocale(numberFormat), [setNumberFormatLocale]);
	if (activeFormat !== numberFormat) return null;
	const samples = buildSamples(formatters);
	return (
		<main data-ready="true" data-format={activeFormat} className="bg-background p-4 text-fg">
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
		</main>
	);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
i18n.loadAndActivate({ locale, messages: {} });
document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
createI18nRoot(root).render(<Fixture />);
