import { msg } from "@lingui/core/macro";

export const ORDERBOOK_LABELS = {
	mid: msg`Mid`,
	pricePrecision: msg`Price precision`,
	view: msg`Order book view`,
	both: msg`Show both sides`,
	asks: msg`Show asks only`,
	bids: msg`Show bids only`,

	orderBook: msg`Order Book`,
	trades: msg`Trades`,
	recentTrades: msg`Recent Trades`,
	price: msg`Price`,
	size: msg({ message: "Size", context: "Order book column" }),
	total: msg({ message: "Total", context: "Order book column" }),
	spread: msg`Spread`,
	priceGrouping: msg`Price grouping`,
	sizeUnit: msg`Size unit`,
	waiting: msg`Waiting for order book...`,
	noOrders: msg`No orders`,
};
