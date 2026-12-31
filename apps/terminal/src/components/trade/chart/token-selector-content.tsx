import { useLingui } from "@lingui/react/macro";
import { ArrowDownIcon, ArrowsDownUpIcon, ArrowUpIcon, MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import { Button, SearchInput } from "@sairn/ui";
import type { ChangeEvent } from "react";
import { cn } from "@/lib/cn";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid";
import { useRenderCommitTrack } from "@/lib/performance/render-profile";
import { getMarketTableGridClass, type MarketScope, type MarketTableLayout } from "./token-selector-columns";
import { MOBILE_MARKET_TABLE_GRID_CLASS, TokenSelectorRow } from "./token-selector-row";
import type { useTokenSelector } from "./use-token-selector";

export const TOKEN_SELECTOR_MOBILE_SHEET_CLASS =
	"inset-y-0 left-0 right-0 z-[90] h-dvh max-h-none overflow-hidden overscroll-none rounded-none border-0 bg-modal p-0 pl-[var(--sal)] pr-[var(--sar)] shadow-none transition-[opacity,transform] duration-200 ease-out data-starting-style:-translate-y-[5px] data-starting-style:opacity-0 data-ending-style:-translate-y-[5px] data-ending-style:opacity-0 motion-reduce:transition-none";
export const TOKEN_SELECTOR_MOBILE_SCRIM_CLASS = "z-10 bg-transparent overscroll-none transition-none";

function SortIcon({ columnId, sorting }: { columnId: string; sorting: { id: string; desc: boolean }[] }) {
	const sort = sorting.find((s) => s.id === columnId);
	if (sort?.desc === false) return <ArrowUpIcon className="size-3" aria-hidden="true" />;
	if (sort?.desc === true) return <ArrowDownIcon className="size-3" aria-hidden="true" />;
	return <ArrowsDownUpIcon className="size-3 opacity-50" aria-hidden="true" />;
}

interface Props {
	selectedMarket: UnifiedMarketInfo | undefined;
	scope: MarketScope;
	subcategory: string;
	subcategories: { value: string; label: string }[];
	search: string;
	setSearch: (value: string) => void;
	isLoading: boolean;
	hasCatalogError?: boolean;
	onRetryCatalog?: () => void;
	hasClassificationError: boolean;
	onRetryClassifications: () => void;
	isFavorite: (name: string) => boolean;
	sorting: { id: string; desc: boolean }[];
	handleSort: (columnId: string) => void;
	handleSelect: (name: string) => void;
	handleSubcategorySelect: (value: string) => void;
	handleScopeSelect: (value: MarketScope) => void;
	toggleFavorite: (name: string) => void;
	table: ReturnType<typeof useTokenSelector>["table"];
	rows: ReturnType<typeof useTokenSelector>["rows"];
	virtualItems: ReturnType<typeof useTokenSelector>["virtualItems"];
	virtualTotalSize: number;
	containerRef: React.RefObject<HTMLDivElement | null>;
	searchInputRef?: React.RefObject<HTMLInputElement | null>;
	filteredMarkets: ReturnType<typeof useTokenSelector>["filteredMarkets"];
	highlightedIndex: number;
	handleListKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
	onFavoriteFocus?: (name: string) => void;
	onFavoriteBlur?: (name: string) => void;
	onFavoriteButtonRef?: (name: string, node: HTMLButtonElement | null) => void;
	headingId: string;
	mobile?: boolean;
	onClose?: () => void;
}

export function TokenSelectorContent({
	selectedMarket,
	scope,
	subcategory,
	subcategories,
	search,
	setSearch,
	isLoading,
	hasCatalogError = false,
	onRetryCatalog,
	hasClassificationError,
	onRetryClassifications,
	isFavorite,
	sorting,
	handleSort,
	handleSelect,
	handleSubcategorySelect,
	handleScopeSelect,
	toggleFavorite,
	table,
	rows,
	virtualItems,
	virtualTotalSize,
	containerRef,
	searchInputRef,
	filteredMarkets,
	highlightedIndex,
	handleListKeyDown,
	onFavoriteFocus,
	onFavoriteBlur,
	onFavoriteButtonRef,
	headingId,
	mobile = false,
	onClose,
}: Props) {
	const { t } = useLingui();
	useRenderCommitTrack("token-search");
	const headerGroup = table.getHeaderGroups()[0];
	const marketScopes: { value: MarketScope; label: string }[] = [
		{ value: "favorites", label: t`Favorites` },
		{ value: "all", label: t`All` },
		{ value: "perp", label: t`Perp` },
		{ value: "spot", label: t`Spot` },
		{ value: "crypto", label: t`Crypto` },
		{ value: "traditional", label: t`Traditional Finance` },
		{ value: "hip3", label: t`HIP-3` },
		{ value: "popular", label: t`Popular` },
		{ value: "prelaunch", label: t`Pre-launch` },
	];
	const showSubcategoryTabs = subcategories.length > 0;
	const selectedSubcategoryClass = mobile
		? "border-transparent bg-fill-press"
		: "border-trading-panel-stroke-input bg-trading-panel-hover";
	const tableLayout: MarketTableLayout = scope === "spot" ? "spot" : "default";
	const listboxId = `${headingId}-listbox`;
	const hasLoadError = hasCatalogError || hasClassificationError;
	const showList = !hasLoadError && !isLoading && rows.length > 0;

	function getOptionId(marketName: string): string {
		return `${headingId}-option-${encodeURIComponent(marketName)}`;
	}

	const highlightedRow = showList && highlightedIndex >= 0 ? rows[highlightedIndex] : undefined;
	const isHighlightedMounted =
		highlightedRow !== undefined && virtualItems.some((item) => item.index === highlightedIndex);
	const activeOptionId = isHighlightedMounted ? getOptionId(highlightedRow.original.name) : undefined;

	function getColumnSortLabel(columnId: string): string {
		switch (columnId) {
			case "price":
				return t`Last Price`;
			case "24h-change":
				return t`24h Change`;
			case "oi":
				return t`Open Interest`;
			case "volume":
				return t`Volume`;
			case "funding":
				return t`8h Funding`;
			case "market-cap":
				return t`Market Cap`;
			default:
				return columnId;
		}
	}

	function getSortButtonAriaLabel(columnId: string): string {
		const sortLabel = getColumnSortLabel(columnId);
		const activeSort = sorting[0];
		if (activeSort?.id !== columnId) return t`Sort by ${sortLabel}`;
		if (activeSort.desc) return t`Sort by ${sortLabel}, sorted descending`;
		return t`Sort by ${sortLabel}, sorted ascending`;
	}

	function getSortFooterAnnouncement(): string {
		const activeSort = sorting[0];
		if (!activeSort) return t`Updated live`;
		const sortLabel = getColumnSortLabel(activeSort.id);
		if (activeSort.desc) return t`Sorted by ${sortLabel}, descending`;
		return t`Sorted by ${sortLabel}, ascending`;
	}

	function getSubcategoryLabel(value: string, fallback: string): string {
		switch (value) {
			case "all":
				return t`All`;
			case "stocks":
				return t`Stocks`;
			case "indices":
				return t`Indices`;
			case "commodities":
				return t`Commodities`;
			case "fx":
				return t`FX`;
			case "preipo":
				return t`Pre-IPO`;
			case "ai":
				return t`AI`;
			case "defi":
				return t`Defi`;
			case "gaming":
				return t`Gaming`;
			case "layer1":
				return t`Layer 1`;
			case "layer2":
				return t`Layer 2`;
			case "meme":
				return t`Meme`;
			default:
				return fallback;
		}
	}

	function renderMobileSortHeader(columnId: string) {
		const sortLabel = getColumnSortLabel(columnId);
		const isActive = sorting[0]?.id === columnId;
		return (
			<button
				type="button"
				onClick={() => handleSort(columnId)}
				title={sortLabel}
				className={cn(
					"relative flex h-8 w-full min-w-0 cursor-pointer items-center justify-end gap-0.5 rounded-[4px] leading-4 transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-stroke-focus",
					isActive
						? "font-bold text-trading-panel-fg"
						: "font-medium text-trading-panel-subtle hover:text-trading-panel-fg",
				)}
				aria-label={getSortButtonAriaLabel(columnId)}
			>
				<span className="min-w-0 truncate">{sortLabel}</span>
				<span className={cn("inline-flex shrink-0", isActive ? "text-trading-panel-fg" : "text-trading-panel-subtle")}>
					<SortIcon columnId={columnId} sorting={sorting} />
				</span>
			</button>
		);
	}

	function renderListBody() {
		if (hasLoadError) {
			function handleRetry() {
				if (hasCatalogError && hasClassificationError) {
					onRetryCatalog?.();
					onRetryClassifications();
					return;
				}
				if (hasCatalogError) {
					(onRetryCatalog ?? onRetryClassifications)();
					return;
				}
				onRetryClassifications();
			}
			return (
				<div className="flex flex-col items-center justify-center px-4 py-8 text-center">
					<Button type="button" variant="outline" intent="neutral" size="xs" onClick={handleRetry}>
						{t`Retry`}
					</Button>
				</div>
			);
		}
		if (isLoading) {
			return (
				<div aria-busy="true" className="min-h-44 flex-1">
					<span className="sr-only">{t`Loading markets...`}</span>
				</div>
			);
		}
		if (rows.length === 0) {
			return (
				<div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
					<div className="grid size-10 place-items-center rounded-full bg-trading-panel-hover text-trading-panel-subtle">
						<MagnifyingGlassIcon className="size-4" aria-hidden="true" />
					</div>
					<span className="text-[13px] font-semibold text-trading-panel-muted">{t`No markets found.`}</span>
				</div>
			);
		}
		return (
			<div id={listboxId} role="listbox" aria-label={t`Markets`}>
				<ul
					role="none"
					className="m-0 list-none p-0"
					style={{
						height: `${virtualTotalSize}px`,
						width: "100%",
						position: "relative",
					}}
				>
					{virtualItems.map((virtualItem) => {
						const row = rows[virtualItem.index];
						const market = row.original;
						return (
							<TokenSelectorRow
								key={row.id}
								market={market}
								optionId={getOptionId(market.name)}
								mobile={mobile}
								showDerivativesMetrics={scope !== "spot"}
								showSpotMarketCap={scope === "spot"}
								isSelected={selectedMarket?.name === market.name}
								isHighlighted={highlightedIndex >= 0 && virtualItem.index === highlightedIndex}
								isFavorite={isFavorite(market.name)}
								top={virtualItem.start}
								height={virtualItem.size}
								onSelect={handleSelect}
								onToggleFavorite={toggleFavorite}
								onFavoriteFocus={onFavoriteFocus}
								onFavoriteBlur={onFavoriteBlur}
								onFavoriteButtonRef={onFavoriteButtonRef}
							/>
						);
					})}
				</ul>
			</div>
		);
	}

	return (
		<div
			className={cn(
				"flex flex-col bg-surface font-market-close text-trading-panel-fg",
				mobile ? "h-full min-h-0" : "max-h-[min(720px,calc(100dvh-1rem))]",
			)}
		>
			<div className={cn("shrink-0 px-4", mobile ? "pt-[calc(0.875rem+env(safe-area-inset-top))] pb-3" : "pt-3.5")}>
				<h2 id={headingId} className="sr-only">
					{t`Select market`}
				</h2>
				<div className="flex min-w-0 items-center gap-2">
					<SearchInput
						ref={searchInputRef}
						role="combobox"
						aria-autocomplete="list"
						aria-expanded={showList}
						aria-controls={showList ? listboxId : undefined}
						aria-activedescendant={activeOptionId}
						placeholder={t`Search markets...`}
						value={search}
						onChange={(e: ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
						onKeyDown={handleListKeyDown}
						onClear={() => setSearch("")}
						clearLabel={t`Clear search`}
						size={mobile ? "md" : "sm"}
						className={cn(
							"min-w-0 flex-1 [&>div]:rounded-[10px] [&>div]:border-trading-panel-stroke-input [&>div]:bg-transparent focus-within:[&>div]:border-trading-panel-focus",
							mobile ? "[&>div]:h-10" : "[&>div]:h-[38px]",
						)}
						inputClassName={cn(
							"font-medium text-trading-panel-fg placeholder:text-trading-panel-subtle",
							mobile ? "text-base leading-5" : "text-2sm leading-5",
						)}
						aria-labelledby={headingId}
					/>
					{onClose ? (
						<button
							type="button"
							onClick={onClose}
							className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-trading-panel-muted transition-colors duration-[120ms] hover:bg-trading-panel-hover hover:text-trading-panel-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus motion-reduce:transition-none"
							aria-label={t`Close`}
						>
							<XIcon className="size-4" aria-hidden />
						</button>
					) : null}
				</div>
			</div>

			<div className="relative shrink-0 border-b border-trading-panel-stroke-card">
				<div className="overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					<div className={cn("flex w-max min-w-full flex-nowrap items-center px-4", mobile ? "gap-3.5" : "gap-[18px]")}>
						{marketScopes.map((s) => {
							const isSelected = scope === s.value;
							return (
								<button
									type="button"
									key={s.value}
									onClick={() => handleScopeSelect(s.value)}
									className={cn(
										"shrink-0 cursor-pointer whitespace-nowrap border-b-2 px-px text-[13px] font-semibold transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-stroke-focus",
										mobile ? "h-11" : "h-10",
										isSelected
											? "border-trading-panel-control text-trading-panel-fg"
											: "border-transparent text-trading-panel-subtle hover:text-trading-panel-fg",
									)}
									aria-pressed={isSelected}
								>
									{s.label}
								</button>
							);
						})}
					</div>
				</div>
				{mobile ? (
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-y-0 end-0 w-7 bg-linear-to-r from-transparent to-surface rtl:bg-linear-to-l"
					/>
				) : null}
			</div>
			{showSubcategoryTabs ? (
				<div className="relative shrink-0 border-b border-trading-panel-stroke-row">
					<div
						className={cn(
							"flex items-center gap-2 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
							mobile ? "h-11" : "py-2",
						)}
					>
						{subcategories.map((sub) => {
							const isSelected = subcategory === sub.value;
							const label = getSubcategoryLabel(sub.value, sub.label);
							return (
								<button
									type="button"
									key={sub.value}
									onClick={() => handleSubcategorySelect(sub.value)}
									className={cn(
										"shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border px-2.5 py-1 text-xs font-medium transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-stroke-focus",
										mobile && "relative after:absolute after:-inset-x-1 after:-inset-y-[9px] after:content-['']",
										isSelected
											? cn("text-trading-panel-fg", selectedSubcategoryClass)
											: "border-transparent text-trading-panel-muted hover:text-trading-panel-fg",
									)}
									aria-label={t`Filter by ${label}`}
									aria-pressed={isSelected}
								>
									{label}
								</button>
							);
						})}
					</div>
					{mobile ? (
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-y-0 end-0 w-7 bg-linear-to-r from-transparent to-surface rtl:bg-linear-to-l"
						/>
					) : null}
				</div>
			) : null}
			<div className="shrink-0 border-b border-trading-panel-stroke-card bg-surface">
				{mobile ? (
					<div
						className={cn(
							"grid w-full items-center text-[10px] text-trading-panel-subtle",
							MOBILE_MARKET_TABLE_GRID_CLASS,
						)}
					>
						<div className="min-w-0 text-start font-medium">{t`Market`}</div>
						<div className="flex min-w-0 flex-col items-end text-right">
							{renderMobileSortHeader("volume")}
							{renderMobileSortHeader(scope === "spot" ? "market-cap" : "oi")}
						</div>
						<div className="flex min-w-0 flex-col items-end text-right">
							{renderMobileSortHeader("price")}
							{renderMobileSortHeader("24h-change")}
						</div>
					</div>
				) : (
					<div
						className={cn(
							"grid w-full items-center gap-x-3 px-4 py-[9px] text-[11px] text-trading-panel-subtle",
							getMarketTableGridClass(tableLayout),
						)}
					>
						<div className="min-w-0 text-start font-medium">{t`Market`}</div>
						{headerGroup?.headers
							.filter((h) => h.id !== "pairName")
							.map((header) => {
								const hideForSpot = scope === "spot" && ["oi", "funding"].includes(header.id);
								const hideUnlessSpot = scope !== "spot" && header.id === "market-cap";
								if (hideForSpot || hideUnlessSpot) return null;

								const sortLabel = getColumnSortLabel(header.id);
								const isActive = sorting[0]?.id === header.id;
								return (
									<div key={header.id} className="min-w-0 text-right">
										<button
											type="button"
											onClick={() => handleSort(header.id)}
											title={sortLabel}
											className={cn(
												"inline-flex w-full min-w-0 cursor-pointer items-center justify-end gap-1 rounded-[4px] py-0.5 transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus",
												isActive
													? "font-bold text-trading-panel-fg"
													: "font-medium text-trading-panel-subtle hover:text-trading-panel-fg",
											)}
											aria-label={getSortButtonAriaLabel(header.id)}
										>
											<span className="min-w-0 whitespace-normal text-right leading-tight text-balance">
												{sortLabel}
											</span>
											<span
												className={cn(
													"inline-flex shrink-0",
													isActive ? "text-trading-panel-fg" : "text-trading-panel-stroke-control",
												)}
											>
												<SortIcon columnId={header.id} sorting={sorting} />
											</span>
										</button>
									</div>
								);
							})}
					</div>
				)}
			</div>

			<div
				ref={containerRef}
				className={cn("min-h-0 flex-1 overflow-auto", mobile ? "overscroll-none" : "max-h-[432px]")}
			>
				{renderListBody()}
			</div>

			<div
				className={cn(
					"flex shrink-0 items-center justify-between border-t border-trading-panel-stroke-card px-4 py-2.5 text-xs text-trading-panel-muted",
					mobile && onClose && "pb-[calc(0.625rem+env(safe-area-inset-bottom))]",
				)}
			>
				<span className="whitespace-nowrap tabular-nums">
					{hasLoadError || isLoading ? "--" : `${filteredMarkets.length} ${t`markets`}`}
				</span>
				<span className="min-w-0 whitespace-nowrap text-right text-trading-panel-subtle tabular-nums">
					<span aria-hidden="true">
						{sorting.length > 0 ? t`Sorted by ${getColumnSortLabel(sorting[0].id)}` : t`Updated live`}
					</span>
					<span className="sr-only" aria-live="polite" aria-atomic="true">
						{getSortFooterAnnouncement()}
					</span>
				</span>
			</div>
		</div>
	);
}
