// @vitest-environment jsdom

import { FundsActionLockUnavailableError } from "@sairn/hl-react/internal/exchange/funds-action-lock";
import {
	ExchangeActionDeadlineError,
	startExchangeActionDeadline,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import type { HyperliquidExchangeSessionLease } from "@sairn/hl-react/provider";
import { infoKey } from "@sairn/hl-react/query/info";
import { useBuilderFeeApproval } from "@sairn/hl-react/signing/use-builder-fee-approval";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createContext, useContext } from "react";
import { createRoot } from "react-dom/client";
import { type Address, getAddress } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "0x1234567890abcdef1234567890abcdef12345678";
const BUILDER = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
const FEE = 10;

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
		maxBuilderFee: vi.fn(async ({ user, builder }: { user: Address; builder: Address }) => {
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
	const request = vi.fn(async (name: string, options: LockOptions, callback: (lock: Lock) => Promise<void>) => {
		const previous = tails.get(name) ?? initialHolder;
		const held = gate();
		tails.set(
			name,
			previous.then(() => held.promise),
		);
		const signal = options.signal;
		let abort!: () => void;
		const aborted = new Promise<never>((_, reject) => {
			abort = () => reject(signal?.reason);
			if (signal?.aborted) abort();
			else signal?.addEventListener("abort", abort, { once: true });
		});
		try {
			await Promise.race([previous, aborted]);
			return await callback({ name, mode: "exclusive" });
		} finally {
			signal?.removeEventListener("abort", abort);
			held.release();
		}
	});
	Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
	return request;
}

const cleanups: (() => void)[] = [];

async function mountTab(identity: TabIdentity) {
	const root = createRoot(document.createElement("div"));
	const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
	let hook!: ReturnType<typeof useBuilderFeeApproval>;
	function Probe() {
		hook = useBuilderFeeApproval();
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
	cleanups.push(() => {
		act(() => root.unmount());
		client.clear();
	});
	return { approve: hook.approve, render, client };
}

describe("cross-tab builder fee approval", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		installLocks();
	});

	afterEach(() => {
		for (const cleanup of cleanups.splice(0)) cleanup();
		Reflect.deleteProperty(navigator, "locks");
		allowances.clear();
		vi.resetAllMocks();
		vi.useRealTimers();
	});

	it("reads two initially insufficient allowances and signs only once for the same owner and builder", async () => {
		const first = await mountTab(primary);
		const second = await mountTab({ ...primary, owner: getAddress(OWNER), builder: getAddress(BUILDER) });
		const initialReads = gate();
		const readFee = info.Mainnet.maxBuilderFee;
		readFee.mockClear();
		const initiallyInsufficient = async () => {
			await initialReads.promise;
			return 0;
		};
		readFee.mockImplementationOnce(initiallyInsufficient).mockImplementationOnce(initiallyInsufficient);
		await act(async () => {
			const both = Promise.all([first.approve(), second.approve()]);
			await vi.advanceTimersByTimeAsync(0);
			expect(readFee).toHaveBeenCalledTimes(2);
			expect(signApproval).not.toHaveBeenCalled();
			initialReads.release();
			await both;
		});
		expect(signApproval).toHaveBeenCalledTimes(1);
		expect(readFee).toHaveBeenCalledTimes(5);
		expect(await readFee.mock.results.at(-1)?.value).toBe(FEE);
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

	it("abandons the lock wait at the original deadline without signing or replaying", async () => {
		const holder = gate();
		const request = installLocks(holder.promise);
		const tab = await mountTab(primary);
		const deadline = startExchangeActionDeadline();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(6_000);
			let failure: unknown;
			const done = tab.approve(deadline).catch((error: unknown) => {
				failure = error;
			});
			await vi.advanceTimersByTimeAsync(8_999);
			expect(request).toHaveBeenCalledOnce();
			expect(failure).toBeUndefined();
			await vi.advanceTimersByTimeAsync(1);
			expect(failure).toBeInstanceOf(ExchangeActionDeadlineError);
			holder.release();
			await done;
			await vi.advanceTimersByTimeAsync(0);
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
		expect(failure).toBeInstanceOf(FundsActionLockUnavailableError);
		expect(signApproval).not.toHaveBeenCalled();
	});

	it("reads the allowance inside the lock independently of a pre-lock query still in flight", async () => {
		const holder = gate();
		installLocks(holder.promise);
		const tab = await mountTab(primary);
		const passiveFetch = gate();
		const readFee = info.Mainnet.maxBuilderFee;
		readFee.mockClear();
		const key = infoKey("maxBuilderFee", { user: OWNER, builder: BUILDER }, "Mainnet");

		await act(async () => {
			let completed = false;
			const approval = tab.approve().then(() => {
				completed = true;
			});
			await vi.advanceTimersByTimeAsync(0);
			expect(readFee).toHaveBeenCalledOnce();
			readFee.mockImplementationOnce(async () => {
				await passiveFetch.promise;
				return 0;
			});
			const oldQuery = tab.client.resetQueries({ queryKey: key, exact: true });
			await vi.advanceTimersByTimeAsync(0);
			expect(readFee).toHaveBeenCalledTimes(2);
			allowances.set(allowanceKey(primary.env, OWNER, BUILDER), FEE);
			holder.release();
			await vi.advanceTimersByTimeAsync(0);
			const completedWhileOldQueryPending = completed;
			passiveFetch.release();
			await Promise.all([approval, oldQuery]);
			expect(completedWhileOldQueryPending).toBe(true);
		});
		expect(signApproval).not.toHaveBeenCalled();
	});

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

	it("does not sign when the locked allowance arrives after the deadline", async () => {
		const tab = await mountTab(primary);
		const reading = gate();
		info.Mainnet.maxBuilderFee.mockResolvedValueOnce(0).mockImplementationOnce(async () => {
			await reading.promise;
			return 0;
		});
		let failure: unknown;
		await act(async () => {
			const pending = tab.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(15_001);
			reading.release();
			failure = await pending;
		});
		expect(failure).toBeInstanceOf(ExchangeActionDeadlineError);
		expect(signApproval).not.toHaveBeenCalled();
	});

	it("keeps a timed-out wallet request coordinated until its underlying approval settles", async () => {
		const first = await mountTab(primary);
		const second = await mountTab(primary);
		const wallet = gate();
		signApproval.mockImplementationOnce(async () => {
			await wallet.promise;
			allowances.set(allowanceKey(primary.env, OWNER, BUILDER), FEE);
		});
		await act(async () => {
			let firstFailure: unknown;
			const firstDone = first.approve().catch((error: unknown) => {
				firstFailure = error;
			});
			await vi.advanceTimersByTimeAsync(60_000);
			expect(firstFailure).toMatchObject({ message: expect.stringContaining("Wallet approval timed out") });
			await firstDone;

			const secondDone = second.approve().catch((error: unknown) => error);
			await vi.advanceTimersByTimeAsync(15_000);
			wallet.release();
			await vi.advanceTimersByTimeAsync(0);
			expect(await secondDone).toBeInstanceOf(ExchangeActionDeadlineError);
			expect(signApproval).toHaveBeenCalledOnce();
			expect(await info.Mainnet.maxBuilderFee.mock.results.at(-1)?.value).toBe(FEE);
			await second.approve();
		});
		expect(signApproval).toHaveBeenCalledOnce();
	});

	it.each([
		["still insufficient", 0, 2],
		["sufficient", FEE, 1],
	] as const)(
		"checks the %s allowance after the first submission has an unknown outcome",
		async (_case, amount, expectedSignatures) => {
			const first = await mountTab(primary);
			const second = await mountTab(primary);
			const response = gate();
			signApproval.mockImplementationOnce(async () => {
				await response.promise;
				allowances.set(allowanceKey(primary.env, OWNER, BUILDER), amount);
				throw new Error("lost exchange response");
			});

			await act(async () => {
				const firstDone = first.approve().catch((error: unknown) => error);
				await vi.advanceTimersByTimeAsync(0);
				expect(signApproval).toHaveBeenCalledOnce();
				const secondDone = second.approve();
				await vi.advanceTimersByTimeAsync(0);
				const signaturesBeforeFirstSettled = signApproval.mock.calls.length;
				response.release();
				expect(await firstDone).toMatchObject({ message: "lost exchange response" });
				await secondDone;
				expect(signaturesBeforeFirstSettled).toBe(1);
			});
			expect(signApproval).toHaveBeenCalledTimes(expectedSignatures);
		},
	);
});
