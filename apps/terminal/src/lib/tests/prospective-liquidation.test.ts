import Big from "big.js";
import { describe, expect, it } from "vitest";
import {
	areProspectiveAccountSnapshotsFresh,
	areProspectiveAccountSnapshotsIndividuallyFresh,
	canEstimateProspectiveLiquidationDraft,
	estimateProspectiveLiquidation,
	type ProspectiveLiquidationInput,
	resolveCrossMarginAccount,
	resolveMarketMarginTiers,
} from "@/domain/trade/order/liquidation";

const FORTY_X_TIER = [{ lowerBound: "0", maxLeverage: 40 }] as const;

function isolatedInput(overrides: Partial<ProspectiveLiquidationInput> = {}): ProspectiveLiquidationInput {
	return {
		price: 100,
		orderSize: 1,
		leverage: 40,
		side: "buy",
		marginMode: "isolated",
		accountMode: "disabled",
		marginTiers: FORTY_X_TIER,
		dataReady: true,
		...overrides,
	};
}

describe("estimateProspectiveLiquidation", () => {
	it("estimates a new cross position from account equity while the account covers its initial margin", () => {
		const base = isolatedInput({
			marginMode: "cross",
			orderSize: 10,
			crossMarginAccount: { accountValue: "100", maintenanceMarginUsed: "0" },
		});

		const fortyX = estimateProspectiveLiquidation(base);
		const tenX = estimateProspectiveLiquidation({ ...base, leverage: 10 });

		expect(fortyX.status).toBe("available");
		expect(fortyX.liqPrice).toBeCloseTo(91.13924050632912, 12);
		expect(tenX.liqPrice).toBeCloseTo(fortyX.liqPrice ?? Number.NaN, 12);
	});

	it("tops a cross draft above the executable maximum up to its initial margin, as the official UI does", () => {
		// Official c6: live value 100 is raised to 1000 / min(5, 40) = 200, so the
		// price is 100 - (200 - 1000 / 80) / 10 / (1 - 1 / 80).
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 10,
				leverage: 5,
				crossMarginAccount: { accountValue: "100", maintenanceMarginUsed: "0" },
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(81.0126582278481, 12);
	});

	it("tops up a short cross draft the same way", () => {
		// Official c6 for a short: 100 + (200 - 1000 / 80) / 10 / (1 + 1 / 80).
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				side: "sell",
				orderSize: 10,
				leverage: 5,
				crossMarginAccount: { accountValue: "100", maintenanceMarginUsed: "0" },
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(118.5185185185185, 12);
	});

	it("tops up a same-direction cross add even when the execution fee leaves no equity", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 1000,
				leverage: 5,
				crossMarginAccount: { accountValue: "20", maintenanceMarginUsed: "1.25" },
				executionFee: "45",
				existingPosition: {
					signedSize: "1",
					positionValue: "100",
					marginUsed: "2.5",
					marginMode: "cross",
					leverage: 5,
				},
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(81.0126582278481, 12);
	});

	it("keeps other positions' maintenance outside the topped-up initial margin", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 10,
				leverage: 5,
				crossMarginAccount: { accountValue: "100", maintenanceMarginUsed: "20" },
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(81.0126582278481, 12);
	});

	it("estimates a cross draft from an empty account as if it held the initial margin", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				crossMarginAccount: { accountValue: "0", maintenanceMarginUsed: "0" },
				executionFee: "0.045",
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(98.73417721518987, 12);
		expect(result.liqWarning).toBe(true);
	});

	it("keeps other cross positions' maintenance requirement in the candidate equation", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 10,
				crossMarginAccount: { accountValue: "100", maintenanceMarginUsed: "20" },
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(93.16455696202532, 12);
	});

	it("deducts the estimated execution fee from cross equity", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 10,
				crossMarginAccount: { accountValue: "100", maintenanceMarginUsed: "0" },
				executionFee: "1",
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(91.24050632911393, 12);
	});

	it("replaces the target position's current maintenance when adding in cross mode", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 1,
				crossMarginAccount: { accountValue: "20", maintenanceMarginUsed: "1.25" },
				existingPosition: {
					signedSize: "1",
					positionValue: "100",
					marginUsed: "2.5",
					marginMode: "cross",
					leverage: 40,
				},
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(91.13924050632912, 12);
	});

	it("uses Hyperliquid maintenance margin for a new 40x isolated long", () => {
		const result = estimateProspectiveLiquidation(isolatedInput());

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(98.73417721518987, 12);
		expect(result.liqWarning).toBe(true);
	});

	it("uses Hyperliquid maintenance margin for a new 40x isolated short", () => {
		const result = estimateProspectiveLiquidation(isolatedInput({ side: "sell" }));

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(101.23456790123457, 12);
		expect(result.liqWarning).toBe(true);
	});

	it("solves against the tier containing the candidate liquidation notional", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				price: 90,
				orderSize: 10,
				leverage: 5,
				side: "sell",
				marginTiers: [
					{ lowerBound: "0", maxLeverage: 10 },
					{ lowerBound: "1000", maxLeverage: 5 },
				],
			}),
		);

		expect(result.status).toBe("available");
		if (result.status !== "available") throw new Error("Expected an available estimate");
		expect(result.tierIndex).toBe(1);
		expect(result.liqPrice).toBeCloseTo(102.72727272727273, 12);
	});

	it("uses the higher tier at an exact liquidation-notional boundary", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				price: 87.5,
				orderSize: 10,
				leverage: 5,
				side: "sell",
				marginTiers: [
					{ lowerBound: "0", maxLeverage: 10 },
					{ lowerBound: "1000", maxLeverage: 5 },
				],
			}),
		);

		expect(result.status).toBe("available");
		if (result.status !== "available") throw new Error("Expected an available estimate");
		expect(result.tierIndex).toBe(1);
		expect(result.liqPrice).toBe(100);
	});

	it("tops a cross draft whose leverage exceeds its entry tier up to the tier's initial margin, as the official UI does", () => {
		// Official q6: c = max(70, 1000 / min(20, 10)) = 100, solved in the 800→10x tier
		// (rate 5%, deduction 800 × (5% − 2.5%) = 20): (1000 − 100 − 20) / (10 × 0.95).
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 10,
				leverage: 20,
				marginTiers: [
					{ lowerBound: "0", maxLeverage: 20 },
					{ lowerBound: "800", maxLeverage: 10 },
				],
				crossMarginAccount: { accountValue: "70", maintenanceMarginUsed: "0" },
			}),
		);

		expect(result.status).toBe("available");
		if (result.status !== "available") throw new Error("Expected an available estimate");
		expect(result.tierIndex).toBe(1);
		expect(result.liqPrice).toBeCloseTo(92.63157894736842, 12);
	});

	it("keeps the selected leverage for a cross draft that stays inside its entry tier", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				marginMode: "cross",
				orderSize: 7,
				leverage: 20,
				marginTiers: [
					{ lowerBound: "0", maxLeverage: 20 },
					{ lowerBound: "800", maxLeverage: 10 },
				],
				crossMarginAccount: { accountValue: "20", maintenanceMarginUsed: "0" },
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo((700 - 35) / (7 * 0.975), 12);
	});

	it("keeps an isolated draft whose leverage exceeds its entry tier unestimated", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				orderSize: 10,
				leverage: 20,
				marginTiers: [
					{ lowerBound: "0", maxLeverage: 20 },
					{ lowerBound: "800", maxLeverage: 10 },
				],
			}),
		);

		expect(result).toMatchObject({ status: "unavailable", reason: "entry-leverage-exceeds-tier" });
	});

	it("projects an existing same-direction isolated position from its live snapshot", () => {
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				price: 110,
				orderSize: 1,
				leverage: 20,
				existingPosition: {
					signedSize: "1",
					positionValue: "100",
					marginUsed: "5",
					marginMode: "isolated",
					leverage: 20,
				},
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(101.0126582278481, 12);
	});

	describe("reducing and reversing orders, as the official UI's new position = position + signed order size", () => {
		const crossLong = (signedSize: string) =>
			isolatedInput({
				marginMode: "cross",
				side: "sell",
				crossMarginAccount: {
					accountValue: "10",
					maintenanceMarginUsed: Big(signedSize).abs().times(100).div(80).toString(),
				},
				existingPosition: {
					signedSize,
					positionValue: Big(signedSize).abs().times(100).toString(),
					marginUsed: "2.5",
					marginMode: "cross",
					leverage: 40,
				},
			});

		it("estimates the remaining cross position after a partial reduce", () => {
			// Official q6: 2 long, sell 1, live value 10 → 100 - (10 - 100 / 80) / 1 / (1 - 1 / 80).
			const result = estimateProspectiveLiquidation({ ...crossLong("2"), orderSize: 1 });

			expect(result.status).toBe("available");
			expect(result.liqPrice).toBeCloseTo(91.13924050632912, 12);
		});

		it("estimates the opposite cross position after a reversal", () => {
			// 1 long, sell 3 → 2 short: 100 + (10 - 200 / 80) / 2 / (1 + 1 / 80).
			const result = estimateProspectiveLiquidation({ ...crossLong("1"), orderSize: 3 });

			expect(result.status).toBe("available");
			expect(result.liqPrice).toBeCloseTo(103.7037037037037, 12);
		});

		describe("a single cross position whose reported maintenance margin is cut to six decimals", () => {
			const btcLong = (maintenanceMarginUsed: string) =>
				isolatedInput({
					marginMode: "cross",
					price: "49404.6",
					side: "buy",
					orderSize: "0.056",
					leverage: 40,
					marginTiers: [{ lowerBound: "0", maxLeverage: 40 }],
					crossMarginAccount: { accountValue: "10895.7", maintenanceMarginUsed },
					existingPosition: {
						signedSize: "0.56132",
						positionValue: "27731.284884",
						marginUsed: "693.282122",
						marginMode: "cross",
						leverage: 40,
					},
				});

			it("estimates when the rest is negative by less than one reported step", () => {
				// 27731.284884 / 80 = 346.64106105, reported as 346.641061.
				const result = estimateProspectiveLiquidation(btcLong("346.641061"));

				expect(result.status).toBe("available");
				expect(result.liqPrice).toBeCloseTo(estimateProspectiveLiquidation(btcLong("346.64106105")).liqPrice ?? 0, 9);
			});

			it("still refuses a snapshot whose maintenance margin is a whole step or more too low", () => {
				for (const maintenance of ["346.64106005", "346.641060", "346.6"]) {
					expect(estimateProspectiveLiquidation(btcLong(maintenance)).status).toBe("unavailable");
				}
			});
		});

		it("caps a reduce-only order at the position, as the official nse does", () => {
			const partial = estimateProspectiveLiquidation({ ...crossLong("1"), orderSize: 0.5, reduceOnly: true });
			const oversized = estimateProspectiveLiquidation({ ...crossLong("1"), orderSize: 5, reduceOnly: true });
			const sameSide = estimateProspectiveLiquidation({
				...crossLong("1"),
				side: "buy",
				orderSize: 5,
				reduceOnly: true,
			});
			const current = estimateProspectiveLiquidation({ ...crossLong("1"), side: "buy", orderSize: "1e-30" });

			expect(partial.liqPrice).toBeCloseTo(81.0126582278481, 12);
			expect(oversized).toMatchObject({ status: "unavailable", liqPrice: null });
			expect(sameSide.status).toBe("available");
			expect(sameSide.liqPrice).toBeCloseTo(current.liqPrice ?? Number.NaN, 12);
		});

		it("charges the execution fee only for the size a reduce-only order would fill", () => {
			const current = estimateProspectiveLiquidation({ ...crossLong("1"), side: "buy", orderSize: "1e-30" });
			const sameSide = estimateProspectiveLiquidation({
				...crossLong("1"),
				side: "buy",
				orderSize: 5,
				reduceOnly: true,
				executionFee: "1",
			});
			const partialReduceOnly = estimateProspectiveLiquidation({
				...crossLong("1"),
				orderSize: 0.5,
				reduceOnly: true,
				executionFee: "0.1",
			});
			const partial = estimateProspectiveLiquidation({ ...crossLong("1"), orderSize: 0.5, executionFee: "0.1" });
			const partialWithoutFee = estimateProspectiveLiquidation({ ...crossLong("1"), orderSize: 0.5 });

			expect(sameSide.status).toBe("available");
			expect(sameSide.liqPrice).toBeCloseTo(current.liqPrice ?? Number.NaN, 12);
			expect(partialReduceOnly.liqPrice).toBeCloseTo(partial.liqPrice ?? Number.NaN, 12);
			expect(partialReduceOnly.liqPrice).not.toBeCloseTo(partialWithoutFee.liqPrice ?? Number.NaN, 6);
		});

		it("shows N/A when the order closes the position exactly", () => {
			expect(estimateProspectiveLiquidation({ ...crossLong("1"), orderSize: 1 })).toMatchObject({
				status: "unavailable",
				liqPrice: null,
			});
		});

		describe("a cross account below the remaining position's initial margin", () => {
			const underMargined = (overrides: Partial<ProspectiveLiquidationInput> = {}, accountValue = "49") =>
				isolatedInput({
					marginMode: "cross",
					side: "sell",
					leverage: 2,
					orderSize: 1,
					crossMarginAccount: { accountValue, maintenanceMarginUsed: "12.5" },
					existingPosition: {
						signedSize: "10",
						positionValue: "1000",
						marginUsed: "500",
						marginMode: "cross",
						leverage: 2,
					},
					...overrides,
				});

			it.each([
				["a plain reduce", {}],
				["a reduce-only reduce", { reduceOnly: true }],
			])("solves %s from the account's real equity and warns", (_name, overrides) => {
				// 9 long left: (900 - (49 - 0.055)) / (9 × (1 - 1 / 80)), not the 50.63 of a 450 top-up.
				const result = estimateProspectiveLiquidation(underMargined({ executionFee: "0.055", ...overrides }));

				expect(result).toMatchObject({ status: "available", liqWarning: true });
				expect(result.liqPrice).toBeCloseTo(95.7586497890295, 10);
			});

			it("solves a reduced short the same way", () => {
				// 9 short left: (900 + 49) / (9 × (1 + 1 / 80)).
				const input = underMargined({ side: "buy" });
				const result = estimateProspectiveLiquidation({
					...input,
					existingPosition: input.existingPosition ? { ...input.existingPosition, signedSize: "-10" } : null,
				});

				expect(result).toMatchObject({ status: "available", liqWarning: true });
				expect(result.liqPrice).toBeCloseTo(104.14266117969822, 10);
			});

			it("leaves the current position's price unchanged for a same-side reduce-only order", () => {
				// Nothing fills: (1000 - 49) / (10 × (1 - 1 / 80)).
				const result = estimateProspectiveLiquidation(
					underMargined({ side: "buy", orderSize: 5, reduceOnly: true, executionFee: "1" }),
				);

				expect(result).toMatchObject({ status: "available", liqWarning: true });
				expect(result.liqPrice).toBeCloseTo(96.30379746835443, 10);
			});

			it("keeps other positions' maintenance out of the remaining position's margin", () => {
				// (900 - 49 + 20) / (9 × (1 - 1 / 80)).
				const result = estimateProspectiveLiquidation(
					underMargined({ crossMarginAccount: { accountValue: "49", maintenanceMarginUsed: "32.5" } }),
				);

				expect(result.liqPrice).toBeCloseTo(98.0028129395218, 10);
			});

			it("moves without a jump where the equity equals the remaining initial margin", () => {
				// (900 - equity) / (9 × (1 - 1 / 80)). Below 900 / 20 = 45 a top-up would hold the price at 96.2025.
				const priceAt = (accountValue: string) =>
					estimateProspectiveLiquidation(underMargined({ leverage: 20 }, accountValue)).liqPrice;

				expect(priceAt("46")).toBeCloseTo(96.0900140646976, 10);
				expect(priceAt("45")).toBeCloseTo(96.20253164556962, 10);
				expect(priceAt("44")).toBeCloseTo(96.3150492264416, 10);
			});

			it("has no price when the equity does not maintain what is left", () => {
				// The 9 left need 900 / 80 = 11.25.
				for (const accountValue of ["11.25", "5", "-1"]) {
					expect(estimateProspectiveLiquidation(underMargined({}, accountValue))).toMatchObject({
						status: "unavailable",
						reason: "position-not-maintained",
						liqPrice: null,
					});
				}
				expect(estimateProspectiveLiquidation(underMargined({}, "11.26")).status).toBe("available");
			});

			it("has no price for an exact or an oversized reduce-only full close", () => {
				for (const overrides of [
					{ orderSize: 10 },
					{ orderSize: 10, reduceOnly: true },
					{ orderSize: 15, reduceOnly: true },
				]) {
					expect(estimateProspectiveLiquidation(underMargined(overrides))).toMatchObject({
						status: "unavailable",
						reason: "unsupported-position-change",
						liqPrice: null,
					});
				}
			});

			it.each([
				// 900 left stays in the 800→10x tier (rate 5%, deduction 20): (900 - 40 - 20) / (9 × 0.95).
				["stays in the higher tier", 1, 1, 98.24561403508773],
				// 700 left falls back to the 20x tier: (700 - 40) / (7 × 0.975).
				["falls back to the lower tier", 3, 0, 96.7032967032967],
			])("solves a reduce that %s with that tier's maintenance", (_name, orderSize, tierIndex, liqPrice) => {
				const result = estimateProspectiveLiquidation(
					underMargined({
						leverage: 20,
						orderSize,
						marginTiers: [
							{ lowerBound: "0", maxLeverage: 20 },
							{ lowerBound: "800", maxLeverage: 10 },
						],
						crossMarginAccount: { accountValue: "40", maintenanceMarginUsed: "30" },
					}),
				);

				expect(result).toMatchObject({ status: "available", tierIndex });
				expect(result.liqPrice).toBeCloseTo(liqPrice, 10);
			});

			it("still tops up an add and a reversal, which open exposure", () => {
				// 11 long: 100 - (550 - 1100 / 80) / 11 / (1 - 1 / 80).
				const add = estimateProspectiveLiquidation(underMargined({ side: "buy" }));
				// 10 long, sell 11 → 1 short: 100 + (50 - 100 / 80) / 1 / (1 + 1 / 80), from an equity of 20.
				const reversal = estimateProspectiveLiquidation(underMargined({ orderSize: 11 }, "20"));

				expect(add.liqPrice).toBeCloseTo(50.63291139240506, 10);
				expect(reversal.liqPrice).toBeCloseTo(148.14814814814815, 10);
			});
		});

		it("releases isolated margin in proportion to the closed size and funds a reversal at the selected leverage", () => {
			const existingPosition = {
				signedSize: "2",
				positionValue: "200",
				marginUsed: "10",
				marginMode: "isolated" as const,
				leverage: 20,
			};
			const reduce = estimateProspectiveLiquidation(
				isolatedInput({ side: "sell", leverage: 20, orderSize: 1, existingPosition }),
			);
			const reverse = estimateProspectiveLiquidation(
				isolatedInput({ side: "sell", leverage: 20, orderSize: 4, existingPosition }),
			);

			expect(reduce.liqPrice).toBeCloseTo(100 - (5 - 1.25) / (1 - 1 / 80), 12);
			expect(reverse.liqPrice).toBeCloseTo(103.7037037037037, 12);
		});
	});

	it("matches the official isolated snapshot without double-counting unrealized PnL", () => {
		// The estimator requires a prospective add, so a negligible positive size
		// is used to approach the official snapshot's server liquidationPx.
		const result = estimateProspectiveLiquidation(
			isolatedInput({
				price: "2985.9",
				orderSize: "0.000000000001",
				leverage: 20,
				marginTiers: [{ lowerBound: "0", maxLeverage: 50 }],
				existingPosition: {
					signedSize: "0.0335",
					positionValue: "100.02765",
					marginUsed: "4.967826",
					marginMode: "isolated",
					leverage: 20,
				},
			}),
		);

		expect(result.status).toBe("available");
		expect(result.liqPrice).toBeCloseTo(2866.26936529, 4);
	});

	it.each([
		["cross margin without an account snapshot", { marginMode: "cross" }],
		["portfolio margin", { accountMode: "portfolioMargin" }],
		["stale data", { dataReady: false }],
		["missing tiers", { marginTiers: null }],
		["reduce-only", { reduceOnly: true }],
		[
			"a reversing order",
			{
				side: "sell",
				existingPosition: {
					signedSize: "1",
					positionValue: "100",
					marginUsed: "5",
					marginMode: "isolated",
					leverage: 40,
				},
			},
		],
		[
			"a cross existing position",
			{
				existingPosition: {
					signedSize: "1",
					positionValue: "100",
					marginUsed: "5",
					marginMode: "cross",
					leverage: 40,
				},
			},
		],
		[
			"an already under-maintained projection",
			{
				orderSize: "0.001",
				existingPosition: {
					signedSize: "1",
					positionValue: "100",
					marginUsed: "0.1",
					marginMode: "isolated",
					leverage: 40,
				},
			},
		],
	] satisfies [string, Partial<ProspectiveLiquidationInput>][])("returns unavailable for %s", (_name, overrides) => {
		const result = estimateProspectiveLiquidation(isolatedInput(overrides));

		expect(result.status).toBe("unavailable");
		expect(result.liqPrice).toBeNull();
		expect(result.liqWarning).toBe(false);
	});
});

