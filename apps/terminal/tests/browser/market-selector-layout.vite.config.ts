import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import shared from "./vite.config";

const marketsMock = fileURLToPath(new URL("./market-selector-layout.browser.ts", import.meta.url));

export default mergeConfig(
	{ ...shared, resolve: undefined, optimizeDeps: undefined },
	{
		cacheDir: fileURLToPath(new URL("../../node_modules/.vite-market-selector-layout", import.meta.url)),
		optimizeDeps: { entries: ["market-selector-layout.html"] },
		resolve: {
			dedupe: ["react", "react-dom"],
			alias: [{ find: /^@\/lib\/hyperliquid\/markets\/use-markets$/u, replacement: marketsMock }],
		},
	},
);
