import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { STORAGE_KEYS } from "@/config/app";
import { type LimitTif, ORDER_TYPES, type OrderType, SCALE_SKEW_DEFAULT } from "@/config/trade";
import type { TwapDurationDraft } from "@/domain/trade/twap-details";
import { getAgentDraftBridge } from "@/lib/agents/order-draft-bridge";
import { createValidatedStorage } from "@/lib/storage/validated-storage";
import { canUseTpSl, isScaleOrderType, isTriggerOrderType } from "@/lib/trade/order-types";
import type { Side, SizeMode } from "@/lib/trade/types";
import { z } from "@/lib/zod";

interface PersistedState {
	side: Side;
	orderType: OrderType;
	sizeMode: SizeMode;
}

export type TpSlReturnUnit = "roe" | "collateral";
export type TpSlKind = "tp" | "sl";

export interface TpSlReturnUnitDraft {
	contextKey: string;
	unit: TpSlReturnUnit;
}

export interface TpSlReturnDraft {
	editorId?: string;
	contextKey: string;
	value: string;
	intermediateErrorRevealed: boolean;
}

export interface OrderSizeSource {
	context: string;
	baseSize: string;
}

interface FormState {
	sizeSource: OrderSizeSource | null;
	size: string;
	limitPrice: string;
	triggerPrice: string;
	scaleStart: string;
	scaleEnd: string;
	/** `null` while the field is empty; a typed 0 stays 0 so it keeps its range feedback. */
	scaleLevels: number | null;
	scaleSkew: string;
	twapMinutes: number;
	twapDurationDraft: TwapDurationDraft | null;
	twapRandomize: boolean;
	twapAdvancedEnabled: boolean;
	twapTriggerPrice: string;
	twapStopPrice: string;
	reduceOnly: boolean;
	tpSlEnabled: boolean;
	tpPrice: string;
	slPrice: string;
	tpReturnInvalid: boolean;
	slReturnInvalid: boolean;
	tpReturnUnit: TpSlReturnUnitDraft | null;
	slReturnUnit: TpSlReturnUnitDraft | null;
	tpReturnDraft: TpSlReturnDraft | null;
	slReturnDraft: TpSlReturnDraft | null;
	tpSlReturnContext: string | null;
	tif: LimitTif;
}

export interface OrderEntryDraftResetToken {
	marketIdentity: string | null;
	draftRevision: number;
}

interface OrderEntryActions {
	setSide: (side: Side) => void;
	setOrderType: (orderType: OrderType) => void;
	setSizeMode: (mode: SizeMode) => void;
	toggleSizeMode: () => void;

	setSize: (size: string) => void;
	setSizeSelection: (size: string, source: OrderSizeSource, mode?: SizeMode) => void;
	setLimitPrice: (price: string) => void;
	setLimitPriceFromPrefill: (identity: string, price: string) => void;
	setLimitPriceFromUser: (identity: string, price: string) => void;
	setTriggerPrice: (price: string) => void;
	setScaleStart: (price: string) => void;
	setScaleEnd: (price: string) => void;
	setScaleLevels: (levels: number | null) => void;
	setScaleSkew: (skew: string) => void;
	setTwapMinutes: (minutes: number) => void;
	setTwapDurationDraft: (draft: TwapDurationDraft | null) => void;
	setTwapRandomize: (randomize: boolean) => void;
	setTwapAdvancedEnabled: (enabled: boolean) => void;
	setTwapTriggerPrice: (price: string) => void;
	setTwapStopPrice: (price: string) => void;
	setReduceOnly: (reduceOnly: boolean) => void;
	setTpSlEnabled: (enabled: boolean) => void;
	setTpPrice: (price: string) => void;
	setSlPrice: (price: string) => void;
	setTpReturnInvalid: (invalid: boolean) => void;
	setSlReturnInvalid: (invalid: boolean) => void;
	setTpSlReturnUnit: (kind: TpSlKind, unit: TpSlReturnUnitDraft | null) => void;
	setTpSlReturnDraft: (kind: TpSlKind, draft: TpSlReturnDraft | null) => void;
	claimTpSlReturnContext: (contextKey: string) => void;
	releaseTpSlReturnDrafts: () => void;
	setTif: (tif: LimitTif) => void;

