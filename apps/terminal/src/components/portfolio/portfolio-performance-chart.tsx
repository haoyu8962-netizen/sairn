import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@sairn/ui";
import Big from "big.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { FORMAT_COMPACT_THRESHOLD } from "@/config/app";
import { getPortfolioHistoryPoints, type PortfolioPeriod, type PortfolioSnapshot } from "@/domain/portfolio";
import { cn } from "@/lib/cn";
import { formatDateTime, formatTime, type NumberFormatters, useNumberFormat } from "@/lib/format";

type ChartMetric = "accountValue" | "pnl" | "perpsPnl";
type TimeTickGranularity = "time" | "day" | "month" | "dateTime";
type History = PortfolioSnapshot["pnlHistory"];

interface Props {
	accountValueHistory: History;
	pnlHistory: History;
	perpsPnlHistory: History;
	isLoading: boolean;
	isUnavailable: boolean;
	hasConfirmedHistory: boolean;
	onRetry: () => void;
	period?: PortfolioPeriod;
}

interface ChartSize {
	width: number;
	height: number;
}

interface ParsedPoint {
	timestamp: number;
	value: number;
	rawValue: string;
	sourceIndex: number;
}

interface ChartPoint extends ParsedPoint {
	x: number;
	y: number;
}

interface ChartTick {
	value: number;
	label: string;
	y: number;
}

interface TimeTick {
	timestamp: number;
	label: string;
	x: number;
}

interface ChartModel {
	path: string;
	points: ChartPoint[];
	timeTicks: TimeTick[];
	valueTicks: ChartTick[];
	plotBottom: number;
	plotLeft: number;
	plotRight: number;
	plotTop: number;
}

interface InteractionState {
	history: History;
	index: number;
	metric: ChartMetric;
	period: PortfolioPeriod | undefined;
	source: "keyboard" | "pointer";
}

interface InteractionStore {
	history: History;
	metric: ChartMetric;
	period: PortfolioPeriod | undefined;
	value: InteractionState | null;
}

const DEFAULT_CHART_SIZE: ChartSize = { width: 640, height: 174 };
const MIN_CHART_WIDTH = 200;
const MIN_CHART_HEIGHT = 120;
const PLOT_PADDING_TOP = 8;
const PLOT_PADDING_RIGHT = 8;
const PLOT_PADDING_BOTTOM = 24;
const PLOT_PADDING_LEFT = 60;
const TIME_TICK_SPACING = 108;
const DATE_TIME_TICK_SPACING = 160;
const COMPACT_UNITS = [1e12, 1e9, 1e6, 1e3];
const TOOLTIP_GAP = 10;
const TOOLTIP_HEIGHT = 40;
const TOOLTIP_INSET = 2;

const TIME_TICK_GRANULARITIES: Record<PortfolioPeriod, readonly [TimeTickGranularity, ...TimeTickGranularity[]]> = {
	day: ["time", "dateTime"],
	week: ["day", "dateTime"],
	month: ["day", "dateTime"],
	allTime: ["month", "day", "dateTime"],
};

