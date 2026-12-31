import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createL1ActionHash } from "@nktkas/hyperliquid/signing";
import Big from "big.js";
import { recoverTypedDataAddress } from "viem";
import { EXPIRED, type FakeExchange } from "../testing/fake-exchange.ts";

interface SignedOrder {
	action: {
		type: string;
		orders: { a: number; b: boolean; p: string; s: string; r: boolean; t: unknown; c: string }[];
		grouping: string;
	};
	nonce: number;
	signature: { r: string; s: string; v: number };
	expiresAfter: number;
}

/** What happens to a request instead of its ordinary answer. */
export type HttpFault =
	/** The order executes and the connection breaks. */
	| "cut-after"
	/** The connection breaks before anything is done. */
	| "cut-before"
	/** The order executes and the connection stays silent. */
	| "silent"
	| "http-500"
	| "http-429"
	| "not-json"
	| { answer: unknown };

const ORDER_STATUS: Readonly<Record<string, string>> = { rejected: "iocCancelRejected", canceled: "canceled" };

/** Who signed the request, found out the way the exchange does it. */
async function recoverSigner({ action, nonce, signature, expiresAfter }: SignedOrder): Promise<string> {
	const connectionId = createL1ActionHash({ action: action as never, nonce, expiresAfter });
	const { r, s, v } = signature;
	const address = await recoverTypedDataAddress({
		domain: { name: "Exchange", version: "1", chainId: 1337, verifyingContract: `0x${"0".repeat(40)}` },
		types: {
			Agent: [
				{ name: "source", type: "string" },
				{ name: "connectionId", type: "bytes32" },
			],
		},
		primaryType: "Agent",
		message: { source: "b", connectionId },
		signature: `${r}${s.slice(2)}${v.toString(16)}` as `0x${string}`,
	});
	return address.toLowerCase();
}

