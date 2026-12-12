import { useLingui } from "@lingui/react/macro";
import { useEffect, useId } from "react";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { getTpSlPriceErrors, normalizeTpSlPrice } from "@/domain/trade/tpsl-price-validation";
import { szDecimalsToPriceDecimals } from "@/lib/format";
import { isPositive, toBig } from "@/lib/trade/numbers";
import {
	calculateEstimatedPnlExact,
	calculateRoeMagnitudeFromPriceExact,
	calculateSlPriceFromRoe,
	calculateTargetPriceFromPnl,
	calculateTpPriceFromRoe,
	validateSlPrice,
	validateTpPrice,
} from "@/lib/trade/tpsl";
import {
	type TpSlKind,
	type TpSlReturnDraft,
	type TpSlReturnUnit,
	useOrderEntryActions,
	useOrderSide,
	useSlPrice,
	useSlReturnInvalid,
	useTpPrice,
	useTpReturnInvalid,
	useTpSlReturnDraft,
	useTpSlReturnUnit,
} from "@/stores/use-order-entry-store";
import { TpSlSection } from "./tp-sl-section";

interface Props {
	assetId: number | null;
	marketId: string | null;
	referencePrice: number;
	size: number;
	szDecimals: number;
	disabled: boolean;
	quoteSymbol: string | null;
	leverage?: number;
	mobileTouchSafe?: boolean;
	showValidation?: boolean;
}

type ReturnDraftState = "inactive" | "empty" | "intermediate" | "valid" | "unrepresentable";

interface SyncLinkedPriceParams {
	draft: string | null;
	target: string | null | undefined;
	currentPrice: string;
	invalid: boolean;
	setPrice: (price: string) => void;
	setInvalid: (invalid: boolean) => void;
}

function syncLinkedPrice({ draft, target, currentPrice, invalid, setPrice, setInvalid }: SyncLinkedPriceParams) {
	if (draft === null) return;
	if (target === null || target === undefined) {
		if (currentPrice !== "") setPrice("");
		setInvalid(invalid);
		return;
	}
	if (!toBig(currentPrice)?.eq(target)) setPrice(target);
	setInvalid(false);
}

function getReturnDraftState(draft: string | null, target: string | null | undefined): ReturnDraftState {
	if (draft === null) return "inactive";
	if (draft === "") return "empty";
	if (/^\d*\.?\d*$/.test(draft) && !(toBig(draft)?.gt(0) ?? false)) return "intermediate";
	return target === null ? "unrepresentable" : "valid";
}

export function TradeFormTpSl(props: Props) {
	const side = useOrderSide();
	const returnContextKey = [props.marketId ?? "", side, props.quoteSymbol ?? ""].join("|");
	const unitContextKey = [props.marketId ?? "", props.quoteSymbol ?? ""].join("|");
	const { claimTpSlReturnContext } = useOrderEntryActions();
	useEffect(() => {
		claimTpSlReturnContext(unitContextKey);
	}, [claimTpSlReturnContext, unitContextKey]);
	return (
		<TradeFormTpSlFields
			key={unitContextKey}
			{...props}
			side={side}
			returnContextKey={returnContextKey}
			unitContextKey={unitContextKey}
		/>
	);
}

