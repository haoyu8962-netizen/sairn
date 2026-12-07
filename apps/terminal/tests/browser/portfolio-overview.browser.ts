const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);

function history(points: number, step: number, start: number, slope: number): [number, string][] {
	return Array.from({ length: points }, (_, index) => [
		NOW - (points - 1 - index) * step,
		(start + slope * index + (index % 3) * slope * 0.4).toFixed(2),
	]);
}

function snapshot(step: number, scale: number) {
	return {
		accountValueHistory: history(24, step, 1_284_512.37 * scale, 4_812.5 * scale),
		pnlHistory: history(24, step, -12_480.66 * scale, 2_915.42 * scale),
		vlm: (48_912_334.12 * scale).toFixed(2),
	};
}

const portfolio = [
	["day", snapshot(DAY / 24, 1)],
	["week", snapshot(DAY / 4, 1)],
	["month", snapshot(DAY, 1)],
	["allTime", snapshot(DAY * 10, 1)],
	["perpDay", snapshot(DAY / 24, 0.8)],
	["perpWeek", snapshot(DAY / 4, 0.8)],
	["perpMonth", snapshot(DAY, 0.8)],
	["perpAllTime", snapshot(DAY * 10, 0.8)],
];

const fees = {
	dailyUserVlm: Array.from({ length: 14 }, (_, index) => ({
		date: new Date(NOW - index * DAY).toISOString().slice(0, 10),
		userCross: "1234567.89",
		userAdd: "987654.32",
		exchange: "1000000000",
	})),
	userCrossRate: "0.00045",
	userAddRate: "0.00015",
	userSpotCrossRate: "0.0007",
	userSpotAddRate: "0.0004",
	activeReferralDiscount: "0.04",
};

export function usePortfolioData() {
	return {
		isConnected: true,
		portfolio,
		fees,
		portfolioStatus: "success",
		feesStatus: "success",
		totalEquity: "1398765.43",
		perpEquity: "1123456.78",
		spotEquity: "275308.65",
		earnBalance: "50000.12",
		usesSharedQuoteBalance: false,
		hasUnresolvedLendingOverlap: false,
		retry: () => {},
	};
}