	resetForm: () => void;
	/** The reset that starts a move to another market: an AI draft it ends says why. */
	resetFormForMarketChange: () => void;
	markDraftEdited: () => void;
	resetFormForMarket: (identity: string) => void;
	resetFormIfCurrent: (token: OrderEntryDraftResetToken) => boolean;
	resetPrices: () => void;

	/** Writes an AI draft into the form and marks the form as filled from that opening of the link (`source`). */
	fillOrderForm: (fill: OrderFormFill, source: string) => void;
}

interface OrderEntryFormStore extends FormState {
	marketIdentity: string | null;
	draftRevision: number;
	limitPricePrefillIdentity: string | null;
	/** The limit price the mid prefill wrote, so a prefilled price does not count as the user's input. */
	limitPricePrefillValue: string | null;
	/** Counts resets of the whole form and market changes, so an AI draft can tell the form it filled is gone. */
	formGeneration: number;
	/**
	 * The opening of an order link whose AI draft filled this form, until the form is reset or moves to another market;
	 * the user's edits keep it. Not persisted: it lives exactly as long as the form it marks.
	 */
	agentDraftSource: string | null;
	actions: OrderEntryActions;
}

const DEFAULT_PERSISTED: PersistedState = {
	side: "buy",
	orderType: "market",
	sizeMode: "base",
};

const DEFAULT_FORM: FormState = {
	sizeSource: null,
	size: "",
	limitPrice: "",
	triggerPrice: "",
	scaleStart: "",
	scaleEnd: "",
	scaleLevels: 4,
	scaleSkew: String(SCALE_SKEW_DEFAULT),
	twapMinutes: 30,
	twapDurationDraft: null,
	twapRandomize: true,
	twapAdvancedEnabled: false,
	twapTriggerPrice: "",
	twapStopPrice: "",
	reduceOnly: false,
	tpSlEnabled: false,
	tpPrice: "",
	slPrice: "",
	tpReturnInvalid: false,
	slReturnInvalid: false,
	tpReturnUnit: null,
	slReturnUnit: null,
	tpReturnDraft: null,
	slReturnDraft: null,
	tpSlReturnContext: null,
	tif: "Gtc",
};

/** The order-form values an AI draft writes. */
export interface OrderFormFill {
	side: Side;
	orderType: "market" | "limit";
	sizeMode: SizeMode;
	size: string;
	limitPrice: string;
	tif: LimitTif;
	reduceOnly: boolean;
	tpSlEnabled: boolean;
	tpPrice: string;
	slPrice: string;
}

/**
 * How filling an AI draft treats each form field: `replaced` fields return to their default (or take the draft's
 * value), `kept` ones keep the user's choice. A replaced field that differs from its reset (and prefilled) value is
 * the user's input, which a draft does not overwrite without Fill in. Every field is listed, so a new one does not
 * compile until it is classified.
 */
const FORM_FILL_FIELDS = {
	sizeSource: "replaced",
	size: "replaced",
	limitPrice: "replaced",
	triggerPrice: "replaced",
	scaleStart: "replaced",
	scaleEnd: "replaced",
	scaleLevels: "replaced",
	scaleSkew: "replaced",
	twapMinutes: "replaced",
	twapDurationDraft: "replaced",
	twapRandomize: "replaced",
	twapAdvancedEnabled: "replaced",
	twapTriggerPrice: "replaced",
	twapStopPrice: "replaced",
	reduceOnly: "replaced",
	tpSlEnabled: "replaced",
	tpPrice: "replaced",
	slPrice: "replaced",
	tpReturnInvalid: "replaced",
	slReturnInvalid: "replaced",
	tpReturnUnit: "kept",
	slReturnUnit: "kept",
	tpReturnDraft: "replaced",
	slReturnDraft: "replaced",
	tpSlReturnContext: "kept",
	tif: "replaced",
} as const satisfies Record<keyof FormState, "replaced" | "kept">;

const REPLACED_FORM_FIELDS = (Object.keys(FORM_FILL_FIELDS) as (keyof FormState)[]).filter(
	(field) => FORM_FILL_FIELDS[field] === "replaced",
);

function isSameFormValue(left: unknown, right: unknown): boolean {
	return Object.is(left, right) || JSON.stringify(left) === JSON.stringify(right);
}

const CLEARED_TP_SL_RETURN_DRAFTS = {
	tpReturnUnit: null,
	slReturnUnit: null,
	tpReturnDraft: null,
	slReturnDraft: null,
} as const;

