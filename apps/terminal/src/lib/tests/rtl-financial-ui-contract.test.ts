import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { headerActions } from "@/components/trade/mobile/mobile-header-view";

const LOGICAL_NAVIGATION_SOURCES = [
	"components/funding-comparison/funding-comparison-view.tsx",
	"components/funding-history/funding-history-page.tsx",
	"components/historical-orders/historical-orders-page.tsx",
	"components/leaderboard/leaderboard-view.tsx",
	"components/trade-history/trade-history-page.tsx",
	"components/trade/components/mobile-agent-qr-scanner.tsx",
	"components/trade/components/wallet-modal.tsx",
	"components/trade/tradebox/bridge/amount-entry-screen.tsx",
	"components/trade/tradebox/bridge/confirmation-screen.tsx",
	"components/vaults/vault-detail-view.tsx",
] as const;

const HISTORY_PAGE_SOURCES = [
	"components/funding-history/funding-history-page.tsx",
	"components/historical-orders/historical-orders-page.tsx",
	"components/trade-history/trade-history-page.tsx",
] as const;

function readSource(relativePath: string) {
	return readFileSync(resolve(__dirname, "../..", relativePath), "utf8");
}

const LOGICAL_TEXT_TABLE_SOURCES = [
	"components/funding-history/funding-history-page.tsx",
	"components/historical-orders/historical-orders-page.tsx",
	"components/trade-history/trade-history-page.tsx",
	"components/vaults/vault-detail-view.tsx",
	"components/vaults/vaults-list.tsx",
] as const;

const ISOLATED_IDENTITY_FIELDS = [
	["components/api-wallet/api-wallet-view.tsx", '<bdi dir="ltr">{shortenAddress(accountAddress)}</bdi>'],
	["components/leaderboard/leaderboard-view.tsx", '<bdi dir="ltr">{shortenAddress(address, 6, 4)}</bdi>'],
	["components/referrals/referral-claim-history.tsx", '<bdi dir="ltr">{shortenAddress(row.hash, 6, 6)}</bdi>'],
	["components/trade/market-overview.tsx", '<bdi dir="ltr">{shortenAddress(address, 4, 4)}</bdi>'],
	["components/trade/mobile/mobile-market-bar.tsx", '<bdi dir="ltr">{shortenAddress(address, 4, 4)}</bdi>'],
	["components/trade/tradebox/bridge/executing-screen.tsx", '<bdi dir="ltr">{shortenAddress(address)}</bdi>'],
	["components/trade/tradebox/bridge/success-screen.tsx", '<bdi dir="ltr">{shortenAddress(detail.txHash)}</bdi>'],
] as const;

