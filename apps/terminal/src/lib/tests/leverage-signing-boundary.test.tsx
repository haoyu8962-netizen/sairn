// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { IRequestTransport } from "@nktkas/hyperliquid";
import { createExchangeClient, setTransactionDelayProtectionReader } from "@sairn/hl-react/clients";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAssetLeverage } from "@/hooks/trade/use-asset-leverage";
import { hasOpenLeverageChange, resetLeverageChangesForTests } from "@/lib/trade/leverage-change-tracker";
import { createOwnerSignerClient } from "../../../../../packages/hl-react/src/signing/owner-signer-client";
import { createFakeLockManager, installFakeLockManager } from "./harness/fake-lock-manager";

/**
 * A leverage or margin-mode change from the real `useAssetLeverage` and `useExchange` through the real SDK client to
 * the wallet and the HTTP transport; only the account feeds, the exchange's clock and the network are doubles. The
 * owner signs through the email wallet's own client, whose session checks wait between the SDK and the wallet and
 * again between the SDK and the HTTP request.
 */

const ownerAccount = privateKeyToAccount(`0x${"0".repeat(63)}2`);
const OWNER = "0x2b5ad5c4795c026514f8317c7a215e218dccd6cf";
const OTHER_OWNER = "0x2222222222222222222222222222222222222222";
const AGENT = "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf";
const AGENT_SIGNATURE = `0x${"1".repeat(128)}1b`;
const EXPIRY_MS = 15_000;
const IN_PROGRESS = "Another action for this market is already in progress.";
const RELOAD_FIRST =
	"The result of an earlier leverage or margin mode change is unknown. Reload the page, then try again.";

type Mode = "cross" | "isolated";

const state = vi.hoisted(() => ({
	owner: "0x2b5ad5c4795c026514f8317c7a215e218dccd6cf",
	network: "mainnet" as "mainnet" | "testnet",
	market: { kind: "perp", name: "ETH", assetId: 1, maxLeverage: 50 } as Record<string, unknown>,
	shown: { type: "cross", value: 20 } as { type: "cross" | "isolated"; value: number },
	applied: { type: "cross", value: 20 } as { type: "cross" | "isolated"; value: number },
	trading: null as unknown,
	ownerSigner: null as unknown,
	agentPublicKey: null as string | null,
	clockWaits: [] as Array<() => Promise<void>>,
	/** The exchange's clock against the device's, `null` while no exchange time has arrived. */
	exchangeClockOffset: 0 as number | null,
	readActiveAsset: vi.fn(),
	/** The next session checks of the email wallet's client, each run while that check is waiting. */
	ownerChecks: [] as Array<() => void>,
	ownerCurrent: true,
	lifecycle: { id: Symbol("leverage-signing-boundary"), active: true },
}));

vi.mock("../../../../../packages/hl-react/src/internal/exchange/server-clock", async (importOriginal) => ({
	...(await importOriginal<object>()),
	createServerClock: () => ({
		sync: async () => {},
		getExpiresAfter: async () => {
			await state.clockWaits.shift()?.();
			return Date.now() + 15_000;
		},
		estimateNow: () => (state.exchangeClockOffset === null ? undefined : Date.now() + state.exchangeClockOffset),
	}),
}));

vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		agentPublicKey: state.agentPublicKey,
		info: {},
		subscription: {},
		trading: state.trading,
		user: {},
		userWalletMismatch: false,
	}),
}));

vi.mock("../../../../../packages/hl-react/src/signing/owner-signer-provider", () => ({
	useHyperliquidOwnerSigner: () => state.ownerSigner,
}));

function hyperliquidValue() {
	return {
		builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
		clientKey: state.owner,
		enforceLegalActions: false,
		env: state.network === "mainnet" ? "Mainnet" : "Testnet",
		exchangeLifecycle: state.lifecycle,
		exchangeSession: state.lifecycle,
		info: { activeAssetData: state.readActiveAsset },
		sessionMode: "wallet",
	};
}

vi.mock("@sairn/hl-react/provider", () => ({ useHyperliquid: () => hyperliquidValue() }));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: state.owner, isConnected: true }),
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	useMarginMode: () => "cross",
	useNetwork: () => state.network,
	useGlobalSettingsActions: () => ({ setMarginMode: vi.fn() }),
}));

