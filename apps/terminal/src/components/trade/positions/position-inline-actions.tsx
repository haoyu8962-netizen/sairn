import { useLingui } from "@lingui/react/macro";
import { positionTableInlineActionClass } from "./position-table-styles";

interface Props {
	displayName: string;
	canClose: boolean;
	canReverse: boolean;
	isRowClosing: boolean;
	onMarketClose: () => void;
	onLimitClose: () => void;
	onReverse: () => void;
}

export function PositionInlineActions({
	displayName,
	canClose,
	canReverse,
	isRowClosing,
	onMarketClose,
	onLimitClose,
	onReverse,
}: Props) {
	const { t } = useLingui();

	function handleLimitClose() {
		if (isRowClosing) return;
		onLimitClose();
	}

	function handleMarketClose() {
		if (isRowClosing) return;
		onMarketClose();
	}

	function handleReverse() {
		if (isRowClosing) return;
		onReverse();
	}

	return (
		<div className="flex items-center justify-end gap-2 whitespace-nowrap">
			<button
				type="button"
				disabled={!canClose}
				aria-disabled={isRowClosing || undefined}
				onClick={handleLimitClose}
				aria-label={t`Limit Close ${displayName}`}
				className={positionTableInlineActionClass}
			>
				{t({ message: "Limit", context: "Order type" })}
			</button>
			<button
				type="button"
				disabled={!canClose}
				aria-disabled={isRowClosing || undefined}
				onClick={handleMarketClose}
				aria-label={t`Market Close ${displayName}`}
				aria-busy={isRowClosing}
				className={positionTableInlineActionClass}
			>
				{t({ message: "Market", context: "Order type" })}
			</button>
			<button
				type="button"
				disabled={!canReverse}
				aria-disabled={isRowClosing || undefined}
				onClick={handleReverse}
				aria-label={t`Reverse ${displayName} position`}
				className={positionTableInlineActionClass}
			>
				{t({ message: "Reverse", context: "Position action" })}
			</button>
		</div>
	);
}
