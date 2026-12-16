import { DrawerContent } from "@sairn/ui";
import { PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/cn";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid";
import {
	TOKEN_SELECTOR_MOBILE_SCRIM_CLASS,
	TOKEN_SELECTOR_MOBILE_SHEET_CLASS,
	TokenSelectorContent,
} from "./token-selector-content";
import { useTokenSelector } from "./use-token-selector";

const TOKEN_SELECTOR_POPOVER_WIDTH = "w-[min(60rem,calc(100vw-1rem))]";

interface Props {
	selectedMarket: UnifiedMarketInfo | undefined;
	onValueChange: (value: string, market?: UnifiedMarketInfo) => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	mobile?: boolean;
	headingId: string;
}

export function TokenSelectorPopup({
	selectedMarket,
	onValueChange,
	open,
	onOpenChange,
	mobile = false,
	headingId,
}: Props) {
	const {
		scope,
		subcategory,
		subcategories,
		search,
		setSearch,
		isLoading,
		hasCatalogError,
		retryCatalog,
		hasClassificationError,
		retryClassifications,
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
		handleKeyDown,
		handleFavoriteFocus,
		handleFavoriteBlur,
		setFavoriteButtonRef,
	} = useTokenSelector({
		value: selectedMarket?.name ?? "",
		onValueChange,
		open,
		onOpenChange,
		mobile,
	});

	const content = (
		<TokenSelectorContent
			selectedMarket={selectedMarket}
			scope={scope}
			subcategory={subcategory}
			subcategories={subcategories}
			search={search}
			setSearch={setSearch}
			isLoading={isLoading}
			hasCatalogError={hasCatalogError}
			onRetryCatalog={retryCatalog}
			hasClassificationError={hasClassificationError}
			onRetryClassifications={retryClassifications}
			isFavorite={isFavorite}
			sorting={sorting}
			handleSort={handleSort}
			handleSelect={handleSelect}
			handleSubcategorySelect={handleSubcategorySelect}
			handleScopeSelect={handleScopeSelect}
			toggleFavorite={toggleFavorite}
			table={table}
			rows={rows}
			virtualItems={virtualItems}
			virtualTotalSize={virtualTotalSize}
			containerRef={containerRef}
			searchInputRef={searchInputRef}
			filteredMarkets={filteredMarkets}
			highlightedIndex={highlightedIndex}
			handleListKeyDown={handleKeyDown}
			onFavoriteFocus={handleFavoriteFocus}
			onFavoriteBlur={handleFavoriteBlur}
			onFavoriteButtonRef={setFavoriteButtonRef}
			headingId={headingId}
			mobile={mobile}
			onClose={mobile ? () => onOpenChange(false) : undefined}
		/>
	);

	if (mobile) {
		return (
			<DrawerContent
				className={TOKEN_SELECTOR_MOBILE_SHEET_CLASS}
				overlayClassName={TOKEN_SELECTOR_MOBILE_SCRIM_CLASS}
				aria-labelledby={headingId}
				data-base-ui-swipe-ignore=""
			>
				{content}
			</DrawerContent>
		);
	}

	return (
		<PopoverContent
			className={cn(
				TOKEN_SELECTOR_POPOVER_WIDTH,
				"overflow-hidden rounded-[12px] border-trading-panel-stroke-card bg-overlay p-0 data-starting-style:scale-100 data-ending-style:scale-100",
			)}
			align="start"
			sideOffset={4}
			alignOffset={-2}
			collisionPadding={8}
			aria-labelledby={headingId}
			keepMounted
		>
			{content}
		</PopoverContent>
	);
}
