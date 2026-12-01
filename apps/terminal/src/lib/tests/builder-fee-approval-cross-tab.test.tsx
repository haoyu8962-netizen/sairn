// @vitest-environment jsdom

import { AbstractWalletError } from "@nktkas/hyperliquid";
import {
	BuilderFeeApprovalInProgressError,
	BuilderFeeApprovalUnavailableError,
} from "@sairn/hl-react/internal/exchange/builder-fee-approval-errors";
import {
	ExchangeActionDeadlineError,
	type ExchangeSigningDeadlineSlot,
	startExchangeActionDeadline,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import type { HyperliquidExchangeSessionLease } from "@sairn/hl-react/provider";
import { infoKey } from "@sairn/hl-react/query/info";
import { useBuilderFeeApproval } from "@sairn/hl-react/signing/use-builder-fee-approval";
import { useTradingAuthorization } from "@sairn/hl-react/signing/use-trading-authorization";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createContext, useContext } from "react";
import { createRoot } from "react-dom/client";
import { type Address, getAddress } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "0x1234567890abcdef1234567890abcdef12345678";
const BUILDER = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
const FEE = 10;
const APPROVAL_LOCK = `hyperliquid_builder_fee:Mainnet:${OWNER}:${BUILDER}`;
const PENDING_KEY = `${APPROVAL_LOCK}:pending:v1`;

interface TabIdentity {
	env: "Mainnet" | "Testnet";
	owner: Address;
	builder: Address;
}

const primary: TabIdentity = { env: "Mainnet", owner: OWNER, builder: BUILDER };
function session(identity: TabIdentity): HyperliquidExchangeSessionLease {
	return { env: identity.env, clientKey: identity.owner, id: Symbol(), active: true, sessionMode: "wallet" };
}

const Tab = createContext({ ...primary, exchangeSession: session(primary) });
const allowances = new Map<string, number>();

function allowanceKey(env: TabIdentity["env"], user: Address, builder: Address) {
	return [env, user.toLowerCase(), builder.toLowerCase()].join("/");
}

function mockInfo(env: TabIdentity["env"]) {
	return {
		maxBuilderFee: vi.fn(async ({ user, builder }: { user: Address; builder: Address }, _signal?: AbortSignal) => {
			return allowances.get(allowanceKey(env, user, builder)) ?? 0;
		}),
	};
}

const info = { Mainnet: mockInfo("Mainnet"), Testnet: mockInfo("Testnet") };
const signApproval = vi.fn(async (identity: TabIdentity, args: { builder: Address; maxFeeRate: string }) => {
	expect(args.maxFeeRate).toBe("0.01%");
	allowances.set(allowanceKey(identity.env, identity.owner, args.builder), FEE);
});

vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => {
		const { owner, env, builder, exchangeSession } = useContext(Tab);
		return {
			clientKey: owner,
			env,
			builderConfig: { b: builder, f: FEE },
			info: info[env],
			sessionMode: "wallet",
			exchangeSession,
		};
	},
}));

vi.mock("@sairn/hl-react/transport-provider", () => ({
	useHyperliquidTransport: () => {
		const { env } = useContext(Tab);
		return { env, info: info[env] };
	},
}));

vi.mock("../../../../../packages/hl-react/src/signing/owner-signer-provider", () => ({
	useHyperliquidOwnerSigner: () => ({ ownerAddress: useContext(Tab).owner, wallet: {}, assertCurrent: () => {} }),
}));

vi.mock("@sairn/hl-react/hooks/useExchange", () => ({
	useExchange: (method: string) => {
		expect(method).toBe("approveBuilderFee");
		const identity = useContext(Tab);
		return { mutateAsync: (args: Parameters<typeof signApproval>[1]) => signApproval(identity, args) };
	},
}));

