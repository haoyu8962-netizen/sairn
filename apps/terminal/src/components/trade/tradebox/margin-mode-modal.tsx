import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { CaretDownIcon, CheckIcon, ShieldIcon, StackIcon, WarningIcon } from "@phosphor-icons/react";
import {
	AdaptiveModal,
	Button,
	Modal,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalPopup,
	ModalTitle,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@sairn/ui";
import { memo, useEffect, useId, useRef, useState } from "react";
import type { MarginTierInput } from "@/domain/trade/order/liquidation";
import { cn } from "@/lib/cn";
import { classifyActionError, isAmbiguousExchangeActionError } from "@/lib/errors/action-error";
import { useHyperliquid } from "@/lib/hyperliquid";
import type { MarginMode } from "@/lib/trade/margin-mode";
import { addOrderQueueItem, removeOrderQueueItem, updateOrderQueueItem } from "@/stores/use-order-queue-store";
import { TradingActionButton } from "../components/trading-action-button";
import { AccountModeForm, type AccountModeFormProps } from "./account-mode-modal";
import { LeverageEditor } from "./leverage-editor";

const MODE_ICONS = { cross: StackIcon, isolated: ShieldIcon } as const;

interface MarginModeToggleProps {
	mode: MarginMode;
	disabled?: boolean;
	onClick?: () => void;
}

export function MarginModeToggle({ mode, disabled, onClick }: MarginModeToggleProps) {
	const { t } = useLingui();
	const label = mode === "cross" ? t`Cross` : t`Isolated`;
	const Icon = MODE_ICONS[mode];

	return (
		<Button
			variant="outline"
			intent="neutral"
			size="sm"
			onClick={onClick}
			disabled={disabled}
			iconLeft={<Icon className="size-3" />}
			iconRight={<CaretDownIcon className="size-3" />}
			className="min-w-0"
		>
			<span className="truncate">{label}</span>
		</Button>
	);
}

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	currentMode: MarginMode;
	currentLeverage: number;
	pendingLeverage: number | null;
	committedLeverage?: number | null;
	settingsReady?: boolean;
	maxLeverage: number;
	onPendingLeverageChange: (value: number, followsAccount?: boolean) => void;
	hasPosition: boolean;
	positionStateReady: boolean;
	positionStateLoading?: boolean;
	allowsCrossMargin: boolean;
	allowsIsolatedMarginRemoval: boolean;
	isUpdating: boolean;
	showLeverage: boolean;
	onApply: (mode: MarginMode, leverage: number) => Promise<number | null>;
	presentation?: "modal" | "drawer";
	marketIdentity?: string;
	marketLabel?: string;
	settingsTab?: MobileTradeSettingsTab;
	onSettingsTabChange?: (tab: MobileTradeSettingsTab) => void;
	accountModeForm?: Omit<AccountModeFormProps, "onClose">;
	mobileView?: MobileTradeSettingsView;
	marginTiers?: readonly MarginTierInput[] | null;
	quoteSymbol?: string | null;
}

export type MobileTradeSettingsTab = "margin" | "account";
export type MobileTradeSettingsView = "margin" | "leverage";

type FormProps = Omit<
	Props,
	| "open"
	| "onOpenChange"
	| "presentation"
	| "marketIdentity"
	| "marketLabel"
	| "settingsTab"
	| "onSettingsTabChange"
	| "accountModeForm"
	| "mobileView"
> & {
	onClose: () => void;
	sessionOpen: boolean;
	mobileLayout?: boolean;
	mobileView?: MobileTradeSettingsView;
	leverageDraft?: number | null;
	onLeverageDraftChange?: (value: number | null) => void;
};

const MODE_OPTIONS: Array<{
	id: MarginMode;
	icon: typeof StackIcon;
}> = [
	{
		id: "cross",
		icon: StackIcon,
	},
	{
		id: "isolated",
		icon: ShieldIcon,
	},
];

interface ModeOptionProps {
	option: (typeof MODE_OPTIONS)[number];
	description: string;
	isSelected: boolean;
	isCurrent: boolean;
	isDisabled: boolean;
	isUpdating: boolean;
	onSelect: () => void;
}