describe("resolveCrossMarginAccount", () => {
	it("uses the selected DEX cross summary for a standard account", () => {
		expect(
			resolveCrossMarginAccount({
				accountMode: "disabled",
				selectedDex: "",
				selectedCollateralToken: 0,
				selectedCrossAccountValue: "125",
				selectedCrossMaintenanceMarginUsed: "12.5",
				allDexStates: [],
				dexCollateralTokens: [],
				spotBalances: [],
				dataReady: true,
			}),
		).toEqual({ accountValue: "125", maintenanceMarginUsed: "12.5" });
	});

	it("aggregates unified collateral equity and cross maintenance by token", () => {
		expect(
			resolveCrossMarginAccount({
				accountMode: "unifiedAccount",
				selectedDex: "",
				selectedCollateralToken: 0,
				selectedCrossAccountValue: null,
				selectedCrossMaintenanceMarginUsed: null,
				allDexStates: [
					{
						dex: "",
						crossMaintenanceMarginUsed: "10",
						positions: [{ marginMode: "cross", marginUsed: "25" }],
					},
					{
						dex: "xyz",
						crossMaintenanceMarginUsed: "5",
						positions: [{ marginMode: "isolated", marginUsed: "20" }],
					},
					{
						dex: "other-collateral",
						crossMaintenanceMarginUsed: "99",
						positions: [{ marginMode: "isolated", marginUsed: "30" }],
					},
				],
				dexCollateralTokens: [
					{ dex: "", token: 0 },
					{ dex: "xyz", token: 0 },
					{ dex: "other-collateral", token: 1 },
				],
				spotBalances: [
					{ token: 0, total: "100" },
					{ token: 1, total: "1000" },
				],
				dataReady: true,
			}),
		).toEqual({ accountValue: "80", maintenanceMarginUsed: "15" });
	});

	it("accepts an empty account, whose drafts are estimated with the initial-margin top-up", () => {
		expect(
			resolveCrossMarginAccount({
				accountMode: "disabled",
				selectedDex: "",
				selectedCollateralToken: 0,
				selectedCrossAccountValue: "0",
				selectedCrossMaintenanceMarginUsed: "0",
				allDexStates: [],
				dexCollateralTokens: [],
				spotBalances: [],
				dataReady: true,
			}),
		).toEqual({ accountValue: "0", maintenanceMarginUsed: "0" });
		expect(
			resolveCrossMarginAccount({
				accountMode: "unifiedAccount",
				selectedDex: "",
				selectedCollateralToken: 0,
				selectedCrossAccountValue: null,
				selectedCrossMaintenanceMarginUsed: null,
				allDexStates: [{ dex: "", crossMaintenanceMarginUsed: "0", positions: [] }],
				dexCollateralTokens: [{ dex: "", token: 0 }],
				spotBalances: [],
				dataReady: true,
			}),
		).toEqual({ accountValue: "0", maintenanceMarginUsed: "0" });
	});

	it("fails closed for a negative account value or duplicate collateral balances", () => {
		expect(
			resolveCrossMarginAccount({
				accountMode: "disabled",
				selectedDex: "",
				selectedCollateralToken: 0,
				selectedCrossAccountValue: "-1",
				selectedCrossMaintenanceMarginUsed: "0",
				allDexStates: [],
				dexCollateralTokens: [],
				spotBalances: [],
				dataReady: true,
			}),
		).toBeNull();
		expect(
			resolveCrossMarginAccount({
				accountMode: "unifiedAccount",
				selectedDex: "",
				selectedCollateralToken: 0,
				selectedCrossAccountValue: null,
				selectedCrossMaintenanceMarginUsed: null,
				allDexStates: [{ dex: "", crossMaintenanceMarginUsed: "0", positions: [] }],
				dexCollateralTokens: [{ dex: "", token: 0 }],
				spotBalances: [
					{ token: 0, total: "10" },
					{ token: 0, total: "20" },
				],
				dataReady: true,
			}),
		).toBeNull();
	});

	it("fails closed for portfolio mode, stale snapshots, and incomplete DEX mappings", () => {
		const input = {
			accountMode: "unifiedAccount",
			selectedDex: "",
			selectedCollateralToken: 0,
			selectedCrossAccountValue: null,
			selectedCrossMaintenanceMarginUsed: null,
			allDexStates: [{ dex: "", crossMaintenanceMarginUsed: "1", positions: [] }],
			dexCollateralTokens: [{ dex: "", token: 0 }],
			spotBalances: [{ token: 0, total: "100" }],
			dataReady: true,
		} as const;

		expect(resolveCrossMarginAccount({ ...input, accountMode: "portfolioMargin" })).toBeNull();
		expect(resolveCrossMarginAccount({ ...input, dataReady: false })).toBeNull();
		expect(
			resolveCrossMarginAccount({
				...input,
				allDexStates: [...input.allDexStates, { dex: "unmapped", crossMaintenanceMarginUsed: "1", positions: [] }],
			}),
		).toBeNull();
	});
});

