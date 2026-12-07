import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { LOCAL_HOSTS_ONLY_ARGS } from "./local-hosts-only";
export default defineConfig({
	testDir: fileURLToPath(new URL(".", import.meta.url)),
	testMatch: ["order-type-locales.pw.ts"],
	outputDir: fileURLToPath(new URL("../../test-results/order-type-locales", import.meta.url)),
	workers: 1,
	fullyParallel: false,
	reporter: "line",
	use: {
		launchOptions: { args: LOCAL_HOSTS_ONLY_ARGS },
		baseURL: "http://127.0.0.1:4195",
		browserName: "chromium",
		channel: process.env.CI ? undefined : "chrome",
		colorScheme: "light",
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
		hasTouch: true,
	},
	webServer: {
		command:
			"pnpm exec vite --config tests/browser/mobile-trade-all-orders.vite.config.ts --host 127.0.0.1 --port 4195 --strictPort",
		cwd: fileURLToPath(new URL("../..", import.meta.url)),
		reuseExistingServer: false,
		timeout: 120000,
		url: "http://127.0.0.1:4195/mobile-trade-all-orders.html",
	},
});