const orderEntrySchema = z.object({
	state: z.object({
		side: z.enum(["buy", "sell"]).optional(),
		orderType: z.enum(ORDER_TYPES).optional(),
		sizeMode: z.enum(["base", "quote"]).optional(),
	}),
});

const validatedStorage = createValidatedStorage(orderEntrySchema, "order entry");

// Keep the persisted preferences in their own store. Zustand's persist middleware
// writes after every set(), even when partialize() drops the changed field. Keeping
// transient form input out of this store prevents pointer/input events from doing
// synchronous localStorage work while preserving the existing persisted payload.
const usePersistedOrderEntryStore = create<PersistedState>()(
	persist(() => ({ ...DEFAULT_PERSISTED }), {
		name: STORAGE_KEYS.ORDER_ENTRY,
		version: 2,
		storage: createJSONStorage(() => validatedStorage),
		partialize: (state) => ({
			side: state.side,
			orderType: state.orderType,
			sizeMode: state.sizeMode,
		}),
		merge: (persisted, current) => ({
			...current,
			...DEFAULT_PERSISTED,
			...(persisted as Partial<PersistedState>),
		}),
	}),
);

const useOrderEntryFormStore = create<OrderEntryFormStore>()((rawSet) => {
	type Patch = Partial<Omit<OrderEntryFormStore, "actions">>;
	function set(patch: Patch | ((state: OrderEntryFormStore) => Patch)) {
		rawSet((state) => {
			const next = typeof patch === "function" ? patch(state) : patch;
			if (!Object.entries(next).some(([key, value]) => !Object.is(state[key as keyof OrderEntryFormStore], value)))
				return state;
			return { ...next, draftRevision: state.draftRevision + 1 };
		});
	}
	function setPreferences(patch: Partial<PersistedState>) {
		const previous = usePersistedOrderEntryStore.getState();
		if (!Object.entries(patch).some(([key, value]) => previous[key as keyof PersistedState] !== value)) return;
		rawSet((state) => ({ sizeSource: null, draftRevision: state.draftRevision + 1 }));
		usePersistedOrderEntryStore.setState(patch);
	}
	function resetForm(cause: "reset" | "market") {
		const source = useOrderEntryFormStore.getState().agentDraftSource;
		rawSet((state) => ({
			...DEFAULT_FORM,
			limitPricePrefillValue: null,
			agentDraftSource: null,
			draftRevision: state.draftRevision + 1,
			formGeneration: state.formGeneration + 1,
		}));
		getAgentDraftBridge()?.endOnFormReset(cause, source);
	}
	return {
		...DEFAULT_FORM,
		marketIdentity: null,
		draftRevision: 0,
		limitPricePrefillIdentity: null,
		limitPricePrefillValue: null,
		formGeneration: 0,
		agentDraftSource: null,

		actions: {
			setSide: (side) => {
				if (usePersistedOrderEntryStore.getState().side === side) return;
				set({ tpReturnInvalid: false, slReturnInvalid: false, tpReturnDraft: null, slReturnDraft: null });
				setPreferences({ side });
			},

			setOrderType: (orderType) => {
				const isTrigger = isTriggerOrderType(orderType);
				const isScale = isScaleOrderType(orderType);
				const orderTypeChanged = usePersistedOrderEntryStore.getState().orderType !== orderType;

				set((state) => {
					const needsTifReset = isScale && state.tif === "Ioc";
					return {
						// Only an explicit type change starts another prefill opportunity;
						// surface visibility and remounts keep the current consumption.
						limitPricePrefillIdentity: orderTypeChanged ? null : state.limitPricePrefillIdentity,
						tpSlEnabled: isTrigger ? false : state.tpSlEnabled,
						tpReturnInvalid: isTrigger ? false : state.tpReturnInvalid,
						slReturnInvalid: isTrigger ? false : state.slReturnInvalid,
						...(canUseTpSl(orderType) ? null : CLEARED_TP_SL_RETURN_DRAFTS),
						tif: needsTifReset ? "Gtc" : state.tif,
					};
				});
				setPreferences({ orderType });
			},

			setSizeMode: (sizeMode) => setPreferences({ sizeMode }),

			toggleSizeMode: () => {
				const { sizeMode } = usePersistedOrderEntryStore.getState();
				setPreferences({ sizeMode: sizeMode === "base" ? "quote" : "base" });
			},

			setSize: (size) => set({ size, sizeSource: null }),
			setSizeSelection: (size, sizeSource, mode) => {
				if (mode) setPreferences({ sizeMode: mode });
				set({ size, sizeSource });
			},
			setLimitPrice: (limitPrice) => set({ limitPrice, sizeSource: null, limitPricePrefillValue: null }),
			setLimitPriceFromPrefill: (identity, limitPrice) =>
				set((state) => {
					if (state.limitPricePrefillIdentity === identity) return state;
					return {
						limitPrice: state.limitPrice === "" ? limitPrice : state.limitPrice,
						limitPricePrefillIdentity: identity,
						limitPricePrefillValue: state.limitPrice === "" ? limitPrice : state.limitPricePrefillValue,
					};
				}),
			setLimitPriceFromUser: (identity, limitPrice) =>
				set({
					limitPrice,
					sizeSource: null,
					limitPricePrefillIdentity: identity,
					limitPricePrefillValue: null,
				}),
			setTriggerPrice: (triggerPrice) => set({ triggerPrice }),
			setScaleStart: (scaleStart) => set({ scaleStart }),
			setScaleEnd: (scaleEnd) => set({ scaleEnd }),
			setScaleLevels: (scaleLevels) => set({ scaleLevels }),
			setScaleSkew: (scaleSkew) => set({ scaleSkew }),
			setTwapMinutes: (twapMinutes) => set({ twapMinutes, twapDurationDraft: null }),
			setTwapDurationDraft: (twapDurationDraft) => set({ twapDurationDraft }),
			setTwapRandomize: (twapRandomize) => set({ twapRandomize }),
			setTwapAdvancedEnabled: (twapAdvancedEnabled) => set({ twapAdvancedEnabled }),
			setTwapTriggerPrice: (twapTriggerPrice) => set({ twapTriggerPrice }),
			setTwapStopPrice: (twapStopPrice) => set({ twapStopPrice }),
			// As on the official terminal, checking Reduce Only clears TP/SL and checking TP/SL clears Reduce Only:
			// attached TP/SL children are sized for the parent's fill and cannot protect what a reduce-only parent leaves.
			setReduceOnly: (reduceOnly) =>
				set((state) => ({
					reduceOnly,
					sizeSource: null,
					tpSlEnabled: reduceOnly ? false : state.tpSlEnabled,
					tpReturnInvalid: reduceOnly ? false : state.tpReturnInvalid,
					slReturnInvalid: reduceOnly ? false : state.slReturnInvalid,
					...(reduceOnly && state.tpSlEnabled ? CLEARED_TP_SL_RETURN_DRAFTS : null),
				})),
			setTpSlEnabled: (tpSlEnabled) =>
				set((state) => ({
					tpSlEnabled,
					reduceOnly: tpSlEnabled ? false : state.reduceOnly,
					sizeSource: tpSlEnabled && state.reduceOnly ? null : state.sizeSource,
					tpReturnInvalid: tpSlEnabled ? state.tpReturnInvalid : false,
					slReturnInvalid: tpSlEnabled ? state.slReturnInvalid : false,
					...(!tpSlEnabled && state.tpSlEnabled ? CLEARED_TP_SL_RETURN_DRAFTS : null),
				})),
			setTpPrice: (tpPrice) => set({ tpPrice, tpReturnInvalid: false }),
			setSlPrice: (slPrice) => set({ slPrice, slReturnInvalid: false }),
			setTpReturnInvalid: (tpReturnInvalid) => set({ tpReturnInvalid }),
			setSlReturnInvalid: (slReturnInvalid) => set({ slReturnInvalid }),
			setTpSlReturnUnit: (kind, unit) => set(kind === "tp" ? { tpReturnUnit: unit } : { slReturnUnit: unit }),
			setTpSlReturnDraft: (kind, draft) => set(kind === "tp" ? { tpReturnDraft: draft } : { slReturnDraft: draft }),
			// Not an edit: a responsive remount claims the same context and keeps the drafts, any other context drops them.
			claimTpSlReturnContext: (tpSlReturnContext) =>
				rawSet((state) =>
					state.tpSlReturnContext === tpSlReturnContext ? state : { tpSlReturnContext, ...CLEARED_TP_SL_RETURN_DRAFTS },
				),
			// The trading page owns the drafts: they outlive its desktop/phone swap, not the page itself.
			releaseTpSlReturnDrafts: () => rawSet({ tpSlReturnContext: null, ...CLEARED_TP_SL_RETURN_DRAFTS }),
			setTif: (tif) => set({ tif }),

			resetForm: () => resetForm("reset"),
			resetFormForMarketChange: () => resetForm("market"),
			markDraftEdited: () => rawSet((state) => ({ draftRevision: state.draftRevision + 1 })),
			resetFormForMarket: (marketIdentity) => {
				const current = useOrderEntryFormStore.getState();
				if (current.marketIdentity === marketIdentity) return;
				const source = current.agentDraftSource;
				set((state) => ({
					...DEFAULT_FORM,
					marketIdentity,
					limitPricePrefillIdentity: null,
					limitPricePrefillValue: null,
					agentDraftSource: null,
					formGeneration: state.formGeneration + 1,
				}));
				getAgentDraftBridge()?.endOnFormReset("market", source);
			},
			resetFormIfCurrent: (token) => {
				let reset = false;
				rawSet((state) => {
					if (state.marketIdentity !== token.marketIdentity || state.draftRevision !== token.draftRevision)
						return state;
					reset = true;
					return {
						...DEFAULT_FORM,
						limitPricePrefillValue: null,
						agentDraftSource: null,
						draftRevision: state.draftRevision + 1,
					};
				});
				return reset;
			},

			resetPrices: () =>
				set({
					limitPrice: "",
					limitPricePrefillValue: null,
					triggerPrice: "",
					scaleStart: "",
					scaleEnd: "",
					twapTriggerPrice: "",
					twapStopPrice: "",
					tpPrice: "",
					slPrice: "",
					tpReturnInvalid: false,
					slReturnInvalid: false,
					tpReturnDraft: null,
					slReturnDraft: null,
				}),

			fillOrderForm: (fill, source) => {
				usePersistedOrderEntryStore.setState({ side: fill.side, orderType: fill.orderType, sizeMode: fill.sizeMode });
				rawSet((state) => {
					const next: Partial<FormState> = {};
					for (const field of REPLACED_FORM_FIELDS) Object.assign(next, { [field]: DEFAULT_FORM[field] });
					return {
						...next,
						size: fill.size,
						limitPrice: fill.limitPrice,
						tif: fill.tif,
						reduceOnly: fill.reduceOnly,
						tpSlEnabled: fill.tpSlEnabled,
						tpPrice: fill.tpPrice,
						slPrice: fill.slPrice,
						limitPricePrefillIdentity: state.limitPricePrefillIdentity,
						limitPricePrefillValue: null,
						agentDraftSource: source,
						draftRevision: state.draftRevision + 1,
					};
				});
			},
		},
	};
});

