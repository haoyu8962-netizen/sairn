import { useLingui } from "@lingui/react/macro";
import { Dropdown } from "@sairn/ui";
import { orderControl } from "@/components/trade/mobile/mobile-trade-header-view";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import {
	ADVANCED_ORDER_TYPES,
	getCompactOrderTypeMessage,
	ORDER_TYPE_MESSAGES,
	type OrderType,
	SPOT_ALLOWED_TYPES,
} from "@/config/trade";
import { TRADE_PANEL_LABELS } from "@/config/trade-panel-labels";
import type { SideLabels } from "@/config/ui-text";
import type { AccountAbstraction } from "@/hooks/trade/use-account-balances";
import { useAccountModeLabels } from "@/hooks/trade/use-account-mode-labels";
import { useOrderDisplayLabels } from "@/hooks/trade/use-order-display-labels";
import { cn } from "@/lib/cn";
import type { MarketKind } from "@/lib/hyperliquid";
import type { MarginMode } from "@/lib/trade/margin-mode";
import { getTabsOrderType } from "@/lib/trade/order-types";
import type { Side } from "@/lib/trade/types";
import { tradingPanelDropdownPopupClass } from "@/lib/ui/trading-dropdown";
import { MobileOrderTypeTriggerView, MobileTradeHeaderView } from "../mobile/mobile-trade-header-view";
import { OrderTypeTabView } from "./order-type-tab-view";
import { SideToggle } from "./side-toggle";
import { TradeControlButtonView } from "./trade-control-button-view";
import { TradeHeaderView } from "./trade-header-view";

interface Props {
	orderType: OrderType;
	side: Side;
	sideLabels: SideLabels;
	marketKind: MarketKind | undefined;
	onOrderTypeChange: (type: OrderType) => void;
	onSideChange: (side: Side) => void;
	marginMode?: MarginMode;
	leverage?: number;
	onMarginLeverageClick?: () => void;
	onMarginModeClick?: () => void;
	onLeverageClick?: () => void;
	isLeveraged?: boolean;
	accountMode?: AccountAbstraction;
	isAccountModeLoading?: boolean;
	isAccountModeUpdating?: boolean;
	isAccountModeAutomatic?: boolean;
	onAccountModeClick?: () => void;
	compact?: boolean;
	layout?: "desktop" | "mobile";
}

