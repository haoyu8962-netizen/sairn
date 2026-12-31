import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import shared from "./vite.config";

const dataMock = fileURLToPath(new URL("./market-selector-layout.browser.ts", import.meta.url));

export default mergeConfig(
	{ ...shared, resolve: undefined, optimizeDeps: undefined },
	{
		publicDir: fileURLToPath(new URL("../../public", import.meta.url)),
		cacheDir: fileURLToPath(new URL("../../node_modules/.vite-market-selector-layout", import.meta.url)),
		optimizeDeps: { entries: ["market-selector-layout.html"] },
		resolve: {
			dedupe: ["react", "react-dom"],
			alias: [
				{ find: /^@\/lib\/hyperliquid$/u, replacement: dataMock },
				{ find: /^@\/lib\/hyperliquid\/markets\/use-markets$/u, replacement: dataMock },
				{ find: /^@sairn\/hl-react$/u, replacement: dataMock },
			],
		},
	},
);