export function PortfolioPerformanceChart({
	accountValueHistory,
	pnlHistory,
	perpsPnlHistory,
	isLoading,
	isUnavailable,
	hasConfirmedHistory,
	onRetry,
	period,
}: Props) {
	const numberFormat = useNumberFormat();
	const { i18n, t } = useLingui();
	const locale = i18n.locale;
	const plotRef = useRef<HTMLDivElement>(null);
	const [metric, setMetric] = useState<ChartMetric>("pnl");
	const [chartSize, setChartSize] = useState<ChartSize>(DEFAULT_CHART_SIZE);
	const history = selectHistory(metric, accountValueHistory, pnlHistory, perpsPnlHistory);
	const [interactionStore, setInteractionStore] = useState<InteractionStore>(() => ({
		history,
		metric,
		period,
		value: null,
	}));
	const interactionContextIsCurrent =
		interactionStore.history === history && interactionStore.metric === metric && interactionStore.period === period;
	if (!interactionContextIsCurrent) {
		setInteractionStore({ history, metric, period, value: null });
	}
	const chart = useMemo(
		() => buildChart(history, period, chartSize, locale, numberFormat),
		[chartSize, history, locale, numberFormat, period],
	);
	const activeInteraction = interactionContextIsCurrent ? interactionStore.value : null;
	const activePoint = activeInteraction ? chart.points[activeInteraction.index] : undefined;
	const latestValue = chart.points.at(-1)?.rawValue ?? null;
	const formattedLatestValue = formatMetricValue(latestValue, metric, numberFormat);
	const latestValueTone = metric === "accountValue" ? "text-fg" : getMarketToneClass(latestValue);
	const lineTone = latestValueTone === "text-fg" ? "text-chart-accent" : latestValueTone;
	const activeLabel = activePoint
		? formatPointLabel(
				activePoint,
				metric,
				period === "day" || inferPeriod(chart.points) === "day",
				locale,
				numberFormat,
			)
		: null;
	const hasRenderableChart = !isLoading && !isUnavailable && chart.points.length > 0;
	const tooltipPosition = activePoint ? getTooltipPosition(activePoint, chartSize) : null;

	useEffect(() => {
		if (!hasRenderableChart) return;
		const plot = plotRef.current;
		if (!plot) return;
		const plotElement = plot;

		function updateSize() {
			const rect = plotElement.getBoundingClientRect();
			const nextSize = {
				width: Math.max(MIN_CHART_WIDTH, Math.round(rect.width)),
				height: Math.max(MIN_CHART_HEIGHT, Math.round(rect.height)),
			};
			setChartSize((current) =>
				current.width === nextSize.width && current.height === nextSize.height ? current : nextSize,
			);
		}

		updateSize();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(updateSize);
		observer.observe(plotElement);
		return () => observer.disconnect();
	}, [hasRenderableChart]);

	function handleMetricChange(nextMetric: ChartMetric) {
		setInteractionStore((current) => ({ ...current, value: null }));
		setMetric(nextMetric);
	}

	function setInteraction(value: InteractionState | null) {
		setInteractionStore({ history, metric, period, value });
	}

	function updateInteractionFromPointer(event: React.PointerEvent<HTMLDivElement>) {
		if (!chart.points.length) return;
		const rect = event.currentTarget.getBoundingClientRect();
		const scaleX = chartSize.width / Math.max(rect.width, 1);
		const pointerX = clamp((event.clientX - rect.left) * scaleX, 0, chartSize.width);
		const pointerPlotX = clamp(pointerX, chart.plotLeft, chart.plotRight);
		const firstTimestamp = chart.points[0]?.timestamp ?? 0;
		const lastTimestamp = chart.points.at(-1)?.timestamp ?? firstTimestamp;
		const pointerPlotRatio =
			(pointerPlotX - chart.plotLeft) / Math.max(chart.plotRight - chart.plotLeft, Number.EPSILON);
		const targetTimestamp = firstTimestamp + (lastTimestamp - firstTimestamp) * pointerPlotRatio;
		const index = findNearestPortfolioPointIndex(chart.points, targetTimestamp);
		setInteraction({
			history,
			index,
			metric,
			period,
			source: "pointer",
		});
	}

	function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
		if (event.pointerType !== "touch") return;
		event.currentTarget.setPointerCapture?.(event.pointerId);
		updateInteractionFromPointer(event);
	}

	function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
		updateInteractionFromPointer(event);
	}

	function handlePointerCancel() {
		setInteraction(null);
	}

	function handlePointerLeave() {
		setInteractionStore((current) =>
			current.history === history &&
			current.metric === metric &&
			current.period === period &&
			current.value?.source === "pointer"
				? { ...current, value: null }
				: current,
		);
	}

	function handleBlur() {
		setInteractionStore((current) =>
			current.history === history &&
			current.metric === metric &&
			current.period === period &&
			current.value?.source === "keyboard"
				? { ...current, value: null }
				: current,
		);
	}

	function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
		if (!chart.points.length) return;
		if (event.key === "Escape") {
			event.preventDefault();
			setInteraction(null);
			return;
		}
		if (event.key === "Home") {
			event.preventDefault();
			setInteraction(null);
			return;
		}
		if (event.key === "End") {
			event.preventDefault();
			setKeyboardInteraction(chart.points.length - 1);
			return;
		}
		if (
			event.key !== "ArrowLeft" &&
			event.key !== "ArrowRight" &&
			event.key !== "ArrowDown" &&
			event.key !== "ArrowUp"
		) {
			return;
		}

		event.preventDefault();
		const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;
		const index = clamp((activeInteraction?.index ?? -1) + direction, -1, chart.points.length - 1);
		if (index === -1) {
			setInteraction(null);
			return;
		}
		setKeyboardInteraction(index);
	}

	function setKeyboardInteraction(index: number) {
		if (!chart.points[index]) return;
		setInteraction({
			history,
			index,
			metric,
			period,
			source: "keyboard",
		});
	}

	return (
		<section
			className="flex h-67 flex-col overflow-hidden rounded-24 bg-surface shadow-raised min-[640px]:h-61 min-[1001px]:h-full min-[1001px]:min-h-[249px]"
			aria-label={t`Portfolio performance`}
			aria-busy={isLoading}
		>
			<div className="flex shrink-0 flex-col border-b border-stroke-weak px-3 min-[640px]:flex-row min-[640px]:flex-wrap min-[640px]:items-center min-[640px]:justify-between min-[640px]:gap-x-2">
				<div className="flex min-w-0 items-center gap-1">
					<ChartTab active={metric === "accountValue"} onClick={() => handleMetricChange("accountValue")}>
						<Trans>Account Value</Trans>
					</ChartTab>
					<ChartTab active={metric === "pnl"} onClick={() => handleMetricChange("pnl")}>
						<Trans>PNL</Trans>
					</ChartTab>
					<ChartTab active={metric === "perpsPnl"} onClick={() => handleMetricChange("perpsPnl")}>
						<Trans>Perps PNL</Trans>
					</ChartTab>
				</div>
				<span
					data-portfolio-latest-value
					className={cn(
						"whitespace-nowrap px-2 pb-2 text-xs font-medium tabular-nums min-[640px]:p-0",
						latestValueTone,
						(isLoading || isUnavailable) && "min-[1001px]:hidden",
					)}
				>
					{formattedLatestValue}
				</span>
			</div>

			<div className="relative min-h-0 flex-1">
				{isLoading || isUnavailable ? (
					<div
						className="absolute inset-0 hidden flex-col items-center justify-center gap-2 px-4 text-center min-[1001px]:flex"
						role={isUnavailable ? "alert" : "status"}
					>
						<p className="text-sm font-medium text-fg">
							{isLoading ? <Trans>Loading...</Trans> : <Trans>Something went wrong</Trans>}
						</p>
						{isUnavailable ? (
							<Button variant="outline" intent="neutral" size="xs" onClick={onRetry}>
								<Trans>Retry</Trans>
							</Button>
						) : null}
					</div>
				) : chart.points.length ? (
					<div
						ref={plotRef}
						className="absolute inset-x-3 bottom-3 top-2 isolate touch-pan-y cursor-crosshair overflow-hidden rounded-xs border-0 bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-stroke-focus"
						aria-label={t`Portfolio history chart`}
						aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End Escape"
						aria-orientation="horizontal"
						aria-valuemax={chart.points.length - 1}
						aria-valuemin={-1}
						aria-valuenow={activeInteraction?.index ?? -1}
						aria-valuetext={activeLabel ? `${activeLabel.date} · ${activeLabel.value}` : t`No data point selected`}
						role="slider"
						tabIndex={0}
						onBlur={handleBlur}
						onKeyDown={handleKeyDown}
						onPointerCancel={handlePointerCancel}
						onPointerDown={handlePointerDown}
						onPointerLeave={handlePointerLeave}
						onPointerMove={handlePointerMove}
						data-portfolio-chart-plot
					>
						<svg
							viewBox={`0 0 ${chartSize.width} ${chartSize.height}`}
							className={cn("size-full [direction:ltr]", lineTone)}
							aria-hidden="true"
							preserveAspectRatio="none"
						>
							{chart.valueTicks.map((tick, index) => {
								const isZero = tick.value === 0;
								const isAxis = index === 0;
								return (
									<g key={tick.value} data-y-tick={tick.value}>
										<line
											x1={chart.plotLeft}
											y1={tick.y}
											x2={chart.plotRight}
											y2={tick.y}
											className={isZero ? "stroke-stroke-strong" : "stroke-stroke-weak"}
											strokeWidth={isZero ? "1.25" : "1"}
											strokeOpacity={getValueLineOpacity(isZero, isAxis)}
											vectorEffect="non-scaling-stroke"
											data-x-axis={isAxis ? "true" : undefined}
											data-zero-line={isZero ? "true" : undefined}
										/>
										<text
											x={chart.plotLeft - 7}
											y={tick.y}
											className="fill-fg-muted text-3xs tabular-nums [unicode-bidi:plaintext]"
											textAnchor="end"
											dominantBaseline="middle"
										>
											{tick.label}
										</text>
									</g>
								);
							})}
							{chart.timeTicks.map((tick) => (
								<g key={tick.timestamp} data-x-tick={tick.timestamp}>
									<line
										x1={tick.x}
										y1={chart.plotBottom}
										x2={tick.x}
										y2={chart.plotBottom + 3}
										className="stroke-stroke-weak"
										strokeWidth="1"
										vectorEffect="non-scaling-stroke"
									/>
									<text
										x={tick.x}
										y={chart.plotBottom + 15}
										className="fill-fg-muted text-3xs tabular-nums [unicode-bidi:plaintext]"
										textAnchor={getTimeTickAnchor(tick.x, chart.plotLeft, chart.plotRight)}
									>
										{tick.label}
									</text>
								</g>
							))}
							{chart.path ? (
								<path
									d={chart.path}
									fill="none"
									stroke="currentColor"
									strokeWidth="1.5"
									strokeLinejoin="round"
									strokeLinecap="round"
									vectorEffect="non-scaling-stroke"
									data-chart-path
								/>
							) : (
								<circle
									cx={chart.points[0].x}
									cy={chart.points[0].y}
									r="2.5"
									fill="currentColor"
									vectorEffect="non-scaling-stroke"
									data-single-point
								/>
							)}
							{activePoint ? (
								<>
									<line
										x1={activePoint.x}
										y1={chart.plotTop}
										x2={activePoint.x}
										y2={chart.plotBottom}
										className="stroke-stroke-strong"
										strokeWidth="1"
										strokeDasharray="3 3"
										vectorEffect="non-scaling-stroke"
										data-crosshair
									/>
									<circle
										cx={activePoint.x}
										cy={activePoint.y}
										r="3"
										className="fill-surface stroke-current"
										strokeWidth="1.5"
										vectorEffect="non-scaling-stroke"
										data-active-point={activePoint.timestamp}
									/>
								</>
							) : null}
						</svg>
						{activeLabel && tooltipPosition ? (
							<span
								role="tooltip"
								className="pointer-events-none absolute z-1 flex h-10 flex-col items-center justify-center whitespace-nowrap rounded-8 border border-stroke-weak bg-overlay px-2 text-2xs font-medium text-fg shadow-overlay tabular-nums"
								style={tooltipPosition}
								data-tooltip
							>
								<span className="font-normal text-fg-muted">{activeLabel.date}</span>
								<span>{activeLabel.value}</span>
							</span>
						) : null}
					</div>
				) : hasConfirmedHistory ? (
					<output className="absolute inset-0 grid place-items-center px-4 text-center text-xs text-fg-muted">
						<Trans>No performance history</Trans>
					</output>
				) : null}
			</div>
		</section>
	);
}

