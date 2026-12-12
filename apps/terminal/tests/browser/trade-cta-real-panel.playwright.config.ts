import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { LOCAL_HOSTS_ONLY_ARGS } from "./local-hosts-only";

// The order-entry fixture of mobile-trade-all-orders, served on its own port and Vite cache so this suite
// never shares a server with the order-entry suites.
export default defineConfig({
	testDir: fileURLToPath(new URL(".", import.meta.url)),
	testMatch: ["trade-cta-real-panel.pw.ts"],
	outputDir: fileURLToPath(new URL("../../test-results/trade-cta-real-panel", import.meta.url)),
	workers: 1,
	fullyParallel: false,
	reporter: "line",
	timeout: 120_000,
	expect: { timeout: 30_000 },
	use: {
		navigationTimeout: 120_000,
		launchOptions: { args: LOCAL_HOSTS_ONLY_ARGS },
		baseURL: "http://127.0.0.1:4352",
		browserName: "chromium",
		channel: process.env.CI ? undefined : "chrome",
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
	},
	webServer: {
		command: "pnpm exec vite --config tests/browser/trade-cta-real-panel.vite.config.ts --host 127.0.0.1 --port 4352 --strictPort",
		cwd: fileURLToPath(new URL("../..", import.meta.url)),
		reuseExistingServer: false,
		timeout: 120000,
		url: "http://127.0.0.1:4352/mobile-trade-all-orders.html",
	},
});
