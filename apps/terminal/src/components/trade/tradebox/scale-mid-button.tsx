import { useLingui } from "@lingui/react/macro";
import { cn } from "@/lib/cn";
import { useNumberFormat } from "@/lib/format";
import { mobileFieldActionClass } from "@/lib/ui/trading-input";

interface Props {
	compact?: boolean;
	disabled: boolean;
	value: string | undefined;
	onSelect: (formattedPrice: string) => void;
}

export function ScaleMidButton({ compact, disabled, value, onSelect }: Props) {
	const { t } = useLingui();
	const { formatDecimalString } = useNumberFormat();
	return (
		<button
			type="button"
			onClick={() => {
				if (value != null) onSelect(value);
			}}
			disabled={disabled || value == null}
			aria-label={value == null ? t`Use mid price` : `${t`Use mid price`} ${formatDecimalString(value)}`}
			className={cn(
				compact
					? mobileFieldActionClass
					: "relative ms-1 inline-flex h-8 min-w-11 shrink-0 items-center justify-center whitespace-nowrap text-xs font-semibold after:absolute after:inset-0 after:content-[''] disabled:cursor-not-allowed",
				"text-trading-panel-success transition-colors hover:text-trading-panel-success/80 disabled:opacity-50",
			)}
		>
			{t`Mid`}
		</button>
	);
}
