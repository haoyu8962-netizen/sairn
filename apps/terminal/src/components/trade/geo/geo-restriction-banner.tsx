import { Trans } from "@lingui/react/macro";
import { WarningIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";

const LINK_CLASS = "underline underline-offset-2 hover:opacity-80";

export function GeoRestrictionBanner() {
	const { tradeRestricted } = useGeoRestriction();

	if (!tradeRestricted) return null;

	return (
		<div
			role="alert"
			className="flex min-h-12.5 w-full shrink-0 items-center gap-2 bg-restricted py-2 pl-[max(1rem,var(--sal))] pr-[max(1rem,var(--sar))] text-start text-xs font-medium text-on-restricted min-[1001px]:gap-2.5 min-[1001px]:py-2.5 min-[1001px]:text-base"
		>
			<WarningIcon weight="fill" className="size-4 shrink-0 min-[1001px]:size-5" />
			<p className="leading-4 min-[1001px]:leading-snug">
				<Trans>
					You are accessing our products and services from a restricted jurisdiction. We do not allow access from
					certain jurisdictions including locations subject to sanctions restrictions and other jurisdictions where our
					services are ineligible for use. For more information, see our{" "}
					<Link to="/terms" className={LINK_CLASS}>
						Terms of Use
					</Link>
					. If you think this is an error, try refreshing the page or{" "}
					<Link to="/support" className={LINK_CLASS}>
						opening a support ticket
					</Link>
					.
				</Trans>
			</p>
		</div>
	);
}
