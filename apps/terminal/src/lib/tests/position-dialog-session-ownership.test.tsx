/** @vitest-environment jsdom */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	IsolatedMarginPositionTarget,
	LimitClosePositionTarget,
	TpSlPositionTarget,
} from "@/components/trade/positions/position-dialog-types";
import type { PositionCloseAllSnapshot } from "@/domain/trade/position-close-all";
import type { PositionReverseTarget } from "@/hooks/trade/use-position-reverse-submit";

const identity = vi.hoisted(() => ({
	address: "0x1111111111111111111111111111111111111111" as string | undefined,
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	isConnected: true,
	isResolving: false,
}));
const rendered = vi.hoisted(() => ({
	closeAll: null as Record<string, unknown> | null,
	reverse: null as Record<string, unknown> | null,
	limitClose: null as Record<string, unknown> | null,
	tpSl: null as Record<string, unknown> | null,
	isolatedMargin: null as Record<string, unknown> | null,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		isConnected: identity.isConnected,
		address: identity.address,
		isResolving: identity.isResolving,
	}),
}));
vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ clientKey: identity.clientKey, env: identity.env }),
}));
vi.mock("@/components/trade/positions/position-close-all-modal", () => ({
	PositionCloseAllController: (props: Record<string, unknown>) => {
		rendered.closeAll = props;
		return null;
	},
}));
vi.mock("@/components/trade/positions/position-reverse-confirmation-controller", () => ({
	PositionReverseConfirmationController: (props: Record<string, unknown>) => {
		rendered.reverse = props;
		return null;
	},
}));
vi.mock("@/components/trade/positions/position-limit-close-modal", () => ({
	PositionLimitCloseModal: (props: Record<string, unknown>) => {
		rendered.limitClose = props;
		return null;
	},
}));
vi.mock("@/components/trade/positions/position-tpsl-modal", () => ({
	PositionTpSlModal: (props: Record<string, unknown>) => {
		rendered.tpSl = props;
		return null;
	},
}));
vi.mock("@/components/trade/positions/position-isolated-margin-modal", () => ({
	PositionIsolatedMarginModal: (props: Record<string, unknown>) => {
		rendered.isolatedMargin = props;
		return null;
	},
}));

import { PositionDialogHost } from "@/components/trade/positions/position-dialog-host";
import {
	endPositionDialogSessionsOnHostUnmount,
	resetPositionDialogSessions,
	useHasPositionDialogSession,
	usePositionCloseAllSession,
	usePositionDialogActions,
	usePositionIsolatedMarginSession,
	usePositionLimitCloseSession,
	usePositionReverseSession,
	usePositionTpSlSession,
} from "@/stores/use-position-dialog-store";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";

function snapshot(owner = OWNER, env: "Mainnet" | "Testnet" = "Mainnet"): PositionCloseAllSnapshot {
	return { owner, env, capturedAtMs: 1, targets: [], summaryTotals: [] };
}

function reverseTarget(coin: string, owner = OWNER): PositionReverseTarget {
	return {
		owner,
		env: "Mainnet",
		coin,
		dex: "",
		assetId: 1,
		szDecimals: 2,
		signedPositionSize: "1.5",
		marginMode: "cross",
	};
}

const limitPosition = {
	coin: "HYPE",
	dex: "",
	assetId: 1,
	owner: "0x1111111111111111111111111111111111111111",
	env: "Mainnet",
} as unknown as LimitClosePositionTarget;

function tpSlTarget(coin: string, owner = OWNER): TpSlPositionTarget {
	return { coin, dex: "", assetId: 1, owner, env: "Mainnet" } as unknown as TpSlPositionTarget;
}

function marginTarget(coin: string, owner = OWNER): IsolatedMarginPositionTarget {
	return { coin, dex: "", assetId: 1, owner, env: "Mainnet" } as unknown as IsolatedMarginPositionTarget;
}

