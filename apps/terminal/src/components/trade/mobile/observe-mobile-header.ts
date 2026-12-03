// The global notification region lives outside the mobile layout. Measure its header including
// the safe-area padding and any alerts above the trading workspace.
export function observeMobileHeader(header: HTMLElement | null) {
	if (!header) return;
	const region = header.closest("[data-mobile-header-region]") ?? header;
	const style = header.ownerDocument.documentElement.style;
	const sync = () => style.setProperty("--mobile-header-bottom", `${region.getBoundingClientRect().bottom}px`);
	sync();
	const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : undefined;
	observer?.observe(region, { box: "border-box" });
	return () => {
		observer?.disconnect();
		style.removeProperty("--mobile-header-bottom");
	};
}
