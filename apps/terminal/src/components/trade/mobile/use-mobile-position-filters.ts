import { useState } from "react";
import {
	DEFAULT_POSITION_SORT,
	type PositionDirectionFilter,
	type PositionMarginFilter,
	type PositionSort,
} from "@/domain/trade/position-toolbar";

interface PositionFilterValues {
	identity: string | null;
	direction: PositionDirectionFilter;
	margin: PositionMarginFilter;
	sort: PositionSort;
}

export interface MobilePositionFilterState {
	readonly identity: string | null;
	readonly direction: PositionDirectionFilter;
	readonly margin: PositionMarginFilter;
	readonly sort: PositionSort;
	setDirection: (direction: PositionDirectionFilter) => void;
	setMargin: (margin: PositionMarginFilter) => void;
	setSort: (sort: PositionSort) => void;
}

function createDefaultFilters(identity: string | null): PositionFilterValues {
	return { identity, direction: "all", margin: "all", sort: DEFAULT_POSITION_SORT };
}

export function useMobilePositionFilterState(identity: string | null): MobilePositionFilterState {
	const [state, setState] = useState<PositionFilterValues>(() => createDefaultFilters(identity));
	let current = state;
	if (state.identity !== identity) {
		// Reset before children render, as the disclosure state does, so a filter or a sort order cannot revive
		// across an owner, network or disconnect change.
		current = createDefaultFilters(identity);
		setState(current);
	}

	function update(next: Partial<Pick<PositionFilterValues, "direction" | "margin" | "sort">>) {
		setState((previous) => ({
			...(previous.identity === identity ? previous : createDefaultFilters(identity)),
			...next,
			identity,
		}));
	}

	return {
		identity,
		direction: current.direction,
		margin: current.margin,
		sort: current.sort,
		setDirection(direction) {
			update({ direction });
		},
		setMargin(margin) {
			update({ margin });
		},
		setSort(sort) {
			update({ sort });
		},
	};
}
