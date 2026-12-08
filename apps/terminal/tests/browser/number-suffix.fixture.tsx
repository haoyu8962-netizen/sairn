import { AdaptiveModal, ModalContent, ModalHeader, ModalTitle } from "@sairn/ui";
import { useState } from "react";
import { PositionCloseSizingControls } from "@/components/trade/positions/position-close-sizing-controls";
import { AmountEntryScreen } from "@/components/trade/tradebox/bridge/amount-entry-screen";
import { PoweredByLiFi } from "@/components/trade/tradebox/bridge/shared-ui";
import { FundsActionRecoveryHost } from "@/components/funds-action/funds-action-recovery-host";
import { NumberInput } from "@/components/ui/number-input";
import { Toaster } from "@/components/ui/sonner";
import type { BridgeToken } from "@/lib/lifi/use-balances";

const SHORT_SYMBOL = "BTC";
const LONG_SYMBOL = "xyz:VERY-LONG-HIP3-MARKET-NAME-123456789";
const BRIDGE_TOKEN: BridgeToken = {
	chainId: 42161,
	address: "0x1111111111111111111111111111111111111111",
	symbol: "USDC",
	name: "USD Coin",
	decimals: 6,
	logoURI: undefined,
	priceUSD: "1",
	amount: "99999999999999999999000000",
	amountUSD: 1,
	chainName: "Arbitrum",
	chainLogoURI: undefined,
	isDust: false,
};

function noop() {}

const RECOVERY_AMOUNTS = {
	usdc: { method: "vaultTransfer", target: "0x2222222222222222222222222222222222222222", asset: "USDC", decimals: 6, amount: "9007199254.740991", direction: "withdraw" },
	hype: { method: "cWithdraw", target: "staking", asset: "HYPE", decimals: 8, amount: "90071992.54740991", direction: "withdraw" },
} as const;

function seedRecoveryMarker(kind: keyof typeof RECOVERY_AMOUNTS) {
	const sample = RECOVERY_AMOUNTS[kind];
	const marker = {
		id: `fixture-${kind}`,
		owner: "0x1111111111111111111111111111111111111111",
		env: "Mainnet",
		method: sample.method,
		target: sample.target,
		direction: sample.direction,
		displayAmount: sample.amount,
		atomicAmount: sample.amount.replace(".", ""),
		atomicDecimals: sample.decimals,
		asset: sample.asset,
		startedAt: Date.now(),
		identityEpoch: "fixture",
	};
	localStorage.setItem("sairn.funds_action.pending.v1", JSON.stringify([marker]));
}

const UNIT_STATES = ["editable", "read-only", "disabled", "inherited-disabled"] as const;

/**
 * One `NumberInput` per input state with the same unit (`inherited-disabled` sits in a disabled fieldset), a label
 * toggle that remounts the editable and inherited-disabled fields' unit nodes, and a centred modal and a bottom drawer
 * (`AdaptiveModal`) each holding a field, so a press on a clipped unit can be compared with a press on an unclipped one
 * (which falls through to the input) in every state, including each dialog's exit transition.
 */
function UnitFocusFixture() {
	const [longSymbol, setLongSymbol] = useState(false);
	const [labelled, setLabelled] = useState(false);
	const [open, setOpen] = useState<"modal" | "drawer" | null>(null);
	const symbol = longSymbol ? LONG_SYMBOL : SHORT_SYMBOL;
	return (
		<div className="mx-auto w-[288px] space-y-4 bg-modal p-4" data-fixture-surface="unit-focus">
			<button type="button" onClick={() => setLongSymbol(!longSymbol)}>
				Toggle long symbol
			</button>
			<button type="button" onClick={() => setLabelled(!labelled)}>
				Toggle label
			</button>
			<button type="button" onClick={() => setOpen("modal")}>
				Open unit dialog
			</button>
			<button type="button" onClick={() => setOpen("drawer")}>
				Open unit drawer
			</button>
			{UNIT_STATES.map((state) => (
				<fieldset key={state} disabled={state === "inherited-disabled"} className="w-[176px]" data-unit-state={state}>
					<NumberInput
						aria-label={state}
						value="0.1234"
						onChange={noop}
						suffix={symbol}
						readOnly={state === "read-only"}
						disabled={state === "disabled"}
						label={labelled && (state === "editable" || state === "inherited-disabled") ? "Amount" : undefined}
						className="h-11 px-3"
					/>
				</fieldset>
			))}
			{(["modal", "drawer"] as const).map((presentation) => (
				<AdaptiveModal
					key={presentation}
					open={open === presentation}
					onOpenChange={(next) => setOpen(next ? presentation : null)}
					presentation={presentation}
				>
					<ModalHeader>
						<ModalTitle>Unit {presentation}</ModalTitle>
					</ModalHeader>
					<ModalContent>
						<div className="w-[176px]" data-unit-state={presentation}>
							<NumberInput aria-label={presentation} value="0.1234" onChange={noop} suffix={symbol} className="h-11 px-3" />
						</div>
					</ModalContent>
				</AdaptiveModal>
			))}
		</div>
	);
}

export function NumberSuffixFixture() {
	const [longSymbol, setLongSymbol] = useState(false);
	const [percent, setPercent] = useState(40);
	const [sizeInput, setSizeInput] = useState("0.1234");
	const part = new URLSearchParams(location.search).get("part");
	if (part === "unit-focus") return <UnitFocusFixture />;
	if (part === "usdc" || part === "hype") {
		seedRecoveryMarker(part);
		return (
			<>
				<Toaster />
				<FundsActionRecoveryHost />
			</>
		);
	}
	if (part === "bridge") {
		return (
			<div className="mx-auto flex max-w-md flex-col bg-modal p-4" data-fixture-surface="bridge-amount">
				<AmountEntryScreen token={BRIDGE_TOKEN} initialUsd="" onBack={noop} onContinue={noop} />
				<PoweredByLiFi />
			</div>
		);
	}
	return (
		<div className="mx-auto max-w-sm space-y-6 bg-modal p-4">
			<button type="button" onClick={() => setLongSymbol(!longSymbol)}>
				Toggle long symbol
			</button>
			<div data-fixture-surface="close-sizing">
				<PositionCloseSizingControls
					testId="fixture-close-sizing"
					sliderTestId="fixture-close-slider"
					interactionIdentity="fixture"
					intent={{ kind: "size", value: sizeInput }}
					resolution={{
						normalizedSize: sizeInput,
						maxSize: "1",
						effectivePercent: String(percent),
						remainingSize: "0",
						side: "sell",
						errors: [],
					}}
					viewModel={{
						effectivePercent: String(percent),
						requestedPercent: String(percent),
						sizeInput,
						percentInput: String(percent),
						sliderValue: percent,
					}}
					szDecimals={4}
					symbol={longSymbol ? LONG_SYMBOL : SHORT_SYMBOL}
					disabled={false}
					paused={false}
					hasDescribedError={false}
					visibleSizingError={null}
					priceLabel="Market"
					onIntentChange={(intent) => {
						if (intent.kind === "size") setSizeInput(intent.value);
						if (intent.kind === "percent") setPercent(Number(intent.value));
						if (intent.kind === "max") setPercent(100);
					}}
				/>
			</div>
		</div>
	);
}
