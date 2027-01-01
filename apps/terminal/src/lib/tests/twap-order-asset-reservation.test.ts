/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	TWAP_ACTIVE_RESERVATION_MAX_AGE_MS,
	TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	type TwapIntent,
} from "@/domain/trade/twap";
import { getOrderAssetReservationState, runWithAvailableOrderAssetLocks } from "@/lib/trade/order-asset-lock";
import {
	getActiveTwapReservationExpiry,
	isReservedByActiveTwap,
	promoteTwapReservationToActive,
	reconcileTwapOrderAssetReservation,
	releaseActiveTwapOrderAssetReservation,
} from "@/lib/trade/twap-order-asset-reservation";

describe("active TWAP asset reservation expiry", () => {
	it("covers the full official seven-day runtime plus the confirmation window", () => {
		const startedAt = 1_000_000;

		expect(getActiveTwapReservationExpiry(startedAt, 10_080, startedAt)).toBe(
			startedAt + TWAP_ACTIVE_RESERVATION_MAX_AGE_MS + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
		);
	});

	it("caps invalid exchange state at seven days instead of the previous 24-hour limit", () => {
		const now = 2_000_000;
		const expiry = getActiveTwapReservationExpiry(now, 20_000, now);

		expect(expiry).toBe(now + TWAP_ACTIVE_RESERVATION_MAX_AGE_MS + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);
		expect(expiry).toBeGreaterThan(now + 24 * 60 * 60 * 1000);
	});
});

describe("active TWAP reservation of a TWAP with a trigger", () => {
	const NOW = Date.UTC(2027, 0, 1);
	const MINUTE = 60_000;
	const identity = { env: "Mainnet" as const, owner: `0x${"1".repeat(40)}`, assetIds: [0] };
	const buy = { intentKey: "entry", exclusiveAssetLock: false, isRiskReducing: false };
	const trigger = { px: "60000", above: false };

	beforeEach(() => {
		localStorage.clear();
		Object.defineProperty(window.navigator, "locks", {
			configurable: true,
			value: { request: async (name: string, _o: LockOptions, run: (lock: Lock) => unknown) => run({ name } as Lock) },
		});
		vi.useFakeTimers({ toFake: ["Date"], now: NOW });
	});

	afterEach(() => {
		vi.useRealTimers();
		Reflect.deleteProperty(window.navigator, "locks");
	});

	function createIntent(overrides: Partial<TwapIntent>): TwapIntent {
		return {
			assetId: 0,
			coin: "BTC",
			side: "B",
			size: "1",
			minutes: 5,
			reduceOnly: false,
			randomize: false,
			stopPx: null,
			trigger,
			...overrides,
		};
	}

	async function readAt(elapsedMs: number) {
		vi.setSystemTime(NOW + elapsedMs);
		const read = await runWithAvailableOrderAssetLocks(identity, async (lease) => ({
			state: getOrderAssetReservationState(lease, buy),
			twap: isReservedByActiveTwap(lease),
		}));
		return "value" in read ? read.value : null;
	}

	const blocked = { state: "conflict", twap: true };
	const clear = { state: "clear", twap: false };

	it.each([
		[
			"promoted by the submitting page",
			(intent: TwapIntent) => (lease: Parameters<typeof promoteTwapReservationToActive>[0]) =>
				promoteTwapReservationToActive(lease, { intent, pendingSubmissionId: "pending", twapId: 42, startedAt: NOW }),
		],
		[
			"promoted by the reconciliation host",
			(intent: TwapIntent) => (lease: Parameters<typeof promoteTwapReservationToActive>[0]) =>
				reconcileTwapOrderAssetReservation(lease, {
					intent,
					pendingSubmissionId: "pending",
					twapId: 42,
					activeStartedAt: NOW,
				}),
		],
	])("outlasts its running time, which may not have begun, when %s", async (_name, promote) => {
		await runWithAvailableOrderAssetLocks(identity, async (lease) => promote(createIntent({}))(lease));

		expect(await readAt(MINUTE)).toEqual(blocked);
		expect(await readAt(7 * MINUTE + 1_000)).toEqual(blocked);
		expect(await readAt(TWAP_ACTIVE_RESERVATION_MAX_AGE_MS + MINUTE)).toEqual(blocked);
		expect(await readAt(TWAP_ACTIVE_RESERVATION_MAX_AGE_MS + 2 * MINUTE)).toEqual(clear);
	});

	it("is still released at once when its TWAP is known to have ended", async () => {
		await runWithAvailableOrderAssetLocks(identity, async (lease) =>
			promoteTwapReservationToActive(lease, {
				intent: createIntent({}),
				pendingSubmissionId: "pending",
				twapId: 42,
				startedAt: NOW,
			}),
		);
		vi.setSystemTime(NOW + 10 * MINUTE);

		expect(await releaseActiveTwapOrderAssetReservation(identity, 42)).toBe(true);
		expect(await readAt(10 * MINUTE)).toEqual(clear);
	});

	it("keeps the planned end plus two minutes for a TWAP without a trigger", async () => {
		await runWithAvailableOrderAssetLocks(identity, async (lease) =>
			promoteTwapReservationToActive(lease, {
				intent: createIntent({ trigger: null }),
				pendingSubmissionId: "pending",
				twapId: 42,
				startedAt: NOW,
			}),
		);

		expect(await readAt(6 * MINUTE)).toEqual(blocked);
		expect(await readAt(7 * MINUTE)).toEqual(clear);
	});
});
