import { useLingui } from "@lingui/react/macro";
import { ArrowsDownUpIcon } from "@phosphor-icons/react";
import { Dropdown } from "@sairn/ui";
import { TOUCH_PRESS_FADE_CLASS } from "@/components/ui/touch-press";
import {
	type PositionSort,
	type PositionSortDirection,
	type PositionSortKey,
	selectPositionSortKey,
} from "@/domain/trade/position-toolbar";
import { cn } from "@/lib/cn";
import { MOBILE_FILTER_CHIP_CLASS } from "./mobile-filter-chip";

interface Props {
	sort: PositionSort;
	onSortChange: (sort: PositionSort) => void;
	disabled?: boolean;
}

type SortedKey = Exclude<PositionSortKey, "default">;

interface OrderOption {
	direction: PositionSortDirection;
	label: string;
}

const SORT_KEYS: readonly PositionSortKey[] = ["default", "pnl", "roe", "positionValue", "market"];

export const MOBILE_POSITION_SORT_TRIGGER_CLASS = "after:left-1/2 after:w-11 after:-translate-x-1/2";
export const MOBILE_POSITION_SORT_ACTIVE_CLASS = "border-market-close-control text-market-close-fg";

export function MobilePositionSort({ sort, onSortChange, disabled = false }: Props) {
	const { t } = useLingui();
	const isDefault = sort.key === "default";
	const keyLabels: Record<PositionSortKey, string> = {
		default: t`Default`,
		pnl: t`PNL`,
		roe: t`ROE`,
		positionValue: t`Position value`,
		market: t`Market`,
	};
	const sortedNames: Record<SortedKey, Record<PositionSortDirection, string>> = {
		pnl: { desc: t`Sort positions: PNL, high to low`, asc: t`Sort positions: PNL, low to high` },
		roe: { desc: t`Sort positions: ROE, high to low`, asc: t`Sort positions: ROE, low to high` },
		positionValue: {
			desc: t`Sort positions: Position value, high to low`,
			asc: t`Sort positions: Position value, low to high`,
		},
		market: { asc: t`Sort positions: Market, A to Z`, desc: t`Sort positions: Market, Z to A` },
	};
	const triggerName = sort.key === "default" ? t`Sort positions: Default` : sortedNames[sort.key][sort.direction];
	const orderOptions = getOrderOptions();

	function getOrderOptions(): OrderOption[] {
		if (sort.key === "market") {
			return [
				{ direction: "asc", label: t`A to Z` },
				{ direction: "desc", label: t`Z to A` },
			];
		}
		return [
			{ direction: "desc", label: t`High to low` },
			{ direction: "asc", label: t`Low to high` },
		];
	}

	function handleKeySelect(key: PositionSortKey) {
		if (key === sort.key) return;
		onSortChange(selectPositionSortKey(key));
	}

	function handleDirectionSelect(direction: PositionSortDirection) {
		if (isDefault || direction === sort.direction) return;
		onSortChange({ key: sort.key, direction });
	}

	return (
		<Dropdown
			disabled={disabled}
			className="flex min-w-0 items-center"
			triggerVariant="minimal"
			size="xxs"
			hideCaret
			trigger={<ArrowsDownUpIcon aria-hidden="true" className="size-3.5" />}
			triggerAriaLabel={triggerName}
			triggerClassName={cn(
				MOBILE_FILTER_CHIP_CLASS,
				MOBILE_POSITION_SORT_TRIGGER_CLASS,
				TOUCH_PRESS_FADE_CLASS,
				!isDefault && MOBILE_POSITION_SORT_ACTIVE_CLASS,
			)}
			popupClassName="min-w-40"
			align="start"
			groups={[
				{
					selectionMode: "single",
					items: SORT_KEYS.map((key) => ({
						value: key,
						label: keyLabels[key],
						active: sort.key === key,
						onSelect: () => handleKeySelect(key),
					})),
				},
				{
					selectionMode: "single",
					items: orderOptions.map((option) => ({
						value: option.direction,
						label: option.label,
						active: !isDefault && sort.direction === option.direction,
						disabled: isDefault,
						onSelect: () => handleDirectionSelect(option.direction),
					})),
				},
			]}
		/>
	);
}
