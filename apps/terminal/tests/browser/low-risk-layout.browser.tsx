// The connected-header mocks, plus the names that the lazily loaded parts of the phone header's graph (the
// navigation drawer's deposit and swap entries) import from the same aliased modules. The fixture never renders
// those parts; the names only let Vite's dependency scan resolve the graph. Pure helpers come from the real
// module through a relative path, which the `@/` alias does not match.
export * from "./top-nav-connected.browser";
export {
	hasPrivyEmbeddedWallet,
	hasSameWalletAddress,
	getPrivyEmbeddedWalletAddress,
	isPrivyEmbeddedWallet,
	resolvePrivyWalletIntent,
} from "../../src/lib/wallet/privy-wagmi";

function unavailable(name: string): never {
	throw new Error(`${name} is not available in the low-risk layout fixture`);
}

export function http() {
	return unavailable("http");
}

export function useConnection() {
	return unavailable("useConnection");
}

export function usePublicClient() {
	return unavailable("usePublicClient");
}

export function useWalletClient() {
	return unavailable("useWalletClient");
}

export function useCommandMenuActions() {
	return unavailable("useCommandMenuActions");
}

export function useCommandMenuOpen() {
	return unavailable("useCommandMenuOpen");
}

export function useSettingsDialogOpen() {
	return unavailable("useSettingsDialogOpen");
}

export function getGlobalModalOpening() {
	return unavailable("getGlobalModalOpening");
}

export function useGlobalModalOpening() {
	return unavailable("useGlobalModalOpening");
}

export function useGlobalModalType() {
	return unavailable("useGlobalModalType");
}

export function useSwapModalActions() {
	return unavailable("useSwapModalActions");
}

export function useSwapModalFromToken() {
	return unavailable("useSwapModalFromToken");
}

export function useSwapModalMode() {
	return unavailable("useSwapModalMode");
}

export function useSwapModalOpen() {
	return unavailable("useSwapModalOpen");
}

export function useSwapModalToToken() {
	return unavailable("useSwapModalToToken");
}

export function usePositionMarketCloseActions() {
	return unavailable("usePositionMarketCloseActions");
}

export function usePositionMarketCloseSession() {
	return unavailable("usePositionMarketCloseSession");
}

export function useDepositModalOpen() {
	return unavailable("useDepositModalOpen");
}

export function useDepositModalTab() {
	return unavailable("useDepositModalTab");
}

export function useTransferModalActions() {
	return unavailable("useTransferModalActions");
}

export function getPositionMarketCloseActions() {
	return unavailable("getPositionMarketCloseActions");
}

export function discardPositionMarketCloseModal() {
	return unavailable("discardPositionMarketCloseModal");
}

export function getPositionMarketCloseModal() {
	return unavailable("getPositionMarketCloseModal");
}
