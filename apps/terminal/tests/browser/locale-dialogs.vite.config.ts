import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import shared from "./vite.config";

const mock = fileURLToPath(new URL("./locale-dialogs.browser.ts", import.meta.url));
const balances = fileURLToPath(new URL("./account-tables-balances.browser.ts", import.meta.url));
const guard = fileURLToPath(new URL("./locale-dialogs-guard.browser.ts", import.meta.url));
const fastPrices = fileURLToPath(new URL("./fast-market-prices.browser.ts", import.meta.url));
const markets = fileURLToPath(new URL("./account-tables-markets.browser.ts", import.meta.url));
export default mergeConfig(
	{ ...shared, resolve: undefined, optimizeDeps: undefined },
	{
		cacheDir: fileURLToPath(new URL("../../node_modules/.vite-locale-dialogs", import.meta.url)),
		optimizeDeps: { entries: ["locale-dialogs.html", "forced-order-review.html"] },
		resolve: {
			dedupe: ["react", "react-dom"],
			alias: [
				{ find: /^@\/lib\/hyperliquid$/u, replacement: mock },
				{ find: /^@\/lib\/hyperliquid\/markets\/use-markets$/u, replacement: markets },
				{ find: /^@\/lib\/hyperliquid\/hooks\/use-fast-market-prices$/u, replacement: fastPrices },
				{ find: /^@\/hooks\/wallet\/use-wallet-session$/u, replacement: mock },
				{ find: /^@\/hooks\/trade\/use-account-abstraction-guard$/u, replacement: guard },
				{ find: /^@\/lib\/hyperliquid\/markets\/use-spot-tokens$/u, replacement: mock },
				{ find: /^@\/lib\/hyperliquid\/hooks\/useMarketsInfo$/u, replacement: mock },
				{ find: /^@\/hooks\/use-geo-restriction$/u, replacement: mock },
				{ find: /^(?:@\/hooks\/trade\/|\.\/)use-account-balances$/u, replacement: balances },
				{
					find: /^@\/hooks\/trade\/(?:use-account-overview|use-deposit-availability|use-fee-rates|use-funds-action-availability|use-market-navigation|use-position-market-close-action|use-position-close-all-action|use-twap-cancel|use-twap-history|use-twap-slice-fills|use-twap-fill-history-csv|use-user-fills|use-trade-history|use-historical-orders|use-order-history|use-funding-history|use-user-funding|use-history-csv-export)$/u,
					replacement: mock,
				},
			],
		},
	},
);
