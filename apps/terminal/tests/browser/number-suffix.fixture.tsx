import { useState } from "react";
import { PositionCloseSizingControls } from "@/components/trade/positions/position-close-sizing-controls";
import { AmountEntryScreen } from "@/components/trade/tradebox/bridge/amount-entry-screen";
import { PoweredByLiFi } from "@/components/trade/tradebox/bridge/shared-ui";
import { FundsActionRecoveryHost } from "@/components/funds-action/funds-action-recovery-host";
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

export function NumberSuffixFixture() {
	const [longSymbol, setLongSymbol] = useState(false);
	const [percent, setPercent] = useState(40);
	const [sizeInput, setSizeInput] = useState("0.1234");
	const part = new URLSearchParams(location.search).get("part");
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