/** The preferences and every form field, as an AI draft host reads them. */
export type OrderEntryFormSnapshot = PersistedState & FormState & { limitPricePrefillValue: string | null };

export function getOrderEntryFormSnapshot(): OrderEntryFormSnapshot {
	const {
		actions: _actions,
		marketIdentity: _identity,
		draftRevision: _revision,
		limitPricePrefillIdentity: _prefill,
		formGeneration: _generation,
		agentDraftSource: _source,
		...form
	} = useOrderEntryFormStore.getState();
	const { side, orderType, sizeMode } = usePersistedOrderEntryStore.getState();
	return { side, orderType, sizeMode, ...form };
}

/**
 * Whether the form holds something the user entered that filling a draft would replace: a replaced field that differs
 * from its value after a reset, where the limit price may also equal what the mid prefill wrote. The remembered side,
 * order type and size unit are preferences, not input.
 */
export function hasUserOrderInput(): boolean {
	const form = useOrderEntryFormStore.getState();
	return REPLACED_FORM_FIELDS.some((field) => {
		if (field === "limitPrice" && form.limitPrice === form.limitPricePrefillValue) return false;
		return !isSameFormValue(form[field], DEFAULT_FORM[field]);
	});
}

/** The preferences and every field a fill replaces, to tell later whether the form still holds what was filled. */
export function getOrderFormFillSignature(): string {
	const form = useOrderEntryFormStore.getState();
	const { side, orderType, sizeMode } = usePersistedOrderEntryStore.getState();
	return JSON.stringify([side, orderType, sizeMode, ...REPLACED_FORM_FIELDS.map((field) => form[field])]);
}

