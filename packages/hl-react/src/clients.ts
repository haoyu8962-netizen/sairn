import {
	ExchangeClient,
	HttpTransport,
	type HttpTransportOptions,
	InfoClient,
	type IRequestTransport,
	type ISubscriptionTransport,
	MAINNET_API_WS_URL,
	TESTNET_API_WS_URL,
	WebSocketTransport,
	type WebSocketTransportOptions,
} from "@nktkas/hyperliquid";
import type { AbstractWallet } from "@nktkas/hyperliquid/signing";
import type { PrivateKeyAccount } from "viem/accounts";
import { createCrossTabNonceManager } from "./internal/exchange/cross-tab-nonce-manager";
import {
	assertExchangeSignatureAllowed,
	assertExchangeSigningDeadline,
	assertExchangeSlotReadyToSend,
	assertExchangeSlotReadyToSign,
	type ExchangeSigningDeadlineSlot,
	invalidateExchangeClientRequests,
	notifyExchangeSend,
	registerExchangeSigningDeadline,
} from "./internal/exchange/request-scheduler";
import { createServerClock, EXCHANGE_ACTION_EXPIRY_MS, type ServerClock } from "./internal/exchange/server-clock";
import { createBudgetedWsUrl, createConnectionOpenBudget } from "./internal/websocket/connection-open-budget";
import { getSdkReconnectionDelayMs } from "./internal/websocket/reliability";
import { createWsTransportMonitor, type WsTransportMonitor } from "./internal/websocket/transport-monitor";
import { LRU } from "./lru";
import { createL1AgentWallet } from "./signing/l1-agent-wallet";
import { CompactSubscriptionClient } from "./subscriptions/compact-subscription-client";
import { createL2BookTransportPool } from "./subscriptions/l2-book-transport-pool";

const cache = new Map<string, unknown>();
const connectionOpenBudget = createConnectionOpenBudget();
const bookTransports = createL2BookTransportPool(
	(isTestnet) =>
		new WebSocketTransport({
			isTestnet,
			resubscribe: false,
			reconnect: { maxRetries: 0, connectionTimeout: 10_000 },
		}),
	connectionOpenBudget,
);

function getOrCreate<T>(key: string, create: () => T): T {
	let value = cache.get(key) as T | undefined;
	if (!value) {
		value = create();
		cache.set(key, value);
	}
	return value;
}

/** @internal — exported only for tests; do not consume from outside this package. */
export const tradingClientCache = new LRU<string, ExchangeClient>(4);
const agentTradingClientCache = new LRU<string, ExchangeClient>(4);

function getHttpOptions(isTestnet: boolean): HttpTransportOptions {
	return { isTestnet };
}

function getWsOptions(isTestnet: boolean): WebSocketTransportOptions {
	return {
		isTestnet,
		// The SDK passes `url` straight to `@nktkas/rews`, which accepts and awaits a URL factory before every
		// socket it constructs; its own type only names a string. See `connection-open-budget.ts`.
		url: createBudgetedWsUrl(
			connectionOpenBudget,
			isTestnet ? TESTNET_API_WS_URL : MAINNET_API_WS_URL,
		) as unknown as WebSocketTransportOptions["url"],
		reconnect: {
			maxRetries: Infinity,
			connectionTimeout: 10_000,
			reconnectionDelay: getSdkReconnectionDelayMs,
		},
	};
}

export function getHttpTransport(isTestnet: boolean): IRequestTransport {
	return getOrCreate(`http:${isTestnet}`, () => new HttpTransport(getHttpOptions(isTestnet)));
}

export function getWsTransport(isTestnet: boolean): ISubscriptionTransport {
	return getOrCreate(`ws:${isTestnet}`, () => new WebSocketTransport(getWsOptions(isTestnet)));
}

// rews v4 exposes reconnect() to cycle the connection without terminating it,
// which re-runs the SDK's resubscribe flow. `transport.socket` is an SDK
// implementation detail — if @nktkas/hyperliquid hides or renames it, this
// trigger must be updated. Guarded by an instanceof check so non-WS transports
// (e.g. in-memory fakes used in tests) cleanly return a no-op.
export function createWsReconnectTrigger(isTestnet: boolean): () => void {
	const transport = getWsTransport(isTestnet);
	if (!(transport instanceof WebSocketTransport)) return () => {};
	const socket = transport.socket;
	if (!socket || typeof socket.reconnect !== "function") return () => {};
	return () => socket.reconnect();
}

function getWsTransportMonitor(isTestnet: boolean): WsTransportMonitor | undefined {
	const transport = getWsTransport(isTestnet);
	if (!(transport instanceof WebSocketTransport)) return undefined;
	return getOrCreate(`ws-monitor:${isTestnet}`, () => createWsTransportMonitor(transport.socket));
}

export function subscribeWsReconnect(isTestnet: boolean, listener: (generation: number) => void): () => void {
	return getWsTransportMonitor(isTestnet)?.subscribeReconnect(listener) ?? (() => {});
}

