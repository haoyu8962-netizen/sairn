// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Address, Hash, Hex } from "viem";
import { encodeAbiParameters, encodeEventTopics, numberToHex } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CCTP_DEPOSIT_NETWORKS } from "@/config/cctp-deposit";
import { useCctpDepositTracking } from "@/hooks/trade/use-cctp-deposit-tracking";
import { DefinitiveDepositSourceFailureError } from "@/lib/hyperliquid/deposit-source-error";
import { addressToBytes32, CCTP_EXTENSION_V2_ABI } from "@/lib/trade/cctp-deposit";
import {
	ArbitrumCctpSourceReceiptError,
	CctpAuthorizationConsumerNotFoundError,
	CctpDepositOutcomeUnknownError,
	CctpForwardFailedError,
	fetchArbitrumCctpSourceReceiptStatus,
	getCctpDepositTrackingRecordStorageKey,
	readCctpDepositAuthorizationConsumer,
	readCctpDepositTrackingRecords,
	readCctpSponsoredAuthorizationIntent,
	saveCctpDepositTrackingRecord,
	saveCctpSponsoredAuthorizationIntent,
} from "@/lib/trade/cctp-deposit-tracking";
import {
	AUTH_NONCE,
	createAuthorizationChainFetch,
	createBatchDepositLog,
	createCircleCctpMessage,
	createSourceTransactionPayload,
	FORWARD_HASH,
	OWNER,
	SOURCE_BLOCK,
	SOURCE_HASH,
	VALID_BEFORE,
} from "./harness/cctp-authorization-chain";