function ModeOption({ option, description, isSelected, isCurrent, isDisabled, isUpdating, onSelect }: ModeOptionProps) {
	const { t } = useLingui();
	const label = option.id === "cross" ? t`Cross` : t`Isolated`;
	return (
		<button
			type="button"
			onClick={onSelect}
			disabled={isUpdating || isDisabled}
			aria-pressed={isSelected}
			className={cn(
				"w-full rounded-12 border px-3.5 py-3 text-start transition-[color,background-color,border-color]",
				"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus",
				isSelected
					? "border-[1.5px] border-trading-panel-control bg-trading-panel-card"
					: "border-trading-panel-stroke-card bg-modal enabled:hover:border-trading-panel-control enabled:hover:bg-trading-panel-hover",
				isDisabled && "cursor-not-allowed opacity-40",
			)}
		>
			<span className="flex min-w-0 items-center gap-2">
				<span
					className={cn(
						"grid size-[17px] shrink-0 place-items-center rounded-[5px] border",
						isSelected
							? "border-trading-panel-control bg-trading-panel-control text-trading-panel-on-control"
							: "border-trading-panel-stroke-input bg-modal",
					)}
					aria-hidden="true"
				>
					{isSelected ? <CheckIcon className="size-3" weight="bold" /> : null}
				</span>
				<span className="min-w-0 flex-1 text-2sm font-semibold text-trading-panel-fg">{label}</span>
				{isCurrent ? (
					<span className="shrink-0 text-2xs font-medium text-trading-panel-subtle">
						<Trans>Current</Trans>
					</span>
				) : null}
			</span>
			<span className="mt-1.5 block text-xs leading-relaxed text-trading-panel-muted">{description}</span>
		</button>
	);
}
function MarginModeModalComponent({
	open,
	onOpenChange,
	presentation = "modal",
	marketIdentity,
	marketLabel,
	settingsTab = "margin",
	onSettingsTabChange,
	accountModeForm,
	mobileView = "margin",
	...formProps
}: Props) {
	const { t } = useLingui();

	const marketFormKey = marketIdentity ?? "market";
	const capabilityKey = `${formProps.maxLeverage}:${formProps.showLeverage ? "leveraged" : "fixed"}`;
	const formKey = `${open}:${marketFormKey}:${capabilityKey}`;
	const actionPending = formProps.isUpdating || !!accountModeForm?.isUpdating;

	if (presentation === "drawer") {
		const title =
			settingsTab === "account" ? (
				<Trans>Account type</Trans>
			) : (
				<>
					{marketLabel ? `${marketLabel} ` : null}
					<Trans>Margin mode</Trans>
				</>
			);

		function handleTabChange(value: string) {
			if (!open) return;
			if (value === "margin" || value === "account") onSettingsTabChange?.(value);
		}

		return (
			<AdaptiveModal
				open={open}
				onOpenChange={onOpenChange}
				presentation="drawer"
				size="sm"
				dismissible
				showClose={mobileView !== "leverage"}
				closeLabel={t`Close`}
				showHandle
				handleClassName="top-2 h-1 w-9 bg-trading-panel-stroke-input"
				className="max-h-[calc(100dvh-1rem)] !rounded-t-[18px] border-trading-panel-stroke-card font-market-close"
			>
				{mobileView === "leverage" ? (
					<MobileLeverageDrawerContent
						key={formKey}
						{...formProps}
						isUpdating={actionPending || !open}
						onClose={() => onOpenChange(false)}
						sessionOpen={open}
					/>
				) : (
					<>
						<ModalHeader divider={false} className="ps-4 pe-14 pt-7 pb-2">
							<ModalTitle className="text-trading-panel-fg">{title}</ModalTitle>
						</ModalHeader>
						{accountModeForm ? (
							<Tabs value={settingsTab} onValueChange={handleTabChange} size="md" fullWidth>
								<div className="px-4">
									<TabsList
										className="w-full border-trading-panel-stroke-card"
										indicatorClassName="bg-trading-panel-control"
									>
										<TabsTrigger
											value="margin"
											className="min-h-10 text-2sm text-trading-panel-subtle data-active:font-semibold data-active:text-trading-panel-fg"
										>
											<Trans>Position margin</Trans>
										</TabsTrigger>
										<TabsTrigger
											value="account"
											className="min-h-10 text-2sm text-trading-panel-subtle data-active:font-semibold data-active:text-trading-panel-fg"
										>
											<Trans>Account type</Trans>
										</TabsTrigger>
									</TabsList>
								</div>

								<TabsContent value="margin" className="pt-0">
									{settingsTab === "margin" ? (
										<MobileMarginSettingsForm
											key={formKey}
											{...formProps}
											isUpdating={actionPending}
											onClose={() => onOpenChange(false)}
											sessionOpen={open}
											mobileView="margin"
										/>
									) : null}
								</TabsContent>
								<TabsContent value="account" className="pt-0">
									{settingsTab === "account" ? (
										<AccountModeForm
											key={`${open}:${accountModeForm.currentMode ?? "unavailable"}`}
											{...accountModeForm}
											isUpdating={actionPending || !open}
											sessionOpen={open}
											onClose={() => onOpenChange(false)}
											mobileLayout
										/>
									) : null}
								</TabsContent>
							</Tabs>
						) : (
							<MobileMarginSettingsForm
								key={formKey}
								{...formProps}
								isUpdating={actionPending}
								onClose={() => onOpenChange(false)}
								sessionOpen={open}
								mobileView="margin"
							/>
						)}
					</>
				)}
			</AdaptiveModal>
		);
	}

	return (
		<Modal open={open} onOpenChange={onOpenChange}>
			<ModalPopup size="sm" showClose closeLabel={t`Close`} className="font-market-close">
				<ModalHeader>
					<ModalTitle>
						<Trans>Margin mode</Trans>
					</ModalTitle>
				</ModalHeader>
				<MarginModeForm
					key={formKey}
					{...formProps}
					isUpdating={actionPending}
					onClose={() => onOpenChange(false)}
					sessionOpen={open}
				/>
			</ModalPopup>
		</Modal>
	);
}

