import { Trans, useLingui } from "@lingui/react/macro";
import { buttonVariants } from "@sairn/ui";
import { useEffect } from "react";
import { ROUTE_SEO } from "@/config/seo";
import { buildPageTitle } from "@/lib/seo";

export function NotFoundPage() {
	const { t } = useLingui();

	useEffect(() => {
		const previousTitle = document.title;
		const notFoundTitle = buildPageTitle(ROUTE_SEO.NOT_FOUND.title);
		document.title = notFoundTitle;
		return () => {
			if (document.title === notFoundTitle) document.title = previousTitle;
		};
	}, []);

	return (
		<main className="min-h-screen bg-background text-fg flex items-center justify-center p-6">
			<div className="text-center space-y-3">
				<h1 className="text-sm font-semibold">
					<Trans>Page not found</Trans>
				</h1>
				<a
					href="/"
					aria-label={t`Go to trading terminal`}
					className={buttonVariants({ variant: "filled", intent: "brand", size: "sm" })}
				>
					<Trans>Go to trading terminal</Trans>
				</a>
			</div>
		</main>
	);
}