export function TradeHeader({
	orderType,
	side,
	sideLabels,
	marketKind,
	onOrderTypeChange,
	onSideChange,
	marginMode,
	leverage,
	onMarginLeverageClick,
	onMarginModeClick,
	onLeverageClick,
	isLeveraged,
	accountMode,
	isAccountModeLoading,
	isAccountModeUpdating,
	isAccountModeAutomatic,
	onAccountModeClick,
	compact,
	layout = "desktop",
}: Props) {
	const { t } = useLingui();
	const modes = useAccountModeLabels();
	const { getAdvancedOrderLabel, getAdvancedOrderTypeLabel } = useOrderDisplayLabels();
	const tabsOrderType = getTabsOrderType(orderType);
	const orderTypeLabel =
		tabsOrderType === "advanced"
			? getAdvancedOrderLabel(orderType, t(TRADE_PANEL_LABELS.other))
			: tabsOrderType === "market"
				? t(ORDER_TYPE_MESSAGES.market)
				: t(TRADE_PANEL_LABELS.limit);
	const compactOrderTypeMessage = tabsOrderType === "advanced" ? getCompactOrderTypeMessage(orderType) : undefined;
	const mobileOrderTypeLabel = compactOrderTypeMessage ? t(compactOrderTypeMessage) : orderTypeLabel;

	const advancedOrderLabel =
		tabsOrderType === "advanced"
			? getAdvancedOrderLabel(orderType, t(TRADE_PANEL_LABELS.advanced))
			: t(TRADE_PANEL_LABELS.advanced);
	const advancedOrderTabLabel = compactOrderTypeMessage ? t(compactOrderTypeMessage) : advancedOrderLabel;
	const advancedOrderTriggerAriaLabel =
		tabsOrderType === "advanced"
			? `${t(TRADE_PANEL_LABELS.advancedOrderTypes)}: ${advancedOrderLabel}`
			: t(TRADE_PANEL_LABELS.advancedOrderTypes);

	const isSpot = marketKind === "spot";
	const advancedOrderTypeItems = ADVANCED_ORDER_TYPES.filter((type) => {
		if (isSpot && !SPOT_ALLOWED_TYPES.includes(type)) return false;
		return true;
	}).map((type) => ({
		label: getAdvancedOrderTypeLabel(type),
		active: orderType === type,
		onSelect: () => onOrderTypeChange(type),
	}));
	const mobileOrderTypeItems = [
		{
			label: t(ORDER_TYPE_MESSAGES.market),
			active: orderType === "market",
			onSelect: () => onOrderTypeChange("market"),
		},
		{ label: t(TRADE_PANEL_LABELS.limit), active: orderType === "limit", onSelect: () => onOrderTypeChange("limit") },
		...advancedOrderTypeItems,
	];

	const marginLabel = marginMode === "isolated" ? t`Isolated` : t(TRADE_PANEL_LABELS.cross);
	const displayedAccountMode = accountMode === "default" && isAccountModeAutomatic ? "unifiedAccount" : accountMode;
	const accountModeLabel =
		displayedAccountMode === "portfolioMargin"
			? modes.portfolio.short
			: displayedAccountMode === "unifiedAccount"
				? modes.unified.short
				: displayedAccountMode === "disabled"
					? modes.manual.short
					: isAccountModeLoading
						? t(TRADE_PANEL_LABELS.account)
						: displayedAccountMode === "default"
							? t`Select mode`
							: displayedAccountMode === "dexAbstraction"
								? t`Legacy DEX`
								: t(TRADE_PANEL_LABELS.account);
	const compactAccountModeLabel =
		displayedAccountMode === "dexAbstraction"
			? t`Legacy`
			: displayedAccountMode === "default" || displayedAccountMode == null
				? t(TRADE_PANEL_LABELS.accountModePlaceholder)
				: accountModeLabel;
	const handleMarginModeClick = onMarginModeClick ?? onMarginLeverageClick;
	const handleLeverageClick = onLeverageClick ?? onMarginLeverageClick;
	const mobileControlClass = cn(
		orderControl,
		"transition-opacity active:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-trading-panel-focus",
		"disabled:cursor-not-allowed disabled:text-fg-disabled",
	);

	if (layout === "mobile")
		return (
			<MobileTradeHeaderView
				isLeveraged={isLeveraged}
				marginLabel={marginMode ? marginLabel : FALLBACK_VALUE_PLACEHOLDER}
				marginAriaLabel={marginMode ? undefined : t(TRADE_PANEL_LABELS.marginMode)}
				leverageLabel={leverage === undefined ? FALLBACK_VALUE_PLACEHOLDER : `${leverage}x`}
				leverageAriaLabel={leverage === undefined ? t(TRADE_PANEL_LABELS.leverage) : undefined}
				onMarginClick={handleMarginModeClick}
				onLeverageClick={handleLeverageClick}
				orderTypeControl={
					<Dropdown
						renderTrigger={
							<MobileOrderTypeTriggerView
								label={mobileOrderTypeLabel}
								fullLabel={orderTypeLabel}
								isLeveraged={isLeveraged}
							/>
						}
						items={mobileOrderTypeItems}
						size="sm"
						align="start"
						hideCaret
						triggerVariant="minimal"
						triggerAriaLabel={t(TRADE_PANEL_LABELS.orderType)}
						triggerClassName={cn(mobileControlClass, "w-full justify-start")}
						popupClassName={tradingPanelDropdownPopupClass}
						className="min-w-0 flex-auto"
					/>
				}
				sideToggle={
					<SideToggle
						side={side}
						onSideChange={onSideChange}
						labels={sideLabels}
						compact={compact}
						tradingPanel
						mobile
					/>
				}
			/>
		);

	return (
		<TradeHeaderView
			compact={!!compact}
			controls={
				<>
					{isLeveraged && (
						<>
							<TradeControlButtonView
								compact={!!compact}
								labelFull={t(TRADE_PANEL_LABELS.marginMode)}
								labelCompact={t(TRADE_PANEL_LABELS.margin)}
								value={marginLabel}
								onClick={handleMarginModeClick}
								aria-haspopup="dialog"
								title={marginLabel}
							/>
							<TradeControlButtonView
								compact={!!compact}
								labelFull={t(TRADE_PANEL_LABELS.leverage)}
								value={`${leverage ?? 1}x`}
								valueClassName={cn("tabular-nums", getLeverageToneClass(leverage ?? 1))}
								onClick={handleLeverageClick}
								aria-haspopup="dialog"
								title={`${leverage ?? 1}x`}
							/>
						</>
					)}
					<TradeControlButtonView
						compact={!!compact}
						labelFull={t(TRADE_PANEL_LABELS.accountMode)}
						labelCompact={t(TRADE_PANEL_LABELS.account)}
						value={accountModeLabel}
						valueCompact={compactAccountModeLabel}
						loading={isAccountModeLoading || isAccountModeUpdating}
						spinnerClassName="animate-spin"
						spanAll={!isLeveraged}
						onClick={onAccountModeClick}
						disabled={isAccountModeLoading || isAccountModeUpdating}
						aria-label={t(TRADE_PANEL_LABELS.accountMode)}
						aria-haspopup="dialog"
						title={accountModeLabel}
					/>
				</>
			}
			tabs={
				<>
					<OrderTypeTabView
						active={tabsOrderType === "market"}
						onClick={() => onOrderTypeChange("market")}
						label={t(ORDER_TYPE_MESSAGES.market)}
					/>
					<OrderTypeTabView
						active={tabsOrderType === "limit"}
						onClick={() => onOrderTypeChange("limit")}
						label={t(TRADE_PANEL_LABELS.limit)}
					/>
					<Dropdown
						renderTrigger={
							<OrderTypeTabView
								active={tabsOrderType === "advanced"}
								label={advancedOrderTabLabel}
								labelCompact={tabsOrderType === "advanced" ? advancedOrderTabLabel : t(TRADE_PANEL_LABELS.other)}
								title={tabsOrderType === "advanced" ? advancedOrderLabel : undefined}
							/>
						}
						items={advancedOrderTypeItems}
						disabled={advancedOrderTypeItems.length === 0}
						size="sm"
						align="end"
						hideCaret
						triggerVariant="minimal"
						triggerAriaLabel={advancedOrderTriggerAriaLabel}
						popupClassName={tradingPanelDropdownPopupClass}
						className="min-w-0"
					/>
				</>
			}
			sideToggle={
				<SideToggle side={side} onSideChange={onSideChange} labels={sideLabels} compact={compact} tradingPanel />
			}
		/>
	);
}

function getLeverageToneClass(leverage: number): string {
	if (leverage >= 20) return "text-trading-panel-error";
	if (leverage > 10) return "text-trading-panel-warning";
	return "text-trading-panel-fg";
}
