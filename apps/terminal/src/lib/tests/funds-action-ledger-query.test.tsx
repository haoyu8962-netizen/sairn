// @vitest-environment jsdom

import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFundsActionLedger } from "@/components/funds-action/funds-action-ledger";
import { clearHistoryWalkPacersForTests } from "@/lib/trade/history-walk-pacer";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const START_TIME = 1_800_000_000_000;

const mocks = vi.hoisted(() => ({ info: null as unknown }));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ env: "Mainnet", info: mocks.info }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface LedgerRequest {
	body: unknown;
	signal: AbortSignal;
}

function Probe() {
	useFundsActionLedger({ user: OWNER, startTime: START_TIME }, { enabled: true, refetchInterval: 0 });
	return null;
}

describe("useFundsActionLedger", () => {
	let container: HTMLDivElement;
	let queryClient: QueryClient;
	let requests: LedgerRequest[];
	let root: Root;

	beforeEach(() => {
		vi.useFakeTimers();
		clearHistoryWalkPacersForTests();
		requests = [];
		vi.stubGlobal(
			"fetch",
			vi.fn((_url: string | URL, init: RequestInit) => {
				const signal = init.signal as AbortSignal;
				requests.push({ body: JSON.parse(String(init.body)), signal });
				if (requests.length === 1) {
					return Promise.resolve(new Response("rate limited", { status: 429, headers: { "Retry-After": "1" } }));
				}
				return new Promise<Response>((_resolve, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason), { once: true });
				});
			}),
		);
		mocks.info = new InfoClient({ transport: new HttpTransport() });
		queryClient = new QueryClient();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		queryClient.clear();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("aborts the retried request in flight through the SDK when the query is cancelled, and sends no more", async () => {
		act(() =>
			root.render(
				<QueryClientProvider client={queryClient}>
					<Probe />
				</QueryClientProvider>,
			),
		);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(0);
		});

		expect(requests).toHaveLength(1);
		expect(requests[0].body).toEqual({ type: "userNonFundingLedgerUpdates", user: OWNER, startTime: START_TIME });

		await act(async () => {
			await vi.advanceTimersByTimeAsync(1_000);
		});

		expect(requests).toHaveLength(2);
		expect(requests[1].signal.aborted).toBe(false);

		await act(async () => {
			await queryClient.cancelQueries({ queryKey: ["hl", "funds-action-ledger"] });
		});

		expect(requests[1].signal.aborted).toBe(true);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(180_000);
		});
		expect(requests).toHaveLength(2);
	});
});
