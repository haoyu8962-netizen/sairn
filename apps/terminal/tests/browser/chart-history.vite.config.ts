import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import shared from "./vite.config";

const mock = fileURLToPath(new URL("./chart-history.browser.ts", import.meta.url));

export default mergeConfig(
	{ ...shared, resolve: undefined, optimizeDeps: undefined },
	{
		publicDir: fileURLToPath(new URL("../../public", import.meta.url)),
		cacheDir: fileURLToPath(new URL("../../node_modules/.vite-chart-history", import.meta.url)),
		optimizeDeps: { entries: ["chart-history.fixture.tsx"] },
		resolve: {
			dedupe: ["react", "react-dom"],
			alias: [
				{ find: /^@\/lib\/hyperliquid$/u, replacement: mock },
				{ find: /^\.\/use-tradingview-overlay-lines$/u, replacement: mock },
			],
		},
		server: { hmr: false, watch: null },
	},
);
