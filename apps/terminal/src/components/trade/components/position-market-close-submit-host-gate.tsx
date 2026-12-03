import { useEffect, useSyncExternalStore } from "react";
import { isForeignPositionSession } from "@/domain/trade/position-session-identity";
import { usePositionSessionIdentity } from "@/hooks/trade/use-position-session-identity";
import { abandonWaitingPositionMarketCloseAttempts } from "@/lib/trade/position-market-close-submitter";
import { discardIdlePositionMarketCloseModal, usePositionMarketCloseSession } from "@/stores/use-global-modal-store";
import {
	getLoadedPositionMarketCloseSubmitHost,
	getUnloadedPositionMarketCloseSubmitHost,
	subscribeToPositionMarketCloseSubmitHost,
	warmPositionMarketCloseSubmitHost,
} from "./position-market-close-submit-host-loader";

export function PositionMarketCloseSubmitHostGate() {
	const SubmitHost = useSyncExternalStore(
		subscribeToPositionMarketCloseSubmitHost,
		getLoadedPositionMarketCloseSubmitHost,
		getUnloadedPositionMarketCloseSubmitHost,
	);
	const session = usePositionMarketCloseSession();
	const hasSession = session !== null;
	const identity = usePositionSessionIdentity();
	const discardsIdleSession = session?.phase === "idle" && isForeignPositionSession(session, identity);

	useEffect(() => {
		if (hasSession) warmPositionMarketCloseSubmitHost();
	}, [hasSession]);

	useEffect(() => {
		if (discardsIdleSession) discardIdlePositionMarketCloseModal();
	}, [discardsIdleSession]);

	useEffect(() => () => abandonWaitingPositionMarketCloseAttempts(), []);

	return SubmitHost ? <SubmitHost /> : null;
}