vi.mock("@sairn/hl-react/signing/use-agent-registration", () => ({
	useAgentRegistration: () => ({ status: "idle", error: null, register: vi.fn() }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function gate() {
	let release!: () => void;
	const promise = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { promise, release };
}

function installLocks(initialHolder: Promise<void> = Promise.resolve()) {
	const tails = new Map<string, Promise<void>>();
	const holders = new Map<string, () => void>();
	async function dispatch(name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) {
		if (options.ifAvailable && tails.has(name)) return callback(null);
		const previous = tails.get(name) ?? initialHolder;
		const held = gate();
		const tail = previous.then(() => held.promise);
		tails.set(name, tail);
		void tail.then(() => {
			if (tails.get(name) === tail) tails.delete(name);
		});
		function release() {
			if (holders.get(name) === release) holders.delete(name);
			held.release();
		}
		const signal = options.signal;
		let abort!: () => void;
		const aborted = new Promise<never>((_, reject) => {
			abort = () => reject(signal?.reason);
			if (signal?.aborted) abort();
			else signal?.addEventListener("abort", abort, { once: true });
		});
		try {
			await Promise.race([previous, aborted]);
			holders.set(name, release);
			return await callback({ name, mode: "exclusive" });
		} finally {
			signal?.removeEventListener("abort", abort);
			release();
		}
	}
	const request = vi.fn(dispatch);
	const query = async () => ({
		held: Array.from(holders.keys(), (name) => ({ name, mode: "exclusive" })),
		pending: [],
	});
	Object.defineProperty(navigator, "locks", { configurable: true, value: { request, query } });
	return {
		request,
		dispatch,
		closeHoldingPage: () => {
			for (const release of holders.values()) release();
		},
	};
}

const cleanups = new Set<() => void>();

function useApproveFee() {
	return useBuilderFeeApproval().approve;
}

function useAuthorizeTrading() {
	return useTradingAuthorization().authorize;
}

type Approve = (deadline?: ExchangeSigningDeadlineSlot) => Promise<unknown>;

async function mountTab(identity: TabIdentity, useApprove: () => Approve = useApproveFee) {
	const root = createRoot(document.createElement("div"));
	const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
	let approve!: Approve;
	function Probe() {
		approve = useApprove();
		return null;
	}

	let exchangeSession = session(identity);
	async function render(next: TabIdentity) {
		if (next.env !== exchangeSession.env || next.owner !== exchangeSession.clientKey) {
			exchangeSession.active = false;
			exchangeSession = session(next);
		}
		await act(async () => {
			root.render(
				<Tab.Provider value={{ ...next, exchangeSession }}>
					<QueryClientProvider client={client}>
						<Probe />
					</QueryClientProvider>
				</Tab.Provider>,
			);
		});
	}

	await render(identity);
	function unmount() {
		cleanups.delete(unmount);
		exchangeSession.active = false;
		act(() => root.unmount());
		client.clear();
	}
	cleanups.add(unmount);
	return { approve, render, client, unmount };
}

describe("cross-tab builder fee approval", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		localStorage.clear();
		installLocks();
	});

	afterEach(() => {
		for (const cleanup of cleanups) cleanup();
		Reflect.deleteProperty(navigator, "locks");
		allowances.clear();
		vi.resetAllMocks();
		vi.useRealTimers();
	});

	it("reads two initially insufficient allowances and signs only once for the same owner and builder", async () => {
		const first = await mountTab(primary);
		const second = await mountTab({ ...primary, owner: getAddress(OWNER), builder: getAddress(BUILDER) });
		const { request, dispatch } = installLocks();
		const grantFirst = gate();
		const grantSecond = gate();
		request
			.mockImplementationOnce(async (...args) => {
				await grantFirst.promise;
				return dispatch(...args);
			})
			.mockImplementationOnce(async (...args) => {
				await grantSecond.promise;
				return dispatch(...args);
			});
		const readFee = info.Mainnet.maxBuilderFee;
		readFee.mockClear();
		readFee.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
		await act(async () => {
			const one = first.approve();
			const two = second.approve();
			await vi.advanceTimersByTimeAsync(0);
			expect(readFee).toHaveBeenCalledTimes(2);
			expect(signApproval).not.toHaveBeenCalled();
			expect(request).toHaveBeenCalledTimes(2);
			grantFirst.release();
			await one;
			grantSecond.release();
			await two;
		});
		expect(signApproval).toHaveBeenCalledTimes(1);
		expect(readFee).toHaveBeenCalledTimes(5);
		expect(await readFee.mock.results.at(-1)?.value).toBe(FEE);
		const key = infoKey("maxBuilderFee", { user: getAddress(OWNER), builder: getAddress(BUILDER) }, "Mainnet");
		expect(second.client.getQueryData(key)).toBe(FEE);
	});

	it.each([
		["owner", { ...primary, owner: BUILDER }],
		["network", { ...primary, env: "Testnet" }],
		["builder", { ...primary, builder: OWNER }],
	] satisfies [string, TabIdentity][])(
		"does not block another %s while the first approval is pending",
		async (_field, other) => {
			const first = await mountTab(primary);
			const second = await mountTab(other);
			const pendingWallet = gate();
			signApproval.mockImplementationOnce(async (identity, args) => {
				await pendingWallet.promise;
				allowances.set(allowanceKey(identity.env, identity.owner, args.builder), FEE);
			});
			await act(async () => {
				const pending = first.approve();
				await vi.advanceTimersByTimeAsync(0);
				expect(signApproval).toHaveBeenCalledOnce();

				const otherAccount = second.approve();
				await vi.advanceTimersByTimeAsync(0);
				const countBeforeRelease = signApproval.mock.calls.length;
				pendingWallet.release();
				await Promise.all([pending, otherAccount]);
				expect(countBeforeRelease).toBe(2);
			});
		},
	);

	it("abandons the shared approval lock wait at the original deadline without signing or replaying", async () => {
		const holder = gate();
		const { request } = installLocks();
		const held = navigator.locks.request(APPROVAL_LOCK, { mode: "exclusive" }, () => holder.promise);
		const tab = await mountTab(primary);
		request.mockClear();
		const deadline = startExchangeActionDeadline();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(6_000);
			let failure: unknown;
			const done = tab.approve(deadline).catch((error: unknown) => {
				failure = error;
			});
			await vi.advanceTimersByTimeAsync(8_999);
			expect(request.mock.calls.map(([name]) => name)).toEqual([
				expect.stringMatching(/^hyperliquid_builder_fee_pending:/),
				APPROVAL_LOCK,
			]);
			expect(failure).toBeUndefined();
			await vi.advanceTimersByTimeAsync(1);
			expect(failure).toBeInstanceOf(BuilderFeeApprovalInProgressError);
			expect((await navigator.locks.query()).held?.map(({ name }) => name)).toEqual([APPROVAL_LOCK]);
			holder.release();
			await Promise.all([done, held]);
			await vi.advanceTimersByTimeAsync(0);
		});
		expect(signApproval).not.toHaveBeenCalled();
	});

	it("reports a signing deadline if the browser delays granting the new attempt lock", async () => {
		const grant = gate();
		const { request } = installLocks(grant.promise);
		const tab = await mountTab(primary);
		await act(async () => {
			const result = tab.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(15_000);
			expect(request.mock.calls.map(([name]) => name)).toEqual([
				expect.stringMatching(/^hyperliquid_builder_fee_pending:/),
			]);
			expect(await result).toBeInstanceOf(ExchangeActionDeadlineError);
			grant.release();
		});
		expect(signApproval).not.toHaveBeenCalled();
	});

	it.each([
		["network", { ...primary, env: "Testnet" }],
		["builder", { ...primary, builder: OWNER }],
	] satisfies [string, TabIdentity][])(
		"drops an approval when the %s changes during the locked read",
		async (_field, changed) => {
			const tab = await mountTab(primary);
			const reading = gate();
			const readFee = info.Mainnet.maxBuilderFee;
			readFee.mockClear();
			readFee.mockResolvedValueOnce(0).mockImplementationOnce(async () => {
				await reading.promise;
				return 0;
			});
			let pending!: Promise<unknown>;
			await act(async () => {
				pending = tab.approve().catch((error: unknown) => error);
				await vi.advanceTimersByTimeAsync(0);
				expect(readFee).toHaveBeenCalledTimes(2);
			});
			await tab.render(changed);
			let outcome: unknown;
			await act(async () => {
				reading.release();
				outcome = await pending;
			});
			expect(outcome).toBeInstanceOf(Error);
			expect(signApproval).not.toHaveBeenCalled();
		},
	);

	it("does not need Web Locks when the initial allowance is already sufficient", async () => {
		Reflect.deleteProperty(navigator, "locks");
		allowances.set(allowanceKey(primary.env, OWNER, BUILDER), FEE);
		const tab = await mountTab(primary);
		await act(async () => {
			await tab.approve();
		});
		expect(signApproval).not.toHaveBeenCalled();
	});

	it("requires Web Locks to submit an approval", async () => {
		Reflect.deleteProperty(navigator, "locks");
		const tab = await mountTab(primary);
		let failure: unknown;
		await act(async () => {
			failure = await tab.approve().catch((error: unknown) => error);
		});
		expect(failure).toBeInstanceOf(BuilderFeeApprovalUnavailableError);
		expect(signApproval).not.toHaveBeenCalled();
	});

	it("reports unavailable coordination when both Web Locks and randomUUID are missing", async () => {
		Reflect.deleteProperty(navigator, "locks");
		const tab = await mountTab(primary);
		vi.stubGlobal("crypto", {});
		try {
			await act(async () => {
				await expect(tab.approve()).rejects.toBeInstanceOf(BuilderFeeApprovalUnavailableError);
			});
			expect(signApproval).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it.each([
		["approval", useApproveFee, 1],
		["trading authorization", useAuthorizeTrading, 2],
	] as const)(
		"confirms %s independently of a pre-lock query still in flight",
		async (_flow, useApprove, initialReads) => {
			const holder = gate();
			const held = navigator.locks.request(APPROVAL_LOCK, { mode: "exclusive" }, () => holder.promise);
			const tab = await mountTab(primary, useApprove);
			const passiveFetch = gate();
			const readFee = info.Mainnet.maxBuilderFee;
			readFee.mockClear();
			const approvedAllowance = FEE + 1;
			const key = infoKey("maxBuilderFee", { user: OWNER, builder: BUILDER }, "Mainnet");

			await act(async () => {
				let completed = false;
				const approval = tab.approve().then(() => {
					completed = true;
				});
				await vi.advanceTimersByTimeAsync(0);
				expect(readFee).toHaveBeenCalledTimes(initialReads);
				readFee.mockImplementationOnce(async () => {
					await passiveFetch.promise;
					return 0;
				});
				const oldQuery = tab.client.resetQueries({ queryKey: key, exact: true });
				await vi.advanceTimersByTimeAsync(0);
				expect(readFee).toHaveBeenCalledTimes(initialReads + 1);
				expect(tab.client.getQueryData(key)).toBeUndefined();
				allowances.set(allowanceKey(primary.env, OWNER, BUILDER), approvedAllowance);
				holder.release();
				await vi.advanceTimersByTimeAsync(0);
				const completedWhileOldQueryPending = completed;
				passiveFetch.release();
				await Promise.all([approval, oldQuery, held]);
				expect(completedWhileOldQueryPending).toBe(true);
			});
			expect(tab.client.getQueryData(key)).toBe(approvedAllowance);
			expect(signApproval).not.toHaveBeenCalled();
		},
	);

	it("fails closed when the locked allowance query fails", async () => {
		const tab = await mountTab(primary);
		info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockRejectedValueOnce(new Error("no response"));
		let failure: unknown;
		await act(async () => {
			failure = await tab.approve().catch((error: unknown) => error);
		});
		expect(failure).toMatchObject({ message: "Could not load builder fee status" });
		expect(signApproval).not.toHaveBeenCalled();
	});

	it("fails closed when the locked allowance is missing", async () => {
		const tab = await mountTab(primary);
		info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockResolvedValueOnce(null as unknown as number);
		let failure: unknown;
		await act(async () => {
			failure = await tab.approve().catch((error: unknown) => error);
		});
		expect(failure).toBeInstanceOf(Error);
		expect(signApproval).not.toHaveBeenCalled();
	});

	it("aborts a locked allowance read when its timer expires", async () => {
		const tab = await mountTab(primary);
		const reading = gate();
		let lockedReadSignal: AbortSignal | undefined;
		info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockImplementationOnce(async (_params, signal) => {
			lockedReadSignal = signal;
			await reading.promise;
			return 0;
		});
		let failure: unknown;
		await act(async () => {
			const pending = tab.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(15_001);
			expect(lockedReadSignal?.aborted).toBe(true);
			reading.release();
			failure = await pending;
		});
		expect(failure).toBeInstanceOf(ExchangeActionDeadlineError);
		expect(signApproval).not.toHaveBeenCalled();
	});

	it.each([
		["insufficient", 0],
		["sufficient", FEE],
	] as const)(
		"handles a wall-clock jump before the read timer fires with a %s allowance",
		async (_state, allowance) => {
			const tab = await mountTab(primary);
			const reading = gate();
			const started = gate();
			info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockImplementationOnce(async () => {
				started.release();
				await reading.promise;
				return allowance;
			});
			await act(async () => {
				const pending = tab.approve().catch((error: unknown) => error);
				await started.promise;
				vi.setSystemTime(Date.now() + 16_000);
				reading.release();
				const result = await pending;
				expect(signApproval).not.toHaveBeenCalled();
				if (allowance === FEE) expect(result).toBeUndefined();
				else expect(result).toBeInstanceOf(ExchangeActionDeadlineError);
			});
		},
	);

	it.each(["before publishing", "during storage write"])(
		"lets the queued tab approve if the earlier attempt expires %s",
		async (when) => {
			const first = await mountTab(primary);
			const second = await mountTab({ ...primary, owner: getAddress(OWNER) });
			const { request } = installLocks();
			const reading = gate();
			const started = gate();
			info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockImplementationOnce(async () => {
				started.release();
				await reading.promise;
				return 0;
			});
			const setItem = Storage.prototype.setItem;
			const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
				setItem.call(this, key, value);
				if (key === PENDING_KEY && when === "during storage write") vi.setSystemTime(Date.now() + 1);
			});
			try {
				await act(async () => {
					const old = first.approve().catch((error: unknown) => error);
					await started.promise;
					await vi.advanceTimersByTimeAsync(10_000);
					const fresh = second.approve().catch((error: unknown) => error);
					await vi.advanceTimersByTimeAsync(0);
					expect(request.mock.calls.filter(([name]) => name === APPROVAL_LOCK)).toHaveLength(2);
					vi.setSystemTime(Date.now() + (when === "before publishing" ? 6_000 : 4_999));
					reading.release();
					expect(await old).toBeInstanceOf(ExchangeActionDeadlineError);
					expect(await fresh).toBeUndefined();
					expect(signApproval).toHaveBeenCalledOnce();
					expect(signApproval.mock.calls[0][0].owner).toBe(getAddress(OWNER));
					if (when === "before publishing") {
						expect(writes.mock.calls.filter(([key]) => key === PENDING_KEY)).toHaveLength(1);
					}
				});
			} finally {
				writes.mockRestore();
			}
		},
	);

	it("expires before signing if the wall clock jumps during the fresh read for an orphaned attempt", async () => {
		const tab = await mountTab(primary);
		const pending = JSON.stringify({ id: "pending-elsewhere", startedAt: Date.now(), fee: FEE, unknown: false });
		localStorage.setItem(PENDING_KEY, pending);
		const reading = gate();
		const started = gate();
		info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockImplementationOnce(async () => {
			started.release();
			await reading.promise;
			return 0;
		});
		await act(async () => {
			const request = tab.approve().catch((error: unknown) => error);
			await started.promise;
			vi.setSystemTime(Date.now() + 16_000);
			reading.release();
			expect(await request).toBeInstanceOf(ExchangeActionDeadlineError);
		});
		expect(signApproval).not.toHaveBeenCalled();
		expect(localStorage.getItem(PENDING_KEY)).toBeNull();
	});

	it("releases the main Web Lock while the wallet is pending and blocks a duplicate after a timeout and reconnect", async () => {
		const first = await mountTab(primary);
		const second = await mountTab(primary);
		const wallet = gate();
		signApproval.mockImplementationOnce(async () => {
			await wallet.promise;
			allowances.set(allowanceKey(primary.env, OWNER, BUILDER), FEE);
		});
		let firstDone!: Promise<unknown>;
		await act(async () => {
			firstDone = first.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(0);
			expect(signApproval).toHaveBeenCalledOnce();
			const acquired = await navigator.locks.request(APPROVAL_LOCK, { ifAvailable: true }, (lock) => lock !== null);
			expect(acquired).toBe(true);
			await vi.advanceTimersByTimeAsync(60_000);
			expect(await firstDone).toBeInstanceOf(BuilderFeeApprovalInProgressError);
		});
		await first.render({ ...primary, env: "Testnet" });
		await first.render(primary);
		await act(async () => {
			const attempt = second.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(15_000);
			expect(await attempt).toBeInstanceOf(BuilderFeeApprovalInProgressError);
			expect(signApproval).toHaveBeenCalledOnce();
			wallet.release();
			await vi.advanceTimersByTimeAsync(0);
			await second.approve();
		});
		expect(signApproval).toHaveBeenCalledOnce();
	});

	it("rechecks the signing deadline when the attempt lock is granted late", async () => {
		const tab = await mountTab(primary);
		const { request, dispatch } = installLocks();
		const grantAttempt = gate();
		request.mockImplementation(async (name, options, callback) => {
			if (name !== APPROVAL_LOCK) await grantAttempt.promise;
			return dispatch(name, options, callback);
		});
		await act(async () => {
			const approval = tab.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(0);
			expect(signApproval).not.toHaveBeenCalled();
			vi.setSystemTime(Date.now() + 16_000);
			grantAttempt.release();
			expect(await approval).toBeInstanceOf(ExchangeActionDeadlineError);
		});
		expect(signApproval).not.toHaveBeenCalled();
		expect(localStorage.getItem(PENDING_KEY)).toBeNull();
		expect((await navigator.locks.query()).held).toEqual([]);
	});

	it("keeps the pending record and signs nothing when its live lock cannot be probed", async () => {
		const tab = await mountTab(primary);
		const { request, dispatch } = installLocks();
		const oldAttemptLock = `hyperliquid_builder_fee_pending:Mainnet:${OWNER}:${BUILDER}:unreachable-holder`;
		const record = JSON.stringify({ id: "unreachable-holder", fee: FEE, startedAt: 0, unknown: false });
		localStorage.setItem(PENDING_KEY, record);
		request.mockImplementation(async (name, options, callback) => {
			if (name === oldAttemptLock && options.ifAvailable)
				throw new DOMException("Unable to query lock", "SecurityError");
			return dispatch(name, options, callback);
		});
		await act(async () => {
			await expect(tab.approve()).rejects.toBeInstanceOf(BuilderFeeApprovalUnavailableError);
		});
		expect(request).toHaveBeenCalledWith(
			oldAttemptLock,
			expect.objectContaining({ ifAvailable: true }),
			expect.any(Function),
		);
		expect(signApproval).not.toHaveBeenCalled();
		expect(localStorage.getItem(PENDING_KEY)).toBe(record);
	});

	it("fails before asking the wallet if the shared pending approval cannot be stored", async () => {
		const first = await mountTab(primary);
		const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("storage denied");
		});
		try {
			await act(async () => {
				await expect(first.approve()).rejects.toBeInstanceOf(BuilderFeeApprovalUnavailableError);
			});
			expect(signApproval).not.toHaveBeenCalled();
		} finally {
			setItem.mockRestore();
		}
	});

	it("blocks signing while a shared pending record is malformed", async () => {
		const tab = await mountTab(primary);
		const invalid = JSON.stringify({ id: null, startedAt: Date.now(), fee: FEE });
		localStorage.setItem(PENDING_KEY, invalid);
		await act(async () => {
			await expect(tab.approve()).rejects.toBeInstanceOf(BuilderFeeApprovalUnavailableError);
		});
		expect(signApproval).not.toHaveBeenCalled();
		expect(localStorage.getItem(PENDING_KEY)).toBe(invalid);
	});

	it("blocks signing when reading the shared pending record is denied", async () => {
		const tab = await mountTab(primary);
		const getItem = Storage.prototype.getItem;
		const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
			if (key === PENDING_KEY) throw new Error("storage access denied");
			return getItem.call(this, key);
		});
		try {
			await act(async () => {
				await expect(tab.approve()).rejects.toBeInstanceOf(BuilderFeeApprovalUnavailableError);
			});
			expect(signApproval).not.toHaveBeenCalled();
		} finally {
			read.mockRestore();
		}
	});

	it("retires an unknown pending record after a locked read confirms its allowance", async () => {
		const tab = await mountTab(primary);
		localStorage.setItem(
			PENDING_KEY,
			JSON.stringify({ id: "pending-elsewhere", startedAt: 0, fee: FEE, unknown: true }),
		);
		info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockResolvedValueOnce(FEE);
		await act(async () => {
			await tab.approve();
		});
		expect(signApproval).not.toHaveBeenCalled();
		expect(localStorage.getItem(PENDING_KEY)).toBeNull();
	});

	it("leaves a replacement record intact when the old wallet settles", async () => {
		const tab = await mountTab(primary);
		const wallet = gate();
		const refusal = new AbstractWalletError("Wallet rejected signature");
		signApproval.mockImplementationOnce(async () => {
			await wallet.promise;
			throw refusal;
		});
		const replacement = JSON.stringify({ id: "other-attempt", startedAt: Date.now(), fee: FEE, unknown: true });
		await act(async () => {
			const done = tab.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(0);
			expect(signApproval).toHaveBeenCalledOnce();
			expect(localStorage.getItem(PENDING_KEY)).not.toBeNull();
			localStorage.setItem(PENDING_KEY, replacement);
			wallet.release();
			expect(await done).toBe(refusal);
		});
		expect(localStorage.getItem(PENDING_KEY)).toBe(replacement);
	});

	it("keeps a pending wallet protected on an open page when the approval component unmounts", async () => {
		const first = await mountTab(primary);
		const wallet = gate();
		signApproval.mockImplementationOnce(async () => {
			await wallet.promise;
			throw new AbstractWalletError("Wallet rejected signature");
		});
		let done!: Promise<unknown>;
		await act(async () => {
			done = first.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(0);
			expect(signApproval).toHaveBeenCalledOnce();
		});
		first.unmount();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(60_000);
			expect(await done).toBeInstanceOf(BuilderFeeApprovalInProgressError);
		});
		const next = await mountTab(primary);
		await act(async () => {
			const retry = next.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(15_000);
			expect(await retry).toBeInstanceOf(BuilderFeeApprovalInProgressError);
			wallet.release();
			await vi.advanceTimersByTimeAsync(0);
		});
		expect(signApproval).toHaveBeenCalledOnce();
	});

	it.each([
		["insufficient", 0, 1],
		["sufficient", FEE + 1, 0],
	] as const)("recovers after the holding page closes with %s allowance", async (_state, observed, newSignatures) => {
		const { closeHoldingPage } = installLocks();
		const first = await mountTab(primary);
		const pendingWallet = gate();
		signApproval.mockImplementationOnce(() => pendingWallet.promise);
		await act(async () => {
			void first.approve().catch(() => undefined);
			await vi.advanceTimersByTimeAsync(0);
		});
		expect(signApproval).toHaveBeenCalledOnce();
		first.unmount();
		closeHoldingPage();
		expect(localStorage.getItem(PENDING_KEY)).not.toBeNull();
		const next = await mountTab(primary);
		const readFee = info.Mainnet.maxBuilderFee;
		readFee.mockClear();
		readFee.mockResolvedValueOnce(0).mockImplementationOnce(async () => {
			expect(localStorage.getItem(PENDING_KEY)).toBeNull();
			return observed;
		});
		signApproval.mockClear();
		await act(async () => {
			await expect(next.approve()).resolves.toBeUndefined();
		});
		expect(readFee.mock.calls[1]?.[0]).toEqual({ user: OWNER, builder: BUILDER });
		expect(signApproval).toHaveBeenCalledTimes(newSignatures);
		expect(localStorage.getItem(PENDING_KEY)).toBeNull();
	});

	it("reports a live approval immediately and succeeds on a fresh click after it settles", async () => {
		const first = await mountTab(primary);
		const second = await mountTab(primary);
		const wallet = gate();
		signApproval.mockImplementationOnce(async () => {
			await wallet.promise;
			allowances.set(allowanceKey(primary.env, OWNER, BUILDER), FEE);
		});
		const key = infoKey("maxBuilderFee", { user: OWNER, builder: BUILDER }, "Mainnet");
		await act(async () => {
			const submission = first.approve();
			await vi.advanceTimersByTimeAsync(0);
			const record = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");
			expect(record?.id).toEqual(expect.any(String));
			const { held } = await navigator.locks.query();
			expect(held?.map((lock) => lock.name)).toEqual([expect.stringContaining(record.id)]);
			let outcome: unknown;
			const attempt = second.approve().catch((error: unknown) => {
				outcome = error;
			});
			await vi.advanceTimersByTimeAsync(0);
			expect(outcome).toBeInstanceOf(BuilderFeeApprovalInProgressError);
			expect(signApproval).toHaveBeenCalledOnce();
			wallet.release();
			await Promise.all([submission, attempt]);
			expect((await navigator.locks.query()).held).toEqual([]);
			await second.approve();
			expect(second.client.getQueryData(key)).toBe(FEE);
		});
		expect(signApproval).toHaveBeenCalledOnce();
	});

	it("allows a new explicit approval after a definite wallet rejection", async () => {
		const first = await mountTab(primary);
		const second = await mountTab(primary);
		const refusal = new AbstractWalletError("Wallet rejected signature");
		signApproval.mockRejectedValueOnce(refusal);
		await act(async () => {
			await expect(first.approve()).rejects.toBe(refusal);
			await second.approve();
		});
		expect(signApproval).toHaveBeenCalledTimes(2);
	});

	it("keeps the live attempt until a definite rejection can clear its record under the main lock", async () => {
		const first = await mountTab(primary);
		const wallet = gate();
		const refusal = new AbstractWalletError("Wallet rejected signature");
		signApproval.mockImplementationOnce(async () => {
			await wallet.promise;
			throw refusal;
		});
		await act(async () => {
			const original = first.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(0);
			const record = localStorage.getItem(PENDING_KEY);
			expect(record).not.toBeNull();
			const blocker = gate();
			const hold = navigator.locks.request(APPROVAL_LOCK, { mode: "exclusive" }, () => blocker.promise);
			await vi.advanceTimersByTimeAsync(0);
			wallet.release();
			await vi.advanceTimersByTimeAsync(12_000);
			expect(localStorage.getItem(PENDING_KEY)).toBe(record);
			expect((await navigator.locks.query()).held).toHaveLength(2);
			blocker.release();
			await hold;
			expect(await original).toBe(refusal);
			expect(localStorage.getItem(PENDING_KEY)).toBeNull();
			expect((await navigator.locks.query()).held).toEqual([]);
		});
		expect(signApproval).toHaveBeenCalledOnce();
	});

	it("lets a new tab recover the record after settlement times out waiting for the main lock", async () => {
		const first = await mountTab(primary);
		const next = await mountTab(primary);
		const wallet = gate();
		const refusal = new AbstractWalletError("Wallet rejected signature");
		signApproval.mockImplementationOnce(async () => {
			await wallet.promise;
			throw refusal;
		});
		await act(async () => {
			const original = first.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(0);
			const record = localStorage.getItem(PENDING_KEY);
			expect(record).not.toBeNull();
			const blocker = gate();
			const hold = navigator.locks.request(APPROVAL_LOCK, { mode: "exclusive" }, () => blocker.promise);
			await vi.advanceTimersByTimeAsync(0);
			wallet.release();
			await vi.advanceTimersByTimeAsync(14_999);
			expect((await navigator.locks.query()).held).toHaveLength(2);
			await vi.advanceTimersByTimeAsync(1);
			expect((await navigator.locks.query()).held?.map((lock) => lock.name)).toEqual([APPROVAL_LOCK]);
			expect(await original).toBe(refusal);
			expect(localStorage.getItem(PENDING_KEY)).toBe(record);
			blocker.release();
			await hold;
			info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockImplementationOnce(async () => {
				expect(localStorage.getItem(PENDING_KEY)).toBeNull();
				return 0;
			});
			await next.approve();
			expect(localStorage.getItem(PENDING_KEY)).toBeNull();
		});
		expect(signApproval).toHaveBeenCalledTimes(2);
	});

	it.each([
		["insufficient", 0],
		["sufficient", FEE + 1],
	] as const)(
		"reconciles an unknown SDK outcome against %s allowance before releasing the live lock",
		async (_case, amount) => {
			const tab = await mountTab(primary);
			const next = await mountTab(primary);
			const response = gate();
			const observed = gate();
			const unknown = new Error("lost exchange response");
			const readFee = info.Mainnet.maxBuilderFee;
			signApproval.mockImplementationOnce(async () => {
				await response.promise;
				throw unknown;
			});
			let readStarted = false;
			await act(async () => {
				const original = tab.approve().catch((error: unknown) => error);
				await vi.advanceTimersByTimeAsync(0);
				const record = localStorage.getItem(PENDING_KEY);
				expect(record).not.toBeNull();
				readFee.mockImplementationOnce(async () => {
					readStarted = true;
					await observed.promise;
					allowances.set(allowanceKey(primary.env, OWNER, BUILDER), amount);
					return amount;
				});
				response.release();
				await vi.advanceTimersByTimeAsync(0);
				expect(readStarted).toBe(true);
				const id = JSON.parse(record ?? "null").id;
				expect((await navigator.locks.query()).held?.map((lock) => lock.name)).toContainEqual(
					expect.stringContaining(id),
				);
				expect(localStorage.getItem(PENDING_KEY)).not.toBeNull();
				observed.release();
				if (amount < FEE) expect(await original).toBe(unknown);
				else {
					expect(await original).toBeUndefined();
					const key = infoKey("maxBuilderFee", { user: OWNER, builder: BUILDER }, primary.env);
					expect(tab.client.getQueryData(key)).toBe(amount);
				}
				expect(localStorage.getItem(PENDING_KEY)).toBeNull();
				expect((await navigator.locks.query()).held).toEqual([]);
				expect(signApproval).toHaveBeenCalledOnce();
				await next.approve();
				expect(signApproval).toHaveBeenCalledTimes(amount < FEE ? 2 : 1);
			});
		},
	);

	it("allows an explicit retry after the unknown outcome read times out", async () => {
		const tab = await mountTab(primary);
		const next = await mountTab(primary);
		const readFee = info.Mainnet.maxBuilderFee;
		const reading = gate();
		const unknown = new Error("lost exchange response");
		let readSignal: AbortSignal | undefined;
		signApproval.mockImplementationOnce(async () => {
			readFee.mockImplementationOnce(async (_params, signal) => {
				readSignal = signal;
				await reading.promise;
				return 0;
			});
			throw unknown;
		});
		await act(async () => {
			const original = tab.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(9_999);
			expect(readSignal?.aborted).toBe(false);
			await vi.advanceTimersByTimeAsync(1);
			expect(readSignal?.aborted).toBe(true);
			expect(await original).toBe(unknown);
			expect(localStorage.getItem(PENDING_KEY)).toBeNull();
			expect((await navigator.locks.query()).held).toEqual([]);
			reading.release();
			await next.approve();
		});
		expect(signApproval).toHaveBeenCalledTimes(2);
	});
});
