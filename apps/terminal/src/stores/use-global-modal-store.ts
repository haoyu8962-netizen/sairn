import { create } from "zustand";
import type { PositionMarketCloseRef } from "@/components/trade/positions/position-dialog-types";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import type { PositionCloseSizingIntent } from "@/domain/trade/position-market-close";
import { type HyperliquidEnv, useHyperliquid } from "@/lib/hyperliquid";

export type { PositionMarketCloseRef } from "@/components/trade/positions/position-dialog-types";

type DepositTab = "deposit" | "withdraw" | "bridge";
export type TransferDirection = "toSpot" | "toPerp";
export type SwapMode = "spot" | "stablecoin";
export type SendAccountType = "perp" | "spot";

export type PositionMarketCloseSizingIntent = PositionCloseSizingIntent;

export type PositionMarketClosePhase = "idle" | "validating" | "submitting" | "reconciling";
export type PositionMarketClosePresentation = "confirmation" | "dismissed" | "direct";

export interface PositionMarketCloseSession {
	sessionId: string;
	owner: `0x${string}`;
	env: HyperliquidEnv;
	position: PositionMarketCloseRef;
	sizingIntent: PositionMarketCloseSizingIntent;
	presentation: PositionMarketClosePresentation;
	phase: PositionMarketClosePhase;
}

type GlobalModal =
	| { type: "deposit"; tab: DepositTab }
	| { type: "establishConnection" }
	| { type: "internalTransfer"; direction: TransferDirection }
	| { type: "send"; asset: string; accountType: SendAccountType }
	| { type: "settings" }
	| { type: "mobileSync" }
	| { type: "swap"; fromToken: string; toToken?: string; mode: SwapMode }
	| { type: "commandMenu" }
	| null;

type OrdinaryGlobalModal = Exclude<GlobalModal, null>;
type OrdinaryGlobalModalType = OrdinaryGlobalModal["type"];
type GlobalModalType = OrdinaryGlobalModalType | "positionMarketClose";

/**
 * A Market Close session lives beside the ordinary modal: it is the visible modal only while its confirmation
 * dialog is shown. Once dismissed (or opened direct) it runs in the background and no longer blocks the page.
 */
interface PositionMarketCloseSlot {
	session: PositionMarketCloseSession;
	opening: number;
}

interface DepositActions {
	open: (tab?: DepositTab) => void;
	setTab: (tab: DepositTab) => void;
	close: () => void;
}

interface EstablishConnectionActions {
	open: () => void;
	close: () => void;
}

interface TransferActions {
	open: (direction?: TransferDirection) => void;
	close: () => void;
}

interface SendActions {
	open: (asset?: string, accountType?: SendAccountType) => void;
	close: () => void;
}

interface SettingsActions {
	open: () => void;
	close: () => void;
}

interface MobileSyncActions {
	open: () => void;
	close: () => void;
}

interface SwapActions {
	open: (fromToken?: string, toToken?: string) => void;
	openStablecoins: () => void;
	close: () => void;
}

interface CommandMenuActions {
	open: () => void;
	close: () => void;
}

export interface PositionMarketCloseIdentity {
	owner: `0x${string}`;
	env: HyperliquidEnv;
}

export interface PositionMarketCloseStoreActions {
	open: (
		position: PositionMarketCloseRef,
		identity: PositionMarketCloseIdentity,
		presentation?: PositionMarketClosePresentation,
	) => string | null;
	close: (sessionId: string) => void;
	setSizingIntent: (sessionId: string, sizingIntent: PositionMarketCloseSizingIntent) => void;
	updatePhase: (sessionId: string, phase: PositionMarketClosePhase) => void;
	dismiss: (sessionId: string) => void;
}

export interface PositionMarketCloseActions extends Omit<PositionMarketCloseStoreActions, "open"> {
	open: (position: PositionMarketCloseRef, presentation?: PositionMarketClosePresentation) => string | null;
}

