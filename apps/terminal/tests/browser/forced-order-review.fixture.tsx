import { i18n } from "@lingui/core";
import { useLayoutEffect } from "react";
import { OrderConfirmationModal } from "@/components/trade/tradebox/order-confirmation-modal";
import type { ForcedOrderReview } from "@/domain/trade/forced-order-review";
import type { OrderConfirmationDraft } from "@/domain/trade/order-confirmation";
import { buildOrderFeeQuote } from "@/domain/trade/order-fee-quote";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { messages as ar } from "@/locales/ar/messages.po";
import { messages as en } from "@/locales/en/messages.po";
import { messages as es } from "@/locales/es/messages.po";
import { messages as fr } from "@/locales/fr/messages.po";
import { messages as hi } from "@/locales/hi/messages.po";
import { messages as id } from "@/locales/id/messages.po";
import { messages as ja } from "@/locales/ja/messages.po";
import { messages as ko } from "@/locales/ko/messages.po";
import { messages as pt } from "@/locales/pt/messages.po";
import { messages as ru } from "@/locales/ru/messages.po";
import { messages as tr } from "@/locales/tr/messages.po";
import { messages as vi } from "@/locales/vi/messages.po";
import { messages as zh } from "@/locales/zh/messages.po";
import { messages as zhTW } from "@/locales/zh-TW/messages.po";
import { useSetTheme } from "@/stores/use-global-settings-store";
import "./account-tables.css";

/**
 * The real order confirmation dialog in its forced (AI draft) mode with every row it can show for a perp market
 * order: take profit, stop loss, worst price, leverage, fee and liquidation price. `?kind=spot` shows a spot sell
 * with a limit price instead. Synthetic values only.
 */
const catalogs = { en, zh, "zh-TW": zhTW, ja, ko, vi, id, hi, es, pt, fr, tr, ru, ar };
const params = new URLSearchParams(location.search);
const locale = params.get("locale") ?? "en";
if (!Object.hasOwn(catalogs, locale)) throw new Error(`Fixture has no catalog for ${locale}`);
i18n.loadAndActivate({ locale, messages: catalogs[locale as keyof typeof catalogs] });
document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
const theme = params.get("theme") === "light" ? "light" : "dark";
const spot = params.get("kind") === "spot";

const REVIEW: ForcedOrderReview = {
	network: "Mainnet",
	accountAddress: "0x1234567890abcdef1234567890abcdef12345678",
	source: "ai-draft",
};

const PERP_DRAFT: OrderConfirmationDraft = {
	assetId: 0,
	marketLabel: "BTC-USDC",
	marketKind: "perp",
	isLeveraged: true,
	side: "buy",
	orderType: "market",
	tif: "Gtc",
	baseToken: "BTC",
	szDecimals: 5,
	sizeValue: 0.01234,
	sizeForOrder: "0.01234",
	orderValue: 1234.56,
	limitPrice: null,
	triggerPrice: null,
	scaleStartPrice: null,
	scaleEndPrice: null,
	scaleLevels: null,
	scaleSkew: null,
	twapMinutes: null,
	twapRandomize: false,
	twapTriggerPrice: null,
	twapStopPrice: null,
	tpSlEnabled: true,
	tpPrice: 110000,
	slPrice: 90000,
	reduceOnly: false,
	leverage: 20,
	marginMode: "isolated",
	marginRequired: 61.73,
	feeQuote: buildOrderFeeQuote({
		orderValue: 1234.56,
		protocolRate: 0.00045,
		builderFeeTenthsBps: 10,
		marketKind: "perp",
		side: "buy",
		execution: "order",
	}),
	liqPrice: 95432.1,
	liqWarning: false,
	slippagePercent: 8,
	quoteToken: "USDC",
	worstPrice: "108000",
};

const SPOT_DRAFT: OrderConfirmationDraft = {
	...PERP_DRAFT,
	assetId: 10142,
	marketLabel: "BTC/USDC",
	marketKind: "spot",
	isLeveraged: false,
	side: "sell",
	orderType: "limit",
	tif: "Alo",
	tpSlEnabled: false,
	tpPrice: null,
	slPrice: null,
	limitPrice: 100123,
	leverage: null,
	marginMode: "cross",
	worstPrice: undefined,
};

function Fixture() {
	const setTheme = useSetTheme();
	useLayoutEffect(() => setTheme(theme), [setTheme]);
	return (
		<div className="min-h-svh bg-background text-fg">
			<OrderConfirmationModal
				open
				draft={spot ? SPOT_DRAFT : PERP_DRAFT}
				forcedReview={REVIEW}
				isActivationLocked={() => false}
				dontShowAgain={false}
				onDontShowAgainChange={() => {}}
				onConfirm={() => {}}
				onOpenChange={() => {}}
			/>
		</div>
	);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
createI18nRoot(root).render(<Fixture />);