export const MarginModeModal = memo(MarginModeModalComponent);

function MobileLeverageDrawerContent(props: FormProps) {
	const [leverageDraft, setLeverageDraft] = useState<number | null>(null);

	return (
		<>
			<ModalHeader divider={false} className="ps-4 pe-4 pt-7 pb-2">
				<ModalTitle className="text-trading-panel-fg">
					<Trans>Adjust leverage</Trans>
				</ModalTitle>
			</ModalHeader>
			<MobileMarginSettingsForm
				{...props}
				mobileView="leverage"
				leverageDraft={leverageDraft}
				onLeverageDraftChange={setLeverageDraft}
			/>
		</>
	);
}

function MobileMarginSettingsForm(props: FormProps) {
	const { settingsReady = true, committedLeverage, currentMode, currentLeverage } = props;
	const known = settingsReady || committedLeverage != null;
	const leverage = committedLeverage ?? currentLeverage;
	const [lastKnown, setLastKnown] = useState<{ mode: MarginMode; leverage: number } | null>(null);
	if (known && (lastKnown?.mode !== currentMode || lastKnown.leverage !== leverage)) {
		setLastKnown({ mode: currentMode, leverage });
	}

	return (
		<MarginModeForm
			{...props}
			mobileLayout
			hasSettings={known || lastKnown !== null}
			currentMode={known ? currentMode : (lastKnown?.mode ?? currentMode)}
			currentLeverage={known ? leverage : (lastKnown?.leverage ?? currentLeverage)}
		/>
	);
}

