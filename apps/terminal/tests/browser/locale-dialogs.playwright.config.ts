import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { LOCAL_HOSTS_ONLY_ARGS } from "./local-hosts-only";

export default defineConfig({
	testDir: fileURLToPath(new URL(".", import.meta.url)),
	testMatch: ["locale-dialogs.pw.ts", "forced-order-review.pw.ts", "leverage-rejected-text.pw.ts"],
	outputDir: fileURLToPath(new URL("../../test-results/locale-dialogs", import.meta.url)),
	workers: 1,
	fullyParallel: false,
	reporter: "line",
	timeout: 600_000,
	use: {
		actionTimeout: 30_000,
		launchOptions: { args: LOCAL_HOSTS_ONLY_ARGS },
		baseURL: "http://127.0.0.1:4194",
		browserName: "chromium",
		channel: process.env.CI ? undefined : "chrome",
		locale: "en-US",
		timezoneId: "UTC",
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
	},
	webServer: {
		command: "pnpm exec vite --config tests/browser/locale-dialogs.vite.config.ts --host 127.0.0.1 --port 4194 --strictPort",
		cwd: fileURLToPath(new URL("../..", import.meta.url)),
		reuseExistingServer: false,
		timeout: 120000,
		url: "http://127.0.0.1:4194/locale-dialogs.html",
	},
});