function selectHistory(
	metric: ChartMetric,
	accountValueHistory: History,
	pnlHistory: History,
	perpsPnlHistory: History,
): History {
	if (metric === "accountValue") return accountValueHistory;
	if (metric === "perpsPnl") return perpsPnlHistory;
	return pnlHistory;
}

function formatMetricValue(value: string | null, metric: ChartMetric, numberFormat: NumberFormatters): string {
	return numberFormat.formatUSD(value ?? "0", {
		compact: false,
		signDisplay: metric === "accountValue" ? "auto" : "exceptZero",
	});
}

function formatPointLabel(
	point: ChartPoint,
	metric: ChartMetric,
	includeTime: boolean,
	locale: string,
	numberFormat: NumberFormatters,
): { date: string; value: string } {
	const date = formatDateTime(point.timestamp, {
		locale,
		year: "numeric",
		month: "long",
		day: "numeric",
		hour: includeTime ? "numeric" : undefined,
		minute: includeTime ? "2-digit" : undefined,
	});
	return { date, value: formatMetricValue(point.rawValue, metric, numberFormat) };
}

function ChartTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
	return (
		<Button
			type="button"
			variant="ghost"
			intent="neutral"
			size="xs"
			onClick={onClick}
			aria-pressed={active}
			className={cn(
				"relative h-11 rounded-none px-2 text-xs font-medium min-[1001px]:h-10",
				active ? "text-fg after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-fg" : "text-fg-muted",
			)}
		>
			{children}
		</Button>
	);
}

