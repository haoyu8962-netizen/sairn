import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import shared from "./vite.config";

const mock = fileURLToPath(new URL("./portfolio-overview.browser.ts", import.meta.url));
export default mergeConfig(
	{ ...shared, resolve: undefined, optimizeDeps: undefined },
	{
		cacheDir: fileURLToPath(new URL("../../node_modules/.vite-portfolio-overview", import.meta.url)),
		optimizeDeps: { entries: ["portfolio-overview.html"] },
		resolve: {
			dedupe: ["react", "react-dom"],
			alias: [{ find: /^@\/hooks\/portfolio\/use-portfolio-data$/u, replacement: mock }],
		},
	},
);