export function subscribeWsDisconnect(isTestnet: boolean, listener: () => void): () => void {
	return getWsTransportMonitor(isTestnet)?.subscribeDisconnect(listener) ?? (() => {});
}

export function getInfoClient(isTestnet: boolean): InfoClient {
	return getOrCreate(`info:${isTestnet}`, () => new InfoClient({ transport: getHttpTransport(isTestnet) }));
}

export function getSubscriptionClient(isTestnet: boolean): CompactSubscriptionClient {
	return getOrCreate(`subscription:${isTestnet}`, () => {
		const primary = getWsTransport(isTestnet);
		const transport: ISubscriptionTransport = {
			subscribe: (channel, payload, listener, options) =>
				channel === "l2Book"
					? bookTransports.subscribe(isTestnet, payload, listener, options)
					: primary.subscribe(channel, payload, listener, options),
		};
		return new CompactSubscriptionClient({
			transport,
			subscribeDisconnect: (listener) => subscribeWsDisconnect(isTestnet, listener),
		});
	});
}

function getServerClock(isTestnet: boolean): ServerClock {
	return getOrCreate(`server-clock:${isTestnet}`, () =>
		createServerClock(async (signal) => {
			const status = await getHttpTransport(isTestnet).request<{ time: number }>(
				"info",
				{ type: "exchangeStatus" },
				signal,
			);
			return status.time;
		}),
	);
}

let readTransactionDelayProtection: () => boolean = () => true;

/** Lets the app turn Transaction Delay Protection off; the preference is read whenever an L1 action is signed. */
export function setTransactionDelayProtectionReader(read: () => boolean): void {
	readTransactionDelayProtection = read;
}

/**
 * `expiresAfter` for every L1 action while Transaction Delay Protection is on. The SDK omits the
 * field when this resolves to `undefined`, and always for user-signed actions.
 */
function getActionExpiry(isTestnet: boolean): () => Promise<number> {
	return (async () =>
		readTransactionDelayProtection()
			? getServerClock(isTestnet).getExpiresAfter()
			: undefined) as () => Promise<number>;
}

/**
 * Whether the exchange must refuse this signed request at most 15 seconds from now. It carries no expiry while
 * Transaction Delay Protection was off when it was signed, and an expiry counted from a device clock that no
 * exchange time was available for, or that runs ahead of it, says nothing about when that is.
 */
function isBoundedByExpiry(payload: unknown, isTestnet: boolean): boolean {
	const { expiresAfter } = (payload ?? {}) as { expiresAfter?: unknown };
	const exchangeNow = getServerClock(isTestnet).estimateNow();
	return (
		typeof expiresAfter === "number" &&
		exchangeNow !== undefined &&
		expiresAfter - exchangeNow <= EXCHANGE_ACTION_EXPIRY_MS
	);
}

/** Runs `check` in the same task as every signature this wallet is asked for, right before it. */
function beforeSigning<W extends object>(wallet: W, check: () => void): W {
	return new Proxy(wallet, {
		get(target, key) {
			const value = Reflect.get(target, key);
			if ((key !== "signTypedData" && key !== "_signTypedData") || typeof value !== "function") return value;
			const guarded = (...args: unknown[]) => {
				check();
				return value.apply(target, args);
			};
			return Object.defineProperty(guarded, "length", { value: value.length });
		},
	});
}

/** Runs `check` in the same task as every signed action this transport is asked to send, right before it. */
function beforeSending(transport: IRequestTransport, check: (payload: unknown) => void): IRequestTransport {
	return new Proxy(transport, {
		get(target, key) {
			const value = Reflect.get(target, key);
			if (key !== "request" || typeof value !== "function") return value;
			return (endpoint: string, ...rest: unknown[]) => {
				if (endpoint === "exchange") check(rest[0]);
				return value.apply(target, [endpoint, ...rest]);
			};
		},
	});
}

/**
 * Checks the scheduled action when the SDK asks for its signature: its session generation must still be current
 * (ADR 0058) and its deadline must not have passed (ADR 0053). A wallet's own confirmation prompt happens inside
 * the call and is not limited. With no scheduled action in the slot, the wallet behaves exactly as before.
 */
function guardSigning<W extends object>(wallet: W, slot: ExchangeSigningDeadlineSlot): W {
	return beforeSigning(wallet, () => {
		assertExchangeSlotReadyToSign(slot);
		assertExchangeSigningDeadline(slot);
	});
}

/**
 * Checks, when the SDK sends a signed action to the exchange, that its session was not replaced by another
 * identity (ADR 0058). Identity only: ADR 0053 keeps time limits off the transport.
 */
function guardSending(transport: IRequestTransport, slot: ExchangeSigningDeadlineSlot): IRequestTransport {
	return beforeSending(transport, () => assertExchangeSlotReadyToSend(slot));
}

interface ExchangeClientEnds<W extends AbstractWallet = AbstractWallet> {
	wallet: W;
	transport: IRequestTransport;
}