function buildChart(
	history: History,
	period: PortfolioPeriod | undefined,
	size: ChartSize,
	locale: string,
	numberFormat: NumberFormatters,
): ChartModel {
	const points = getPortfolioHistoryPoints(history);
	const plotLeft = PLOT_PADDING_LEFT;
	const plotRight = Math.max(plotLeft + 1, size.width - PLOT_PADDING_RIGHT);
	const plotTop = PLOT_PADDING_TOP;
	const plotBottom = Math.max(plotTop + 1, size.height - PLOT_PADDING_BOTTOM);
	if (!points.length) {
		return { path: "", points: [], timeTicks: [], valueTicks: [], plotBottom, plotLeft, plotRight, plotTop };
	}

	const startTime = points[0].timestamp;
	const endTime = points.at(-1)?.timestamp ?? startTime;
	const timeRange = endTime - startTime;
	const plotWidth = plotRight - plotLeft;
	const toX = (timestamp: number) =>
		timeRange === 0 ? plotLeft + plotWidth / 2 : plotLeft + ((timestamp - startTime) / timeRange) * plotWidth;
	const yScale = createYScale(
		points.map((point) => point.value),
		plotTop,
		plotBottom,
		numberFormat,
	);
	const chartPoints = points.map((point) => ({ ...point, x: toX(point.timestamp), y: yScale.toY(point.value) }));
	const path =
		chartPoints.length < 2
			? ""
			: chartPoints
					.map((point, index) => `${index === 0 ? "M" : "L"}${roundCoordinate(point.x)},${roundCoordinate(point.y)}`)
					.join(" ");
	const resolvedPeriod = period ?? inferPeriod(points);
	const timeTicks = createTimeTicks(startTime, endTime, plotLeft, plotRight, resolvedPeriod, locale);

	return {
		path,
		points: chartPoints,
		timeTicks,
		valueTicks: yScale.ticks,
		plotBottom,
		plotLeft,
		plotRight,
		plotTop,
	};
}