const REPLACEMENT_HASH = `0x${"c".repeat(64)}` as Hash;

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("useCctpDepositTracking cross-tab reactivity", () => {
	let container: HTMLDivElement;
	let queryClient: QueryClient;
	let root: Root;
	let recoveryHash: Hash | null;
	let removeOnForwardSubmitted: boolean;
	let trackingData: { status: string } | undefined;
	let trackingError: Error | null;
	let unacknowledgedOutcomes: Hash[];
	let acknowledgeOutcome: (sourceHash: Hash) => void;

	beforeEach(() => {
		window.localStorage.clear();
		container = document.createElement("div");
		document.body.appendChild(container);
		queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
		root = createRoot(container);
		recoveryHash = null;
		removeOnForwardSubmitted = false;
		trackingData = undefined;
		trackingError = null;
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createSourceReceiptResponse(null)));
		Object.defineProperty(window.navigator, "locks", {
			configurable: true,
			value: {
				request: vi.fn(
					async (
						name: string,
						_options: LockOptions,
						callback: (lock: Lock | null) => unknown | PromiseLike<unknown>,
					) => callback({ name, mode: "exclusive" } as Lock),
				),
			},
		});
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		container.remove();
		window.localStorage.clear();
		vi.unstubAllGlobals();
		Reflect.deleteProperty(window.navigator, "locks");
	});

	function Probe() {
		const tracking = useCctpDepositTracking({
			enabled: true,
			env: "Mainnet",
			owner: OWNER,
			removeOnForwardSubmitted,
		});
		recoveryHash = tracking.recoveryRecord?.sourceHash ?? null;
		trackingData = tracking.data;
		trackingError = tracking.error;
		unacknowledgedOutcomes = tracking.unacknowledgedOutcomes.map((outcome) => outcome.sourceHash);
		acknowledgeOutcome = tracking.acknowledgeOutcome;
		return null;
	}

	function saveRecoveryRecord() {
		saveCctpDepositTrackingRecord({ env: "Mainnet", owner: OWNER, sourceHash: SOURCE_HASH, amount: "5" });
	}

	it("observes local persistence notifications and another tab's storage event", () => {
		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		expect(recoveryHash).toBeNull();

		act(() => {
			saveCctpDepositTrackingRecord({ env: "Mainnet", owner: OWNER, sourceHash: SOURCE_HASH, amount: "5" });
		});
		expect(recoveryHash).toBe(SOURCE_HASH);

		const recordKey = getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH);
		window.localStorage.removeItem(recordKey);
		act(() => {
			window.dispatchEvent(new StorageEvent("storage", { key: recordKey }));
		});
		expect(recoveryHash).toBeNull();
	});

	it("clears a reloaded recovery record only after an explicit reverted receipt", async () => {
		saveRecoveryRecord();
		vi.mocked(fetch).mockResolvedValue(createSourceReceiptResponse("0x0"));

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
		});

		expect(trackingError).toMatchObject({ code: "source-transaction-reverted" });
		expect(recoveryHash).toBeNull();
		expect(
			window.localStorage.getItem(getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH)),
		).toBeNull();
	});

	it("keeps a reloaded recovery record when the source receipt is still missing or pending", async () => {
		saveRecoveryRecord();

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(trackingData).toEqual({ status: "waiting" }));
		});

		expect(recoveryHash).toBe(SOURCE_HASH);
		expect(trackingError).toBeNull();
		expect(
			window.localStorage.getItem(getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH)),
		).not.toBeNull();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("keeps a reloaded recovery record when the Arbitrum RPC is unavailable", async () => {
		saveRecoveryRecord();
		vi.mocked(fetch).mockRejectedValue(new Error("RPC unavailable"));

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(trackingError).toBeInstanceOf(ArbitrumCctpSourceReceiptError));
		});

		expect(recoveryHash).toBe(SOURCE_HASH);
		expect(
			window.localStorage.getItem(getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH)),
		).not.toBeNull();
	});

	it("continues with Circle tracking only after a successful source receipt", async () => {
		saveRecoveryRecord();
		vi.mocked(fetch).mockImplementation(createRecoveryFetch());

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() =>
				expect(trackingData).toEqual({ status: "forward-submitted", forwardTxHash: FORWARD_HASH }),
			);
		});

		expect(recoveryHash).toBe(SOURCE_HASH);
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(vi.mocked(fetch).mock.calls[2]?.[0].toString()).toContain("iris-api.circle.com/v2/messages/3");
	});

	it("settles a deposit whose forward Circle marks as failed: polling stops and the record is released", async () => {
		saveRecoveryRecord();
		const chain = createRecoveryFetch();
		vi.mocked(fetch).mockImplementation(async (input, init) =>
			String(input).includes("arb1.arbitrum.io")
				? chain(input, init)
				: new Response(
						JSON.stringify({
							sourceTxHash: SOURCE_HASH,
							messages: [
								{ message: createCircleCctpMessage(), status: "complete", forwardState: "FAILED", forwardTxHash: null },
							],
						}),
						{ status: 200 },
					),
		);

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(unacknowledgedOutcomes).toEqual([SOURCE_HASH]));
		});

		expect(trackingError).toBeInstanceOf(CctpForwardFailedError);
		expect(recoveryHash).toBeNull();
		expect(readCctpDepositTrackingRecords("Mainnet", OWNER)).toEqual([]);

		await act(async () => {
			await queryClient.refetchQueries({ type: "active" });
		});
		expect(fetch).toHaveBeenCalledTimes(3);
	});

	it("removes a completed automatic-deposit record without reopening the deposit modal", async () => {
		saveRecoveryRecord();
		removeOnForwardSubmitted = true;
		vi.mocked(fetch).mockImplementation(createRecoveryFetch());

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(recoveryHash).toBeNull());
		});

		expect(
			window.localStorage.getItem(getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH)),
		).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(3);
	});

	it("tracks sponsored receipts without assuming the AA outer transaction sender or target", async () => {
		saveCctpSponsoredAuthorizationIntent({
			authNonce: AUTH_NONCE,
			env: "Mainnet",
			owner: OWNER,
			amount: "5",
			validBefore: Math.floor(Date.now() / 1000) + 3_600,
		});
		saveCctpDepositTrackingRecord({
			authNonce: AUTH_NONCE,
			env: "Mainnet",
			mode: "sponsored",
			owner: OWNER,
			sourceHash: SOURCE_HASH,
			amount: "5",
		});
		vi.mocked(fetch).mockImplementation(createSponsoredRecoveryFetch());

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() =>
				expect(trackingData).toEqual({ status: "forward-submitted", forwardTxHash: FORWARD_HASH }),
			);
		});

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).toBeNull();
		const rpcRequest = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body)) as { method?: string };
		expect(rpcRequest.method).toBe("eth_getTransactionReceipt");
	});

	it("keeps the sponsored authorization when its receipt arrives but the funds-action lock is unavailable", async () => {
		Reflect.deleteProperty(window.navigator, "locks");
		saveCctpSponsoredAuthorizationIntent({
			authNonce: AUTH_NONCE,
			env: "Mainnet",
			owner: OWNER,
			amount: "5",
			validBefore: Math.floor(Date.now() / 1000) + 3_600,
		});
		saveCctpDepositTrackingRecord({
			authNonce: AUTH_NONCE,
			env: "Mainnet",
			mode: "sponsored",
			owner: OWNER,
			sourceHash: SOURCE_HASH,
			amount: "5",
		});
		vi.mocked(fetch).mockImplementation(createSponsoredRecoveryFetch());

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() =>
				expect(trackingData).toEqual({ status: "forward-submitted", forwardTxHash: FORWARD_HASH }),
			);
		});

		expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)?.authNonce).toBe(AUTH_NONCE);
	});

	it("retains the sponsored authorization tombstone after a skipped recovery receipt", async () => {
		saveCctpSponsoredAuthorizationIntent({
			authNonce: AUTH_NONCE,
			env: "Mainnet",
			owner: OWNER,
			amount: "5",
			validBefore: Math.floor(Date.now() / 1000) + 3_600,
		});
		saveCctpDepositTrackingRecord({
			authNonce: AUTH_NONCE,
			env: "Mainnet",
			mode: "sponsored",
			owner: OWNER,
			sourceHash: SOURCE_HASH,
			amount: "5",
		});
		vi.mocked(fetch).mockImplementation(createSponsoredRecoveryFetch([createSponsoredDepositSkippedLog()]));

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
		});

		expect(recoveryHash).toBeNull();
		expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).toMatchObject({
			authNonce: AUTH_NONCE,
			status: "submission-unresolved",
		});
	});

	it.each([
		["has no official burn event", []],
		["emits the event from another extension", [createBatchDepositLog({ address: OWNER as Address })]],
		["has mismatched event fields", [createBatchDepositLog({ amountRaw: 4_000_000n })]],
	])("clears a confirmed recovery record when its receipt $name", async (_name, logs) => {
		saveRecoveryRecord();
		vi.mocked(fetch).mockImplementation(createRecoveryFetch({ logs }));

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
		});

		expect(trackingError).toMatchObject({ code: "source-receipt-mismatch" });
		expect(recoveryHash).toBeNull();
		expect(
			window.localStorage.getItem(getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH)),
		).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("clears a confirmed recovery record when its calldata hook does not match the owner", async () => {
		saveRecoveryRecord();
		vi.mocked(fetch).mockImplementation(
			createRecoveryFetch({ transaction: createSourceTransactionPayload(CCTP_DEPOSIT_NETWORKS.mainnet.cctpForwarder) }),
		);

		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		await act(async () => {
			await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
		});

		expect(trackingError).toMatchObject({ code: "source-receipt-mismatch" });
		expect(recoveryHash).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	describe("an external wallet deposit whose tracked transaction has no receipt", () => {
		function saveAuthorizedRecord() {
			saveCctpSponsoredAuthorizationIntent({
				authNonce: AUTH_NONCE,
				env: "Mainnet",
				owner: OWNER,
				amount: "5",
				validBefore: Math.floor(Date.now() / 1000) + 3_600,
			});
			saveCctpDepositTrackingRecord({
				authNonce: AUTH_NONCE,
				env: "Mainnet",
				mode: "direct",
				owner: OWNER,
				sourceBlock: SOURCE_BLOCK,
				sourceHash: SOURCE_HASH,
				amount: "5",
				validBefore: VALID_BEFORE,
			});
		}

		function renderProbe() {
			act(() => {
				root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
			});
		}

		it("follows the transaction that used the authorization after the wallet sped the deposit up", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({ authorizationUsed: true, consumer: REPLACEMENT_HASH });
			vi.mocked(fetch).mockImplementation(chain.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() =>
					expect(trackingData).toEqual({ status: "forward-submitted", forwardTxHash: FORWARD_HASH }),
				);
			});

			expect(chain.circleHashes).toEqual([REPLACEMENT_HASH]);
			expect(chain.logFilters[0]).toMatchObject({
				address: CCTP_DEPOSIT_NETWORKS.mainnet.usdc,
				fromBlock: numberToHex(SOURCE_BLOCK),
			});
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).toBeNull();
			expect(recoveryHash).toBe(SOURCE_HASH);
		});

		it("settles the deposit as not executed once the unused authorization has expired on Arbitrum", async () => {
			saveAuthorizedRecord();
			vi.mocked(fetch).mockImplementation(
				createAuthorizationChainFetch({ authorizationUsed: false, blockTimestamp: VALID_BEFORE }).fetch,
			);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
			});

			expect(trackingError).toMatchObject({ code: "source-receipt-mismatch" });
			expect(recoveryHash).toBeNull();
			expect(
				window.localStorage.getItem(getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH)),
			).toBeNull();
		});

		it("keeps waiting while the unused authorization can still be executed", async () => {
			saveAuthorizedRecord();
			vi.mocked(fetch).mockImplementation(
				createAuthorizationChainFetch({ authorizationUsed: false, blockTimestamp: VALID_BEFORE - 1 }).fetch,
			);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingData).toEqual({ status: "waiting" }));
			});

			expect(trackingError).toBeNull();
			expect(recoveryHash).toBe(SOURCE_HASH);
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).not.toBeNull();
		});

		it("keeps the record when the authorization is used but its transaction is not visible yet", async () => {
			saveAuthorizedRecord();
			vi.mocked(fetch).mockImplementation(createAuthorizationChainFetch({ authorizationUsed: true }).fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(ArbitrumCctpSourceReceiptError));
			});

			expect(recoveryHash).toBe(SOURCE_HASH);
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).not.toBeNull();
		});

		it("does not accept a confirmed transaction that carries a different authorization", async () => {
			saveCctpDepositTrackingRecord({
				authNonce: `0x${"2".repeat(64)}`,
				env: "Mainnet",
				mode: "direct",
				owner: OWNER,
				sourceBlock: SOURCE_BLOCK,
				sourceHash: SOURCE_HASH,
				amount: "5",
				validBefore: VALID_BEFORE,
			});
			vi.mocked(fetch).mockImplementation(createRecoveryFetch());

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
			});

			expect(trackingError).toMatchObject({ code: "source-receipt-mismatch" });
		});

		it("does not follow a transaction from another account that used the authorization", async () => {
			saveAuthorizedRecord();
			vi.mocked(fetch).mockImplementation(
				createAuthorizationChainFetch({
					authorizationUsed: true,
					consumer: REPLACEMENT_HASH,
					consumerFrom: "0x2222222222222222222222222222222222222222",
				}).fetch,
			);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
			});

			expect(trackingError).toMatchObject({ code: "source-receipt-mismatch" });
			expect(recoveryHash).toBeNull();
		});

		it("keeps waiting without a log query while the recovery RPC is behind the block the deposit was sent at", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({
				authorizationUsed: true,
				consumer: REPLACEMENT_HASH,
				latestBlock: SOURCE_BLOCK - 3,
			});
			vi.mocked(fetch).mockImplementation(chain.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingData).toEqual({ status: "waiting" }));
			});

			expect(trackingError).toBeNull();
			expect(chain.methods).not.toContain("eth_getLogs");
			expect(chain.methods).not.toContain("eth_call");
			expect(recoveryHash).toBe(SOURCE_HASH);
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).not.toBeNull();
		});

		it("finds the replacement days later by scanning bounded chunks from the source block", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({
				authorizationUsed: true,
				blockTimestampAt: (blockNumber) => VALID_BEFORE - 3_600 + Math.floor((blockNumber - SOURCE_BLOCK) / 4),
				consumer: REPLACEMENT_HASH,
				consumerBlock: SOURCE_BLOCK + 5_000,
				latestBlock: SOURCE_BLOCK + 2_000_000,
			});
			vi.mocked(fetch).mockImplementation(chain.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() =>
					expect(trackingData).toEqual({ status: "forward-submitted", forwardTxHash: FORWARD_HASH }),
				);
			});

			expect(chain.circleHashes).toEqual([REPLACEMENT_HASH]);
			const ranges = chain.logFilters.map((filter) => [
				Number(BigInt(filter.fromBlock as Hex)),
				Number(BigInt(filter.toBlock as Hex)),
			]);
			expect(ranges[0]?.[0]).toBe(SOURCE_BLOCK);
			for (const [index, [fromBlock = 0, toBlock = 0]] of ranges.entries()) {
				expect(toBlock - fromBlock + 1).toBeLessThanOrEqual(2_000);
				if (index > 0) expect(fromBlock).toBe((ranges[index - 1]?.[1] ?? 0) + 1);
			}
			expect(ranges.at(-1)?.[1]).toBeGreaterThanOrEqual(SOURCE_BLOCK + 5_000);
			expect(ranges.length).toBeLessThanOrEqual(3);
		});

		it("stops scanning at the first block whose timestamp reaches validBefore", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({
				authorizationUsed: true,
				blockTimestampAt: (blockNumber) => VALID_BEFORE - 3_600 + Math.floor((blockNumber - SOURCE_BLOCK) / 4),
				latestBlock: SOURCE_BLOCK + 2_000_000,
			});
			vi.mocked(fetch).mockImplementation(chain.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(ArbitrumCctpSourceReceiptError));
			});

			const attempts = chain.logFilters.filter((filter) => filter.fromBlock === numberToHex(SOURCE_BLOCK)).length;
			expect(attempts).toBeGreaterThan(0);
			expect(chain.logFilters).toHaveLength(attempts * 8);
			const lastToBlock = Number(BigInt(chain.logFilters.at(-1)?.toBlock as Hex));
			expect(lastToBlock).toBeGreaterThanOrEqual(SOURCE_BLOCK + 14_400);
			expect(lastToBlock).toBeLessThan(SOURCE_BLOCK + 14_400 + 2_000);
			expect(recoveryHash).toBe(SOURCE_HASH);
		});

		it("remembers the replacement it verified and checks only that transaction afterwards", async () => {
			saveAuthorizedRecord();
			const recordKey = getCctpDepositTrackingRecordStorageKey("Mainnet", OWNER, SOURCE_HASH);
			const storedRecord = window.localStorage.getItem(recordKey);
			const first = createAuthorizationChainFetch({ authorizationUsed: true, consumer: REPLACEMENT_HASH });
			vi.mocked(fetch).mockImplementation(first.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() =>
					expect(trackingData).toEqual({ status: "forward-submitted", forwardTxHash: FORWARD_HASH }),
				);
			});
			expect(first.methods).toContain("eth_getLogs");
			expect(window.localStorage.getItem(recordKey)).toBe(storedRecord);
			const [record] = readCctpDepositTrackingRecords("Mainnet", OWNER);
			expect(record && readCctpDepositAuthorizationConsumer(record)).toBe(REPLACEMENT_HASH);

			act(() => root.unmount());
			queryClient.clear();
			trackingData = undefined;
			root = createRoot(container);
			const second = createAuthorizationChainFetch({ authorizationUsed: true, consumer: REPLACEMENT_HASH });
			vi.mocked(fetch).mockImplementation(second.fetch);
			renderProbe();
			await act(async () => {
				await vi.waitFor(() =>
					expect(trackingData).toEqual({ status: "forward-submitted", forwardTxHash: FORWARD_HASH }),
				);
			});

			expect(second.methods).toEqual(["eth_getTransactionReceipt", "eth_getTransactionByHash"]);
			expect(second.circleHashes).toEqual([REPLACEMENT_HASH]);
			expect(recoveryHash).toBe(SOURCE_HASH);
		});

		it("lifts the local authorization placeholder when Arbitrum shows it expired before this device's clock does", async () => {
			saveAuthorizedRecord();
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).not.toBeNull();
			vi.mocked(fetch).mockImplementation(
				createAuthorizationChainFetch({ authorizationUsed: false, blockTimestamp: VALID_BEFORE }).fetch,
			);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
			});

			expect(recoveryHash).toBeNull();
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).toBeNull();
		});

		async function pollAgain() {
			await act(async () => {
				await queryClient.refetchQueries({ type: "active" });
			});
		}

		it("settles a used authorization as status unknown after three complete searches past its expiry find no transaction", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({ authorizationUsed: true, blockTimestamp: VALID_BEFORE + 600 });
			vi.mocked(fetch).mockImplementation(chain.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(CctpAuthorizationConsumerNotFoundError));
			});
			expect(chain.logFilters).toHaveLength(1);
			expect(recoveryHash).toBe(SOURCE_HASH);
			await pollAgain();
			expect(chain.logFilters).toHaveLength(2);
			expect(recoveryHash).toBe(SOURCE_HASH);
			await pollAgain();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(CctpDepositOutcomeUnknownError));
			});

			expect(chain.logFilters).toHaveLength(3);
			expect(trackingError).not.toBeInstanceOf(DefinitiveDepositSourceFailureError);
			expect(recoveryHash).toBeNull();
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)).toBeNull();
			await pollAgain();
			expect(chain.logFilters).toHaveLength(3);
		});

		it("keeps the settled outcome for the user until it is acknowledged, even after a later deposit is tracked", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({ authorizationUsed: true, blockTimestamp: VALID_BEFORE + 600 });
			vi.mocked(fetch).mockImplementation(chain.fetch);
			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(CctpAuthorizationConsumerNotFoundError));
			});
			await pollAgain();
			await pollAgain();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(CctpDepositOutcomeUnknownError));
			});
			expect(unacknowledgedOutcomes).toEqual([SOURCE_HASH]);

			act(() => {
				saveCctpDepositTrackingRecord({ env: "Mainnet", owner: OWNER, sourceHash: REPLACEMENT_HASH, amount: "5" });
			});
			expect(recoveryHash).toBe(REPLACEMENT_HASH);
			expect(trackingError).not.toBeInstanceOf(CctpDepositOutcomeUnknownError);
			expect(unacknowledgedOutcomes).toEqual([SOURCE_HASH]);

			act(() => acknowledgeOutcome(SOURCE_HASH));
			expect(unacknowledgedOutcomes).toEqual([]);
		});

		it("keeps the record while an empty search is less than ten minutes of chain time past the expiry", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({ authorizationUsed: true, blockTimestamp: VALID_BEFORE + 599 });
			vi.mocked(fetch).mockImplementation(chain.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(ArbitrumCctpSourceReceiptError));
			});
			for (let poll = 0; poll < 4; poll += 1) await pollAgain();

			expect(trackingError).not.toBeInstanceOf(CctpAuthorizationConsumerNotFoundError);
			expect(trackingError).not.toBeInstanceOf(CctpDepositOutcomeUnknownError);
			expect(recoveryHash).toBe(SOURCE_HASH);
		});

		it("never counts a failed log request as an empty search", async () => {
			saveAuthorizedRecord();
			const chain = createAuthorizationChainFetch({
				authorizationUsed: true,
				blockTimestamp: VALID_BEFORE + 600,
				maxLogRange: 1,
			});
			vi.mocked(fetch).mockImplementation(chain.fetch);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(ArbitrumCctpSourceReceiptError));
			});
			for (let poll = 0; poll < 4; poll += 1) await pollAgain();

			expect(chain.logFilters.length).toBeGreaterThanOrEqual(5);
			expect(trackingError).not.toBeInstanceOf(CctpAuthorizationConsumerNotFoundError);
			expect(trackingError).not.toBeInstanceOf(CctpDepositOutcomeUnknownError);
			expect(recoveryHash).toBe(SOURCE_HASH);
		});

		it("reports a search that timed out as a retryable failure, not as an empty search", async () => {
			const chain = createAuthorizationChainFetch({ authorizationUsed: true, blockTimestamp: VALID_BEFORE + 600 });
			const input = {
				amount: "5",
				authNonce: AUTH_NONCE,
				env: "Mainnet" as const,
				mode: "direct" as const,
				owner: OWNER,
				sourceBlock: SOURCE_BLOCK,
				sourceHash: SOURCE_HASH,
				validBefore: VALID_BEFORE,
			};
			await expect(fetchArbitrumCctpSourceReceiptStatus({ ...input, fetchImpl: chain.fetch })).rejects.toBeInstanceOf(
				CctpAuthorizationConsumerNotFoundError,
			);

			const hangingLogs = (request: RequestInfo | URL, init?: RequestInit) => {
				if (JSON.parse(String(init?.body)).method !== "eth_getLogs") return chain.fetch(request, init);
				return new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
				});
			};
			const timedOut = await fetchArbitrumCctpSourceReceiptStatus({
				...input,
				fetchImpl: hangingLogs,
				timeoutMs: 20,
			}).catch((error: unknown) => error);
			expect(timedOut).toBeInstanceOf(ArbitrumCctpSourceReceiptError);
			expect(timedOut).not.toBeInstanceOf(CctpAuthorizationConsumerNotFoundError);
		});

		it("keeps the authorization placeholder after a reverted transaction, which leaves the authorization usable", async () => {
			saveAuthorizedRecord();
			vi.mocked(fetch).mockResolvedValue(createSourceReceiptResponse("0x0"));

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
			});

			expect(trackingError).toMatchObject({ code: "source-transaction-reverted" });
			expect(recoveryHash).toBeNull();
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)?.authNonce).toBe(AUTH_NONCE);
		});

		it("keeps another authorization's placeholder when the tracked one expired on Arbitrum", async () => {
			saveCctpSponsoredAuthorizationIntent({
				authNonce: `0x${"3".repeat(64)}`,
				env: "Mainnet",
				owner: OWNER,
				amount: "5",
				validBefore: Math.floor(Date.now() / 1000) + 3_600,
			});
			saveCctpDepositTrackingRecord({
				authNonce: AUTH_NONCE,
				env: "Mainnet",
				mode: "direct",
				owner: OWNER,
				sourceBlock: SOURCE_BLOCK,
				sourceHash: SOURCE_HASH,
				amount: "5",
				validBefore: VALID_BEFORE,
			});
			vi.mocked(fetch).mockImplementation(
				createAuthorizationChainFetch({ authorizationUsed: false, blockTimestamp: VALID_BEFORE }).fetch,
			);

			renderProbe();
			await act(async () => {
				await vi.waitFor(() => expect(trackingError).toBeInstanceOf(DefinitiveDepositSourceFailureError));
			});

			expect(recoveryHash).toBeNull();
			expect(readCctpSponsoredAuthorizationIntent("Mainnet", OWNER)?.authNonce).toBe(`0x${"3".repeat(64)}`);
		});
	});
});