vi.mock("@/lib/hyperliquid", async () => ({
	useExchange: (await import("@sairn/hl-react/hooks/useExchange")).useExchange,
	useHyperliquid: () => hyperliquidValue(),
	getMarketCapabilities: (market: { onlyIsolated?: boolean }) => ({
		isOnlyIsolated: market?.onlyIsolated === true,
		allowsCrossMargin: market?.onlyIsolated !== true,
	}),
	useSelectedMarketInfo: () => ({ data: state.market }),
	useSubscription: () => ({
		data: { coin: state.market.name, user: state.owner, leverage: state.shown },
		status: "active",
		isStale: false,
		lastMessageAt: Date.now(),
	}),
	useUserPositions: () => ({
		getPosition: () => null,
		isLoading: false,
		hasError: false,
		isStale: false,
		receivedAt: Date.now(),
	}),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface SentRequest {
	action: { type: string; asset: number; isCross: boolean; leverage: number };
	expiresAfter?: number;
}

function createTransport() {
	const answer = vi.fn(
		async (_payload: SentRequest): Promise<unknown> => ({ status: "ok", response: { type: "default" } }),
	);
	const sent: SentRequest[] = [];
	const request = vi.fn(async (endpoint: string, payload: SentRequest) => {
		if (endpoint !== "exchange") throw new Error(`Unexpected ${endpoint} request`);
		sent.push(payload);
		const response = await answer(payload);
		const { isCross, leverage } = payload.action;
		state.applied = { type: isCross ? "cross" : "isolated", value: leverage };
		return response;
	});
	return { transport: { isTestnet: false, request } as unknown as IRequestTransport, answer, sent };
}

describe.each(["owner", "agent"] as const)("a leverage change at the signing boundary with the %s signer", (signer) => {
	let root: Root;
	let container: HTMLDivElement;
	let queryClient: QueryClient;
	let restoreLocks: () => void;
	let locks: LockManager;
	let hook: ReturnType<typeof useAssetLeverage>;
	let signTypedData: ReturnType<typeof vi.fn>;
	let sent: SentRequest[];
	let answer: ReturnType<typeof createTransport>["answer"];
	let perfOffset: number;
	let protection: boolean;

	function seedSession(owner: string, env: "Mainnet" | "Testnet") {
		localStorage.setItem(
			`hyperliquid_agent_registration_session_${env}_${owner}`,
			JSON.stringify({ version: 1, epoch: "11111111-1111-4111-8111-111111111111", state: "active" }),
		);
		localStorage.setItem(
			`hyperliquid_agent_${env}_${owner}`,
			JSON.stringify({ privateKey: `0x${"0".repeat(63)}1`, publicKey: AGENT, source: "local-registration" }),
		);
	}

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
		perfOffset = 0;
		const startedAt = Date.now();
		vi.spyOn(performance, "now").mockImplementation(() => 1_000_000 + (Date.now() - startedAt) + perfOffset);
		localStorage.clear();
		resetLeverageChangesForTests();
		for (const owner of [OWNER, OTHER_OWNER])
			for (const env of ["Mainnet", "Testnet"] as const) seedSession(owner, env);
		state.owner = OWNER;
		state.network = "mainnet";
		state.market = { kind: "perp", name: "ETH", assetId: 1, maxLeverage: 50 };
		state.clockWaits = [];
		state.exchangeClockOffset = 0;
		setAccount("cross", 20);
		state.readActiveAsset
			.mockReset()
			.mockImplementation(async (params: object) => ({ ...params, leverage: state.applied }));
		protection = true;
		setTransactionDelayProtectionReader(() => protection);
		const created = createTransport();
		sent = created.sent;
		answer = created.answer;
		state.ownerChecks = [];
		state.ownerCurrent = true;
		state.agentPublicKey = signer === "owner" ? null : AGENT;
		if (signer === "owner") {
			signTypedData = vi.fn(async (typedData: never) => ownerAccount.signTypedData(typedData));
			const ownerSigner = {
				ownerAddress: OWNER as `0x${string}`,
				wallet: {
					getAddresses: async () => {
						await Promise.resolve();
						state.ownerChecks.shift()?.();
						return [OWNER as `0x${string}`];
					},
					getChainId: async () => 42161,
					signTypedData: signTypedData as never,
				},
				assertCurrent: () => {
					if (!state.ownerCurrent) throw new Error("The wallet directory is not ready");
				},
			};
			state.ownerSigner = ownerSigner;
			state.trading = createOwnerSignerClient(ownerSigner, false, created.transport);
		} else {
			signTypedData = vi.fn(async (_typedData: unknown) => AGENT_SIGNATURE);
			state.ownerSigner = null;
			const wallet = { address: AGENT, signTypedData };
			state.trading = createExchangeClient(wallet as never, false, undefined, created.transport);
		}
		locks = createFakeLockManager();
		restoreLocks = installFakeLockManager(locks);
		queryClient = new QueryClient();
		container = document.createElement("div");
		root = createRoot(container);
		render();
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		restoreLocks();
		localStorage.clear();
		setTransactionDelayProtectionReader(() => true);
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	function setAccount(type: Mode, value: number) {
		state.shown = { type, value };
		state.applied = { type, value };
	}

	function Probe() {
		hook = useAssetLeverage();
		return null;
	}

	function render() {
		act(() =>
			root.render(
				<QueryClientProvider client={queryClient}>
					<Probe />
				</QueryClientProvider>,
			),
		);
	}

	async function advance(ms: number) {
		await act(async () => {
			await vi.advanceTimersByTimeAsync(ms);
		});
	}

	/** Lets work that no fake timer drives finish: recovering the signer of a real signature loads its curve. */
	async function settle(isDone: () => boolean) {
		for (let turn = 0; turn < 200 && !isDone(); turn += 1) {
			await act(async () => {
				await vi.advanceTimersByTimeAsync(0);
				await new Promise((resolve) => setImmediate(resolve));
			});
		}
	}

	/** The outcome of a change: `null` once it succeeded, otherwise the message the user is shown. */
	async function run(change: () => Promise<unknown>): Promise<string | null> {
		let outcome: string | null | undefined;
		act(() => {
			void change().then(
				() => {
					outcome = null;
				},
				(error: Error) => {
					outcome = error.message;
				},
			);
		});
		await settle(() => outcome !== undefined);
		if (outcome === undefined) throw new Error("The change did not settle");
		return outcome;
	}

	/** Holds the nonce lock as another tab would, so the change waits inside the SDK after its last guard. */
	async function startBehindNonceLock(change: () => Promise<unknown>) {
		let release = () => {};
		const signerAddress = (signer === "owner" ? OWNER : AGENT).toLowerCase();
		void locks.request(
			`hyperliquid_exchange_nonce:Mainnet:${signerAddress}`,
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		);
		let outcome: string | null | undefined;
		act(() => {
			void change().then(
				() => {
					outcome = null;
				},
				(error: Error) => {
					outcome = error.message;
				},
			);
		});
		await advance(0);
		expect(outcome).toBeUndefined();
		expect(signTypedData).not.toHaveBeenCalled();
		return async () => {
			release();
			await settle(() => outcome !== undefined);
			return outcome;
		};
	}

	function switchMode() {
		return hook.switchMarginMode("isolated");
	}

	describe("the setting sent again unchanged", () => {
		it.each([
			[3_000, null, 1],
			[3_001, "Active asset data is unavailable", 0],
			[3_500, "Active asset data is unavailable", 0],
		] as const)("waits %i ms for the nonce after it was confirmed", async (wait, outcome, count) => {
			const grant = await startBehindNonceLock(switchMode);
			expect(state.readActiveAsset).toHaveBeenCalledOnce();
			await advance(wait);
			expect(await grant()).toBe(outcome);
			expect(signTypedData).toHaveBeenCalledTimes(count);
			expect(sent).toHaveLength(count);
		});

		it("waits for the exchange's clock after it was confirmed", async () => {
			state.clockWaits.push(() => new Promise((resolve) => setTimeout(resolve, 3_001)));
			let outcome: unknown;
			act(() => {
				void switchMode().catch((error: Error) => {
					outcome = error.message;
				});
			});
			await advance(3_001);
			expect(outcome).toBe("Active asset data is unavailable");
			expect(signTypedData).not.toHaveBeenCalled();
			expect(sent).toEqual([]);
		});

		it.each([
			["the system clock was moved back", -3_600_000, 3_600_000 + 3_001],
			["the system clock was set back by part of the wait", 2_000, 2_000],
			["the device slept and only the system clock went on", 3_001, -3_001],
		])("is not signed when %s during that wait", async (_case, wallStep, monotonicStep) => {
			const grant = await startBehindNonceLock(switchMode);
			vi.setSystemTime(Date.now() + wallStep);
			perfOffset += monotonicStep;
			expect(await grant()).toBe("Active asset data is unavailable");
			expect(signTypedData).not.toHaveBeenCalled();
		});

		it("leaves nothing open when it was stopped before the signature, and the next try goes out", async () => {
			const grant = await startBehindNonceLock(switchMode);
			await advance(3_001);
			await grant();
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(false);
			expect(await run(switchMode)).toBeNull();
			expect(sent.map(({ action }) => action)).toEqual([
				{ type: "updateLeverage", asset: 1, isCross: false, leverage: 20 },
			]);
		});

		it("has no such limit when the user set both, or where only one mode exists", async () => {
			const grantBoth = await startBehindNonceLock(() => hook.applyMarginAndLeverage("isolated", 30));
			await advance(3_500);
			expect(await grantBoth()).toBeNull();
			signTypedData.mockClear();

			state.market = { kind: "builderPerp", name: "xyz:SMSN", assetId: 120_031, maxLeverage: 10, onlyIsolated: true };
			setAccount("isolated", 5);
			render();
			const grantOnlyIsolated = await startBehindNonceLock(() => hook.applyMarginAndLeverage("isolated", 7));
			await advance(3_500);
			expect(await grantOnlyIsolated()).toBeNull();
			expect(sent).toHaveLength(2);
			expect(state.readActiveAsset).not.toHaveBeenCalled();
		});
	});

	describe("a change whose answer was lost", () => {
		async function loseAnswer(leverage = 30) {
			answer.mockRejectedValueOnce(new Error("connection lost"));
			expect(await run(() => hook.applyMarginAndLeverage("cross", leverage))).toBe("connection lost");
			state.applied = { ...state.shown };
			sent.length = 0;
			signTypedData.mockClear();
		}

		it("blocks a switch that would resend another leverage until the exchange must have refused it", async () => {
			await loseAnswer();
			await advance(EXPIRY_MS - 1);
			render();
			expect(await run(switchMode)).toBe(IN_PROGRESS);
			await advance(1);
			render();
			expect(await run(switchMode)).toBeNull();
			expect(sent).toHaveLength(1);
		});

		it("blocks it for as long as the page lives when the request carried no expiry", async () => {
			protection = false;
			await loseAnswer();
			for (const wait of [0, EXPIRY_MS, 24 * 60 * 60 * 1_000]) {
				await advance(wait);
				render();
				expect(await run(switchMode)).toBe(RELOAD_FIRST);
			}
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(true);
			expect(signTypedData).not.toHaveBeenCalled();
			expect(sent).toEqual([]);
		});

		it.each([
			["turned off after it was sent", true, null],
			["turned on after it was sent", false, RELOAD_FIRST],
		])("follows what was sent when the protection is %s", async (_case, before, outcome) => {
			protection = before;
			await loseAnswer();
			protection = !before;
			await advance(EXPIRY_MS);
			render();
			expect(await run(switchMode)).toBe(outcome);
		});

		it.each([
			["the exchange's clock was known", null],
			["the device clock turned out to run ahead of the exchange's", -60_000],
		])("does not trust an expiry that was set before %s", async (_case, offset) => {
			state.exchangeClockOffset = offset;
			await loseAnswer();
			await advance(EXPIRY_MS);
			render();
			expect(await run(switchMode)).toBe(RELOAD_FIRST);
		});

		it("stays open while the answer is still being waited for, and closes with it", async () => {
			protection = false;
			let release = () => {};
			answer.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						release = () => resolve({ status: "ok", response: { type: "default" } });
					}),
			);
			act(() => void hook.applyMarginAndLeverage("cross", 30));
			await settle(() => sent.length > 0);
			await advance(EXPIRY_MS);
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(true);
			release();
			await advance(0);
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(false);
		});

		it("lets the same change be sent again, and then a switch that keeps what it set", async () => {
			protection = false;
			await loseAnswer(30);
			expect(await run(() => hook.applyMarginAndLeverage("cross", 30))).toBeNull();
			setAccount("cross", 30);
			render();
			expect(await run(switchMode)).toBeNull();
			expect(sent.map(({ action }) => [action.isCross, action.leverage])).toEqual([
				[true, 30],
				[false, 30],
			]);
		});

		it.each([
			["an explicit rejection", () => ({ status: "err", response: "Invalid leverage value" })],
			["a success", () => ({ status: "ok", response: { type: "default" } })],
		])("is settled by %s even without an expiry", async (_case, response) => {
			protection = false;
			answer.mockImplementationOnce(async () => response());
			await run(() => hook.applyMarginAndLeverage("cross", 30));
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(false);
			setAccount("cross", 20);
		});

		it("is not left open when the wallet refused to sign", async () => {
			protection = false;
			signTypedData.mockRejectedValueOnce(new Error("signer is gone"));
			expect(await run(() => hook.applyMarginAndLeverage("cross", 30))).not.toBeNull();
			expect(sent).toEqual([]);
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(false);
			expect(await run(switchMode)).toBeNull();
		});

		it("holds back its own account, market and network only", async () => {
			protection = false;
			await loseAnswer();
			state.market = { kind: "perp", name: "BTC", assetId: 0, maxLeverage: 50 };
			render();
			expect(await run(switchMode)).toBeNull();

			state.market = { kind: "perp", name: "ETH", assetId: 1, maxLeverage: 50 };
			setAccount("cross", 20);
			if (signer === "agent") {
				state.owner = OTHER_OWNER;
				render();
				expect(await run(switchMode)).toBeNull();
				state.owner = OWNER;
				setAccount("cross", 20);
			}
			state.network = "testnet";
			render();
			expect(await run(switchMode)).toBeNull();

			state.network = "mainnet";
			setAccount("cross", 20);
			render();
			expect(await run(switchMode)).toBe(RELOAD_FIRST);
		});
	});

	if (signer === "agent") return;

	describe("the email wallet's own session checks", () => {
		function stepClocks(wallStep: number, monotonicStep: number) {
			expect(signTypedData).not.toHaveBeenCalled();
			vi.setSystemTime(Date.now() + wallStep);
			perfOffset += monotonicStep - wallStep;
		}

		it.each([
			["the answer turned 3,001 ms old", 1, 1],
			["the page was frozen", 3_500, 3_500],
			["the device slept", 3_500, 0],
			["the system clock was moved back", -3_600_000, 3_500],
		])("sign nothing when %s during the last one before the signature", async (_case, wallStep, monotonicStep) => {
			const grant = await startBehindNonceLock(switchMode);
			await advance(3_000);
			state.ownerChecks = [() => stepClocks(wallStep, monotonicStep)];
			expect(await grant()).toBe("Active asset data is unavailable");
			expect(state.ownerChecks).toEqual([]);
			expect(signTypedData).not.toHaveBeenCalled();
			expect(sent).toEqual([]);
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(false);
		});

		const unsent = [
			["with an expiry", true, 0],
			["with an expiry but no exchange time", true, null],
			["without an expiry", false, 0],
		] as const;
		it.each([
			...unsent.map(([...settings]) => ["right after the signature", 0, ...settings] as const),
			...unsent.map(([...settings]) => ["right before the HTTP request", 1, ...settings] as const),
		])("leave nothing open when the session is lost %s (%i), %s", async (_when, passed, _case, delayed, clock) => {
			protection = delayed;
			state.exchangeClockOffset = clock;
			signTypedData.mockImplementationOnce(async (typedData: never) => {
				const signature = await ownerAccount.signTypedData(typedData);
				state.ownerChecks = [
					...Array.from({ length: passed }, () => () => {}),
					() => {
						state.ownerCurrent = false;
					},
				];
				return signature;
			});
			expect(await run(() => hook.applyMarginAndLeverage("cross", 30))).toBe(
				"Exchange request was cancelled because the active signing identity changed.",
			);
			expect(state.ownerChecks).toEqual([]);
			expect(signTypedData).toHaveBeenCalledOnce();
			expect(sent).toEqual([]);
			expect(hasOpenLeverageChange(hook.transactionIdentity)).toBe(false);

			state.ownerCurrent = true;
			render();
			expect(await run(switchMode)).toBeNull();
			expect(sent.map(({ action }) => [action.isCross, action.leverage])).toEqual([[false, 20]]);
		});
	});
});