function createYScale(values: number[], plotTop: number, plotBottom: number, numberFormat: NumberFormatters) {
	const rawMinimum = Math.min(...values, 0);
	const rawMaximum = Math.max(...values, 0);
	let minimum = rawMinimum;
	let maximum = rawMaximum;
	if (minimum === maximum) {
		minimum = -1;
		maximum = 1;
	} else {
		const padding = (maximum - minimum) * 0.08;
		if (minimum < 0) minimum -= padding;
		if (maximum > 0) maximum += padding;
	}

	const step = getNiceStep((maximum - minimum) / 4);
	const niceMinimum = Math.floor(minimum / step) * step;
	const niceMaximum = Math.ceil(maximum / step) * step;
	const range = niceMaximum - niceMinimum || step;
	const tickValues: number[] = [];
	for (let index = 0; index <= 12; index += 1) {
		const value = normalizeZero(niceMinimum + step * index, step);
		if (value > niceMaximum + step / 2) break;
		tickValues.push(value);
	}
	if (!tickValues.some((value) => value === 0)) tickValues.push(0);
	tickValues.sort((first, second) => first - second);

	const toY = (value: number) => plotTop + ((niceMaximum - value) / range) * (plotBottom - plotTop);
	return {
		toY,
		ticks: tickValues.map((value) => ({
			value,
			label: numberFormat.formatUSD(value, {
				compact: true,
				minimumFractionDigits: 0,
				maximumFractionDigits: getTickDecimals(value, step),
			}),
			y: toY(value),
		})),
	};
}