interface GlobalModalState {
	modal: GlobalModal;
	/** The open sequence of `modal`'s opening. */
	modalOpening: number;
	positionMarketClose: PositionMarketCloseSlot | null;
	/** Counts every open, so two openings of the same modal type are told apart; a tab change is not an open. */
	openSequence: number;
	depositActions: DepositActions;
	establishConnectionActions: EstablishConnectionActions;
	transferActions: TransferActions;
	sendActions: SendActions;
	settingsActions: SettingsActions;
	mobileSyncActions: MobileSyncActions;
	swapActions: SwapActions;
	commandMenuActions: CommandMenuActions;
	positionMarketCloseActions: PositionMarketCloseStoreActions;
}

let fallbackSessionSequence = 0;
const EVM_ADDRESS_PATTERN = /^0x[a-f0-9]{40}$/;

function createPositionMarketCloseSessionId(): string {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
	fallbackSessionSequence += 1;
	return `position-market-close:${Date.now()}:${fallbackSessionSequence}`;
}

function isPositionMarketCloseVisible(slot: PositionMarketCloseSlot | null): slot is PositionMarketCloseSlot {
	return slot?.session.presentation === "confirmation";
}

function updatePositionMarketCloseSession(
	state: GlobalModalState,
	sessionId: string,
	update: (session: PositionMarketCloseSession) => PositionMarketCloseSession | null,
): Partial<GlobalModalState> | GlobalModalState {
	const slot = state.positionMarketClose;
	if (slot?.session.sessionId !== sessionId) return state;
	const session = update(slot.session);
	if (session === slot.session) return state;
	return { positionMarketClose: session ? { ...slot, session } : null };
}

const useGlobalModalStore = create<GlobalModalState>((set) => {
	const close = (type: OrdinaryGlobalModalType) =>
		set((state) => (state.modal?.type === type ? { modal: null } : state));
	const open = (modal: OrdinaryGlobalModal) =>
		set((state) => {
			if (isPositionMarketCloseVisible(state.positionMarketClose)) return state;
			const openSequence = state.openSequence + 1;
			return { modal, modalOpening: openSequence, openSequence };
		});

	return {
		modal: null,
		modalOpening: 0,
		positionMarketClose: null,
		openSequence: 0,
		depositActions: {
			open: (tab = "deposit") => open({ type: "deposit", tab }),
			setTab: (tab) => set((state) => (state.modal?.type === "deposit" ? { modal: { type: "deposit", tab } } : state)),
			close: () => close("deposit"),
		},
		establishConnectionActions: {
			open: () => open({ type: "establishConnection" }),
			close: () => close("establishConnection"),
		},
		transferActions: {
			open: (direction = "toPerp") => open({ type: "internalTransfer", direction }),
			close: () => close("internalTransfer"),
		},
		sendActions: {
			open: (asset = DEFAULT_QUOTE_TOKEN, accountType = "spot") => open({ type: "send", asset, accountType }),
			close: () => close("send"),
		},
		settingsActions: {
			open: () => open({ type: "settings" }),
			close: () => close("settings"),
		},
		mobileSyncActions: {
			open: () => open({ type: "mobileSync" }),
			close: () => close("mobileSync"),
		},
		swapActions: {
			open: (fromToken = DEFAULT_QUOTE_TOKEN, toToken) => open({ type: "swap", fromToken, toToken, mode: "spot" }),
			openStablecoins: () => open({ type: "swap", fromToken: DEFAULT_QUOTE_TOKEN, mode: "stablecoin" }),
			close: () => close("swap"),
		},
		commandMenuActions: {
			open: () => open({ type: "commandMenu" }),
			close: () => close("commandMenu"),
		},
		positionMarketCloseActions: {
			open: (position, identity, presentation = "confirmation") => {
				const owner = identity.owner.trim().toLowerCase();
				if (!EVM_ADDRESS_PATTERN.test(owner)) return null;
				const sessionId = createPositionMarketCloseSessionId();
				let didOpen = false;
				set((state) => {
					if (state.positionMarketClose) return state;
					didOpen = true;
					const openSequence = state.openSequence + 1;
					return {
						openSequence,
						...(presentation === "confirmation" ? { modal: null } : {}),
						positionMarketClose: {
							opening: openSequence,
							session: {
								sessionId,
								owner: owner as `0x${string}`,
								env: identity.env,
								position,
								sizingIntent: { kind: "max" },
								presentation,
								phase: "idle",
							},
						},
					};
				});
				return didOpen ? sessionId : null;
			},
			close: (sessionId) =>
				set((state) =>
					updatePositionMarketCloseSession(state, sessionId, (session) =>
						session.phase === "idle" || session.phase === "reconciling" ? null : session,
					),
				),
			setSizingIntent: (sessionId, sizingIntent) =>
				set((state) =>
					updatePositionMarketCloseSession(state, sessionId, (session) => {
						if (session.phase !== "idle") return session;
						const currentSizingIntent = session.sizingIntent;
						const isSameSizingIntent =
							currentSizingIntent.kind === sizingIntent.kind &&
							(currentSizingIntent.kind === "max" ||
								(sizingIntent.kind !== "max" && currentSizingIntent.value === sizingIntent.value));
						return isSameSizingIntent ? session : { ...session, sizingIntent };
					}),
				),
			updatePhase: (sessionId, phase) =>
				set((state) => updatePositionMarketCloseSession(state, sessionId, (session) => ({ ...session, phase }))),
			dismiss: (sessionId) =>
				set((state) =>
					updatePositionMarketCloseSession(state, sessionId, (session) =>
						session.phase !== "idle" || session.presentation !== "confirmation"
							? session
							: { ...session, presentation: "dismissed" },
					),
				),
		},
	};
});

