import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import orderEntry from "./mobile-trade-all-orders.vite.config";

export default mergeConfig(orderEntry, {
	cacheDir: fileURLToPath(new URL("../../node_modules/.vite-trade-cta-real-panel", import.meta.url)),
});