function getNiceStep(value: number): number {
	if (!Number.isFinite(value) || value <= 0) return 1;
	const exponent = Math.floor(Math.log10(value));
	const magnitude = 10 ** exponent;
	const fraction = value / magnitude;
	const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
	return niceFraction * magnitude;
}

function getStepDecimals(step: number): number {
	for (let decimals = 0; decimals <= 20; decimals += 1) {
		const scaledStep = step * 10 ** decimals;
		const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaledStep)) * 4;
		if (Math.abs(scaledStep - Math.round(scaledStep)) <= tolerance) return decimals;
	}
	return 20;
}

function getTickDecimals(value: number, step: number): number {
	const magnitude = Math.abs(value);
	if (magnitude < FORMAT_COMPACT_THRESHOLD) return getStepDecimals(step);
	const unit = COMPACT_UNITS.find((candidate) => magnitude >= candidate) ?? 1;
	return getStepDecimals(magnitude / unit);
}

function normalizeZero(value: number, step: number): number {
	const rounded = Number(value.toFixed(Math.min(20, getStepDecimals(step) + 2)));
	return Math.abs(rounded) < step / 1_000_000 ? 0 : rounded;
}

function inferPeriod(points: ParsedPoint[]): PortfolioPeriod {
	const startTime = points[0]?.timestamp ?? 0;
	const endTime = points.at(-1)?.timestamp ?? startTime;
	const span = endTime - startTime;
	if (span <= 36 * 60 * 60 * 1000) return "day";
	if (span <= 10 * 24 * 60 * 60 * 1000) return "week";
	if (span <= 45 * 24 * 60 * 60 * 1000) return "month";
	return "allTime";
}

function createTimeTicks(
	startTime: number,
	endTime: number,
	plotLeft: number,
	plotRight: number,
	period: PortfolioPeriod,
	locale: string,
): TimeTick[] {
	if (startTime === endTime) {
		return [
			{
				timestamp: startTime,
				label: formatTimeTick(startTime, TIME_TICK_GRANULARITIES[period][0], locale),
				x: (plotLeft + plotRight) / 2,
			},
		];
	}
	for (const granularity of TIME_TICK_GRANULARITIES[period]) {
		const ticks = createEvenTimeTicks(startTime, endTime, plotLeft, plotRight, granularity, locale);
		if (ticks.every((tick, index) => index === 0 || tick.label !== ticks[index - 1].label)) return ticks;
	}
	return [
		createTimeTick(startTime, plotLeft, "dateTime", locale),
		createTimeTick(endTime, plotRight, "dateTime", locale),
	];
}