function TradeFormTpSlFields({
	assetId,
	referencePrice,
	size,
	szDecimals,
	disabled,
	quoteSymbol,
	leverage,
	mobileTouchSafe,
	showValidation = true,
	side,
	returnContextKey,
	unitContextKey,
}: Props & { side: "buy" | "sell"; returnContextKey: string; unitContextKey: string }) {
	const { t } = useLingui();
	const tpPriceInput = useTpPrice();
	const slPriceInput = useSlPrice();
	const tpReturnInvalid = useTpReturnInvalid();
	const slReturnInvalid = useSlReturnInvalid();
	const { setTpPrice, setSlPrice, setTpReturnInvalid, setSlReturnInvalid, setTpSlReturnUnit, setTpSlReturnDraft } =
		useOrderEntryActions();
	const tpUnitDraft = useTpSlReturnUnit("tp");
	const slUnitDraft = useTpSlReturnUnit("sl");
	const tpReturnDraft = useTpSlReturnDraft("tp");
	const slReturnDraft = useTpSlReturnDraft("sl");
	// A remount restores the text, not the old field's editing session. Keep the
	// committed trigger authoritative even if size or the mark changes before paint.
	const editorId = useId();

	const tpUnit: TpSlReturnUnit = tpUnitDraft?.contextKey === unitContextKey ? tpUnitDraft.unit : "roe";
	const slUnit: TpSlReturnUnit = slUnitDraft?.contextKey === unitContextKey ? slUnitDraft.unit : "roe";
	const tpIntermediateErrorRevealed =
		isCurrentDraft(tpReturnDraft) && (tpReturnDraft.intermediateErrorRevealed || tpReturnDraft.editorId !== editorId);
	const slIntermediateErrorRevealed =
		isCurrentDraft(slReturnDraft) && (slReturnDraft.intermediateErrorRevealed || slReturnDraft.editorId !== editorId);

	function isCurrentDraft(draft: TpSlReturnDraft | null): draft is TpSlReturnDraft {
		return draft?.contextKey === returnContextKey;
	}

	function setReturnDraft(kind: TpSlKind, value: string | null) {
		setTpSlReturnDraft(
			kind,
			value === null ? null : { editorId, contextKey: returnContextKey, value, intermediateErrorRevealed: false },
		);
	}

	function endInvalidEdit(kind: TpSlKind) {
		const draft = kind === "tp" ? tpReturnDraft : slReturnDraft;
		if (!isCurrentDraft(draft) || draft.intermediateErrorRevealed) return;
		// An invalid value must not silently become a trigger on a later market tick.
		setTpSlReturnDraft(kind, { ...draft, editorId: undefined, intermediateErrorRevealed: true });
	}

	const priceDecimals = szDecimalsToPriceDecimals(szDecimals);
	const normalizedReferencePrice = normalizePrice(referencePrice);
	const priceErrors = getTpSlPriceErrors({
		assetId,
		szDecimals,
		referencePrice,
		tpPrice: tpPriceInput,
		slPrice: slPriceInput,
		side,
	});

	function normalizePrice(value: string | number | null): string | null {
		return normalizeTpSlPrice(value, { assetId, szDecimals });
	}

	function getUnit(kind: TpSlKind): TpSlReturnUnit {
		return kind === "tp" ? tpUnit : slUnit;
	}

	function getUnitLabel(kind: TpSlKind): string {
		if (getUnit(kind) === "roe") return "%";
		return quoteSymbol === DEFAULT_QUOTE_TOKEN ? "$" : (quoteSymbol ?? "");
	}

	function canLinkReturn(kind: TpSlKind): boolean {
		if (normalizedReferencePrice === null) return false;
		if (getUnit(kind) === "roe") return isPositive(leverage);
		return quoteSymbol !== null && isPositive(size);
	}

	function isDirectionValid(kind: TpSlKind, price: string): boolean {
		const normalizedPrice = normalizePrice(price);
		if (normalizedReferencePrice === null || normalizedPrice === null) return false;
		if (kind === "tp") return validateTpPrice(normalizedReferencePrice, normalizedPrice, side);
		return validateSlPrice(normalizedReferencePrice, normalizedPrice, side);
	}

	function formatReturnMagnitude(value: string | number | null, fractionDigits: number): string {
		const parsed = toBig(value)?.abs();
		if (!parsed?.gt(0)) return "";
		const rounded = parsed.round(fractionDigits);
		return rounded.gt(0) ? rounded.toString() : parsed.toFixed();
	}

	function getReturnValue(kind: TpSlKind): string {
		const draft = kind === "tp" ? tpDraftValue : slDraftValue;
		if (draft !== null) return draft;
		const price = kind === "tp" ? tpPriceInput : slPriceInput;
		const normalizedPrice = normalizePrice(price);
		if (normalizedReferencePrice === null || normalizedPrice === null || !isDirectionValid(kind, price)) return "";
		if (getUnit(kind) === "roe") {
			return formatReturnMagnitude(
				calculateRoeMagnitudeFromPriceExact(normalizedReferencePrice, normalizedPrice, side, kind, leverage),
				2,
			);
		}
		return formatReturnMagnitude(
			calculateEstimatedPnlExact({ referencePrice: normalizedReferencePrice, side, size }, normalizedPrice),
			2,
		);
	}

	function priceFromReturn(kind: TpSlKind, magnitude: string): string | null {
		if (normalizedReferencePrice === null) return null;
		let target: string | null;
		if (getUnit(kind) === "roe") {
			const fromRoe = kind === "tp" ? calculateTpPriceFromRoe : calculateSlPriceFromRoe;
			target = fromRoe(normalizedReferencePrice, side, magnitude, leverage, priceDecimals);
		} else {
			target = calculateTargetPriceFromPnl(normalizedReferencePrice, side, size, magnitude, kind, priceDecimals);
		}
		const normalizedTarget = normalizePrice(target);
		if (normalizedTarget === null || toBig(normalizedTarget)?.eq(normalizedReferencePrice)) return null;
		if (kind === "tp" && !validateTpPrice(normalizedReferencePrice, normalizedTarget, side)) return null;
		if (kind === "sl" && !validateSlPrice(normalizedReferencePrice, normalizedTarget, side)) return null;
		return toBig(target)?.eq(normalizedTarget) ? target : normalizedTarget;
	}

	function getDraftTarget(kind: TpSlKind, draft: string | null): string | null | undefined {
		if (draft === null) return undefined;
		if (!/^\d*\.?\d*$/.test(draft)) return null;
		const magnitude = toBig(draft);
		if (!magnitude?.gt(0)) return null;
		return priceFromReturn(kind, magnitude.toString());
	}

	function resolveDraft(kind: TpSlKind, draft: TpSlReturnDraft | null, price: string) {
		if (!isCurrentDraft(draft)) return { value: null, target: undefined };
		const value = draft.value;
		if (draft.editorId === editorId) return { value, target: getDraftTarget(kind, value) };
		// Restored text may explain an existing price, but must never set a new one.
		if (!price) return { value, target: null };
		const target = getDraftTarget(kind, value);
		if (target && toBig(price)?.eq(target)) return { value, target: price };
		return { value: null, target: undefined };
	}

	const { value: tpDraftValue, target: tpDraftTarget } = resolveDraft("tp", tpReturnDraft, tpPriceInput);
	const { value: slDraftValue, target: slDraftTarget } = resolveDraft("sl", slReturnDraft, slPriceInput);
	const tpDraftState = getReturnDraftState(tpDraftValue, tpDraftTarget);
	const slDraftState = getReturnDraftState(slDraftValue, slDraftTarget);
	const tpReturnErrorVisible =
		tpDraftState === "unrepresentable" || (tpDraftState === "intermediate" && tpIntermediateErrorRevealed);
	const slReturnErrorVisible =
		slDraftState === "unrepresentable" || (slDraftState === "intermediate" && slIntermediateErrorRevealed);

	useEffect(() => {
		syncLinkedPrice({
			draft: tpDraftValue,
			target: tpDraftTarget,
			currentPrice: tpPriceInput,
			invalid: tpDraftState === "unrepresentable" || (tpDraftState === "intermediate" && tpIntermediateErrorRevealed),
			setPrice: setTpPrice,
			setInvalid: setTpReturnInvalid,
		});
		syncLinkedPrice({
			draft: slDraftValue,
			target: slDraftTarget,
			currentPrice: slPriceInput,
			invalid: slDraftState === "unrepresentable" || (slDraftState === "intermediate" && slIntermediateErrorRevealed),
			setPrice: setSlPrice,
			setInvalid: setSlReturnInvalid,
		});
	}, [
		tpDraftValue,
		tpDraftTarget,
		tpDraftState,
		tpPriceInput,
		tpIntermediateErrorRevealed,
		setTpPrice,
		setTpReturnInvalid,
		slDraftValue,
		slDraftTarget,
		slDraftState,
		slPriceInput,
		slIntermediateErrorRevealed,
		setSlPrice,
		setSlReturnInvalid,
	]);

	useEffect(
		() => () => {
			setTpReturnInvalid(false);
			setSlReturnInvalid(false);
		},
		[setTpReturnInvalid, setSlReturnInvalid],
	);

	function handleReturnChange(kind: TpSlKind, value: string) {
		const setPrice = kind === "tp" ? setTpPrice : setSlPrice;
		const setInvalid = kind === "tp" ? setTpReturnInvalid : setSlReturnInvalid;
		const currentPrice = kind === "tp" ? tpPriceInput : slPriceInput;
		const target = getDraftTarget(kind, value);
		const draftState = getReturnDraftState(value, target);
		setReturnDraft(kind, value);
		syncLinkedPrice({
			draft: value,
			target,
			currentPrice,
			invalid: draftState === "unrepresentable",
			setPrice,
			setInvalid,
		});
	}

	function handleReturnBlur(kind: TpSlKind) {
		const draftState = kind === "tp" ? tpDraftState : slDraftState;
		const returnInvalid = kind === "tp" ? tpReturnInvalid : slReturnInvalid;
		if (draftState === "intermediate") {
			(kind === "tp" ? setTpReturnInvalid : setSlReturnInvalid)(true);
			endInvalidEdit(kind);
			return;
		}
		if (returnInvalid) {
			endInvalidEdit(kind);
			return;
		}
		setReturnDraft(kind, null);
	}

	function handleUnitToggle(kind: TpSlKind) {
		const unit = getUnit(kind);
		if (unit === "roe" && quoteSymbol === null) return;
		setTpSlReturnUnit(kind, { contextKey: unitContextKey, unit: unit === "roe" ? "collateral" : "roe" });
		setReturnDraft(kind, null);
		(kind === "tp" ? setTpReturnInvalid : setSlReturnInvalid)(false);
	}

	function handleTpPriceChange(value: string) {
		setReturnDraft("tp", null);
		setTpPrice(value);
	}

	function handleSlPriceChange(value: string) {
		setReturnDraft("sl", null);
		setSlPrice(value);
	}

	function normalizeStoredPrice(kind: TpSlKind) {
		const value = kind === "tp" ? tpPriceInput : slPriceInput;
		const normalized = normalizePrice(value);
		if (normalized === null || toBig(normalized)?.eq(value)) return;
		if (kind === "tp") setTpPrice(normalized);
		else setSlPrice(normalized);
	}

	function getTpError(): string | null {
		if (!showValidation || !priceErrors.tp) return null;
		return side === "buy" ? t`TP must be above entry` : t`TP must be below entry`;
	}

	function getSlError(): string | null {
		if (!showValidation || !priceErrors.sl) return null;
		return side === "buy" ? t`SL must be below entry` : t`SL must be above entry`;
	}

	return (
		<TpSlSection
			framed
			side={side}
			referencePrice={normalizedReferencePrice ?? 0}
			size={size}
			szDecimals={szDecimals}
			tpPrice={tpPriceInput}
			slPrice={slPriceInput}
			onTpPriceChange={handleTpPriceChange}
			onSlPriceChange={handleSlPriceChange}
			onTpPriceBlur={() => normalizeStoredPrice("tp")}
			onSlPriceBlur={() => normalizeStoredPrice("sl")}
			tpError={getTpError()}
			slError={getSlError()}
			disabled={disabled}
			mobileTouchSafe={mobileTouchSafe}
			quoteSymbol={quoteSymbol}
			linkedReturnInputs={{
				unitLabel: getUnitLabel("tp"),
				onUnitToggle: () => handleUnitToggle("tp"),
				tp: {
					ariaLabel: t`Take profit return`,
					placeholder: t`Profit`,
					value: getReturnValue("tp"),
					error:
						showValidation && tpReturnInvalid && tpReturnErrorVisible && tpDraftValue !== null
							? t`Invalid amount`
							: null,
					unitLabel: getUnitLabel("tp"),
					onUnitToggle: () => handleUnitToggle("tp"),
					unitToggleDisabled: quoteSymbol === null && getUnit("tp") === "roe",
					disabled: disabled || !canLinkReturn("tp"),
					onBlur: () => handleReturnBlur("tp"),
					onChange: (value) => handleReturnChange("tp", value),
				},
				sl: {
					ariaLabel: t`Stop loss return`,
					placeholder: t`Loss`,
					value: getReturnValue("sl"),
					error:
						showValidation && slReturnInvalid && slReturnErrorVisible && slDraftValue !== null
							? t`Invalid amount`
							: null,
					unitLabel: getUnitLabel("sl"),
					onUnitToggle: () => handleUnitToggle("sl"),
					unitToggleDisabled: quoteSymbol === null && getUnit("sl") === "roe",
					disabled: disabled || !canLinkReturn("sl"),
					onBlur: () => handleReturnBlur("sl"),
					onChange: (value) => handleReturnChange("sl", value),
				},
			}}
		/>
	);
}