function createSourceReceiptResponse(status: "0x0" | "0x1" | null): Response {
	return new Response(
		JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			result: status === null ? null : { transactionHash: SOURCE_HASH, status, logs: [createBatchDepositLog()] },
		}),
		{ status: 200 },
	);
}

function createSponsoredDepositLog() {
	return {
		address: CCTP_DEPOSIT_NETWORKS.mainnet.cctpExtensionV2,
		data: encodeAbiParameters(
			[{ type: "bytes32" }, { type: "uint32" }, { type: "uint256" }],
			[
				addressToBytes32(CCTP_DEPOSIT_NETWORKS.mainnet.cctpForwarder),
				CCTP_DEPOSIT_NETWORKS.mainnet.destinationDomain,
				5_000_000n,
			],
		),
		topics: encodeEventTopics({
			abi: CCTP_EXTENSION_V2_ABI,
			args: { authNonce: AUTH_NONCE, depositor: OWNER },
			eventName: "SponsoredDepositForBurn",
		}),
	};
}

function createSponsoredDepositSkippedLog() {
	return {
		address: CCTP_DEPOSIT_NETWORKS.mainnet.cctpExtensionV2,
		data: "0x" as const,
		topics: encodeEventTopics({
			abi: CCTP_EXTENSION_V2_ABI,
			args: { authNonce: AUTH_NONCE, depositor: OWNER },
			eventName: "SponsoredDepositForBurnSkipped",
		}),
	};
}