function createEvenTimeTicks(
	startTime: number,
	endTime: number,
	plotLeft: number,
	plotRight: number,
	granularity: TimeTickGranularity,
	locale: string,
): TimeTick[] {
	const plotWidth = plotRight - plotLeft;
	const spacing = granularity === "dateTime" ? DATE_TIME_TICK_SPACING : TIME_TICK_SPACING;
	const count = clamp(Math.floor(plotWidth / spacing) + 1, 2, 5);
	return Array.from({ length: count }, (_, index) => {
		const ratio = index / (count - 1);
		const timestamp = Math.round(startTime + (endTime - startTime) * ratio);
		return createTimeTick(timestamp, plotLeft + plotWidth * ratio, granularity, locale);
	});
}

function createTimeTick(timestamp: number, x: number, granularity: TimeTickGranularity, locale: string): TimeTick {
	return { timestamp, label: formatTimeTick(timestamp, granularity, locale), x };
}

function getValueLineOpacity(isZero: boolean, isAxis: boolean): string | undefined {
	if (isZero) return "0.5";
	return isAxis ? undefined : "0.55";
}

function getTimeTickAnchor(x: number, plotLeft: number, plotRight: number): "start" | "middle" | "end" {
	if (x <= plotLeft) return "start";
	if (x >= plotRight) return "end";
	return "middle";
}

function formatTimeTick(timestamp: number, granularity: TimeTickGranularity, locale: string): string {
	if (granularity === "time") {
		return formatTime(timestamp, { locale, hour: "2-digit", minute: "2-digit", hour12: false });
	}
	if (granularity === "month") {
		return formatDateTime(timestamp, { locale, year: "numeric", month: "short" });
	}
	if (granularity === "dateTime") {
		return formatDateTime(timestamp, {
			locale,
			month: "short",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		});
	}
	return formatDateTime(timestamp, { locale, month: "short", day: "numeric" });
}

function getMarketToneClass(value: string | null): "text-fg" | "text-market-down" | "text-market-up" {
	if (!value) return "text-fg";
	try {
		const parsed = Big(value);
		if (parsed.gt(0)) return "text-market-up";
		if (parsed.lt(0)) return "text-market-down";
	} catch {
		return "text-fg";
	}
	return "text-fg";
}

export function findNearestPortfolioPointIndex(
	points: readonly { timestamp: number }[],
	targetTimestamp: number,
): number {
	if (points.length === 0) return -1;

	let lowerBound = 0;
	let upperBound = points.length;
	while (lowerBound < upperBound) {
		const midpoint = lowerBound + Math.floor((upperBound - lowerBound) / 2);
		const point = points[midpoint];
		if (point && point.timestamp < targetTimestamp) lowerBound = midpoint + 1;
		else upperBound = midpoint;
	}

	if (lowerBound === 0) return 0;
	if (lowerBound === points.length) return points.length - 1;
	const pointBefore = points[lowerBound - 1];
	const pointAfter = points[lowerBound];
	if (!pointBefore || !pointAfter) return Math.max(0, lowerBound - 1);
	return targetTimestamp - pointBefore.timestamp <= pointAfter.timestamp - targetTimestamp
		? lowerBound - 1
		: lowerBound;
}

function getTooltipPosition(point: ChartPoint, size: ChartSize) {
	const above = point.y - TOOLTIP_GAP - TOOLTIP_HEIGHT;
	const top = above >= TOOLTIP_INSET ? above : point.y + TOOLTIP_GAP;
	return {
		left: `${point.x}px`,
		top: `${top}px`,
		transform: `translateX(${-(point.x / size.width) * 100}%)`,
	};
}

function roundCoordinate(value: number): string {
	return Big(value).round(2).toString();
}

function clamp(value: number, minimum: number, maximum: number): number {
	return Math.min(Math.max(value, minimum), maximum);
}
