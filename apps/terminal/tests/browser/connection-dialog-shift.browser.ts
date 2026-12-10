import { useSyncExternalStore } from "react";

// Stand-ins for the wallet, Privy, Agent registration and camera boundaries of the connection dialogs
// (docs/layout-integrity.md, "Connection dialog control stability"). Nothing here signs, requests
// or reaches the network: every value is set by the fixture through `window.__connectionFixture`.

export type AgentMissingReason = "approval_unconfirmed" | "missing";
export type AgentRegistrationFailurePhase = "preflight" | "approval" | "verification" | "persistence";

interface RegistrationState {
	status: "idle" | "approving_agent" | "verifying" | "error";
	error: Error | null;
	agentMissingReason: AgentMissingReason | null;
	failurePhase: AgentRegistrationFailurePhase | null;
	canResetConnection: boolean;
}

let registration: RegistrationState = {
	status: "idle",
	error: null,
	agentMissingReason: null,
	failurePhase: null,
	canResetConnection: false,
};
const listeners = new Set<() => void>();
let registerCalls = 0;

export function getRegisterCalls() {
	return registerCalls;
}

export function setRegistration(next: Partial<RegistrationState>) {
	registration = { ...registration, ...next };
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useAgentRegistration() {
	const state = useSyncExternalStore(subscribe, () => registration);
	return {
		...state,
		register: () => {
			registerCalls += 1;
			return Promise.reject(new Error("Fixture never registers"));
		},
		resetConnection: () => Promise.reject(new Error("Fixture never resets")),
	};
}

export function useHyperliquid() {
	return { clientKey: "0x00000000000000000000000000000000000000b1", env: "Testnet" };
}

export function readPersistTradingConnection() {
	return false;
}

export function writePersistTradingConnection() {}

export function useWalletSession() {
	return { walletIntent: "external", isResolving: false, isConnected: true };
}

export function useReconnectWallet() {
	return { reconnectWallet: async () => undefined, walletsReady: true, isReconnecting: false };
}

export function useDisconnectWallet() {
	return { disconnectWallet: async () => undefined, isDisconnecting: false };
}

export function usePrivy() {
	return { ready: true, authenticated: false, login: () => undefined };
}

type DecodeHandler = (result: { data: string }) => void;
let activeDecode: DecodeHandler | null = null;

export function emitQrValue(value: string) {
	activeDecode?.({ data: value });
}

export default class FixtureQrScanner {
	static listCameras() {
		return Promise.resolve([]);
	}

	private readonly onDecode: DecodeHandler;

	constructor(_video: HTMLVideoElement, onDecode: DecodeHandler) {
		this.onDecode = onDecode;
	}

	start() {
		activeDecode = this.onDecode;
		return Promise.resolve();
	}

	setCamera() {
		return Promise.resolve();
	}

	stop() {
		if (activeDecode === this.onDecode) activeDecode = null;
	}

	destroy() {}
}
