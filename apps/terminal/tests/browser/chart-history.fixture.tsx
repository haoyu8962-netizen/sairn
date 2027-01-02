import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { TradingViewChart } from "@/components/trade/chart/tradingview-chart";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid";
import type { IChartWidgetApi, ResolutionString } from "@/types/charting_library";
import { exchange } from "./chart-history.browser";
import "@/styles.css";

const MARKETS = {
	BTC: { kind: "perp", name: "BTC", pairName: "BTC-USDC", shortName: "BTC", szDecimals: 5, markPx: "60000" },
	HYPE: { kind: "perp", name: "HYPE", pairName: "HYPE-USDC", shortName: "HYPE", szDecimals: 2, markPx: "30" },
} as unknown as Record<string, UnifiedMarketInfo>;
const EXPORT_TIMEOUT_MS = 1_000;
const YEAR_HIGH_STUDY = "52 Week High/Low";

const frames = new Set<Element>();
let selectMarket: (name: string) => void = () => {};
let selectLocale: (locale: "en" | "zh") => void = () => {};
let showChart: (isShown: boolean) => void = () => {};

new MutationObserver(() => {
	for (const frame of document.querySelectorAll('iframe[id^="tradingview_"]')) frames.add(frame);
}).observe(document.documentElement, { childList: true, subtree: true });

function getChart(): IChartWidgetApi {
	const frame = document.querySelector<HTMLIFrameElement>('iframe[id^="tradingview_"]');
	const inner = frame?.contentWindow as unknown as { tradingViewApi: { activeChart: () => IChartWidgetApi } };
	return inner.tradingViewApi.activeChart();
}

// This indicator draws lines instead of plots, so `exportData` leaves it out.
interface StudyWithLines {
	_study: { graphics: () => { horizlines: () => Map<string, Iterable<{ level: number }>> } };
}
function findYearHighStudies() {
	return getChart()
		.getAllStudies()
		.filter((study) => study.name === YEAR_HIGH_STUDY);
}

// Nothing can be exported before the chart is ready or while it is empty, and the library waits while it loads.
async function exportChart() {
	const timeout = new Promise<null>((resolve) => setTimeout(resolve, EXPORT_TIMEOUT_MS, null));
	try {
		const options = { includeTime: true, includeSeries: true, includedStudies: "all" as const };
		return await Promise.race([getChart().exportData(options), timeout]);
	} catch {
		return null;
	}
}

async function readBars(times: number[] = []) {
	const exported = await exportChart();
	const volumeColumn = exported?.schema.findIndex((field) => "plotTitle" in field && field.plotTitle === "Volume") ?? -1;
	const rows = exported?.data.filter((row) => Number.isFinite(row[1])) ?? [];
	const opens = rows.map(([time]) => time * 1000);
	const step = Math.min(...opens.slice(1).map((time, index) => time - opens[index]));
	return {
		market: rows.length > 0 ? getChart().symbol() : null,
		resolution: rows.length > 0 ? getChart().resolution() : null,
		size: rows.length,
		newest: opens.at(-1) ?? null,
		isCurrent: Date.now() - (opens.at(-1) ?? 0) < step,
		gaps: opens.slice(1).filter((time, index) => time - opens[index] !== step).length,
		candles: times.map((time) => {
			const row = rows[opens.indexOf(time)];
			return row ? [...Array.from(row.slice(1, 5)), row[volumeColumn] ?? null] : null;
		}),
	};
}

const probe = {
	...exchange,
	addDrawing: () => {
		const now = Math.floor(Date.now() / 1000);
		const points = [3_600, 600].map((age) => ({ time: now - age, price: 60_000 })) as Parameters<
			IChartWidgetApi["createMultipointShape"]
		>[0];
		getChart().createMultipointShape(points, { shape: "trend_line" });
	},
	addStudy: (name: string) => void getChart().createStudy(name),
	addYearHigh: () => void getChart().createStudy(YEAR_HIGH_STUDY),
	countWidgets: () => frames.size,
	countWork: () => [getChart().getAllStudies().length, getChart().getAllShapes().length],
	readBars,
	readYearHighs: () =>
		findYearHighStudies().map(({ id }) => {
			const study = getChart().getStudyById(id) as unknown as StudyWithLines;
			return [...(study._study.graphics().horizlines().get("highest") ?? [])][0]?.level ?? null;
		}),
	removeYearHigh: () => getChart().removeEntity(findYearHighStudies()[0].id),
	scrollBack: (hours: number) => {
		const to = Math.floor(Date.now() / 1000) - hours * 3_600;
		const range = { from: to - 6 * 3_600, to } as Parameters<IChartWidgetApi["setVisibleRange"]>[0];
		getChart()
			.setVisibleRange(range)
			.catch(() => {});
	},
	setActive: (isShown: boolean) => showChart(isShown),
	setLocale: (locale: "en" | "zh") => selectLocale(locale),
	setMarket: (name: string) => selectMarket(name),
	setResolution: (resolution: string) => void getChart().setResolution(resolution as ResolutionString),
};

declare global {
	interface Window {
		chartProbe: typeof probe;
	}
}
window.chartProbe = probe;

function Fixture() {
	const [name, setName] = useState("BTC");
	const [locale, setLocale] = useState<"en" | "zh">("en");
	const [active, setActive] = useState(true);
	selectMarket = setName;
	selectLocale = setLocale;
	showChart = setActive;
	return (
		<div style={{ width: 1200, height: 700 }}>
			<TradingViewChart
				active={active}
				symbol={MARKETS[name].name}
				market={MARKETS[name]}
				interval="1"
				theme="light"
				locale={locale}
			/>
		</div>
	);
}

const container = document.getElementById("root");
if (!container) throw new Error("Fixture root not found");
i18n.loadAndActivate({ locale: "en", messages: {} });
createRoot(container).render(
	<I18nProvider i18n={i18n}>
		<Fixture />
	</I18nProvider>,
);