/** Subscribes to every form or preference change, for a draft host that compares the form with the draft. */
export function subscribeOrderEntryForm(listener: () => void): () => void {
	const unsubscribeForm = useOrderEntryFormStore.subscribe(listener);
	const unsubscribePreferences = usePersistedOrderEntryStore.subscribe(listener);
	return () => {
		unsubscribeForm();
		unsubscribePreferences();
	};
}

/** The opening of an order link whose AI draft filled the form (see `agentDraftSource`), or `null`. */
export function getOrderFormAgentSource(): string | null {
	return useOrderEntryFormStore.getState().agentDraftSource;
}

export function useOrderFormAgentSource(): string | null {
	return useOrderEntryFormStore((state) => state.agentDraftSource);
}

/** The form's generation: it changes when the whole form is reset or moves to another market, nowhere else. */
export function getOrderFormGeneration(): number {
	return useOrderEntryFormStore.getState().formGeneration;
}

export function getOrderEntryDraftResetToken(): OrderEntryDraftResetToken {
	const { marketIdentity, draftRevision } = useOrderEntryFormStore.getState();
	return { marketIdentity, draftRevision };
}

export function useOrderFormGeneration() {
	return useOrderEntryFormStore((state) => state.formGeneration);
}

export function useOrderEntryMarketIdentity() {
	return useOrderEntryFormStore((state) => state.marketIdentity);
}

