import { useState } from "react";
import type { PositionDirectionFilter, PositionMarginFilter } from "@/domain/trade/position-toolbar";

interface PositionFilterValues {
	identity: string | null;
	direction: PositionDirectionFilter;
	margin: PositionMarginFilter;
}

export interface MobilePositionFilterState {
	readonly identity: string | null;
	readonly direction: PositionDirectionFilter;
	readonly margin: PositionMarginFilter;
	setDirection: (direction: PositionDirectionFilter) => void;
	setMargin: (margin: PositionMarginFilter) => void;
}

function createDefaultFilters(identity: string | null): PositionFilterValues {
	return { identity, direction: "all", margin: "all" };
}

export function useMobilePositionFilterState(identity: string | null): MobilePositionFilterState {
	const [state, setState] = useState<PositionFilterValues>(() => createDefaultFilters(identity));
	let current = state;
	if (state.identity !== identity) {
		// Reset before children render, as the disclosure state does, so a filter cannot revive across an
		// owner, network or disconnect change.
		current = createDefaultFilters(identity);
		setState(current);
	}

	function update(next: Partial<Pick<PositionFilterValues, "direction" | "margin">>) {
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
		setDirection(direction) {
			update({ direction });
		},
		setMargin(margin) {
			update({ margin });
		},
	};
}
