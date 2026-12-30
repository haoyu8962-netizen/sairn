import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { LOCAL_HOSTS_ONLY_ARGS } from "./local-hosts-only";

/** Phone dialog forms (docs/layout-integrity.md, 手机弹窗表单), over the locale-dialogs fixture. */
export default defineConfig({
	testDir: fileURLToPath(new URL(".", import.meta.url)),
	testMatch: "mobile-form-layout.pw.ts",
	outputDir: fileURLToPath(new URL("../../test-results/mobile-form-layout", import.meta.url)),
	workers: 1,
	fullyParallel: false,
	reporter: "line",
	timeout: 120_000,
	use: {
		actionTimeout: 30_000,
		navigationTimeout: 120_000,
		launchOptions: { args: LOCAL_HOSTS_ONLY_ARGS },
		baseURL: process.env.MOBILE_FORM_LAYOUT_ORIGIN ?? "http://127.0.0.1:4353",
		browserName: "chromium",
		channel: process.env.CI ? undefined : "chrome",
		hasTouch: true,
		isMobile: true,
		locale: "en-US",
		timezoneId: "UTC",
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
	},
	webServer: {
		command:
			"pnpm exec vite --config tests/browser/locale-dialogs.vite.config.ts --host 127.0.0.1 --port 4353 --strictPort",
		cwd: fileURLToPath(new URL("../..", import.meta.url)),
		reuseExistingServer: false,
		timeout: 120000,
		url: "http://127.0.0.1:4353/locale-dialogs.html",
	},
});