function MarginModeForm({
	onClose,
	sessionOpen,
	currentMode,
	currentLeverage,
	pendingLeverage,
	committedLeverage: appliedLeverage = null,
	settingsReady = true,
	hasSettings = true,
	maxLeverage,
	onPendingLeverageChange,
	hasPosition,
	positionStateReady,
	positionStateLoading = !positionStateReady,
	allowsCrossMargin,
	allowsIsolatedMarginRemoval,
	isUpdating,
	showLeverage,
	onApply,
	mobileLayout = false,
	mobileView = "margin",
	leverageDraft = null,
	onLeverageDraftChange,
	marginTiers,
	quoteSymbol,
}: FormProps & { hasSettings?: boolean }) {
	const { t } = useLingui();
	const { clientKey, env } = useHyperliquid();
	const positionUnavailableReasonId = useId();
	const [modeDraft, setModeDraft] = useState<MarginMode | null>(null);
	const selectedMode = modeDraft ?? currentMode;
	const [leverageInputValid, setLeverageInputValid] = useState(true);
	const applyInFlightRef = useRef(false);
	const leverageGestureActiveRef = useRef(false);

	useEffect(() => {
		if (sessionOpen) return;
		leverageGestureActiveRef.current = false;
		setLeverageInputValid(true);
		onLeverageDraftChange?.(null);
	}, [onLeverageDraftChange, sessionOpen]);

	const effectiveLeverage = appliedLeverage ?? currentLeverage;
	const canonicalLeverage = pendingLeverage ?? effectiveLeverage;
	const displayLeverage = leverageDraft ?? canonicalLeverage;

	function handleLeverageChange(...change: Parameters<FormProps["onPendingLeverageChange"]>) {
		leverageGestureActiveRef.current = false;
		onLeverageDraftChange?.(null);
		onPendingLeverageChange(...change);
	}

	function handleLeverageGestureDraftChange(value: number | null) {
		leverageGestureActiveRef.current = value !== null;
		onLeverageDraftChange?.(value);
	}

	const showMarginControls = !mobileLayout || mobileView === "margin";
	const showLeverageControls = showLeverage && maxLeverage > 1 && (!mobileLayout || mobileView === "leverage");
	const modeDirty = showMarginControls && selectedMode !== currentMode;
	const leverageDirty = showLeverageControls && pendingLeverage !== null && pendingLeverage !== effectiveLeverage;
	const isDirty = modeDirty || leverageDirty;
	const leverageInputInvalid = showLeverageControls && !leverageInputValid;
	const hasLeverageDraft = showLeverageControls && leverageDraft !== null;
	const cannotSwitch = positionStateReady && hasPosition && selectedMode === "isolated" && currentMode === "cross";
	const positionStateUnavailable = !positionStateReady && selectedMode === "isolated" && currentMode === "cross";
	const isPositionStateLoading = positionStateUnavailable && positionStateLoading;
	const isolatedOnly = !allowsCrossMargin && (!mobileLayout || showLeverage);
	const modeKnown = settingsReady || appliedLeverage !== null || isolatedOnly;
	const showsSelectedMode = mobileLayout || modeKnown || modeDraft !== null;
	const confirmDisabled =
		!sessionOpen ||
		!settingsReady ||
		!isDirty ||
		leverageInputInvalid ||
		isUpdating ||
		cannotSwitch ||
		positionStateUnavailable;

	function isLeverageDraftActive() {
		return leverageGestureActiveRef.current || hasLeverageDraft;
	}

	async function handleConfirm(): Promise<void> {
		if (confirmDisabled || isLeverageDraftActive() || applyInFlightRef.current) return;
		applyInFlightRef.current = true;
		const mode = showMarginControls ? selectedMode : currentMode;
		const notificationId = addOrderQueueItem({
			owner: clientKey,
			env,
			title: modeDirty ? msg`Margin mode` : msg`Adjust leverage`,
			status: "pending",
		});
		onClose();
		try {
			const leverage = await onApply(mode, showLeverageControls ? canonicalLeverage : effectiveLeverage);
			if (leverage === null) {
				removeOrderQueueItem(notificationId);
				return;
			}
			updateOrderQueueItem(notificationId, {
				status: "success",
				message: getMarginUpdateMessage(mode, leverage, modeDirty, leverageDirty),
			});
		} catch (error) {
			const unknown = isAmbiguousExchangeActionError(error);
			updateOrderQueueItem(notificationId, {
				status: unknown ? "unconfirmed" : "failed",
				error: unknown ? undefined : classifyActionError(error),
				message: unknown ? msg`Update not confirmed. Check account settings before retrying.` : msg`Update failed`,
			});
		} finally {
			applyInFlightRef.current = false;
		}
	}

	function handleCancel() {
		onClose();
	}

	function getModeDescription(mode: MarginMode): string {
		if (mode === "isolated" && !allowsIsolatedMarginRemoval) {
			return t`Each position uses only its allocated margin. If the margin ratio reaches 100%, the position is liquidated. Margin can be added, but cannot be removed while the position is open.`;
		}
		return mode === "cross"
			? t`All cross positions share the same cross margin as collateral. In the event of liquidation, your cross margin balance and any remaining open positions may be forfeited.`
			: t`Each position uses only its allocated margin. If the margin ratio reaches 100%, the position is liquidated. Margin can be added or removed individually.`;
	}

	return (
		<>
			<ModalContent
				aria-busy={!settingsReady || isPositionStateLoading || undefined}
				className={cn("space-y-5", mobileLayout && "overflow-y-auto px-4 pt-3 pb-3")}
			>
				{showMarginControls && (hasSettings || isolatedOnly) ? (
					<div className="space-y-2.5">
						<div className="space-y-2">
							{MODE_OPTIONS.map((option) => (
								<ModeOption
									key={option.id}
									option={option}
									description={getModeDescription(option.id)}
									isSelected={showsSelectedMode && selectedMode === option.id}
									isCurrent={modeKnown && currentMode === option.id}
									isDisabled={!allowsCrossMargin && option.id === "cross"}
									isUpdating={isUpdating || !settingsReady}
									onSelect={() => setModeDraft(option.id === currentMode ? null : option.id)}
								/>
							))}
						</div>
					</div>
				) : null}

				{showLeverageControls && hasSettings && (
					<LeverageEditor
						key={maxLeverage}
						value={displayLeverage}
						followsAccount={pendingLeverage === null}
						max={maxLeverage}
						disabled={isUpdating || !sessionOpen}
						onChange={handleLeverageChange}
						onDraftChange={handleLeverageGestureDraftChange}
						onInputValidityChange={setLeverageInputValid}
						variant={mobileLayout ? "sheet" : "modal"}
						marginTiers={marginTiers}
						quoteSymbol={quoteSymbol}
					/>
				)}

				{mobileLayout && mobileView === "leverage" && hasSettings && !showLeverageControls ? (
					<p className="py-4 text-xs leading-relaxed text-trading-panel-muted">
						<Trans>Leverage is fixed at {currentLeverage}× for this market.</Trans>
					</p>
				) : null}

				{settingsReady && cannotSwitch && (
					<div className="flex items-start gap-2 rounded-16 border border-stroke-warning-weak bg-warning-soft/10 p-2.5">
						<WarningIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
						<p className="text-xs leading-relaxed text-warning">
							<Trans>Cannot switch to Isolated mode with an open position. Close your position first.</Trans>
						</p>
					</div>
				)}

				{settingsReady && positionStateUnavailable && (
					<span id={positionUnavailableReasonId} className="sr-only">
						{positionStateLoading ? (
							<Trans>Loading position data. Switching to Isolated mode is temporarily unavailable.</Trans>
						) : (
							<Trans>Unable to verify current positions. Switching to Isolated mode is temporarily unavailable.</Trans>
						)}
					</span>
				)}

				{showMarginControls && isolatedOnly && (
					<p className="text-xs leading-relaxed text-fg-muted">
						<Trans>This market only supports isolated margin mode.</Trans>
					</p>
				)}
			</ModalContent>

			<ModalFooter className={cn(mobileLayout && "px-4 pt-0 pb-4", mobileView === "leverage" && "grid grid-cols-2")}>
				{mobileView === "leverage" && (
					<Button
						variant="outline"
						intent="neutral"
						size="sm"
						onClick={handleCancel}
						className="min-h-11 flex-1 rounded-[10px] border-trading-panel-stroke-input font-semibold text-trading-panel-fg shadow-none"
					>
						<Trans>Cancel</Trans>
					</Button>
				)}
				<TradingActionButton
					requiresBuilderFee={false}
					onClick={handleConfirm}
					isActivationLocked={isLeverageDraftActive}
					aria-describedby={settingsReady && positionStateUnavailable ? positionUnavailableReasonId : undefined}
					disabled={confirmDisabled}
					containerClassName={cn(mobileLayout && "w-full flex-1")}
					className="gap-1.5 min-h-11 w-full flex-1 rounded-[10px] bg-trading-panel-control font-bold text-trading-panel-on-control hover:opacity-90"
				>
					<Trans>Confirm</Trans>
				</TradingActionButton>
			</ModalFooter>
		</>
	);
}

function getMarginUpdateMessage(
	mode: MarginMode,
	leverage: number,
	modeChanged: boolean,
	leverageChanged: boolean,
): MessageDescriptor {
	if (!modeChanged) return msg`Leverage updated to ${leverage}x`;
	if (mode === "cross")
		return leverageChanged ? msg`Switched to Cross margin at ${leverage}x` : msg`Switched to Cross margin`;
	return leverageChanged ? msg`Switched to Isolated margin at ${leverage}x` : msg`Switched to Isolated margin`;
}
