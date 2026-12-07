import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import shared from "./vite.config";

// The fixture page lives outside tests/browser so the shared fixture server's dependency scan
// (`**/*.html` under tests/browser) never resolves it against the shared aliases.
const mock = fileURLToPath(new URL("./connection-dialog-shift.browser.ts", import.meta.url));

export default mergeConfig(
	{ ...shared, root: undefined, resolve: undefined, optimizeDeps: undefined },
	{
		root: fileURLToPath(new URL("..", import.meta.url)),
		cacheDir: fileURLToPath(new URL("../../node_modules/.vite-connection-dialog-shift", import.meta.url)),
		optimizeDeps: { entries: ["connection-dialog-shift/index.html"] },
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