describe("position dialog sessions live above the position lists", () => {
	let container: HTMLDivElement;
	let root: Root;
	let actions: ReturnType<typeof usePositionDialogActions>;
	let hasSession = false;
	const slots: Record<keyof typeof rendered, { sessionId: string; detached?: true } | null> = {
		closeAll: null,
		reverse: null,
		limitClose: null,
		tpSl: null,
		isolatedMargin: null,
	};

	function Probe() {
		actions = usePositionDialogActions();
		hasSession = useHasPositionDialogSession();
		slots.closeAll = usePositionCloseAllSession();
		slots.reverse = usePositionReverseSession();
		slots.limitClose = usePositionLimitCloseSession();
		slots.tpSl = usePositionTpSlSession();
		slots.isolatedMargin = usePositionIsolatedMarginSession();
		return createElement(PositionDialogHost);
	}

	beforeEach(() => {
		Object.assign(identity, {
			address: OWNER,
			clientKey: OWNER,
			env: "Mainnet",
			isConnected: true,
			isResolving: false,
		});
		Object.assign(rendered, { closeAll: null, reverse: null, limitClose: null, tpSl: null, isolatedMargin: null });
		resetPositionDialogSessions();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		act(() => root.render(createElement(Probe)));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		resetPositionDialogSessions();
	});

	function sessionId(slot: keyof typeof rendered): string | undefined {
		return (rendered[slot]?.session as { sessionId: string } | null)?.sessionId;
	}

	it("ignores a second open for the same account while a session exists", () => {
		act(() => actions.openReverse(reverseTarget("HYPE")));
		const first = sessionId("reverse");
		expect(first).toBeDefined();

		act(() => actions.openReverse(reverseTarget("BTC")));
		expect(sessionId("reverse")).toBe(first);
		expect((rendered.reverse?.session as { target: PositionReverseTarget }).target.coin).toBe("HYPE");

		act(() => actions.openLimitClose(limitPosition));
		const limit = sessionId("limitClose");
		act(() => actions.openLimitClose({ ...limitPosition, coin: "BTC" }));
		expect(sessionId("limitClose")).toBe(limit);

		act(() => actions.openCloseAll(snapshot()));
		const closeAll = sessionId("closeAll");
		act(() => actions.openCloseAll(snapshot()));
		expect(sessionId("closeAll")).toBe(closeAll);

		act(() => actions.openTpSl(tpSlTarget("HYPE")));
		const tpSl = sessionId("tpSl");
		act(() => actions.openTpSl(tpSlTarget("BTC")));
		expect(sessionId("tpSl")).toBe(tpSl);
		expect((rendered.tpSl?.session as { position: TpSlPositionTarget }).position.coin).toBe("HYPE");

		act(() => actions.openIsolatedMargin(marginTarget("HYPE")));
		const margin = sessionId("isolatedMargin");
		act(() => actions.openIsolatedMargin(marginTarget("BTC")));
		expect(sessionId("isolatedMargin")).toBe(margin);
	});

	it.each([
		["tpSl", "openTpSl", "endTpSl", tpSlTarget],
		["isolatedMargin", "openIsolatedMargin", "endIsolatedMargin", marginTarget],
	] as const)("scopes the end of a %s session to its own id", (slot, open, end, target) => {
		act(() => actions[open](target("HYPE") as never));
		const first = sessionId(slot) ?? "";
		act(() => (rendered[slot]?.onSessionEnd as (id: string) => void)(first));
		expect(rendered[slot]?.session).toBeNull();

		act(() => actions[open](target("HYPE") as never));
		const second = sessionId(slot);
		expect(second).not.toBe(first);
		act(() => actions[end](first));
		expect(sessionId(slot)).toBe(second);
		expect(hasSession).toBe(true);
	});

	it("gives a reopened target a new session instead of reusing the finished instance", () => {
		act(() => actions.openReverse(reverseTarget("HYPE")));
		const first = sessionId("reverse");
		act(() => (rendered.reverse?.onSessionEnd as (id: string) => void)(first ?? ""));
		expect(rendered.reverse?.session).toBeNull();

		act(() => actions.openReverse(reverseTarget("HYPE")));
		expect(sessionId("reverse")).toBeDefined();
		expect(sessionId("reverse")).not.toBe(first);
	});

	it("does not let a late end from a finished session close the one that replaced it", () => {
		act(() => actions.openReverse(reverseTarget("HYPE")));
		const first = sessionId("reverse") ?? "";
		act(() => actions.endReverse(first));
		act(() => actions.openReverse(reverseTarget("HYPE")));
		const second = sessionId("reverse");

		act(() => actions.endReverse(first));
		expect(sessionId("reverse")).toBe(second);
		expect(hasSession).toBe(true);

		act(() => actions.endReverse(second ?? ""));
		expect(hasSession).toBe(false);
	});

	function switchIdentity(next: Partial<typeof identity>) {
		Object.assign(identity, next);
		act(() => root.render(createElement(Probe)));
	}

	it("ends an idle close-all session on a resolved account change instead of hiding it", () => {
		act(() => actions.openCloseAll(snapshot()));
		expect(sessionId("closeAll")).toBeDefined();

		switchIdentity({ address: OTHER, clientKey: OTHER });
		expect(rendered.closeAll?.session).toBeNull();
		expect(hasSession).toBe(false);

		switchIdentity({ address: OWNER, clientKey: OWNER });
		expect(rendered.closeAll?.session).toBeNull();
	});

	it("ends an idle close-all session when the wallet account differs from the signing account", () => {
		act(() => actions.openCloseAll(snapshot()));
		switchIdentity({ address: OTHER });
		expect(rendered.closeAll?.session).toBeNull();
		expect(hasSession).toBe(false);
	});

	it("keeps a submitted close-all session mounted across an account change until it settles", () => {
		act(() => actions.openCloseAll(snapshot()));
		const id = sessionId("closeAll") ?? "";
		act(() => (rendered.closeAll?.onSessionSubmit as (sessionId: string) => void)(id));
		act(() => actions.refreshCloseAll(id, snapshot()));

		switchIdentity({ address: OTHER, clientKey: OTHER });
		expect(sessionId("closeAll")).toBe(id);
		expect(hasSession).toBe(true);

		act(() => actions.endCloseAll(id));
		expect(hasSession).toBe(false);
	});

	it("neither hides nor ends sessions while the wallet session is resolving", () => {
		act(() => actions.openCloseAll(snapshot()));
		act(() => actions.openReverse(reverseTarget("HYPE")));
		act(() => actions.openLimitClose(limitPosition));

		switchIdentity({ isResolving: true, isConnected: false, address: undefined, clientKey: "disconnected" });
		expect(sessionId("closeAll")).toBeDefined();
		expect(sessionId("reverse")).toBeDefined();
		expect(sessionId("limitClose")).toBeDefined();
	});

	it.each([
		["another account", { address: OTHER, clientKey: OTHER }],
		["another network", { env: "Testnet" as const }],
	])("ends idle limit-close and reverse sessions after switching to %s", (_label, next) => {
		act(() => actions.openLimitClose(limitPosition));
		act(() => actions.openReverse(reverseTarget("HYPE")));

		switchIdentity(next);
		expect(rendered.limitClose?.session).toBeNull();
		expect(rendered.reverse?.session).toBeNull();
		expect(hasSession).toBe(false);

		switchIdentity({ address: OWNER, clientKey: OWNER, env: "Mainnet" });
		expect(rendered.limitClose?.session).toBeNull();
		expect(rendered.reverse?.session).toBeNull();
	});

	it("keeps TP/SL and isolated margin sessions so they can show their changed-data state", () => {
		act(() => actions.openTpSl(tpSlTarget("HYPE")));
		act(() => actions.openIsolatedMargin(marginTarget("HYPE")));
		switchIdentity({ address: OTHER, clientKey: OTHER });
		expect(sessionId("tpSl")).toBeDefined();
		expect(sessionId("isolatedMargin")).toBeDefined();
	});

	it("does not show a detached session again and keeps its slot until its request ends it", () => {
		act(() => actions.openReverse(reverseTarget("HYPE")));
		const id = sessionId("reverse") ?? "";
		act(() => (rendered.reverse?.onSessionSubmit as (sessionId: string) => void)(id));
		act(() => actions.openTpSl(tpSlTarget("HYPE")));

		act(() => endPositionDialogSessionsOnHostUnmount());
		expect(rendered.reverse?.session).toBeNull();
		expect(rendered.tpSl?.session).toBeNull();
		expect(hasSession).toBe(true);

		act(() => actions.openReverse(reverseTarget("HYPE")));
		expect(rendered.reverse?.session).toBeNull();

		act(() => actions.endReverse(id));
		expect(hasSession).toBe(false);
	});

	const identityBoundOpens = [
		["closeAll", "openCloseAll", "endCloseAll", (owner: string, env: "Mainnet" | "Testnet") => snapshot(owner, env)],
		[
			"reverse",
			"openReverse",
			"endReverse",
			(owner: string, env: "Mainnet" | "Testnet") => ({ ...reverseTarget("HYPE", owner), env }),
		],
		[
			"tpSl",
			"openTpSl",
			"endTpSl",
			(owner: string, env: "Mainnet" | "Testnet") => ({ ...tpSlTarget("HYPE", owner), env }),
		],
		[
			"isolatedMargin",
			"openIsolatedMargin",
			"endIsolatedMargin",
			(owner: string, env: "Mainnet" | "Testnet") => ({ ...marginTarget("HYPE", owner), env }),
		],
	] as const;
	const identityChanges = [
		["another account", { address: OTHER, clientKey: OTHER }, OTHER, "Mainnet"],
		["another network", { env: "Testnet" as const }, OWNER, "Testnet"],
	] as const;

	describe.each(identityChanges)("after switching to %s", (_label, next, nextOwner, nextEnv) => {
		it.each(identityBoundOpens)(
			"ignores an open of %s while the previous identity's submitted session runs",
			(slot, open, end, target) => {
				act(() => actions[open](target(OWNER, "Mainnet") as never));
				const id = sessionId(slot) ?? "";
				expect(id).not.toBe("");
				act(() => (rendered[slot]?.onSessionSubmit as (sessionId: string) => void)(id));

				switchIdentity(next);
				act(() => actions[open](target(nextOwner, nextEnv) as never));
				expect(slots[slot]?.sessionId).toBe(id);
				expect(sessionId(slot)).toBe(id);

				act(() => actions[end](id));
				expect(slots[slot]).toBeNull();
				act(() => actions[open](target(nextOwner, nextEnv) as never));
				const replacement = slots[slot]?.sessionId;
				expect(replacement).toBeDefined();
				expect(replacement).not.toBe(id);
				act(() => actions[end](id));
				expect(slots[slot]?.sessionId).toBe(replacement);
			},
		);

		it.each(identityBoundOpens)(
			"ignores an open of %s while the previous identity's detached session runs",
			(slot, open, end, target) => {
				act(() => actions[open](target(OWNER, "Mainnet") as never));
				const id = sessionId(slot) ?? "";
				act(() => (rendered[slot]?.onSessionSubmit as (sessionId: string) => void)(id));
				act(() => endPositionDialogSessionsOnHostUnmount());
				expect(slots[slot]).toMatchObject({ sessionId: id, detached: true });

				switchIdentity(next);
				act(() => actions[open](target(nextOwner, nextEnv) as never));
				expect(slots[slot]).toMatchObject({ sessionId: id, detached: true });

				act(() => actions[end](id));
				expect(slots[slot]).toBeNull();
			},
		);
	});

	it.each([
		["tpSl", "openTpSl", "endTpSl", () => tpSlTarget("HYPE")],
		["isolatedMargin", "openIsolatedMargin", "endIsolatedMargin", () => marginTarget("HYPE")],
		["limitClose", "openLimitClose", "endLimitClose", () => limitPosition],
	] as const)("detaches a %s session confirmed through the host when the host unmounts", (slot, open, end, target) => {
		act(() => actions[open](target() as never));
		const id = sessionId(slot) ?? "";
		expect(id).not.toBe("");
		act(() => (rendered[slot]?.onSessionSubmit as (sessionId: string) => void)(id));

		act(() => endPositionDialogSessionsOnHostUnmount());
		expect(slots[slot]).toMatchObject({ sessionId: id, detached: true });
		expect(rendered[slot]?.session).toBeNull();

		act(() => actions[open](target() as never));
		expect(slots[slot]?.sessionId).toBe(id);

		act(() => actions[end](id));
		expect(slots[slot]).toBeNull();
		expect(hasSession).toBe(false);
	});

	it("hides a close-all session from another account and lets the current account start its own", () => {
		act(() => actions.openCloseAll(snapshot("0x2222222222222222222222222222222222222222")));
		expect(rendered.closeAll?.session).toBeNull();

		act(() => actions.openCloseAll(snapshot()));
		expect((rendered.closeAll?.session as { snapshot: PositionCloseAllSnapshot }).snapshot.owner).toBe(OWNER);
	});

	it.each(["positions/positions-tab.tsx", "mobile/mobile-positions-tab.tsx"])(
		"%s opens sessions through the store and no longer mounts their owners",
		(file) => {
			const source = readFileSync(resolve(__dirname, "../../components/trade", file), "utf8");
			expect(source).toContain("usePositionDialogActions()");
			expect(source).not.toContain("position-close-all-modal");
			expect(source).not.toContain("position-limit-close-modal");
			expect(source).not.toContain("position-reverse-confirmation-controller");
			expect(source).not.toContain("position-tpsl-modal");
			expect(source).not.toContain("position-isolated-margin-modal");
		},
	);

	it("mounts the owners from the global modal host, outside every tab panel", () => {
		const globalModals = readFileSync(
			resolve(__dirname, "../../components/trade/components/global-modals.tsx"),
			"utf8",
		);
		expect(globalModals).toContain("{props.enablePositionMarketClose && <PositionDialogHostGate />}");
	});
});
