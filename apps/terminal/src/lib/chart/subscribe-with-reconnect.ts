import type { ISubscription } from "@nktkas/hyperliquid";
import { getReconnectDelayMs, WS_RELIABILITY_LIMITS } from "@sairn/hl-react";
import { getSubscriptionClient } from "@/lib/hyperliquid";
import type { Bar } from "@/types/charting_library";
import { candleEventToBar } from "./candle";
import type { CandleInterval } from "./resolution";

export type StreamRuntime = {
	subscription?: ISubscription;
	promise?: Promise<ISubscription | undefined>;
	reconnectTimer?: ReturnType<typeof setTimeout>;
	cooldownTimer?: ReturnType<typeof setTimeout>;
	releaseTimer?: ReturnType<typeof setTimeout>;
	reconnectAttempts: number;
	isRecovering: boolean;
	awaitingFirstCandle: boolean;
	coin: string;
	interval: CandleInterval;
};

export type SubscribeContext = {
	key: string;
	runtime: Map<string, StreamRuntime>;
	hasListeners: () => boolean;
	onCandle: (bar: Bar) => void;
	onError: () => void;
	onResetListeners: () => void;
};

export function clearTimers(runtime: StreamRuntime): void {
	clearTimeout(runtime.reconnectTimer);
	clearTimeout(runtime.cooldownTimer);
	clearTimeout(runtime.releaseTimer);
	runtime.reconnectTimer = undefined;
	runtime.cooldownTimer = undefined;
	runtime.releaseTimer = undefined;
}

export function runUnsubscribe(subscription?: ISubscription): void {
	if (!subscription) return;
	void subscription.unsubscribe().catch(() => {});
}

export function scheduleReconnect(ctx: SubscribeContext): void {
	const entry = ctx.runtime.get(ctx.key);
	if (!entry || entry.reconnectTimer || entry.promise || entry.subscription) {
		return;
	}

	if (!ctx.hasListeners()) {
		return;
	}

	entry.reconnectAttempts += 1;
	if (entry.reconnectAttempts > WS_RELIABILITY_LIMITS.reconnect.maxAttemptsBeforeCooldown) {
		if (entry.cooldownTimer) {
			return;
		}

		entry.cooldownTimer = setTimeout(() => {
			const entry = ctx.runtime.get(ctx.key);
			if (!entry) return;
			entry.cooldownTimer = undefined;
			entry.reconnectAttempts = 0;
			startSubscription(ctx);
		}, WS_RELIABILITY_LIMITS.reconnect.cooldownMs);
		return;
	}

	const delay = getReconnectDelayMs(entry.reconnectAttempts);
	entry.reconnectTimer = setTimeout(() => {
		const entry = ctx.runtime.get(ctx.key);
		if (!entry) return;
		entry.reconnectTimer = undefined;
		startSubscription(ctx);
	}, delay);
}

export function startSubscription(ctx: SubscribeContext): void {
	const entry = ctx.runtime.get(ctx.key);
	if (!entry || entry.subscription || entry.promise) {
		return;
	}

	if (!ctx.hasListeners()) {
		return;
	}

	const owner = entry;

	// The SDK fires onError at most once, only after a confirmed subscription fails, and
	// removes the subscription itself — identity guards keep stale epochs from acting.
	// Failures only mark a pending recovery; listeners are reset once per recovery
	// after the server confirms the resubscription, and the failure streak
	// clears only when the first candle proves the stream is actually delivering data.
	let activeSubscription: ISubscription | undefined;
	const fail = () => {
		owner.isRecovering = true;
		ctx.onError();
		scheduleReconnect(ctx);
	};
	const onSubscriptionError = () => {
		if (ctx.runtime.get(ctx.key) !== owner) return;
		if (!activeSubscription || owner.subscription !== activeSubscription) return;
		owner.subscription = undefined;
		owner.awaitingFirstCandle = false;
		fail();
	};

	owner.promise = getSubscriptionClient()
		.candle(
			{ coin: entry.coin, interval: entry.interval },
			(event) => {
				if (ctx.runtime.get(ctx.key) !== owner) return;
				const bar = candleEventToBar(event);
				if (!bar) return;
				if (owner.awaitingFirstCandle) {
					owner.awaitingFirstCandle = false;
					owner.reconnectAttempts = 0;
				}
				ctx.onCandle(bar);
			},
			{ onError: onSubscriptionError },
		)
		.then((subscription) => {
			if (ctx.runtime.get(ctx.key) !== owner) {
				runUnsubscribe(subscription);
				return subscription;
			}

			owner.promise = undefined;
			owner.subscription = subscription;
			activeSubscription = subscription;
			owner.awaitingFirstCandle = true;

			// The store keeps what a listener throws: in the .catch below it would count as a failed subscription.
			if (owner.isRecovering) {
				ctx.onResetListeners();
				owner.isRecovering = false;
			}

			return subscription;
		})
		.catch(() => {
			if (ctx.runtime.get(ctx.key) !== owner) return undefined;

			owner.promise = undefined;
			fail();
			return undefined;
		});
}
