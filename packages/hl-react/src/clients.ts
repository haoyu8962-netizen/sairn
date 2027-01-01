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

/**
 * Checks the scheduled action right before the wallet is asked to sign, the last asynchronous point before
 * a signature exists: its session generation must still be current (ADR 0058), its deadline must not have
 * passed (ADR 0053) and its own last check must pass. All are synchronous and run in the same task as the
 * wallet call. A wallet's own confirmation prompt happens inside the call and is not limited. With no scheduled
 * action in the slot, the wallet behaves exactly as before.
 */
function guardSigning<W extends object>(wallet: W, slot: ExchangeSigningDeadlineSlot): W {
	return new Proxy(wallet, {
		get(target, key) {
			const value = Reflect.get(target, key);
			if ((key !== "signTypedData" && key !== "_signTypedData") || typeof value !== "function") return value;
			const guarded = (...args: unknown[]) => {
				assertExchangeSlotReadyToSign(slot);
				assertExchangeSigningDeadline(slot);
				assertExchangeSignatureAllowed(slot);
				return value.apply(target, args);
			};
			return Object.defineProperty(guarded, "length", { value: value.length });
		},
	});
}

/**
 * Checks, right before a signed action is sent to the exchange, that its session was not replaced by another
 * identity (ADR 0058). Identity only: ADR 0053 keeps time limits off the transport. From then on the exchange may
 * apply it, which is what the request's own listener is told.
 */
function guardSending(
	transport: IRequestTransport,
	isTestnet: boolean,
	slot: ExchangeSigningDeadlineSlot,
): IRequestTransport {
	return new Proxy(transport, {
		get(target, key) {
			const value = Reflect.get(target, key);
			if (key !== "request" || typeof value !== "function") return value;
			return (endpoint: string, ...rest: unknown[]) => {
				if (endpoint === "exchange") {
					assertExchangeSlotReadyToSend(slot);
					if (slot.current?.boundary?.onSend) notifyExchangeSend(slot, isBoundedByExpiry(rest[0], isTestnet));
				}
				return value.apply(target, [endpoint, ...rest]);
			};
		},
	});
}

function newExchangeClient(
	wallet: AbstractWallet,
	isTestnet: boolean,
	transport: IRequestTransport,
	slot: ExchangeSigningDeadlineSlot = {},
): ExchangeClient {
	const expiry = getActionExpiry(isTestnet);
	const client = new ExchangeClient({
		transport: guardSending(transport, isTestnet, slot),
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
		wallet,
		isTestnet,
		transport ?? getHttpTransport(isTestnet),
		shouldCache ? undefined : deadline,
	);
	if (shouldCache && cacheKey) {
		tradingClientCache.set(cacheKey, client);
	}
	return client;
}

function isPrivateKeyAccount(wallet: AbstractWallet): wallet is PrivateKeyAccount {
	return "sign" in wallet && typeof (wallet as Record<string, unknown>).sign === "function";
}

export function getTradingClient(wallet: AbstractWallet & { address: string }, isTestnet: boolean): ExchangeClient {
	const key = `${wallet.address.toLowerCase()}:${isTestnet}`;
	const cached = agentTradingClientCache.get(key);
	if (cached) return cached;
	const signingWallet = isPrivateKeyAccount(wallet) ? createL1AgentWallet(wallet) : wallet;
	const client = newExchangeClient(signingWallet, isTestnet, getHttpTransport(isTestnet));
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
