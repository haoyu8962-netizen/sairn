import type { MessageDescriptor } from "@lingui/core";
import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { type NumberFormatters, useNumberFormat } from "@/lib/format";

interface Props {
	render: (translate: (descriptor: MessageDescriptor) => string, numberFormat: NumberFormatters) => ReactNode;
}

export function EarnOutcomeToastContent({ render }: Props) {
	const { t } = useLingui();
	const numberFormat = useNumberFormat();
	return <>{render((descriptor) => t(descriptor), numberFormat)}</>;
}
