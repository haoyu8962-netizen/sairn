export * from "../../src/hooks/trade/use-account-abstraction-guard";

/** The dialogs are only rendered and read here; nothing is submitted, so the fresh account-mode read never runs. */
export function useAccountAbstractionPreExecutionGuard() {
	return async () => undefined;
}