describe("prospective account snapshot freshness", () => {
	const now = 1_000_000;

	it("accepts a fresh standard-account perp snapshot", () => {
		expect(
			areProspectiveAccountSnapshotsFresh({
				perpReceivedAt: now - 1_000,
				requireSpot: false,
				now,
			}),
		).toBe(true);
	});

	it("requires unified perp and spot snapshots to be fresh and synchronized", () => {
		expect(
			areProspectiveAccountSnapshotsFresh({
				perpReceivedAt: now - 2_000,
				spotReceivedAt: now - 3_000,
				requireSpot: true,
				now,
			}),
		).toBe(true);
		expect(
			areProspectiveAccountSnapshotsFresh({
				perpReceivedAt: now - 1_000,
				spotReceivedAt: now - 7_000,
				requireSpot: true,
				now,
			}),
		).toBe(false);
	});

	it("rejects missing, stale, and future-dated snapshots", () => {
		expect(areProspectiveAccountSnapshotsFresh({ perpReceivedAt: undefined, requireSpot: false, now })).toBe(false);
		expect(areProspectiveAccountSnapshotsFresh({ perpReceivedAt: now - 60_001, requireSpot: false, now })).toBe(false);
		expect(areProspectiveAccountSnapshotsFresh({ perpReceivedAt: now + 1, requireSpot: false, now })).toBe(false);
		expect(
			areProspectiveAccountSnapshotsFresh({
				perpReceivedAt: now - 1_000,
				spotReceivedAt: undefined,
				requireSpot: true,
				now,
			}),
		).toBe(false);
	});

	it("distinguishes a fresh one-leg update from a stale snapshot", () => {
		expect(
			areProspectiveAccountSnapshotsIndividuallyFresh({
				perpReceivedAt: now - 500,
				spotReceivedAt: now - 5_501,
				now,
			}),
		).toBe(true);
		expect(
			areProspectiveAccountSnapshotsFresh({
				perpReceivedAt: now - 500,
				spotReceivedAt: now - 5_501,
				requireSpot: true,
				now,
			}),
		).toBe(false);
		expect(
			areProspectiveAccountSnapshotsIndividuallyFresh({
				perpReceivedAt: now - 500,
				spotReceivedAt: now - 60_001,
				now,
			}),
		).toBe(false);
	});
});