export function useGlobalModalType(): GlobalModalType | null {
	return useGlobalModalStore((s) =>
		isPositionMarketCloseVisible(s.positionMarketClose) ? "positionMarketClose" : (s.modal?.type ?? null),
	);
}

function getOpening(state: Pick<GlobalModalState, "modal" | "modalOpening" | "positionMarketClose">): string | null {
	if (isPositionMarketCloseVisible(state.positionMarketClose)) {
		return `positionMarketClose:${state.positionMarketClose.opening}`;
	}
	return state.modal ? `${state.modal.type}:${state.modalOpening}` : null;
}

/** One opening of a global modal: its type and open sequence, or `null` when none is open. */
export function useGlobalModalOpening(): string | null {
	return useGlobalModalStore(getOpening);
}

/** The opening shown now, read outside render (a settled request checks it is still closing its own). */
export function getGlobalModalOpening(): string | null {
	return getOpening(useGlobalModalStore.getState());
}

export function useDepositModalOpen() {
	return useGlobalModalStore((s) => s.modal?.type === "deposit");
}
export function useDepositModalTab() {
	return useGlobalModalStore((s) => (s.modal?.type === "deposit" ? s.modal.tab : "deposit"));
}
export function useDepositModalActions() {
	return useGlobalModalStore((s) => s.depositActions);
}

export function useEstablishConnectionModalOpen() {
	return useGlobalModalStore((s) => s.modal?.type === "establishConnection");
}

export function useEstablishConnectionModalActions() {
	return useGlobalModalStore((s) => s.establishConnectionActions);
}

export function useTransferModalOpen() {
	return useGlobalModalStore((s) => s.modal?.type === "internalTransfer");
}
export function useTransferModalDirection() {
	return useGlobalModalStore((s) => (s.modal?.type === "internalTransfer" ? s.modal.direction : "toPerp"));
}
export function useTransferModalActions() {
	return useGlobalModalStore((s) => s.transferActions);
}

export function useSendModalAsset() {
	return useGlobalModalStore((s) => (s.modal?.type === "send" ? s.modal.asset : DEFAULT_QUOTE_TOKEN));
}
export function useSendModalAccountType() {
	return useGlobalModalStore((s) => (s.modal?.type === "send" ? s.modal.accountType : "spot"));
}
export function useSendModalActions() {
	return useGlobalModalStore((s) => s.sendActions);
}

