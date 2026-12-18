import { Trans, useLingui } from "@lingui/react/macro";
import { DownloadSimpleIcon, QrCodeIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { Button, Dropdown } from "@sairn/ui";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Suspense } from "react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { depositModalIntentProps } from "@/components/trade/components/deposit-modal-intent";
import { BRAND_NAME } from "@/config/brand";
import { DESKTOP_NAV_LABELS, getDesktopNavItems } from "@/config/desktop-nav";
import {
	APP_BAR_BUTTON_HEIGHT_CLASS,
	DESKTOP_NAV_COMPACT_MEDIA_QUERY,
	DESKTOP_NAV_NARROW_MEDIA_QUERY,
} from "@/config/layout";
import { MOBILE_PAIRING_FEATURES } from "@/config/mobile-pairing";
import { getFundsAvailabilityNotice, isFundsActionRestricted } from "@/domain/trade/data-presentation";
import { useDepositAvailability } from "@/hooks/trade/use-deposit-availability";
import { useTradeHomePath } from "@/hooks/trade/use-trade-home-path";
import { useMediaQuery } from "@/hooks/use-mobile";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { createLazyComponent, preloadLazyComponents } from "@/lib/lazy";
import { isDesktopNavItemActive, resolveDesktopNavLayout } from "@/lib/navigation/desktop-nav";
import { useRenderCommitTrack } from "@/lib/performance/render-profile";
import { menuPopupSkinClass } from "@/lib/ui/menu-popup-skin";
import {
	useDepositModalActions,
	useMobileSyncModalActions,
	useSettingsDialogActions,
} from "@/stores/use-global-modal-store";
import { useIsTestnet } from "@/stores/use-global-settings-store";
import { DesktopUtilitiesMenu } from "./desktop-utilities-menu";
import { HEADER_ICON_BUTTON_CLASS, HeaderIconButtonView } from "./header-icon-button-view";
import { LanguageSwitcher } from "./language-switcher";
import { preloadMobileAgentSyncModal } from "./mobile-agent-sync-modal-loader";
import { DESKTOP_LANGUAGE_TRIGGER_CLASS, NavMenuTriggerView } from "./nav-menu-trigger-view";
import { ThemeToggle } from "./theme-toggle";
import {
	TOP_NAV_CONNECTED_WORDMARK_CLASS,
	TOP_NAV_DEPOSIT_CLASS,
	TOP_NAV_DEPOSIT_ICON_ONLY_CLASS,
	TOP_NAV_DEPOSIT_ICON_ONLY_LABEL_CLASS,
	TOP_NAV_DEPOSIT_LABEL_CLASS,
	TOP_NAV_LOGO_CLASS,
	TOP_NAV_MARK_CLASS,
	TOP_NAV_WORDMARK_CLASS,
	TopNavView,
} from "./top-nav-view";

const UserMenu = createLazyComponent(() => import("./user-menu"), "UserMenu");

export function preloadTopNav(): Promise<void> {
	return preloadLazyComponents([UserMenu]);
}

export type TopNavMode = "default" | "market-loading";

interface Props {
	mode?: TopNavMode;
}