export function useOrderSide() {
	return usePersistedOrderEntryStore((s) => s.side);
}
export function useOrderType() {
	return usePersistedOrderEntryStore((s) => s.orderType);
}
export function useSizeMode() {
	return usePersistedOrderEntryStore((s) => s.sizeMode);
}
export function useReduceOnly() {
	return useOrderEntryFormStore((s) => s.reduceOnly);
}

export function useOrderSize() {
	return useOrderEntryFormStore((s) => s.size);
}
export function useLimitPrice() {
	return useOrderEntryFormStore((s) => s.limitPrice);
}
export function useTriggerPrice() {
	return useOrderEntryFormStore((s) => s.triggerPrice);
}

export function useScaleStart() {
	return useOrderEntryFormStore((s) => s.scaleStart);
}
export function useScaleEnd() {
	return useOrderEntryFormStore((s) => s.scaleEnd);
}
export function useScaleLevels() {
	return useOrderEntryFormStore((s) => s.scaleLevels);
}
export function useScaleSkew() {
	return useOrderEntryFormStore((s) => s.scaleSkew);
}

export function useTwapMinutes() {
	return useOrderEntryFormStore((s) => s.twapMinutes);
}
export function useTwapDurationDraft() {
	return useOrderEntryFormStore((s) => s.twapDurationDraft);
}
export function useTwapRandomize() {
	return useOrderEntryFormStore((s) => s.twapRandomize);
}
export function useTwapAdvancedEnabled() {
	return useOrderEntryFormStore((s) => s.twapAdvancedEnabled);
}
export function useTwapTriggerPrice() {
	return useOrderEntryFormStore((s) => s.twapTriggerPrice);
}
export function useTwapStopPrice() {
	return useOrderEntryFormStore((s) => s.twapStopPrice);
}

export function useTpSlEnabled() {
	return useOrderEntryFormStore((s) => s.tpSlEnabled);
}
export function useTpPrice() {
	return useOrderEntryFormStore((s) => s.tpPrice);
}
export function useSlPrice() {
	return useOrderEntryFormStore((s) => s.slPrice);
}
export function useTpReturnInvalid() {
	return useOrderEntryFormStore((s) => s.tpReturnInvalid);
}
export function useSlReturnInvalid() {
	return useOrderEntryFormStore((s) => s.slReturnInvalid);
}
export function useTpSlReturnInvalid() {
	return useOrderEntryFormStore((s) => s.tpReturnInvalid || s.slReturnInvalid);
}

export function useTpSlReturnUnit(kind: TpSlKind) {
	return useOrderEntryFormStore((s) => (kind === "tp" ? s.tpReturnUnit : s.slReturnUnit));
}
export function useTpSlReturnDraft(kind: TpSlKind) {
	return useOrderEntryFormStore((s) => (kind === "tp" ? s.tpReturnDraft : s.slReturnDraft));
}

export function useTif() {
	return useOrderEntryFormStore((s) => s.tif);
}

export function useOrderEntryActions() {
	return useOrderEntryFormStore((s) => s.actions);
}

export const useOrderSizeSource = () => useOrderEntryFormStore((state) => state.sizeSource);