describe("prospective liquidation draft support", () => {
	it("estimates every draft that has a size, including one above the executable maximum", () => {
		expect(canEstimateProspectiveLiquidationDraft({ orderSize: "1.01" })).toBe(true);
		expect(canEstimateProspectiveLiquidationDraft({ orderSize: "0" })).toBe(false);
		expect(canEstimateProspectiveLiquidationDraft({ orderSize: "" })).toBe(false);
		expect(canEstimateProspectiveLiquidationDraft({ orderSize: "-1" })).toBe(false);
	});
});

describe("resolveMarketMarginTiers", () => {
	it("resolves explicit margin table tiers", () => {
		const tiers = [{ lowerBound: "0", maxLeverage: 40 }];

		expect(
			resolveMarketMarginTiers({
				marginTableId: 50,
				maxLeverage: 40,
				marginTables: [[50, { marginTiers: tiers }]],
			}),
		).toBe(tiers);
	});

	it("synthesizes protocol-defined implicit tables below id 50", () => {
		expect(resolveMarketMarginTiers({ marginTableId: 20, maxLeverage: 20, marginTables: [] })).toEqual([
			{ lowerBound: "0", maxLeverage: 20 },
		]);
	});

	it("fails closed when margin metadata is inconsistent", () => {
		expect(resolveMarketMarginTiers({ marginTableId: 20, maxLeverage: 10, marginTables: [] })).toBeNull();
		expect(
			resolveMarketMarginTiers({
				marginTableId: 50,
				maxLeverage: 40,
				marginTables: [[50, { marginTiers: [{ lowerBound: "0", maxLeverage: 20 }] }]],
			}),
		).toBeNull();
	});
});