export function TopNav({ mode = "default" }: Props) {
	useRenderCommitTrack("top-nav");
	const { t } = useLingui();
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const { open: openDepositModal } = useDepositModalActions();
	const depositAvailability = useDepositAvailability();
	const { open: openSettingsDialog } = useSettingsDialogActions();
	const { open: openMobileSyncModal } = useMobileSyncModalActions();
	const { hasWalletAccess, authenticated, isConnected } = useWalletSession();
	const isTestnet = useIsTestnet();
	const tradeHomePath = useTradeHomePath();
	const showsDepositEntry = hasWalletAccess || depositAvailability.path === "sponsored";
	const depositNotice = getFundsAvailabilityNotice(depositAvailability);
	const depositRestricted = isFundsActionRestricted(depositAvailability);
	const showsLinkMobileEntry = hasWalletAccess && MOBILE_PAIRING_FEATURES.enabled;

	function warmMobileSyncModal() {
		void preloadMobileAgentSyncModal().catch(() => undefined);
	}

	async function handleOpenMobileSync() {
		await preloadMobileAgentSyncModal().catch(() => undefined);
		openMobileSyncModal();
	}
	const isMarketLoading = mode === "market-loading";
	const accountChipVisible = authenticated || isConnected;

	const compact = useMediaQuery(DESKTOP_NAV_COMPACT_MEDIA_QUERY);
	const narrow = useMediaQuery(DESKTOP_NAV_NARROW_MEDIA_QUERY);
	const layout = resolveDesktopNavLayout({ compact, narrow, connected: accountChipVisible });
	const soonLabel = t(DESKTOP_NAV_LABELS.soon);
	const items = layout.topLevel.map((item) => ({
		id: item.id,
		label: t(item.label),
		soon: "soon" in item && item.soon === true,
		soonLabel,
		active: isDesktopNavItemActive(item, pathname),
	}));
	const moreItems = layout.more.map((item) => {
		const label = t(item.label);
		if ("href" in item) return { label, href: item.href, target: "_blank" as const, rel: "noopener noreferrer" };
		if (!("path" in item)) return { label: `${label} — ${soonLabel}`, disabled: true };
		const destination = item.path;
		return {
			label,
			active: isDesktopNavItemActive(item, pathname),
			onSelect: () => void navigate({ to: destination }),
		};
	});
	const moreActive = layout.more.some((item) => isDesktopNavItemActive(item, pathname));
	return (
		<TopNavView
			items={items}
			renderItem={(item, className) => {
				if (item.id === "trade")
					return (
						<Link
							to={tradeHomePath}
							search={{ scope: "all" }}
							aria-current={item.active ? "page" : undefined}
							className={className}
						>
							{item.label}
						</Link>
					);
				const entry = getDesktopNavItems().find((candidate) => candidate.id === item.id);
				const destination = entry && "path" in entry ? entry.path : undefined;
				if (!destination) return null;
				return (
					<Link to={destination} aria-current={item.active ? "page" : undefined} className={className}>
						{item.label}
					</Link>
				);
			}}
			moreLabel={t(DESKTOP_NAV_LABELS.more)}
			navigationLabel={t(DESKTOP_NAV_LABELS.primary)}
			bannerOffset={isTestnet}
			connected={accountChipVisible}
			compactHiddenWhenConnected={accountChipVisible}
			logo={
				<Link
					to={tradeHomePath}
					search={{ scope: "all" }}
					aria-label={BRAND_NAME}
					data-brand-home-link=""
					className={TOP_NAV_LOGO_CLASS}
				>
					<BrandLogo className={cn(TOP_NAV_WORDMARK_CLASS, accountChipVisible && TOP_NAV_CONNECTED_WORDMARK_CLASS)} />
					{accountChipVisible ? <BrandLogo variant="mark" className={TOP_NAV_MARK_CLASS} /> : null}
				</Link>
			}
			moreTrigger={
				<Dropdown
					align="start"
					size="md"
					triggerVariant="minimal"
					triggerAriaLabel={t(DESKTOP_NAV_LABELS.more)}
					renderTrigger={<NavMenuTriggerView label={t(DESKTOP_NAV_LABELS.more)} active={moreActive} />}
					popupClassName={cn(menuPopupSkinClass, "max-h-[calc(100vh-4.5rem)] min-w-[148px]")}
					items={moreItems}
				/>
			}
			pairing={
				showsDepositEntry && (
					<Button
						key="deposit"
						variant="filled"
						intent="brand"
						size="sm"
						disabled={isMarketLoading || !depositAvailability.available}
						onClick={!isMarketLoading && depositAvailability.available ? () => openDepositModal("deposit") : undefined}
						aria-label={depositRestricted ? depositAvailability.unavailableLabel : t`Deposit`}
						title={depositNotice ?? undefined}
						iconLeft={depositRestricted ? undefined : <DownloadSimpleIcon className="size-[18px]" />}
						data-top-nav-deposit=""
						{...(!isMarketLoading && depositAvailability.available ? depositModalIntentProps : undefined)}
						className={cn(
							APP_BAR_BUTTON_HEIGHT_CLASS,
							TOP_NAV_DEPOSIT_CLASS,
							depositRestricted && TOP_NAV_DEPOSIT_ICON_ONLY_CLASS,
						)}
					>
						{depositRestricted ? <DownloadSimpleIcon className="size-[18px]" /> : null}
						<span className={depositRestricted ? TOP_NAV_DEPOSIT_ICON_ONLY_LABEL_CLASS : TOP_NAV_DEPOSIT_LABEL_CLASS}>
							{depositRestricted ? depositAvailability.unavailableLabel : <Trans>Deposit</Trans>}
						</span>
					</Button>
				)
			}
			wallet={
				<Suspense key="user-menu" fallback={null}>
					<UserMenu variant="desktop-nav" />
				</Suspense>
			}
			theme={<ThemeToggle className={HEADER_ICON_BUTTON_CLASS} iconClassName="size-[18px]" />}
			language={<LanguageSwitcher showLabel compactLabel className={DESKTOP_LANGUAGE_TRIGGER_CLASS} />}
			linkMobile={
				showsLinkMobileEntry && (
					<HeaderIconButtonView
						className={HEADER_ICON_BUTTON_CLASS}
						disabled={isMarketLoading}
						onPointerEnter={isMarketLoading ? undefined : warmMobileSyncModal}
						onFocus={isMarketLoading ? undefined : warmMobileSyncModal}
						onClick={isMarketLoading ? undefined : handleOpenMobileSync}
						aria-label={t`Link mobile device`}
					>
						<QrCodeIcon className="size-[18px]" />
					</HeaderIconButtonView>
				)
			}
			settings={
				<HeaderIconButtonView
					className={HEADER_ICON_BUTTON_CLASS}
					disabled={isMarketLoading}
					onClick={isMarketLoading ? undefined : openSettingsDialog}
					aria-label={t(DESKTOP_NAV_LABELS.settings)}
				>
					<SlidersHorizontalIcon className="size-[18px]" />
				</HeaderIconButtonView>
			}
			compactUtilities={
				accountChipVisible && (
					<DesktopUtilitiesMenu settingsDisabled={isMarketLoading} onOpenSettings={openSettingsDialog} />
				)
			}
		/>
	);
}
