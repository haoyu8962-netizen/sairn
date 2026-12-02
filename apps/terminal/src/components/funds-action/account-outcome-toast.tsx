import { useHyperliquid } from "@sairn/hl-react/provider";
import { type ReactNode, useEffect, useState } from "react";
import { type ExternalToast, toast } from "sonner";

interface AccountScope {
	env: string;
	owner: string | undefined;
}

interface ContentProps {
	scope: AccountScope;
	dismissId?: string;
	children: ReactNode;
}

function AccountOutcomeContent({ scope, dismissId, children }: ContentProps) {
	const { env, clientKey } = useHyperliquid();
	const [retired, setRetired] = useState(false);
	const matches = scope.env === env && scope.owner?.toLowerCase() === clientKey.toLowerCase();
	// Dismissal animates. Returning to the original owner during the exit must not reveal old content.
	if (!matches && !retired) setRetired(true);
	useEffect(() => {
		if (retired && dismissId) toast.dismiss(dismissId);
	}, [retired, dismissId]);
	return !retired && matches ? children : null;
}

type Options = Pick<ExternalToast, "duration" | "closeButton" | "icon"> & { description?: ReactNode };

let sequence = 0;

/** Protect both fields of an ordinary Sonner receipt after its originating dialog closes. */
export function accountOutcomeToast(scope: AccountScope) {
	function publish(kind: "success" | "warning" | "error", title: ReactNode, options?: Options) {
		if (!scope.owner || scope.owner === "disconnected") return;
		const id = `funds-outcome:${++sequence}`;
		return toast[kind](
			<AccountOutcomeContent scope={scope} dismissId={id}>
				{title}
			</AccountOutcomeContent>,
			{
				...options,
				id,
				description: options?.description && (
					<AccountOutcomeContent scope={scope}>{options.description}</AccountOutcomeContent>
				),
			},
		);
	}
	return {
		success: (title: ReactNode, options?: Options) => publish("success", title, options),
		warning: (title: ReactNode, options?: Options) => publish("warning", title, options),
		error: (title: ReactNode, options?: Options) => publish("error", title, options),
	};
}
