import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { LOCAL_HOSTS_ONLY_ARGS } from "./local-hosts-only";

const port = Number(process.env.CONNECTION_DIALOG_SHIFT_PORT ?? 4490);

// The spec covers the Link Desktop Wallet entry and the QR scanner, which exist only with mobile
// pairing on, so the fixture server always runs with the flag on, whatever the shell sets.
export default defineConfig({
	testDir: fileURLToPath(new URL(".", import.meta.url)),
	testMatch: ["connection-dialog-shift.e2e.ts"],
	outputDir: fileURLToPath(new URL("../../test-results/connection-dialog-shift", import.meta.url)),
	workers: 1,
	fullyParallel: false,
	reporter: "line",
	timeout: 120_000,
	use: {
		actionTimeout: 15_000,
		launchOptions: { args: LOCAL_HOSTS_ONLY_ARGS },
		baseURL: `http://127.0.0.1:${port}`,
		browserName: "chromium",
		channel: process.env.CI ? undefined : "chrome",
		locale: "en-US",
		timezoneId: "UTC",
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
	},
	webServer: {
		command: `pnpm exec vite --config tests/browser/connection-dialog-shift.vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
		cwd: fileURLToPath(new URL("../..", import.meta.url)),
		env: { VITE_MOBILE_PAIRING_ENABLED: "true" },
		reuseExistingServer: false,
		timeout: 120_000,
		url: `http://127.0.0.1:${port}/connection-dialog-shift.html`,
	},
});
