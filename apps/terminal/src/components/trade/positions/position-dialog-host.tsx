import { useEffect } from "react";
import { isForeignPositionSession, type PositionSessionIdentity } from "@/domain/trade/position-session-identity";
import { usePositionSessionIdentity } from "@/hooks/trade/use-position-session-identity";
import {
	endIdlePositionDialogSessionsOutside,
	usePositionCloseAllSession,
	usePositionDialogActions,
	usePositionIsolatedMarginSession,
	usePositionLimitCloseSession,
	usePositionReverseSession,
	usePositionTpSlSession,
} from "@/stores/use-position-dialog-store";
import { PositionCloseAllController } from "./position-close-all-modal";
import { PositionIsolatedMarginModal } from "./position-isolated-margin-modal";
import { PositionLimitCloseModal } from "./position-limit-close-modal";
import { PositionReverseConfirmationController } from "./position-reverse-confirmation-controller";
import { PositionTpSlModal } from "./position-tpsl-modal";

interface HostedSession {
	submitted?: true;
	detached?: true;
}

export function PositionDialogHost() {
	const identity = usePositionSessionIdentity();
	const closeAllSession = usePositionCloseAllSession();
	const reverseSession = usePositionReverseSession();
	const limitCloseSession = usePositionLimitCloseSession();
	const tpSlSession = usePositionTpSlSession();
	const isolatedMarginSession = usePositionIsolatedMarginSession();
	const { endCloseAll, endReverse, endLimitClose, endTpSl, endIsolatedMargin, markSubmitted } =
		usePositionDialogActions();
	const identityOwner = identity.resolved ? identity.owner : undefined;
	const identityEnv = identity.resolved ? identity.env : undefined;

	useEffect(() => {
		if (identityEnv === undefined || identityOwner === undefined) return;
		if (closeAllSession || reverseSession || limitCloseSession) {
			endIdlePositionDialogSessionsOutside({ resolved: true, owner: identityOwner, env: identityEnv });
		}
	}, [identityOwner, identityEnv, closeAllSession, reverseSession, limitCloseSession]);

	return (
		<>
			<PositionTpSlModal
				session={shownSession(tpSlSession)}
				onSessionEnd={endTpSl}
				onSessionSubmit={(sessionId) => markSubmitted("tpSl", sessionId)}
			/>
			<PositionIsolatedMarginModal
				session={shownSession(isolatedMarginSession)}
				onSessionEnd={endIsolatedMargin}
				onSessionSubmit={(sessionId) => markSubmitted("isolatedMargin", sessionId)}
			/>
			<PositionLimitCloseModal
				session={ownedSession(limitCloseSession, limitCloseSession?.position, identity)}
				onSessionEnd={endLimitClose}
				onSessionSubmit={(sessionId) => markSubmitted("limitClose", sessionId)}
			/>
			<PositionReverseConfirmationController
				session={ownedSession(reverseSession, reverseSession?.target, identity)}
				onSessionEnd={endReverse}
				onSessionSubmit={(sessionId) => markSubmitted("reverse", sessionId)}
			/>
			<PositionCloseAllController
				session={ownedSession(closeAllSession, closeAllSession?.snapshot, identity)}
				onSessionEnd={endCloseAll}
				onSessionSubmit={(sessionId) => markSubmitted("closeAll", sessionId)}
			/>
		</>
	);
}

function shownSession<T extends HostedSession>(session: T | null): T | null {
	return session?.detached ? null : session;
}

function ownedSession<T extends HostedSession>(
	session: T | null,
	sessionIdentity: { owner: string; env: string } | undefined,
	identity: PositionSessionIdentity,
): T | null {
	const shown = shownSession(session);
	if (!shown || shown.submitted || !sessionIdentity) return shown;
	return isForeignPositionSession(sessionIdentity, identity) ? null : shown;
}
