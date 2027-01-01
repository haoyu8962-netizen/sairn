/**
 * String-based numeric input for the trade UI.
 *
 * This does NOT use `NumberInput` from `@sairn/ui`. The package primitive
 * exposes a `number | null` value via `onValueChange` (built on @base-ui NumberField)
 * and wraps the input in `Field.Root` with label/hint/error slots. The tradebox
 * callers (size/price/TP/SL/leverage/trigger inputs) keep Hyperliquid price/size
 * strings end-to-end: API returns strings with exact decimals, they flow through
 * `onChange(string)` unchanged, are validated for decimal limits, and converted to
 * `Big()` only when math is required. Converting to `number` here would lose
 * precision (HL's sz/px can have up to 8 decimals). See `rules/hyperliquid.md`.
 *
 * The synthetic change event below enables the ArrowUp/ArrowDown keyboard stepper
 * without rewriting every caller's `onChange(e)` handler.
 */
import { Input as BaseInput } from "@base-ui/react/input";
import { i18n } from "@lingui/core";
import Big from "big.js";
import type * as React from "react";
import { useCallback, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { normalizeDecimalInputEvent } from "@/components/ui/decimal-input-event";
import { cn } from "@/lib/cn";
import { normalizeDecimalInput } from "@/lib/format";
import { labelTypographyClass } from "./field-label";
import { getInputClassName, type InputSize } from "./input";

/**
 * Validates numeric input string format.
 * Pattern breakdown:
 *   ^        - start of string
 *   -?       - optional minus sign (only if allowNegative)
 *   \d*      - zero or more digits before decimal
 *   \.?      - optional decimal point (only if allowDecimals)
 *   \d*      - zero or more digits after decimal
 *   $        - end of string
 */
function isValidNumberFormat(value: string, allowDecimals: boolean, allowNegative: boolean): boolean {
	const pattern = allowDecimals
		? allowNegative
			? /^-?\d*\.?\d*$/
			: /^\d*\.?\d*$/
		: allowNegative
			? /^-?\d*$/
			: /^\d*$/;
	return pattern.test(value);
}

function exceedsDecimalLimit(value: string, maxDecimals: number | undefined): boolean {
	if (maxDecimals === undefined) return false;
	const dotIndex = value.indexOf(".");
	return dotIndex !== -1 && value.length - dotIndex - 1 > maxDecimals;
}

function parseBigOrNull(value: string | number): Big | null {
	try {
		return new Big(String(value));
	} catch {
		return null;
	}
}

function roundLikeMath(value: Big): Big {
	const integer = value.round(0, Big.roundDown);
	const fraction = value.minus(integer).abs();

	if (value.gte(0)) return fraction.gte("0.5") ? integer.plus(1) : integer;
	return fraction.gt("0.5") ? integer.minus(1) : integer;
}

const SUFFIX_GAP_PX = 8;
const SUFFIX_STACK_RATIO = 0.5;
/** What a clipped suffix always leaves to the value: the input's inline-start padding and about four digits. */
const MIN_VALUE_AREA_PX = 72;
const STACKED_SUFFIX_STYLE =
	"position:relative;top:auto;translate:none;margin-left:auto;display:block;width:fit-content;max-width:100%;white-space:normal;text-align:right;overflow-wrap:anywhere";

export type NumberInputSuffixOverflow = "clip" | "stack";

interface SuffixMeasurement {
	fieldWidth: number;
	suffixWidth: number;
	suffixEndInset: number;
	overflow: NumberInputSuffixOverflow;
}

export interface NumberInputSuffixLayout {
	reserve: number;
	stacked: boolean;
	suffixMaxWidth: number | null;
}

/**
 * Decides where a field's suffix goes from the suffix's intrinsic width, its fixed physical inset and the
 * field width only, never from where the suffix currently sits, so the decision has no hysteresis.
 * `clip` (the default) keeps the field height constant and ellipsises the suffix only when it needs more
 * than half the field and the value would keep less than `MIN_VALUE_AREA_PX`. `stack` moves a suffix wider than half the field below the value.
 * A clipped unit takes its field's pointer events (`inherit`, so a dialog that stops pointer events during its exit
 * stops them here too) so its `title` can show the full text; a press on it then focuses the input as a press
 * falling through an unclipped unit would, unless the input matches `:disabled` (its own flag or a disabled fieldset).
 */
export function resolveNumberInputSuffixLayout({
	fieldWidth,
	suffixWidth,
	suffixEndInset,
	overflow,
}: SuffixMeasurement): NumberInputSuffixLayout | null {
	if (fieldWidth <= 0) return null;
	const inset = Math.max(0, suffixEndInset);
	const needed = Math.ceil(suffixWidth + inset + SUFFIX_GAP_PX);
	const half = Math.floor(fieldWidth * SUFFIX_STACK_RATIO);
	const limit = overflow === "stack" ? half : Math.max(half, Math.floor(fieldWidth - MIN_VALUE_AREA_PX));
	if (needed <= limit) return { reserve: needed, stacked: false, suffixMaxWidth: null };
	if (overflow === "stack") return { reserve: needed, stacked: true, suffixMaxWidth: null };
	return { reserve: limit, stacked: false, suffixMaxWidth: Math.max(0, limit - inset - SUFFIX_GAP_PX) };
}

function getSuffixStyle({ stacked, suffixMaxWidth }: NumberInputSuffixLayout): string {
	if (stacked) return STACKED_SUFFIX_STYLE;
	if (suffixMaxWidth === null) return "";
	return `max-width:${suffixMaxWidth}px;pointer-events:inherit`;
}

function measureSuffixLayout(
	kind: "max" | "suffix" | null,
	overflow: NumberInputSuffixOverflow,
	field: HTMLElement | null,
	input: HTMLInputElement | null,
	suffix: HTMLElement | null,
	content: HTMLElement | null,
) {
	if (kind === null || !field || !input || !suffix || !content) return;
	const layout = resolveNumberInputSuffixLayout({
		fieldWidth: field.clientWidth,
		suffixWidth: content.offsetWidth,
		suffixEndInset: Number.parseFloat(getComputedStyle(suffix).right) || 0,
		overflow,
	});
	if (!layout) return;
	const clipped = layout.suffixMaxWidth !== null;
	field.dataset.suffixLayout = layout.stacked ? "stacked" : "inline";
	input.style.paddingRight = layout.stacked ? getComputedStyle(input).paddingLeft : `${layout.reserve}px`;
	suffix.style.cssText = getSuffixStyle(layout);
	suffix.title = clipped ? (content.textContent ?? "") : "";
}

function subscribeInterfaceLocale(listener: () => void): () => void {
	return i18n.on("change", listener);
}

function readInterfaceLocale(): string {
	return i18n.locale ?? "";
}

function useSuffixLayout(kind: "max" | "suffix" | null, overflow: NumberInputSuffixOverflow) {
	const fieldRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const suffixRef = useRef<HTMLButtonElement & HTMLSpanElement>(null);
	const contentRef = useRef<HTMLSpanElement>(null);

	useSyncExternalStore(subscribeInterfaceLocale, readInterfaceLocale, readInterfaceLocale);

	useLayoutEffect(() => {
		measureSuffixLayout(kind, overflow, fieldRef.current, inputRef.current, suffixRef.current, contentRef.current);
	});

	useLayoutEffect(() => {
		const field = fieldRef.current;
		const content = contentRef.current;
		if (kind === null || !field || !content || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => {
			measureSuffixLayout(kind, overflow, fieldRef.current, inputRef.current, suffixRef.current, contentRef.current);
		});
		observer.observe(field);
		observer.observe(content);
		return () => observer.disconnect();
	}, [kind, overflow]);

	return { fieldRef, inputRef, suffixRef, contentRef };
}

function getSuffixKind(hasMax: boolean, hasSuffix: boolean): "max" | "suffix" | null {
	if (hasMax) return "max";
	if (hasSuffix) return "suffix";
	return null;
}

interface StepValueInput {
	allowNegative: boolean;
	currentValue: string;
	direction: "down" | "up";
	max: number | undefined;
	min: number | undefined;
	step: number;
	useDecimals: boolean;
}

function resolveSteppedValue({
	allowNegative,
	currentValue,
	direction,
	max,
	min,
	step,
	useDecimals,
}: StepValueInput): string {
	const current = parseBigOrNull(currentValue) ?? new Big(0);
	const stepValue = parseBigOrNull(step) ?? new Big(0);
	let next = direction === "up" ? current.plus(stepValue) : current.minus(stepValue);
	const minValue = min === undefined ? null : parseBigOrNull(min);
	const maxValue = max === undefined ? null : parseBigOrNull(max);

	if (minValue && next.lt(minValue)) next = minValue;
	if (maxValue && next.gt(maxValue)) next = maxValue;
	if (!allowNegative && next.lt(0)) next = new Big(0);
	if (!useDecimals) next = roundLikeMath(next);

	return next.toFixed();
}

interface Props extends Omit<React.ComponentProps<"input">, "type" | "onChange" | "min" | "max" | "step"> {
	inputSize?: InputSize;
	mobileSafe?: boolean;
	allowDecimals?: boolean;
	allowNegative?: boolean;
	maxAllowedDecimals?: number;
	min?: number;
	max?: number;
	step?: number;
	maxLabel?: React.ReactNode;
	onMaxClick?: () => void;
	suffix?: React.ReactNode;
	suffixClassName?: string;
	suffixOverflow?: NumberInputSuffixOverflow;
	onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
	label?: string;
	labelValue?: React.ReactNode;
	onLabelValueClick?: () => void;
}

export function NumberInput({
	className,
	inputSize = "default",
	mobileSafe,
	allowDecimals = true,
	allowNegative = false,
	maxAllowedDecimals,
	min,
	max,
	step = 1,
	maxLabel,
	onMaxClick,
	suffix,
	suffixClassName,
	suffixOverflow = "clip",
	value,
	onChange,
	onKeyDown,
	disabled,
	dir,
	id,
	style,
	"aria-describedby": ariaDescribedBy,
	label,
	labelValue,
	onLabelValueClick,
	...props
}: Props) {
	const generatedInputId = useId();
	const inputId = id ?? generatedInputId;
	const effectiveAllowDecimals = allowDecimals && (maxAllowedDecimals === undefined || maxAllowedDecimals > 0);
	const hasMax = maxLabel != null && onMaxClick != null;
	const hasSuffix = !hasMax && suffix != null;
	const { fieldRef, inputRef, suffixRef, contentRef } = useSuffixLayout(
		getSuffixKind(hasMax, hasSuffix),
		suffixOverflow,
	);

	function handleSuffixMouseDown(event: React.MouseEvent<HTMLSpanElement>) {
		const input = inputRef.current;
		if (!input || input.matches(":disabled")) return;
		event.preventDefault();
		input.focus();
	}

	const createSyntheticEvent = useCallback(
		(input: HTMLInputElement, newValue: string): React.ChangeEvent<HTMLInputElement> => {
			const nativeEvent = new Event("change", { bubbles: true });
			Object.defineProperty(nativeEvent, "target", { writable: false, value: { ...input, value: newValue } });
			return {
				...nativeEvent,
				target: { ...input, value: newValue } as EventTarget & HTMLInputElement,
				currentTarget: { ...input, value: newValue } as EventTarget & HTMLInputElement,
				nativeEvent,
				isDefaultPrevented: () => false,
				isPropagationStopped: () => false,
				persist: () => {},
			} as React.ChangeEvent<HTMLInputElement>;
		},
		[],
	);

	const handleKeyDown = useCallback(
		(e: React.KeyboardEvent<HTMLInputElement>) => {
			if (e.key === "ArrowUp" || e.key === "ArrowDown") {
				e.preventDefault();
				const input = e.currentTarget;
				const newValueStr = resolveSteppedValue({
					allowNegative,
					currentValue: input.value,
					direction: e.key === "ArrowUp" ? "up" : "down",
					max,
					min,
					step,
					useDecimals: effectiveAllowDecimals,
				});
				const syntheticEvent = createSyntheticEvent(input, newValueStr);
				onChange?.(syntheticEvent);
				onKeyDown?.(e);
				return;
			}

			const allowedKeys = ["Backspace", "Delete", "Tab", "Escape", "Enter", "ArrowLeft", "ArrowRight", "Home", "End"];

			if (allowedKeys.includes(e.key)) {
				onKeyDown?.(e);
				return;
			}

			if ((e.ctrlKey || e.metaKey) && ["a", "c", "v", "x", "z"].includes(e.key.toLowerCase())) {
				onKeyDown?.(e);
				return;
			}

			const isDigit = /^[0-9]$/.test(e.key);
			const isDecimal = (e.key === "." || normalizeDecimalInput(e.key) === ".") && effectiveAllowDecimals;
			const isMinus = e.key === "-" && allowNegative;

			if (!isDigit && !isDecimal && !isMinus) {
				e.preventDefault();
				return;
			}

			const { value: inputValue, selectionStart: start, selectionEnd: end } = e.currentTarget;
			const selectionStart = start ?? 0;
			const remainingValue = inputValue.slice(0, selectionStart) + inputValue.slice(end ?? selectionStart);

			if (isDecimal && remainingValue.includes(".")) {
				e.preventDefault();
				return;
			}

			if (isMinus && (selectionStart !== 0 || remainingValue.includes("-"))) {
				e.preventDefault();
				return;
			}

			onKeyDown?.(e);
		},
		[effectiveAllowDecimals, allowNegative, min, max, step, onChange, onKeyDown, createSyntheticEvent],
	);

	const handleChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const inputValue = normalizeDecimalInputEvent(e).target.value;

			const isIntermediateState =
				inputValue === "" ||
				inputValue === "-" ||
				(effectiveAllowDecimals && (inputValue === "." || inputValue === "-."));

			if (isIntermediateState) {
				onChange?.(e);
				return;
			}

			if (!isValidNumberFormat(inputValue, effectiveAllowDecimals, allowNegative)) return;
			if (exceedsDecimalLimit(inputValue, maxAllowedDecimals)) return;

			onChange?.(e);
		},
		[effectiveAllowDecimals, allowNegative, maxAllowedDecimals, onChange],
	);

	const inputEl = (
		<BaseInput
			id={inputId}
			type="text"
			dir={dir ?? "ltr"}
			inputMode={effectiveAllowDecimals ? "decimal" : "numeric"}
			data-slot="input"
			data-size={inputSize}
			value={value}
			disabled={disabled}
			className={getInputClassName(
				inputSize,
				cn("w-full", hasMax && "pr-20", hasSuffix && "pr-7", className),
				mobileSafe,
			)}
			ref={inputRef}
			style={style}
			aria-describedby={hasSuffix ? `${ariaDescribedBy ?? ""} ${inputId}-suffix`.trim() : ariaDescribedBy}
			onKeyDown={handleKeyDown}
			onChange={handleChange}
			{...props}
		/>
	);

	const fieldClassName = "relative min-w-0";
	const suffixPositionClassName = "absolute top-1/2 -translate-y-1/2 overflow-hidden text-ellipsis";

	function renderInputWithAction() {
		if (hasMax) {
			return (
				<div ref={fieldRef} className={fieldClassName}>
					{inputEl}
					<button
						ref={suffixRef}
						type="button"
						onClick={onMaxClick}
						disabled={disabled}
						className={cn(
							"right-2 text-xs text-signal hover:text-signal-hover active:scale-90 active:opacity-70 transition-[color,opacity,transform] whitespace-nowrap tabular-nums disabled:opacity-50 disabled:pointer-events-none",
							suffixPositionClassName,
						)}
					>
						<span ref={contentRef} className="inline-block">
							{maxLabel}
						</span>
					</button>
				</div>
			);
		}
		if (hasSuffix) {
			return (
				<div ref={fieldRef} className={fieldClassName}>
					{inputEl}
					{/* biome-ignore lint/a11y/noStaticElementInteractions: the unit is not a control; a press on it focuses the input, as a press on an unclipped unit falls through to it. */}
					<span
						ref={suffixRef}
						id={`${inputId}-suffix`}
						onMouseDown={handleSuffixMouseDown}
						className={cn(
							"pointer-events-none right-2 whitespace-nowrap text-xs text-fg-muted tabular-nums",
							suffixPositionClassName,
							suffixClassName,
						)}
					>
						<span ref={contentRef} className="inline-block">
							{suffix}
						</span>
					</span>
				</div>
			);
		}
		return inputEl;
	}

	const inputWithAction = renderInputWithAction();

	if (!label) return inputWithAction;

	return (
		<div>
			<div className="mb-1.5 flex items-center justify-between">
				<label className={labelTypographyClass} htmlFor={inputId}>
					{label}
				</label>
				{labelValue != null && onLabelValueClick ? (
					<button
						type="button"
						onClick={onLabelValueClick}
						disabled={disabled}
						className="text-3xs text-fg-muted tabular-nums leading-none hover:text-fg transition-colors cursor-pointer disabled:pointer-events-none"
					>
						{labelValue}
					</button>
				) : labelValue != null ? (
					<span className="text-3xs text-fg-muted tabular-nums leading-none">{labelValue}</span>
				) : null}
			</div>
			{inputWithAction}
		</div>
	);
}
