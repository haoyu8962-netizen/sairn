import { useLingui } from "@lingui/react/macro";
import { useEffect } from "react";
import { Toaster as Sonner, type ToasterProps, toast } from "sonner";
import { StatusGlyph } from "@/components/brand/status-glyph";
import { MOBILE_BOTTOM_NAV_HEIGHT_PX } from "@/config/layout";
import { TOAST_DEFAULT_DURATION_MS } from "@/config/time";
import { useIsMobile } from "@/hooks/use-mobile";
import {
	STATUS_GLYPH_ERROR,
	STATUS_GLYPH_INFO,
	STATUS_GLYPH_PENDING,
	STATUS_GLYPH_SUCCESS,
	STATUS_GLYPH_WARNING,
} from "@/lib/brand/status-glyph.gen";
import { observeNotificationLane } from "./observe-notification-lane";
import "./sonner.css";
import { useTheme } from "@/stores/use-global-settings-store";

const TOAST_WIDTH = "20rem";
const MOBILE_ORDER_TOP_OFFSET = "max(env(safe-area-inset-top), var(--mobile-header-bottom, env(safe-area-inset-top)))";
const DESKTOP_ORDER_TOP_OFFSET = "calc(5.5rem + 12px)";
const MOBILE_TOAST_BOTTOM_OFFSET = `calc(env(safe-area-inset-bottom) + ${MOBILE_BOTTOM_NAV_HEIGHT_PX}px + 12px)`;
const MOBILE_TOAST_INLINE_OFFSET = "max(16px, var(--sal), var(--sar))";

function Toaster(props: ToasterProps) {
	const { t } = useLingui();
	const theme = useTheme();
	const isMobile = useIsMobile();
	useEffect(() => {
		for (const notification of toast.getToasts()) {
			if (!("title" in notification)) continue;
			const title = typeof notification.title === "function" ? notification.title() : notification.title;
			toast.message(title, notification);
		}
	}, []);

	return (
		<Sonner
			ref={observeNotificationLane}
			theme={theme as ToasterProps["theme"]}
			className="toaster group"
			position="bottom-right"
			offset={{
				top: isMobile ? MOBILE_ORDER_TOP_OFFSET : DESKTOP_ORDER_TOP_OFFSET,
				bottom: isMobile ? MOBILE_TOAST_BOTTOM_OFFSET : "max(24px, env(safe-area-inset-bottom))",
				right: MOBILE_TOAST_INLINE_OFFSET,
				left: MOBILE_TOAST_INLINE_OFFSET,
			}}
			mobileOffset={{
				top: MOBILE_ORDER_TOP_OFFSET,
				bottom: MOBILE_TOAST_BOTTOM_OFFSET,
				left: MOBILE_TOAST_INLINE_OFFSET,
				right: MOBILE_TOAST_INLINE_OFFSET,
			}}
			richColors
			containerAriaLabel={t`Notifications`}
			duration={TOAST_DEFAULT_DURATION_MS}
			icons={{
				success: <StatusGlyph glyph={STATUS_GLYPH_SUCCESS} />,
				info: <StatusGlyph glyph={STATUS_GLYPH_INFO} />,
				warning: <StatusGlyph glyph={STATUS_GLYPH_WARNING} />,
				error: <StatusGlyph glyph={STATUS_GLYPH_ERROR} />,
				loading: <StatusGlyph glyph={STATUS_GLYPH_PENDING} />,
			}}
			toastOptions={{
				className: "text-xs font-sans",
				closeButtonAriaLabel: t`Dismiss`,
			}}
			style={
				{
					zIndex: "var(--z-toast)",
					"--normal-bg": "var(--bg-overlay)",
					"--normal-text": "var(--text-strong)",
					"--normal-border": "var(--stroke-weak)",
					"--border-radius": "var(--radius-8)",
					"--success-bg": "var(--bg-overlay)",
					"--success-text": "var(--text-success)",
					"--success-border": "var(--text-success)",
					"--error-bg": "var(--bg-overlay)",
					"--error-text": "var(--text-error)",
					"--error-border": "var(--text-error)",
					"--warning-bg": "var(--bg-overlay)",
					"--warning-text": "var(--text-warning)",
					"--warning-border": "var(--text-warning)",
					"--info-bg": "var(--bg-overlay)",
					"--info-text": "var(--text-info)",
					"--info-border": "var(--text-info)",
					"--width": TOAST_WIDTH,
				} as React.CSSProperties
			}
			{...props}
		/>
	);
}

export { Toaster };