function createRecoveryFetch({
	logs = [createBatchDepositLog()],
	transaction = createSourceTransactionPayload(),
}: {
	logs?: ReturnType<typeof createBatchDepositLog>[];
	transaction?: ReturnType<typeof createSourceTransactionPayload>;
} = {}) {
	return async (input: RequestInfo | URL, init?: RequestInit) => {
		if (!String(input).includes("arb1.arbitrum.io")) {
			return new Response(
				JSON.stringify({
					sourceTxHash: SOURCE_HASH,
					messages: [{ message: createCircleCctpMessage(), status: "complete", forwardTxHash: FORWARD_HASH }],
				}),
				{ status: 200 },
			);
		}
		const request = JSON.parse(String(init?.body)) as { method?: string };
		const payload =
			request.method === "eth_getTransactionReceipt"
				? { jsonrpc: "2.0", id: 1, result: { transactionHash: SOURCE_HASH, status: "0x1", logs } }
				: transaction;
		return new Response(JSON.stringify(payload), { status: 200 });
	};
}

function createSponsoredRecoveryFetch(logs = [createSponsoredDepositLog()]) {
	return async (input: RequestInfo | URL) => {
		if (!String(input).includes("arb1.arbitrum.io")) {
			return new Response(
				JSON.stringify({
					sourceTxHash: SOURCE_HASH,
					messages: [
						{
							message: createCircleCctpMessage({ mode: "sponsored" }),
							status: "complete",
							forwardTxHash: FORWARD_HASH,
						},
					],
				}),
				{ status: 200 },
			);
		}
		return new Response(
			JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				result: { transactionHash: SOURCE_HASH, status: "0x1", logs },
			}),
			{ status: 200 },
		);
	};
}