/**
 * Binds the request's own boundary to the wallet and the transport themselves, inside every check that may still
 * wait: its last check is the last thing before the signature, and its listener hears of a request only when that
 * request is on its way, because from then on the exchange may apply it.
 */
function bindRequestBoundary<W extends AbstractWallet>(
	{ wallet, transport }: ExchangeClientEnds<W>,
	isTestnet: boolean,
	slot: ExchangeSigningDeadlineSlot,
): ExchangeClientEnds<W> {
	return {
		wallet: beforeSigning(wallet, () => assertExchangeSignatureAllowed(slot)),
		transport: beforeSending(transport, (payload) => {
			if (slot.current?.boundary?.onSend) notifyExchangeSend(slot, isBoundedByExpiry(payload, isTestnet));
		}),
	};
}

function newExchangeClient<W extends AbstractWallet>(
	ends: ExchangeClientEnds<W>,
	isTestnet: boolean,
	slot: ExchangeSigningDeadlineSlot = {},
	addChecks: (bound: ExchangeClientEnds<W>) => ExchangeClientEnds = (bound) => bound,
): ExchangeClient {
	const expiry = getActionExpiry(isTestnet);
	const { wallet, transport } = addChecks(bindRequestBoundary(ends, isTestnet, slot));
	const client = new ExchangeClient({
		transport: guardSending(transport, slot),
		wallet: guardSigning(wallet, slot),
		nonceManager: createCrossTabNonceManager(isTestnet ? "Testnet" : "Mainnet", {
			readExchangeNow: () => getServerClock(isTestnet).estimateNow(),
		}),
		defaultExpiresAfter: async () => {
			const expiresAfter = await expiry();
			assertExchangeSlotReadyToSign(slot);
			assertExchangeSigningDeadline(slot);
			return expiresAfter;
		},
	});
	registerExchangeSigningDeadline(client, slot);
	return client;
}

export function createExchangeClient(
	wallet: AbstractWallet,
	isTestnet: boolean,
	cacheKey?: string,
	transport?: IRequestTransport,
	/**
	 * For a client that is called directly, outside the request scheduler (Agent approval): the wallet guard holds
	 * every signature of this client to the caller's deadline, so the SDK's own waits before the signer count too.
	 * Never combined with `cacheKey`: a cached client outlives the click that created it.
	 */
	deadline?: ExchangeSigningDeadlineSlot,
): ExchangeClient {
	const shouldCache = !!cacheKey && transport === undefined;
	if (shouldCache && cacheKey) {
		const cached = tradingClientCache.get(cacheKey);
		if (cached) return cached;
	}
	const client = newExchangeClient(
		{ wallet, transport: transport ?? getHttpTransport(isTestnet) },
		isTestnet,
		shouldCache ? undefined : deadline,
	);
	if (shouldCache && cacheKey) {
		tradingClientCache.set(cacheKey, client);
	}
	return client;
}

/**
 * For a signer with checks of its own around the signature and the request, which may wait. `addChecks` receives
 * the two ends with the request's boundary already bound to them, so those checks always run outside it.
 */
export function createCheckedExchangeClient<W extends AbstractWallet>(
	ends: ExchangeClientEnds<W>,
	isTestnet: boolean,
	addChecks: (bound: ExchangeClientEnds<W>) => ExchangeClientEnds,
): ExchangeClient {
	return newExchangeClient(ends, isTestnet, undefined, addChecks);
}

function isPrivateKeyAccount(wallet: AbstractWallet): wallet is PrivateKeyAccount {
	return "sign" in wallet && typeof (wallet as Record<string, unknown>).sign === "function";
}

export function getTradingClient(wallet: AbstractWallet & { address: string }, isTestnet: boolean): ExchangeClient {
	const key = `${wallet.address.toLowerCase()}:${isTestnet}`;
	const cached = agentTradingClientCache.get(key);
	if (cached) return cached;
	const signingWallet = isPrivateKeyAccount(wallet) ? createL1AgentWallet(wallet) : wallet;
	const client = newExchangeClient({ wallet: signingWallet, transport: getHttpTransport(isTestnet) }, isTestnet);
	agentTradingClientCache.set(key, client);
	return client;
}

export function evictTradingClient(address: string, isTestnet: boolean): void {
	const key = `${address.toLowerCase()}:${isTestnet}`;
	const client = agentTradingClientCache.get(key);
	if (client) invalidateExchangeClientRequests(client);
	agentTradingClientCache.delete(key);
}

export function evictAllAgentTradingClients(): void {
	for (const key of Array.from(agentTradingClientCache.keys())) {
		const client = agentTradingClientCache.get(key);
		if (client) invalidateExchangeClientRequests(client);
	}
	agentTradingClientCache.clear();
}

export function initializeClients(isTestnet: boolean): void {
	getInfoClient(isTestnet);
	getSubscriptionClient(isTestnet);
}
