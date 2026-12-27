/** @vitest-environment jsdom */

import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PositionReverseTarget } from "@/hooks/trade/use-position-reverse-submit";

const hosted = vi.hoisted(() => ({ renders: 0, loadError: null as Error | null }));

vi.mock("@/components/trade/components/lazy-global-modals", () => ({
	PositionDialogHost: () => {
		if (hosted.loadError) throw hosted.loadError;
		hosted.renders += 1;
		return null;
	},
}));

vi.mock("@/lib/error-reporting/client", () => ({ reportClientError: vi.fn() }));

import { PositionDialogHostGate } from "@/components/trade/components/position-dialog-host-gate";
import { LazyComponentLoadError } from "@/lib/lazy";
import { createI18nRoot } from "@/lib/tests/harness/react";
import {
	type PositionLimitCloseSession,
	type PositionReverseSession,
	resetPositionDialogSessions,
	usePositionDialogActions,
	usePositionLimitCloseSession,
	usePositionReverseSession,
} from "@/stores/use-position-dialog-store";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const OWNER = "0x1111111111111111111111111111111111111111";

function reverseTarget(coin = "HYPE"): PositionReverseTarget {
	return {
		owner: OWNER,
		env: "Mainnet",
		coin,
		dex: "",
		assetId: 1,
		szDecimals: 2,
		signedPositionSize: "1.5",
		marginMode: "cross",
	};
}

let actions: ReturnType<typeof usePositionDialogActions>;
const sessions = {
	reverse: null as PositionReverseSession | null,
	limitClose: null as PositionLimitCloseSession | null,
};

function ActionsProbe() {
	actions = usePositionDialogActions();
	sessions.reverse = usePositionReverseSession();
	sessions.limitClose = usePositionLimitCloseSession();
	return null;
}

function getPositionDialogSessionsForTest() {
	return sessions;
}

async function flushMicrotasks() {
	await act(async () => {
		await Promise.resolve();
	});
}

describe("PositionDialogHostGate ends the sessions it hosts when the page leaves", () => {
	let containers: HTMLDivElement[];
	let roots: Root[];

	function mount(children: ReturnType<typeof createElement>): Root {
		const container = document.createElement("div");
		document.body.appendChild(container);
		const root = createRoot(container);
		containers.push(container);
		roots.push(root);
		act(() => root.render(createElement(StrictMode, null, children)));
		return root;
	}

	beforeEach(() => {
		containers = [];
		roots = [];
		hosted.renders = 0;
		resetPositionDialogSessions();
		mount(createElement(ActionsProbe));
	});

	afterEach(() => {
		for (const root of roots) act(() => root.unmount());
		for (const container of containers) container.remove();
		resetPositionDialogSessions();
	});

	it("ends idle sessions when the gate unmounts and does not show them again on return", async () => {
		const gate = mount(createElement(PositionDialogHostGate));
		act(() => actions.openReverse(reverseTarget()));
		act(() => actions.openLimitClose({ coin: "HYPE", dex: "", owner: OWNER, env: "Mainnet" } as never));
		expect(hosted.renders).toBeGreaterThan(0);

		act(() => gate.unmount());
		await flushMicrotasks();
		const state = getPositionDialogSessionsForTest();
		expect(state.reverse).toBeNull();
		expect(state.limitClose).toBeNull();

		hosted.renders = 0;
		mount(createElement(PositionDialogHostGate));
		await flushMicrotasks();
		expect(hosted.renders).toBe(0);
	});

	it("keeps a session opened before the gate mounts through StrictMode's simulated unmount", async () => {
		act(() => actions.openReverse(reverseTarget()));
		mount(createElement(PositionDialogHostGate));
		await flushMicrotasks();
		expect(getPositionDialogSessionsForTest().reverse).not.toBeNull();
	});

	it("detaches a submitted session instead of ending it, so a second open stays ignored until it settles", async () => {
		const gate = mount(createElement(PositionDialogHostGate));
		act(() => actions.openReverse(reverseTarget()));
		const sessionId = getPositionDialogSessionsForTest().reverse?.sessionId ?? "";
		act(() => actions.markSubmitted("reverse", sessionId));

		act(() => gate.unmount());
		await flushMicrotasks();
		expect(getPositionDialogSessionsForTest().reverse).toMatchObject({ sessionId, submitted: true, detached: true });

		act(() => actions.openReverse(reverseTarget()));
		expect(getPositionDialogSessionsForTest().reverse?.sessionId).toBe(sessionId);

		act(() => actions.endReverse(sessionId));
		expect(getPositionDialogSessionsForTest().reverse).toBeNull();
	});

	it("shows a dismissible error when the dialogs could not load, ends the session on close and tries again on the next open", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
		const container = document.createElement("div");
		document.body.appendChild(container);
		containers.push(container);
		const root = createI18nRoot(container);
		roots.push(root);
		hosted.loadError = new LazyComponentLoadError(new Error("chunk"), () => {
			hosted.loadError = null;
		});

		act(() => root.render(createElement(PositionDialogHostGate)));
		act(() => actions.openReverse(reverseTarget()));
		expect(document.body.textContent).toContain("This panel could not be loaded.");

		act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click());
		expect(getPositionDialogSessionsForTest().reverse).toBeNull();

		act(() => actions.openReverse(reverseTarget()));
		expect(hosted.renders).toBeGreaterThan(0);
	});
});