/** The fake exchange behind a real HTTP server on this computer, with Hyperliquid's requests, answers and signatures. */
export class FakeHyperliquid {
	readonly exchange: FakeExchange;
	/** Agents that may trade for the account; with their ends, as `extraAgents` lists them. */
	readonly agents = new Map<string, number>();
	/** Every question and every order that arrived. */
	readonly questions: Record<string, unknown>[] = [];
	readonly orders: SignedOrder[] = [];
	/** Answers to questions by their type, instead of the ordinary ones. */
	readonly answers = new Map<string, unknown>();
	/** What happens to the next order. */
	orderFault: HttpFault | null = null;
	/** Runs when a question has arrived, before it is answered. */
	beforeAnswer: ((type: string) => Promise<void>) | null = null;
	/** Runs when an order has arrived, before it is looked at. */
	beforeOrder: (() => Promise<void>) | null = null;
	readonly #nonces = new Set<string>();
	readonly #account: string;
	readonly #server = createServer((request, response) => {
		this.#handle(request, response).catch((error: Error) => response.writeHead(500).end(error.message));
	});

	constructor(exchange: FakeExchange, account: string) {
		this.exchange = exchange;
		this.#account = account;
	}

	async start(): Promise<string> {
		this.#server.listen(0, "127.0.0.1");
		await once(this.#server, "listening");
		return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
	}

	async stop(): Promise<void> {
		this.#server.closeAllConnections();
		this.#server.close();
		await once(this.#server, "close");
	}

	async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk);
		const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
		const send = (answer: unknown) => {
			response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(answer));
		};
		if (request.url === "/info") {
			this.questions.push(body);
			const type = String(body.type);
			await this.beforeAnswer?.(type);
			return send(this.answers.has(type) ? this.answers.get(type) : await this.#answer(type, body));
		}
		const order = body as unknown as SignedOrder;
		this.orders.push(order);
		await this.beforeOrder?.();
		const fault = this.orderFault;
		this.orderFault = null;
		if (fault === "cut-before") return void response.destroy();
		if (fault === "http-429") return void response.writeHead(429).end("null");
		const answer = await this.#place(order);
		if (fault === "cut-after") return void response.destroy();
		if (fault === "silent") return;
		if (fault === "http-500") return void response.writeHead(500).end("null");
		if (fault === "not-json") return void response.writeHead(200).end("<html>");
		return send(fault ? fault.answer : answer);
	}

	async #place(signed: SignedOrder): Promise<unknown> {
		const signer = await recoverSigner(signed);
		if (!this.agents.has(signer)) {
			return { status: "err", response: `User or API Wallet ${signer} does not exist.` };
		}
		const nonce = `${signer}:${signed.nonce}`;
		if (this.#nonces.has(nonce)) return { status: "err", response: `Invalid nonce: duplicate nonce ${signed.nonce}` };
		this.#nonces.add(nonce);
		const [{ a, b, p, s, c }] = signed.action.orders;
		const { expiresAfter } = signed;
		const answer = await this.exchange.placeSpotIoc(
			{
				agent: signer,
				cloid: c,
				assetId: a,
				side: b ? "buy" : "sell",
				size: s,
				limitPrice: p,
				sentAt: signed.nonce,
				expiresAfter,
			},
			new AbortController().signal,
		);
		if (answer.kind === "unknown" && answer.reason === EXPIRED) return { status: "err", response: EXPIRED };
		if (answer.kind !== "filled" && answer.kind !== "rejected") throw new Error(answer.reason);
		const { filledSize: totalSz, averagePrice: avgPx, oid } = answer.kind === "filled" ? answer : { oid: 0 };
		const status = answer.kind === "filled" ? { filled: { totalSz, avgPx, oid, cloid: c } } : { error: answer.reason };
		return { status: "ok", response: { type: "order", data: { statuses: [status] } } };
	}

	async #answer(type: string, { user, coin, oid, startTime }: Record<string, unknown>): Promise<unknown> {
		const { exchange } = this;
		const signal = new AbortController().signal;
		const account = String(user);
		switch (type) {
			case "exchangeStatus":
				return { time: await exchange.readTime(signal), specialStatuses: null };
			case "spotMeta":
				return exchange.readSpotMeta(signal);
			case "spotMetaAndAssetCtxs":
				return [{}, [...exchange.markets].map(([name, { mark }]) => ({ coin: name, markPx: mark, midPx: null }))];
			case "l2Book": {
				const [{ time, bestBid, bestAsk }] = await exchange.readMarkets([String(coin)], signal);
				const levels = [bestBid, bestAsk].map((px) => (px === null ? [] : [{ px, sz: "1", n: 1 }]));
				return { coin, time, levels };
			}
			case "userAbstraction":
				return exchange.mode;
			case "spotClearinghouseState":
				return { balances: await exchange.readBalances(account, signal) };
			case "userRateLimit":
				return { cumVlm: "0.0", nRequestsUsed: 0, nRequestsCap: exchange.requestBudget, nRequestsSurplus: 0 };
			case "extraAgents":
				return [...this.agents].map(([address, validUntil]) => ({ address, name: "sairn-ai", validUntil }));
			case "userRole":
				return this.agents.has(account) ? { role: "agent", data: { user: this.#account } } : { role: "missing" };
			case "legalCheck":
				return { acceptedTerms: exchange.permissions.legalAllowed, userAllowed: true, restrictions: "n" };
			case "orderStatus":
				return this.#orderStatus(account, String(oid), signal);
			case "openOrders":
				return new Array(exchange.openOrders).fill({ coin: "@1035" });
			case "userFillsByTime": {
				const { fills } = await exchange.readActivity(account, Number(startTime), signal);
				return fills.map(({ size: sz, price: px, side, cloid, ...fill }, index) => {
					const known = {
						...fill,
						tid: index + 1,
						sz,
						px,
						side: side === "buy" ? "B" : "A",
						dir: side === "buy" ? "Buy" : "Sell",
					};
					return cloid === null ? known : { ...known, cloid };
				});
			}
			case "subAccounts":
				return null;
			case "leadingVaults":
			case "userVaultEquities":
				return [];
			case "delegatorSummary":
				return { delegated: "0.0", undelegated: "0.0", totalPendingWithdrawal: "0.0", nPendingWithdrawals: 0 };
			case "borrowLendUserState":
				return { tokenToState: [], health: "healthy", healthFactor: null };
			case "clearinghouseState":
				return { assetPositions: [], time: await exchange.readTime(signal) };
			default:
				throw new Error(`no such question: ${type}`);
		}
	}

	async #orderStatus(account: string, cloid: string, signal: AbortSignal): Promise<unknown> {
		const lookup = await this.exchange.findOrder(account, cloid, signal);
		if (lookup.kind === "absent") return { status: "unknownOid" };
		const { oid, coin, side, limitPrice, originalSize, state, filledSize } = lookup.order;
		const order = {
			coin,
			side: side === "buy" ? "B" : "A",
			limitPx: limitPrice,
			sz: Big(originalSize)
				.minus(filledSize ?? "0")
				.toFixed(),
			oid,
			timestamp: this.exchange.now(),
			origSz: originalSize,
			tif: "Ioc",
			triggerCondition: "N/A",
			triggerPx: "0.0",
			isTrigger: false,
			isPositionTpsl: false,
			reduceOnly: false,
			children: [],
			orderType: "Limit",
			cloid,
		};
		const status = ORDER_STATUS[state] ?? state;
		return { status: "order", order: { order, status, statusTimestamp: this.exchange.now() } };
	}
}