export function useSettingsDialogOpen() {
	return useGlobalModalStore((s) => s.modal?.type === "settings");
}
export function useSettingsDialogActions() {
	return useGlobalModalStore((s) => s.settingsActions);
}

export function useMobileSyncModalOpen() {
	return useGlobalModalStore((s) => s.modal?.type === "mobileSync");
}
export function useMobileSyncModalActions() {
	return useGlobalModalStore((s) => s.mobileSyncActions);
}

export function useSwapModalOpen() {
	return useGlobalModalStore((s) => s.modal?.type === "swap");
}
export function useSwapModalFromToken() {
	return useGlobalModalStore((s) => (s.modal?.type === "swap" ? s.modal.fromToken : undefined));
}
export function useSwapModalToToken() {
	return useGlobalModalStore((s) => (s.modal?.type === "swap" ? s.modal.toToken : undefined));
}
export function useSwapModalMode() {
	return useGlobalModalStore((s) => (s.modal?.type === "swap" ? s.modal.mode : "spot"));
}
export function useSwapModalActions() {
	return useGlobalModalStore((s) => s.swapActions);
}

export function useCommandMenuOpen() {
	return useGlobalModalStore((s) => s.modal?.type === "commandMenu");
}
export function useCommandMenuActions() {
	return useGlobalModalStore((s) => s.commandMenuActions);
}

export function usePositionMarketCloseSession(): PositionMarketCloseSession | null {
	return useGlobalModalStore((state) => state.positionMarketClose?.session ?? null);
}

export function usePositionMarketClosePhase(): PositionMarketClosePhase {
	return useGlobalModalStore((state) => state.positionMarketClose?.session.phase ?? "idle");
}

/**
 * The positions tables only need to know which asset currently has an in-flight
 * close for the account and network they show. Keeping this selector scalar
 * prevents idle sizing edits from invalidating every rendered position row.
 */
export function usePendingPositionMarketCloseAssetId(identity: PositionMarketCloseIdentity | null): number | null {
	return useGlobalModalStore((state) => {
		const session = state.positionMarketClose?.session;
		if (!session || !identity || session.phase === "idle") return null;
		if (session.owner !== identity.owner.toLowerCase() || session.env !== identity.env) return null;
		return session.position.assetId;
	});
}

export function usePositionMarketCloseActions(): PositionMarketCloseActions {
	const actions = useGlobalModalStore((state) => state.positionMarketCloseActions);
	const { clientKey, env } = useHyperliquid();

	return {
		...actions,
		open: (position, presentation) => {
			const owner = clientKey.trim().toLowerCase();
			if (!EVM_ADDRESS_PATTERN.test(owner)) return null;
			return actions.open(position, { owner: owner as `0x${string}`, env }, presentation);
		},
	};
}

export function getPositionMarketCloseModal(): PositionMarketCloseSession | null {
	return useGlobalModalStore.getState().positionMarketClose?.session ?? null;
}

export function getPositionMarketCloseActions(): PositionMarketCloseStoreActions {
	return useGlobalModalStore.getState().positionMarketCloseActions;
}

/** Close an idle Market Close session when another surface takes priority; in-flight sessions stay with their submit host. */
export function discardIdlePositionMarketCloseModal(): void {
	const session = getPositionMarketCloseModal();
	if (session?.phase === "idle") getPositionMarketCloseActions().close(session.sessionId);
}

/** Close whichever global modal is shown, for the shell that stands in for a dialog whose code did not load. */
export function closeGlobalModal(): void {
	discardIdlePositionMarketCloseModal();
	useGlobalModalStore.setState({ modal: null });
}

export function discardPositionMarketCloseModal(): void {
	const session = getPositionMarketCloseModal();
	if (!session) return;
	const actions = getPositionMarketCloseActions();
	actions.updatePhase(session.sessionId, "reconciling");
	actions.close(session.sessionId);
}
