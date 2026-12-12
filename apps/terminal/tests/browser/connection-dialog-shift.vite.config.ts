import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import shared from "./vite.config";

const mock = fileURLToPath(new URL("./connection-dialog-shift.browser.ts", import.meta.url));

export default mergeConfig(
	{ ...shared, resolve: undefined, optimizeDeps: undefined },
	{
		cacheDir: fileURLToPath(new URL("../../node_modules/.vite-connection-dialog-shift", import.meta.url)),
		optimizeDeps: { entries: ["connection-dialog-shift.html"] },
		resolve: {
			dedupe: ["react", "react-dom"],
			alias: [
				{ find: /^@\/lib\/hyperliquid$/u, replacement: mock },
				{ find: /^@\/hooks\/wallet\/use-wallet-session$/u, replacement: mock },
				{ find: /^@privy-io\/react-auth$/u, replacement: mock },
				{ find: /^qr-scanner$/u, replacement: mock },
			],
		},
	},
);
