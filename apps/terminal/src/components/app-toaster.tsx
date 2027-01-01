import { AccountOutcomeHost } from "@/components/funds-action/account-outcome-toast";
import { FundsActionRecoveryHost } from "@/components/funds-action/funds-action-recovery-host";
import { OrderNotificationGate } from "@/components/trade/order-notification-gate";
import { CctpDepositTrackingNotifier } from "@/components/trade/tradebox/cctp-deposit-tracking-notifier";
import { PrivyFiatFundingHostGate } from "@/components/trade/tradebox/privy-fiat-funding-host-gate";
import { Toaster } from "@/components/ui/sonner";

export function AppToaster() {
	return (
		<>
			<Toaster />
			<AccountOutcomeHost />
			<OrderNotificationGate />
			<CctpDepositTrackingNotifier />
			<PrivyFiatFundingHostGate />
			<FundsActionRecoveryHost />
		</>
	);
}
