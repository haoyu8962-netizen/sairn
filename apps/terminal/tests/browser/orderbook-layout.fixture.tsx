import { i18n } from "@lingui/core";
import { useEffect } from "react";
import { MobileBookView } from "@/components/trade/mobile/mobile-book-view";
import { OrderbookPanel } from "@/components/trade/orderbook/orderbook-panel";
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
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { getOrderbookActionsStore } from "@/stores/use-orderbook-actions-store";
import {
	type BrowserOrderbookEvent,
	setBrowserMarketPairName,
	setBrowserOrderbookEvent,
	setBrowserOrderbookPending,
	setBrowserOrderbookUnavailable,
} from "./mobile-orderbook-cls.browser";
import { setBrowserOrderbookReference } from "./trade-panel-all-orders.browser";
import "./mobile-orderbook-cls.css";

const catalogs = { en, zh, "zh-TW": zhTW, ja, ko, vi, id, hi, es, pt, fr, tr, ru, ar };

interface FixtureOptions {
	view: "desktop" | "compact" | "split";
	height: number;
	width: number;
	depth?: number;
	pending?: boolean;
	locale?: keyof typeof catalogs;
	pairName?: string;
	referencePrice?: string | null;
	sizeMode?: "base" | "quote";
	bookView?: "book" | "trades";
	/** Read by the shared market stub only when a test rewrites it with `installFixtureMarketRoute`. */
	market?: { kind: "perp" | "spot"; szDecimals: number };
}

interface HoverSnapshotOptions {
	ask?: string;
	bid?: string;
	size?: string;
	sizes?: string[];
}

declare global {
	interface Window {
		setOrderbookLayoutFixture: (options: FixtureOptions) => void;
		getOrderbookLayoutSelectedPrice: () => string | null;
		publishOrderbookHoverSnapshot: (options?: HoverSnapshotOptions) => Promise<void>;
		publishOrderbookLevels: (levels: BrowserOrderbookEvent["levels"]) => Promise<void>;
		setOrderbookHoverUnavailable: typeof setBrowserOrderbookUnavailable;
		setOrderbookHoverReference: typeof setBrowserOrderbookReference;
		resizeOrderbookHoverFixture: (width: number, height: number) => void;
		setOrderbookHoverTheme: (theme: "dark" | "light") => void;
	}
}

const element = document.getElementById("root");
if (!element) throw new Error("Missing fixture root");
const root = createI18nRoot(element);
document.body.style.margin = "0";
let currentView: FixtureOptions["view"] = "desktop";
let snapshotTime = 0;

function OrderbookLayoutFixture({ view, height, width, sizeMode = "base", bookView = "book" }: FixtureOptions) {
	const setTheme = useSetTheme();
	const { setSizeMode } = useOrderEntryActions();
	useEffect(() => {
		window.setOrderbookHoverTheme = setTheme;
	}, [setTheme]);
	useEffect(() => {
		setSizeMode(sizeMode);
	}, [setSizeMode, sizeMode]);
	return (
		<div data-slot="orderbook-layout-fixture" style={{ display: "flex", flexDirection: "column", height, width }}>
			{view === "desktop" ? (
				<OrderbookPanel />
			) : (
				<MobileBookView active compact={view === "compact"} inTabLayout view={bookView} />
			)}
		</div>
	);
}

window.setOrderbookLayoutFixture = (options) => {
	const { view, depth = 20, pending = false, locale = "en", pairName = "CLS_HYPE-USDC" } = options;
	currentView = view;
	i18n.loadAndActivate({ locale, messages: catalogs[locale] });
	document.documentElement.lang = locale;
	document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
	(globalThis as { __orderbookFixtureMarket?: FixtureOptions["market"] }).__orderbookFixtureMarket = options.market;
	setBrowserMarketPairName(pairName, options.referencePrice);
	getOrderbookActionsStore().actions.clearSelectedPrice();
	if (pending) setBrowserOrderbookPending();
	else
		setBrowserOrderbookEvent({
			coin: "CLS_HYPE",
			fast: true,
			time: performance.now(),
			levels: [
				Array.from({ length: depth }, (_, rank) => ({ n: 1, px: String(99 - rank), sz: "1" })),
				Array.from({ length: depth }, (_, rank) => ({ n: 1, px: String(101 + rank), sz: "1" })),
			],
		});
	root.render(<OrderbookLayoutFixture key={view} {...options} />);
};
window.publishOrderbookHoverSnapshot = ({ ask, bid, size = "1", sizes = [] } = {}) => {
	const levels: BrowserOrderbookEvent["levels"] = [
		Array.from({ length: 20 }, (_, rank) => ({ n: 1, px: String(99 - rank), sz: sizes[rank] ?? size })),
		Array.from({ length: 20 }, (_, rank) => ({ n: 1, px: String(101 + rank), sz: sizes[rank] ?? size })),
	];
	if (bid) levels[0].unshift({ n: 1, px: bid, sz: size });
	if (ask) levels[1].unshift({ n: 1, px: ask, sz: size });
	snapshotTime += 1;
	setBrowserOrderbookEvent(
		{ coin: "CLS_HYPE", levels, time: snapshotTime },
		currentView === "compact" ? "l2" : "l2Book-full",
	);
	return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
};
window.publishOrderbookLevels = (levels) => {
	snapshotTime += 1;
	setBrowserOrderbookEvent(
		{ coin: "CLS_HYPE", levels, time: snapshotTime },
		currentView === "compact" ? "l2" : "l2Book-full",
	);
	return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
};
window.setOrderbookHoverUnavailable = setBrowserOrderbookUnavailable;
window.setOrderbookHoverReference = setBrowserOrderbookReference;
window.resizeOrderbookHoverFixture = (width, height) => {
	const panel = document.querySelector<HTMLElement>('[data-slot="orderbook-layout-fixture"]');
	if (!panel) throw new Error("Missing orderbook fixture panel");
	panel.style.width = `${width}px`;
	panel.style.height = `${height}px`;
};
window.getOrderbookLayoutSelectedPrice = () => getOrderbookActionsStore().selectedPrice?.price ?? null;
window.setOrderbookLayoutFixture({ view: "desktop", width: 280, height: 677 });