describe("RTL financial UI contract", () => {
	it.each(LOGICAL_NAVIGATION_SOURCES)("mirrors logical navigation icons in %s", (relativePath) => {
		const source = readSource(relativePath);

		expect(source).toContain("rtl:rotate-180");
	});

	it("isolates every Historical Orders size and every formatted price", () => {
		const pageSource = readSource("components/historical-orders/historical-orders-page.tsx");
		const priceSource = readSource("components/trade/components/historical-order-price.tsx");

		expect(
			pageSource.match(/<bdi dir="ltr">\{formatToken\(entry\.size, market\?\.szDecimals\)\}<\/bdi>/gu),
		).toHaveLength(2);
		expect(priceSource).toContain('<bdi dir="ltr">{formatPrice(display.price, priceFormat)}</bdi>');
		expect(priceSource).toContain('<bdi dir="ltr">{formatPrice(display.triggerPrice, priceFormat)}</bdi>');
		expect(priceSource).toContain('<bdi dir="ltr">{formatPrice(display.protectionPrice, priceFormat)}</bdi>');
		expect(priceSource).toContain('<bdi dir="ltr">{formatPrice(display.execution.protectionPrice, priceFormat)}</bdi>');
		expect(priceSource).toContain('display.execution.kind === "market" ? execution : <bdi dir="ltr">{execution}</bdi>');
	});

	it("isolates every formatted value of a desktop position row", () => {
		const source = readSource("components/trade/positions/position-row.tsx");

		for (const value of [
			"sizeDisplay",
			"positionValueDisplay",
			"entryPriceDisplay",
			"markPriceDisplay",
			"pnlDisplay",
			"pnlPercentDisplay",
			"liquidationPriceDisplay",
			"tpDisplay",
			"slDisplay",
			"marginDisplay",
			"fundingDisplay",
		]) {
			expect(source.match(new RegExp(`<bdi dir="ltr">\\{${value}\\}</bdi>`, "gu")), value).toHaveLength(1);
		}
		expect(source.match(/items-end gap-px[^"]*rtl:items-start/gu)).toHaveLength(3);
	});

	it("keeps an overflowing desktop PnL on its header's right edge in both directions", () => {
		const source = readSource("components/trade/positions/position-row.tsx");
		const pnlCell = source.slice(source.indexOf("pnlClass)}>"), source.indexOf("{t`Share PNL`}"));
		const wrapper = /<div className="([^"]+)">/u.exec(pnlCell)?.[1]?.split(/\s+/) ?? [];

		expect(wrapper).toEqual(expect.arrayContaining(["flex", "min-w-0", "justify-end", "rtl:justify-start"]));
		expect(wrapper.filter((token) => /^(?:w-fit|ml-auto|mr-auto|ms-auto|me-auto|inline-flex)$/u.test(token))).toEqual(
			[],
		);
	});

	it("isolates Trade History price, size, fee, and PNL values independently", () => {
		const source = readSource("components/trade-history/trade-history-page.tsx");

		expect(
			source.match(
				/<bdi dir="ltr">\s*\{formatPrice\(fill\.px, getMarketPriceFormatOptions\(markets\.getMarket\(fill\.coin\)\)\)\}\s*<\/bdi>/gu,
			),
		).toHaveLength(2);
		expect(
			source.match(
				/<bdi dir="ltr">\s*\{market \? formatNumber\(fill\.sz, market\.szDecimals\) : formatDecimalString\(fill\.sz\)\}\s*<\/bdi>/gu,
			),
		).toHaveLength(2);
		expect(
			source.match(
				/<bdi dir="ltr">\s*\{formatUserFillFee\(fill, \{ formatDecimalString, formatToken \}, markets\.getTokenDisplayName\)\}\s*<\/bdi>/gu,
			),
		).toHaveLength(2);
		expect(source.match(/<bdi dir="ltr">\s*\{closedPnl/gu)).toHaveLength(2);
	});

	it("isolates both Funding position renderings without changing physical numeric alignment", () => {
		const source = readSource("components/funding-history/funding-history-page.tsx");

		expect(source.match(/<bdi dir="ltr">\{position\.size\}<\/bdi>/gu)).toHaveLength(2);
		expect(
			source.match(/const position = getFundingPositionPresentation\(funding\.szi, market, formatToken,/gu),
		).toHaveLength(2);
		expect(source.match(/className="[^"]*text-right[^"]*"/gu)?.length).toBeGreaterThan(0);
	});

	it.each(["components/trade/positions/funding-tab.tsx", "components/trade/mobile/mobile-funding-tab.tsx"])(
		"isolates the Funding tab payment amount in %s",
		(relativePath) => {
			const source = readSource(relativePath);

			expect(source.match(/<bdi dir="ltr">\s*\{formatToken\(update\.usdc, \{/gu)).toHaveLength(1);
			expect(source.match(/\{formatToken\(update\.usdc, \{/gu)).toHaveLength(1);
		},
	);

	it("isolates the isolated-margin dialog's margin and liquidation price", () => {
		const source = readSource("components/trade/positions/position-isolated-margin-modal.tsx");

		expect(source.match(/value=\{\s*<bdi dir="ltr">\s*\{formatCollateralAmount\(positionValuesCurrent/gu)).toHaveLength(
			1,
		);
		expect(source.match(/value=\{\s*<bdi dir="ltr">\s*\{formatLiquidationPrice\(positionValuesCurrent/gu)).toHaveLength(
			1,
		);
	});

	it("isolates the TP/SL dialog's size, prices and unrealized PnL", () => {
		const source = readSource("components/trade/positions/position-tpsl-modal.tsx");

		expect(source.match(/value=\{\s*<bdi dir="ltr">\s*\{formatToken\(size, /gu)).toHaveLength(1);
		expect(source.match(/value=\{\s*<bdi dir="ltr">\s*\{formatPrice\(/gu)).toHaveLength(3);
		expect(source).toContain('<bdi dir="ltr">{unrealizedPnlDisplay}</bdi>');
		expect(source).toContain('(<bdi dir="ltr">{formatPercent(roe, 1)}</bdi>)');
	});

	it("isolates the TP/SL estimated PnL and risk/reward amounts", () => {
		const sectionSource = readSource("components/trade/tradebox/tp-sl-section.tsx");
		const priceInputSource = readSource("components/trade/tradebox/price-input-with-percent.tsx");

		expect(sectionSource).toContain('<bdi dir="ltr">{formatPnlValue(riskRewardDisplay.slPnl)}</bdi>');
		expect(sectionSource).toContain('<bdi dir="ltr">{formatPnlValue(riskRewardDisplay.tpPnl)}</bdi>');
		expect(sectionSource).toContain('</span>≈ <bdi dir="ltr">{formatPnlValue(pnl)}</bdi>');
		expect(sectionSource.match(/\{formatPnlValue\(/gu)).toHaveLength(3);
		expect(priceInputSource).toMatch(
			/<bdi dir="ltr">\s*\{formatPnlValue \? formatPnlValue\(pnlValue\) : formatUSD\(pnlValue, \{ signDisplay: "exceptZero" \}\)\}\s*<\/bdi>/u,
		);
	});

	it("isolates Staking owner, validator, HYPE, ratio, reward, action, and transaction values", () => {
		const viewSource = readSource("components/staking/staking-view.tsx");
		const modalSource = readSource("components/staking/staking-action-modal.tsx");

		expect(viewSource).toContain('<bdi dir="ltr">{shortenAddress(props.ownerAddress ?? "", 6, 6)}</bdi>');
		expect(viewSource).toContain('<bdi dir="ltr">{shortenAddress(validator.validator)}</bdi>');
		expect(viewSource).toContain('<bdi dir="ltr">{shortenAddress(entry.hash, 6, 6)}</bdi>');
		expect(viewSource).toContain(
			'<bdi dir="ltr">≈ {formatStakingAmount(validator.stakeApproximateHype, numberFormat, 0)} HYPE</bdi>',
		);
		expect(viewSource).toContain(
			'<bdi dir="ltr">{formatStakingAmount(entry.action.amount, numberFormat, 8)} HYPE</bdi>',
		);
		expect(viewSource).toContain('<bdi dir="ltr">{formatStakingRatio(validator.commission, numberFormat)}</bdi>');
		expect(modalSource).toContain('<bdi dir="ltr">{formatStakingAmount(action.maxAmount, numberFormat)} HYPE</bdi>');
		expect(viewSource).toContain('<bdi dir="ltr">{shortenAddress(hash, 6, 6)}</bdi>');
		expect(modalSource).toContain('mono || ltr ? <bdi dir="ltr">{value}</bdi> : value');
	});

	it.each(ISOLATED_IDENTITY_FIELDS)("isolates the exact identity field in %s", (relativePath, expectedMarkup) => {
		expect(readSource(relativePath)).toContain(expectedMarkup);
	});

	it("isolates referral amounts and every market metadata value", () => {
		const referralSource = readSource("components/referrals/referral-claim-history.tsx");
		const marketInfoSource = readSource("components/trade/components/market-asset-info.tsx");

		expect(referralSource).toMatch(
			/<bdi dir="ltr">\s*\{formatToken\(row\.amount, \{[\s\S]*?maximumFractionDigits: row\.weiDecimals \?\? 8,[\s\S]*?\}\)\}\s*<\/bdi>/gu,
		);
		expect(marketInfoSource).toContain('<bdi dir="ltr">{row.value}</bdi>');
	});

	it.each(HISTORY_PAGE_SOURCES)("uses logical start spacing for back navigation in %s", (relativePath) => {
		const source = readSource(relativePath);

		expect(source).toContain("-ms-2");
		expect(source).not.toContain("-ml-2");
		expect(source.match(/<bdi dir="ltr">\{shortenAddress\(address, 8, 6\)\}<\/bdi>/g)).toHaveLength(2);
	});

	it("uses logical spacing between mobile header groups", () => {
		const source = readSource("components/trade/mobile/mobile-header-view.tsx");

		expect(source).toContain("headerActions");
		expect(headerActions).toContain("ms-auto");
		expect(headerActions).not.toContain("ml-auto");
		expect(source).not.toContain("ml-auto");
		expect(source).not.toContain("ml-2");
	});

	it.each(LOGICAL_TEXT_TABLE_SOURCES)("uses logical alignment for textual table columns in %s", (relativePath) => {
		const source = readSource(relativePath);

		expect(source).not.toContain("text-left");
	});

	it("isolates Vault addresses from the surrounding RTL paragraph direction", () => {
		const detailSource = readSource("components/vaults/vault-detail-view.tsx");
		const listSource = readSource("components/vaults/vaults-list.tsx");

		expect(detailSource).toContain('<bdi dir="ltr">{detail.vaultAddress}</bdi>');
		expect(detailSource).toContain('<bdi dir="ltr">{shortenAddress(detail.leader)}</bdi>');
		expect(listSource).toContain('<bdi dir="ltr">{shortenAddress(row.leader)}</bdi>');
	});

	it("keeps leaderboard numeric headers physically aligned with their financial values", () => {
		const source = readSource("components/leaderboard/leaderboard-view.tsx");

		expect(source).toContain('<TableHead size="dense" className="text-right"');
		expect(source).toContain('className="ml-auto inline-flex items-center');
		expect(source).toContain('"text-right text-2sm font-semibold tabular-nums whitespace-nowrap"');
		expect(source).not.toContain('<TableHead size="dense" className="text-end"');
	});
});
